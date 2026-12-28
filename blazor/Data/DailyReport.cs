using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace MeetingDashboard.Data;

public enum ScheduleState { OnSchedule, Rescheduled, Attention, Delayed, Complete }

public record ProjectView(Project Row, ScheduleState State, int Progress, List<DateOnly> EarlierFinishes, List<ProjectTask> Tasks);
/// <summary>The caption and the phase, BEFORE or AFTER, are only for before and after photos.</summary>
public record Photo(int Id, string Url, string? Caption, string? Phase = null);
public record ActivityList(List<Activity> Items, List<Issue> Issues, ILookup<int, Photo> Photos);
/// <summary>An activity from this or an earlier report, with its photos.</summary>
public record PhotoActivity(Activity Activity, List<Photo> Photos);
public record FocusView(string Name, List<string> Tasks);
public record DailyReport(
    List<ProjectView> Projects, ActivityList Yesterday, ActivityList Today, List<FocusView> Focus, List<string> FocusNotes,
    List<ServiceStatus> Services, ReportSettings? Settings, List<Announcement> Announcements, List<MeetingCase> Cases, ILookup<string, Photo> CasePhotos,
    List<Activity> Activities, List<Issue> Issues, ILookup<int, Photo> IssuePhotos, bool Exists);

/// <summary>Reads one department's report for one day, with the same rules as src/lib/data.ts.</summary>
public class DailyReportReader(IDbContextFactory<DashboardDb> factory)
{
    static readonly string[] ServiceKeys = ["file-share", "payroll", "backup-system", "log-tracking", "solar-dashboard"];

    /// <summary>The one clock that decides which day it is. Tests replace it.</summary>
    public static TimeProvider Clock { get; set; } = TimeProvider.System;
    public static DateTime Now => TimeZoneInfo.ConvertTimeBySystemTimeZoneId(Clock.GetUtcNow().UtcDateTime, "Asia/Bangkok");
    public static DateOnly Today => DateOnly.FromDateTime(Now);

    /// <summary>The departments this person may open: every active one for administrators, and only their own for everyone else.</summary>
    public async Task<List<Department>> DepartmentsAsync(ClaimsPrincipal user)
    {
        await using var db = await factory.CreateDbContextAsync();
        var (admin, own) = (user.IsInRole("ADMIN"), user.FindFirst("department")!.Value);
        return await db.Departments.AsNoTracking().Where(d => d.IsActive && (admin || d.Code == own)).OrderBy(d => d.SortOrder).ThenBy(d => d.Name).ToListAsync();
    }

