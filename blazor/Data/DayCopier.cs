using Microsoft.EntityFrameworkCore;

namespace MeetingDashboard.Data;

/// <summary>Starts each new day as a copy of the day before, with the same rules as src/lib/daily-reports.ts. Runs at startup and every day at 22:00 Bangkok time.</summary>
public class DayCopier(IDbContextFactory<DashboardDb> factory, ILogger<DayCopier> logger) : BackgroundService
{
    // From 22:00 the next day’s report is due, so two hours ahead of now is always the last day that should exist.
    static readonly TimeSpan Ahead = TimeSpan.FromHours(2);

    static DateTime DueDay => DailyReportReader.Now + Ahead;

    protected override async Task ExecuteAsync(CancellationToken stopping)
    {
        while (!stopping.IsCancellationRequested)
        {
            var delay = TimeSpan.FromMinutes(1);
            try
            {
                await CatchUpAsync();
                // Looks again every few minutes: one long wait would end late after the computer has been asleep.
                var due = DueDay.Date.AddDays(1) - DueDay + TimeSpan.FromSeconds(1);
                delay = due < TimeSpan.FromMinutes(5) ? due : TimeSpan.FromMinutes(5);
            }
            catch (Exception error)
            {
                logger.LogError(error, "Could not copy the daily reports. Trying again in a minute");
            }
            try { await Task.Delay(delay, stopping); }
            catch (OperationCanceledException) { return; }
        }
    }

    public async Task CatchUpAsync()
    {
        var target = DateOnly.FromDateTime(DueDay);
        List<int> departments;
        await using (var db = await factory.CreateDbContextAsync())
            departments = await db.Departments.Where(d => d.IsActive).Select(d => d.Id).ToListAsync();
        foreach (var department in departments) await FillAsync(department, target);
    }

    /// <summary>Creates the report for a day that someone opens, for when the 22:00 copy was missed. Does nothing for future days, or before the first report.</summary>
    public async Task EnsureAsync(int departmentId, DateOnly date)
    {
        if (date > DailyReportReader.Today) return;
        try { await FillAsync(departmentId, date); }
        // The page then says that this day has no report yet.
        catch (Exception error) { logger.LogError(error, "Could not create the report for {Date}", date); }
    }

    // Goes day by day, so work moves from today to yesterday once for every day in between.
    async Task FillAsync(int departmentId, DateOnly target)
    {
        await using var db = await factory.CreateDbContextAsync();
        var latest = await db.Days.Where(d => d.DepartmentId == departmentId && d.ReportDate <= target).MaxAsync(d => (DateOnly?)d.ReportDate);
        for (var day = latest; day < target; day = day.Value.AddDays(1)) await CopyAsync(db, departmentId, day.Value, day.Value.AddDays(1));
    }

    static async Task CopyAsync(DashboardDb db, int departmentId, DateOnly source, DateOnly target)
    {
        await using var transaction = await db.Database.BeginTransactionAsync();
        // The Next.js app takes the same lock, so both can run on one database.
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtext({FormattableString.Invariant($"{departmentId}:{target:yyyy-MM-dd}")}))");
        if (await db.Days.AnyAsync(d => d.DepartmentId == departmentId && d.ReportDate == target)) return;

