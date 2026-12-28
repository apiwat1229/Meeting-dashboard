using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace MeetingDashboard.Data;

public class ActivityDraft
{
    public int? Id { get; init; }
    public string Content { get; set; } = "";
    public bool Completed { get; set; }
    /// <summary>Unfinished work from yesterday that is also listed under today.</summary>
    public bool CarriedOver { get; init; }
}

public class ServiceDraft
{
    public int Id { get; init; }
    public string Label { get; init; } = "";
    public string Status { get; set; } = "UNKNOWN";
    public string Reason { get; set; } = "";
    public string Detail { get; set; } = "";
}

public class CameraDraft
{
    public int Total { get; set; }
    public int Faulty { get; set; }
    public int Waiting { get; set; }
    public int Repairing { get; set; }
    public int Installing { get; set; }
    public string FaultReason { get; set; } = "";
}

public class AnnouncementDraft
{
    public int? Id { get; init; }
    public string Topic { get; set; } = "";
    public string Detail { get; set; } = "";
    public string Responsible { get; set; } = "";
}

/// <summary>Saves sections 2 to 7 with the same rules and limits as board-actions.ts, actions.ts and announcement-actions.ts in src/app.</summary>
public class SectionWriter(IDbContextFactory<DashboardDb> factory, PhotoStore photos, ILogger<SectionWriter> logger) : ReportWriter(factory, logger)
{
    /// <summary>Saves one activity list. New rows without text are ignored. Only the removed activities are deleted, so one that someone else added meanwhile stays.</summary>
    public async Task<string?> SaveActivitiesAsync(ClaimsPrincipal user, int departmentId, DateOnly date, Section section, List<ActivityDraft> drafts, HashSet<int> removed)
    {
        List<string> files = [];
        var problem = await RunAsync(user, departmentId, date, db => SaveActivitiesAsync(db, departmentId, date, section, drafts, removed, files));
        if (problem is null) await photos.DeleteUnusedAsync(files);
        return problem;
    }

    static async Task<string?> SaveActivitiesAsync(DashboardDb db, int departmentId, DateOnly date, Section section, List<ActivityDraft> drafts, HashSet<int> removed, List<string> files)
    {
        var items = drafts.Where(d => d.Id is not null || d.Content.Trim() != "").ToList();
        if (items.Count > 100) return "A list can have up to 100 activities.";
        if (items.Any(d => d.Content.Trim().Length is < 2 or > 220)) return "Enter 2 to 220 characters for every activity, or remove the empty ones.";

        var saved = await db.Activities.Where(a => a.DepartmentId == departmentId && a.ReportDate == date).ToDictionaryAsync(a => a.Id);
        // The database removes the photo records too.
        var deleted = removed.Where(saved.ContainsKey).ToList();
        files.AddRange(await db.Media.Where(m => deleted.Contains(m.ActivityId!.Value)).Select(m => m.Url).ToListAsync());
        db.Activities.RemoveRange(deleted.Select(id => saved[id]));
        var order = (int)DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        foreach (var (item, index) in items.Select((item, index) => (item, index)))
        {
            Activity? activity;
            if (item.Id is { } id)
            {
                if (!saved.TryGetValue(id, out activity)) return Gone;
            }
            else
            {
                activity = new() { DepartmentId = departmentId, ReportDate = date, Section = section, ActivityDate = section == Section.Yesterday ? date.AddDays(-1) : date, SortOrder = order + index };
                db.Activities.Add(activity);
            }
            (activity.Content, activity.Completed) = (item.Content.Trim(), item.Completed);
            if (item.Completed) activity.Progress = 100;
        }
        await db.SaveChangesAsync();
        return null;
    }