    public async Task<DailyReport> ReadAsync(int departmentId, DateOnly date)
    {
        await using var db = await factory.CreateDbContextAsync();
        db.ChangeTracker.QueryTrackingBehavior = QueryTrackingBehavior.NoTracking;

        var projects = await db.Projects.Where(p => p.DepartmentId == departmentId && p.ReportDate == date).OrderBy(p => p.SortOrder).ThenBy(p => p.Id).ToListAsync();
        var tasks = await db.Tasks.Where(t => t.DepartmentId == departmentId && t.ReportDate == date).OrderBy(t => t.SortOrder).ThenBy(t => t.Id).ToListAsync();
        var changes = await (
            from change in db.Changes
            join project in db.Projects on change.ProjectId equals project.Id
            where change.DepartmentId == departmentId && change.ReportDate <= date && (change.Field == "startDate" || change.Field == "endDate")
            orderby change.ReportDate, change.ChangedAt, change.Id
            select new { project.SeriesId, change.ReportDate, change.Field, change.OldValue, change.NewValue }).ToListAsync();
        var activities = await db.Activities.Where(a => a.DepartmentId == departmentId && a.ReportDate == date).OrderBy(a => a.SortOrder).ThenBy(a => a.Id).ToListAsync();
        var media = await db.Media.Where(m => db.Activities.Any(a => a.Id == m.ActivityId && a.DepartmentId == departmentId && a.ReportDate == date)).OrderBy(m => m.Id).ToListAsync();
        var photos = Photos(media, activities);
        var issues = await db.Issues.Where(i => i.DepartmentId == departmentId && i.ReportDate == date).OrderBy(i => i.SortOrder).ThenBy(i => i.Id).ToListAsync();
        var issuePhotos = (await db.Media.Where(m => db.Issues.Any(i => i.Id == m.IssueId && i.DepartmentId == departmentId && i.ReportDate == date)).OrderBy(m => m.Id).ToListAsync()).ToLookup(m => m.IssueId!.Value, m => new Photo(m.Id, m.Url, null));
        var services = await db.Services.Where(s => s.DepartmentId == departmentId && s.ReportDate == date && ServiceKeys.Contains(s.Key)).ToListAsync();
        var settingsId = $"{departmentId}:{date:yyyy-MM-dd}";
        var settings = await db.Settings.SingleOrDefaultAsync(s => s.Id == settingsId);
        var announcements = await db.Announcements.Where(a => a.DepartmentId == departmentId).OrderBy(a => a.Id).ToListAsync();

        // Like announcements, cases belong to the department and show on every day.
        var cases = await db.Cases.Where(c => c.DepartmentId == departmentId).OrderBy(c => c.SortOrder).ThenBy(c => c.Id).ToListAsync();
        var casePhotos = (await db.Media.Where(m => db.Cases.Any(c => c.Id == m.CaseId && c.DepartmentId == departmentId)).OrderBy(m => m.Id).ToListAsync()).ToLookup(m => m.CaseId!, m => new Photo(m.Id, m.Url, null));

        var projectViews = projects.Select(project =>
        {
            var own = changes.Where(c => c.SeriesId == project.SeriesId).ToList();
            // Going from one date to another is a reschedule. Setting a date for the first time is not.
            var rescheduled = own.GroupBy(c => c.Field).Any(field => field.SkipWhile(c => c.OldValue is null).Any(c => c.OldValue != c.NewValue));
            var complete = project.Progress >= 100 || project.Status == ProjectState.Finish;
            var state = complete ? ScheduleState.Complete
                : project.EndDate < date ? ScheduleState.Delayed
                : project.Status == ProjectState.Delay && !rescheduled ? ScheduleState.Delayed
                : project.Status == ProjectState.Attention ? ScheduleState.Attention
                : rescheduled ? ScheduleState.Rescheduled : ScheduleState.OnSchedule;
            // One move a day at most, from the first value to the last, so corrections made minutes later do not count.
            var earlier = own.Where(c => c.Field == "endDate").GroupBy(c => c.ReportDate)
                .Where(day => day.First().OldValue is not null && day.First().OldValue != day.Last().NewValue)
                .Select(day => DateOnly.ParseExact(day.First().OldValue!, "yyyy-MM-dd", CultureInfo.InvariantCulture)).ToList();
            return new ProjectView(project, state, complete ? 100 : project.Progress, earlier, tasks.Where(t => t.ProjectId == project.Id).ToList());
        }).ToList();

        // Unfinished work from yesterday is also today's work, and OTHER is an old name for TODAY.
        var yesterday = activities.Where(a => a.Section == Section.Yesterday).ToList();
        var today = activities.Where(a => a.Section != Section.Yesterday || !a.Completed).ToList();
        List<Issue> Related(Section section) => issues.Where(issue =>
        {
            var related = issue.RelatedActivityId is { } id ? activities.FirstOrDefault(a => a.Id == id)?.Section : issue.RelatedSection;
            return (related == Section.Other ? Section.Today : related) == section;
        }).ToList();

        var focusProjects = Ids(settings?.FocusProjectIds);
        var focusTasks = Ids(settings?.FocusTaskIds);
        var focus = projectViews.Where(p => focusProjects.Contains(p.Row.Id))
            .Select(p => new FocusView(p.Row.Name, p.Tasks.Where(t => focusTasks.Contains(t.Id)).Select(t => t.Title).ToList())).ToList();

        return new DailyReport(projectViews, new(yesterday, Related(Section.Yesterday), photos), new(today, Related(Section.Today), photos), focus, Lines(settings?.FocusNotes),
            services.OrderBy(s => Array.IndexOf(ServiceKeys, s.Key)).ToList(), settings, announcements, cases, casePhotos, activities, issues, issuePhotos,
            await db.Days.AnyAsync(d => d.DepartmentId == departmentId && d.ReportDate == date));
    }

    /// <summary>Every activity with photos up to this day, latest first.</summary>
    public async Task<List<PhotoActivity>> ReadPhotoHistoryAsync(int departmentId, DateOnly date)
    {
        await using var db = await factory.CreateDbContextAsync();
        db.ChangeTracker.QueryTrackingBehavior = QueryTrackingBehavior.NoTracking;
        var activities = await db.Activities.Where(a => a.DepartmentId == departmentId && a.ReportDate <= date && db.Media.Any(m => m.ActivityId == a.Id)).OrderByDescending(a => a.ReportDate).ThenByDescending(a => a.Id).ToListAsync();
        var media = await db.Media.Where(m => db.Activities.Any(a => a.Id == m.ActivityId && a.DepartmentId == departmentId && a.ReportDate <= date)).OrderBy(m => m.Id).ToListAsync();
        var photos = Photos(media, activities);
        return activities.Select(a => new PhotoActivity(a, photos[a.Id].ToList())).Where(a => a.Photos.Count > 0).ToList();
    }

    static ILookup<int, Photo> Photos(List<MediaAttachment> media, List<Activity> activities)
    {
        var owners = activities.ToDictionary(a => a.Id);
        // A photo added between the two queries has no activity here yet.
        return media.Where(m => owners.ContainsKey(m.ActivityId!.Value)).OrderBy(m => m.Phase switch { "BEFORE" => 0, "AFTER" => 1, _ => 2 }).ToLookup(m => m.ActivityId!.Value, m => new Photo(m.Id, m.Url, Caption(m, owners[m.ActivityId!.Value]), m.Phase == "GENERAL" ? null : m.Phase));
    }

    static string? Caption(MediaAttachment photo, Activity activity)
    {
        var (label, reason) = photo.Phase switch { "BEFORE" => ("Before", activity.BeforeReason), "AFTER" => ("After", activity.AfterReason), _ => (null, "") };
        return label is null || reason.Trim() == "" ? label : $"{label}: {reason}";
    }

    public static List<string> Lines(string? text) => (text ?? "").Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();
    public static HashSet<int> Ids(string? json) => JsonSerializer.Deserialize<HashSet<int>>(json ?? "[]")!;
}