        var (from, to) = (SectionWriter.SettingsId(departmentId, source), SectionWriter.SettingsId(departmentId, target));
        // "copied" pairs every old id with its new one. jsonb_populate_record keeps all other columns of a row, including ones added later.
        await db.Database.ExecuteSqlAsync($"""
            CREATE TEMP TABLE copied (kind text, old_id int, new_id int, PRIMARY KEY (kind, old_id)) ON COMMIT DROP;

            INSERT INTO copied SELECT 'project', id, nextval('projects_id_seq') FROM (SELECT id FROM projects WHERE department_id = {departmentId} AND report_date = {source} ORDER BY id) p;
            INSERT INTO copied SELECT 'task', id, nextval('project_tasks_id_seq') FROM (SELECT id FROM project_tasks WHERE department_id = {departmentId} AND report_date = {source} AND project_id IN (SELECT old_id FROM copied WHERE kind = 'project') ORDER BY id) t;
            -- Finished work from yesterday stays behind. Everything else becomes yesterday’s work.
            INSERT INTO copied SELECT 'activity', id, nextval('activities_id_seq') FROM (SELECT id FROM activities WHERE department_id = {departmentId} AND report_date = {source} AND (section <> 'YESTERDAY' OR NOT completed) ORDER BY id) a;
            INSERT INTO copied SELECT 'issue', id, nextval('issues_id_seq') FROM (SELECT id FROM issues WHERE department_id = {departmentId} AND report_date = {source} ORDER BY id) i;
            INSERT INTO copied SELECT 'service', id, nextval('network_service_statuses_id_seq') FROM (SELECT id FROM network_service_statuses WHERE department_id = {departmentId} AND report_date = {source} ORDER BY id) s;
            INSERT INTO copied SELECT 'media', id, nextval('media_attachments_id_seq') FROM (SELECT id FROM media_attachments m WHERE EXISTS (SELECT 1 FROM copied c WHERE (c.kind, c.old_id) IN (('activity', m.activity_id), ('issue', m.issue_id), ('service', m.network_service_id)))
                OR (m.dashboard_settings_id = {from} AND NOT EXISTS (SELECT 1 FROM dashboard_settings WHERE id = {to})) ORDER BY id) m;

            INSERT INTO projects SELECT r.* FROM copied c JOIN projects p ON p.id = c.old_id,
                LATERAL jsonb_populate_record(p, jsonb_build_object('id', c.new_id, 'report_date', {target}::date)) r WHERE c.kind = 'project';
            INSERT INTO project_tasks SELECT r.* FROM copied c JOIN project_tasks t ON t.id = c.old_id JOIN copied p ON p.kind = 'project' AND p.old_id = t.project_id,
                LATERAL jsonb_populate_record(t, jsonb_build_object('id', c.new_id, 'report_date', {target}::date, 'project_id', p.new_id)) r WHERE c.kind = 'task';
            INSERT INTO activities SELECT r.* FROM copied c JOIN activities a ON a.id = c.old_id,
                LATERAL jsonb_populate_record(a, jsonb_build_object('id', c.new_id, 'report_date', {target}::date, 'section', 'YESTERDAY')) r WHERE c.kind = 'activity';
            INSERT INTO issues SELECT r.* FROM copied c JOIN issues i ON i.id = c.old_id
                LEFT JOIN copied p ON p.kind = 'project' AND p.old_id = i.project_id LEFT JOIN copied a ON a.kind = 'activity' AND a.old_id = i.related_activity_id,
                LATERAL jsonb_populate_record(i, jsonb_build_object('id', c.new_id, 'report_date', {target}::date, 'project_id', p.new_id, 'related_activity_id', a.new_id)) r WHERE c.kind = 'issue';
            INSERT INTO network_service_statuses SELECT r.* FROM copied c JOIN network_service_statuses s ON s.id = c.old_id,
                LATERAL jsonb_populate_record(s, jsonb_build_object('id', c.new_id, 'report_date', {target}::date)) r WHERE c.kind = 'service';

            INSERT INTO dashboard_settings SELECT r.* FROM dashboard_settings s, LATERAL jsonb_populate_record(s, jsonb_build_object('id', {to}::text, 'report_date', {target}::date, 'updated_at', now(),
                'focus_activity_id', (SELECT new_id FROM copied WHERE kind = 'activity' AND old_id = s.focus_activity_id),
                'focus_project_ids', (SELECT coalesce(jsonb_agg(c.new_id ORDER BY f.place), '[]') FROM jsonb_array_elements_text(s.focus_project_ids) WITH ORDINALITY f(id, place) JOIN copied c ON c.kind = 'project' AND c.old_id = f.id::int),
                'focus_task_ids', (SELECT coalesce(jsonb_agg(c.new_id ORDER BY f.place), '[]') FROM jsonb_array_elements_text(s.focus_task_ids) WITH ORDINALITY f(id, place) JOIN copied c ON c.kind = 'task' AND c.old_id = f.id::int),
                -- CCTV items name their photos by id, so those ids change with the copy.
                'cctv_recorder_items', (SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(item -> 'media') = 'array' THEN item || jsonb_build_object('media',
                        (SELECT coalesce(jsonb_agg(photo || jsonb_build_object('id', c.new_id) ORDER BY spot), '[]') FROM jsonb_array_elements(item -> 'media') WITH ORDINALITY x(photo, spot) JOIN copied c ON c.kind = 'media' AND c.old_id = (photo ->> 'id')::int))
                    ELSE item END ORDER BY place), '[]') FROM jsonb_array_elements(s.cctv_recorder_items) WITH ORDINALITY y(item, place)))) r
                WHERE s.id = {from} ON CONFLICT (id) DO NOTHING;

            -- Only the records are copied. Both days show the same files.
            INSERT INTO media_attachments (id, activity_id, issue_id, network_service_id, dashboard_settings_id, activity_phase, url)
                SELECT c.new_id, a.new_id, i.new_id, s.new_id, CASE WHEN m.dashboard_settings_id IS NOT NULL THEN {to} END, m.activity_phase, m.url
                FROM copied c JOIN media_attachments m ON m.id = c.old_id LEFT JOIN copied a ON a.kind = 'activity' AND a.old_id = m.activity_id
                LEFT JOIN copied i ON i.kind = 'issue' AND i.old_id = m.issue_id LEFT JOIN copied s ON s.kind = 'service' AND s.old_id = m.network_service_id WHERE c.kind = 'media';

            INSERT INTO dashboard_report_days (department_id, report_date, copied_from) VALUES ({departmentId}, {target}, {source});
            """);
        await transaction.CommitAsync();
    }
}