    public Task<string?> SaveFocusAsync(ClaimsPrincipal user, int departmentId, DateOnly date, HashSet<int> projectIds, HashSet<int> taskIds, string text) => RunAsync(user, departmentId, date, async db =>
    {
        var notes = string.Join('\n', DailyReportReader.Lines(text));
        if (notes.Length > 2000) return "Other items has too much text.";
        var projects = await db.Projects.CountAsync(p => projectIds.Contains(p.Id) && p.DepartmentId == departmentId && p.ReportDate == date);
        var tasks = await db.Tasks.CountAsync(t => taskIds.Contains(t.Id) && projectIds.Contains(t.ProjectId) && t.DepartmentId == departmentId && t.ReportDate == date);
        if (projects != projectIds.Count || tasks != taskIds.Count) return Gone;

        var (id, projectJson, taskJson) = (SettingsId(departmentId, date), JsonSerializer.Serialize(projectIds), JsonSerializer.Serialize(taskIds));
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO dashboard_settings (id, department_id, report_date, purpose, focus_title, focus_detail, meeting_flow, footnote, focus_project_ids, focus_task_ids, focus_notes)
            VALUES ({id}, {departmentId}, {date}, '', '', '', '', '', {projectJson}::jsonb, {taskJson}::jsonb, {notes})
            ON CONFLICT (id) DO UPDATE SET focus_activity_id = NULL, focus_project_ids = excluded.focus_project_ids, focus_task_ids = excluded.focus_task_ids, focus_notes = excluded.focus_notes, updated_at = now()
            """);
        return null;
    });

    public Task<string?> SaveServicesAsync(ClaimsPrincipal user, int departmentId, DateOnly date, List<ServiceDraft> services) => RunAsync(user, departmentId, date, async db =>
    {
        foreach (var service in services)
        {
            var abnormal = service.Status == "ABNORMAL";
            if (!abnormal && service.Status is not ("NORMAL" or "UNKNOWN")) return "Choose a status from the list.";
            var (reason, detail) = abnormal ? (service.Reason.Trim(), service.Detail.Trim()) : ("", "");
            if (abnormal && (reason == "" || detail == "")) return $"Enter a reason and details for {service.Label}.";
            if (reason.Length > 240 || detail.Length > 2000) return $"The reason or details for {service.Label} are too long.";
            var updated = await db.Services.Where(s => s.Id == service.Id && s.DepartmentId == departmentId && s.ReportDate == date)
                .ExecuteUpdateAsync(set => set.SetProperty(s => s.Status, service.Status).SetProperty(s => s.Reason, reason).SetProperty(s => s.Detail, detail).SetProperty(s => s.UpdatedAt, DateTime.UtcNow));
            if (updated == 0) return Gone;
        }
        return null;
    });

    public Task<string?> SaveCamerasAsync(ClaimsPrincipal user, int departmentId, DateOnly date, CameraDraft cameras) => RunAsync(user, departmentId, date, async db =>
    {
        int[] attention = [cameras.Faulty, cameras.Waiting, cameras.Repairing, cameras.Installing];
        if (attention.Append(cameras.Total).Any(count => count is < 0 or > 100_000)) return "Every number must be between 0 and 100,000.";
        if (attention.Sum() > cameras.Total) return "The cameras needing attention cannot be more than the total.";
        var reason = cameras.Faulty > 0 ? cameras.FaultReason.Trim() : "";
        if (cameras.Faulty > 0 && reason == "") return "Enter the reason for the faulty cameras.";
        if (reason.Length > 2000) return "The reason has too much text.";

        var id = SettingsId(departmentId, date);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO dashboard_settings (id, department_id, report_date, purpose, focus_title, focus_detail, meeting_flow, footnote, camera_count, camera_faulty_count, camera_fault_reason, camera_waiting_repair_count, camera_repairing_count, camera_installing_count)
            VALUES ({id}, {departmentId}, {date}, '', '', '', '', '', {cameras.Total}, {cameras.Faulty}, {reason}, {cameras.Waiting}, {cameras.Repairing}, {cameras.Installing})
            ON CONFLICT (id) DO UPDATE SET camera_count = excluded.camera_count, camera_faulty_count = excluded.camera_faulty_count, camera_fault_reason = excluded.camera_fault_reason,
                camera_waiting_repair_count = excluded.camera_waiting_repair_count, camera_repairing_count = excluded.camera_repairing_count, camera_installing_count = excluded.camera_installing_count, updated_at = now()
            """);
        return null;
    });

    /// <summary>Announcements belong to the department, not to one day.</summary>
    public Task<string?> SaveAnnouncementAsync(ClaimsPrincipal user, int departmentId, AnnouncementDraft draft) => RunAsync(user, departmentId, null, async db =>
    {
        var (topic, detail, responsible) = (draft.Topic.Trim(), draft.Detail.Trim(), draft.Responsible.Trim());
        if (topic.Length is < 1 or > 180) return "Enter a topic of up to 180 characters.";
        if (detail.Length > 4000 || responsible.Length > 120) return "Details or Responsible has too much text.";
        var row = draft.Id is null ? new Announcement { DepartmentId = departmentId } : await db.Announcements.SingleOrDefaultAsync(a => a.Id == draft.Id && a.DepartmentId == departmentId);
        if (row is null) return Gone;
        if (draft.Id is null) db.Announcements.Add(row);
        (row.Topic, row.Detail, row.Responsible, row.UpdatedAt) = (topic, detail, responsible, DateTime.UtcNow);
        await db.SaveChangesAsync();
        return null;
    });

    public Task<string?> DeleteAnnouncementAsync(ClaimsPrincipal user, int departmentId, int id) => RunAsync(user, departmentId, null, async db =>
        await db.Announcements.Where(a => a.Id == id && a.DepartmentId == departmentId).ExecuteDeleteAsync() == 0 ? Gone : null);

    public static string SettingsId(int departmentId, DateOnly date) => FormattableString.Invariant($"{departmentId}:{date:yyyy-MM-dd}");
}
