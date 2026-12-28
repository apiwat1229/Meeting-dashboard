using System.Globalization;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace MeetingDashboard.Data;

/// <summary>Something that can be listed under Yesterday and Today: a subtask, or other work.</summary>
public class WorkDraft
{
    public string Title { get; set; } = "";
}

public class TaskDraft : WorkDraft
{
    public int? Id { get; init; }
    public TaskState Status { get; set; }
    public DateOnly? StartDate { get; set; }
    public DateOnly? EndDate { get; set; }
}

/// <summary>What the project form holds while someone edits it.</summary>
public class ProjectDraft
{
    public int? Id { get; init; }
    public string Name { get; set; } = "";
    public ProjectState Status { get; set; }
    public bool Finished => Status == ProjectState.Finish;
    public int Progress { get; set; }
    public string Priority { get; set; } = "";
    public DateOnly? StartDate { get; set; }
    public DateOnly? EndDate { get; set; }
    public DateOnly? OverallEndDate { get; set; }
    public List<TaskDraft> Tasks { get; init; } = [];
    /// <summary>Work under Yesterday or Today that no subtask names.</summary>
    public List<WorkDraft> Other { get; } = [];
    // These hold the items themselves, so renaming a subtask renames it here as well.
    public List<WorkDraft> Yesterday { get; } = [];
    public List<WorkDraft> Today { get; } = [];
    public HashSet<int> RemovedTaskIds { get; } = [];

    public static ProjectDraft From(ProjectView? project, DateOnly date)
    {
        if (project is null) return new() { StartDate = date };
        var draft = new ProjectDraft
        {
            Id = project.Row.Id, Name = project.Row.Name, Status = project.Row.Status == ProjectState.Finish ? ProjectState.Finish : ProjectState.OnTrack, Progress = project.Row.Progress,
            Priority = project.Row.Priority ?? "", StartDate = project.Row.StartDate, EndDate = project.Row.EndDate, OverallEndDate = project.Row.OverallEndDate,
            // Unfinished work first, because that is what people come to change.
            Tasks = project.Tasks.OrderBy(t => t.Status == TaskState.Done).Select(t => new TaskDraft { Id = t.Id, Title = t.Title, Status = t.Status, StartDate = t.StartDate, EndDate = t.EndDate }).ToList(),
        };
        draft.Read(project.Row.Yesterday, draft.Yesterday);
        draft.Read(project.Row.Today, draft.Today);
        return draft;
    }

    // The report stores one line of text for each item. A line that is not a subtask’s name is other work.
    void Read(string text, List<WorkDraft> items)
    {
        foreach (var line in DailyReportReader.Lines(text))
        {
            var item = Tasks.Concat(Other).FirstOrDefault(t => string.Equals(t.Title.Trim(), line, StringComparison.OrdinalIgnoreCase));
            if (item is null) Other.Add(item = new() { Title = line });
            if (!items.Contains(item)) items.Add(item);
        }
    }

    /// <summary>The first problem to show the person, with the same limits as src/app/board-actions.ts.</summary>
    public string? Problem()
    {
        if (Name.Trim().Length is < 2 or > 140) return "Enter a project name of 2 to 140 characters.";
        if (Progress is < 0 or > 100) return "Progress must be between 0 and 100.";
        if (!Finished && Progress == 100) return "100% means finished. Choose Finished or lower the progress.";
        if (Priority is not ("" or "HIGH" or "MEDIUM" or "LOW")) return "Choose a priority from the list.";
        if (StartDate > EndDate) return "Finish must be on or after the start.";
        if (Tasks.Count > 100) return "A project can have up to 100 subtasks.";
        foreach (var task in Tasks)
        {
            if (task.Title.Trim().Length is < 2 or > 220) return "Enter a name of 2 to 220 characters for every subtask, or remove the empty ones.";
            if (task.StartDate > task.EndDate) return $"The due date of “{task.Title.Trim()}” must be on or after its start.";
        }
        if (Other.Find(o => o.Title.Trim() != "" && !Yesterday.Contains(o) && !Today.Contains(o)) is { } unused) return $"Choose Yesterday or Today for “{unused.Title.Trim()}”, or remove it.";
        var dates = Tasks.SelectMany(t => new[] { t.StartDate, t.EndDate }).Concat([StartDate, EndDate, OverallEndDate]);
        if (dates.Any(d => d is { Year: < 2000 or > 2100 })) return "Check the years. Use years such as 2026, not 2569.";
        if (WorkText(Yesterday).Length > 2000 || WorkText(Today).Length > 2000) return "Yesterday or Today has too much text.";
        return null;
    }

    /// <summary>The text to store for Yesterday or Today, with one item on each line.</summary>
    public static string WorkText(List<WorkDraft> items) => string.Join('\n', items.Select(i => i.Title.Trim()).Where(t => t != "").Distinct());
}

/// <summary>Saves projects with the same rules as src/lib/project-history.ts and src/app/board-actions.ts. Each method returns an error to show, or null.</summary>
public class ProjectWriter(IDbContextFactory<DashboardDb> factory, ILogger<ProjectWriter> logger) : ReportWriter(factory, logger)
{
    public Task<string?> SaveAsync(ClaimsPrincipal user, int departmentId, DateOnly date, ProjectDraft draft) => RunAsync(user, departmentId, date, async db =>
    {
        if (draft.Problem() is { } problem) return problem;

        var now = DateTime.UtcNow;
        var order = (int)DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        Project project;
        Dictionary<string, string?> before = [];
        if (draft.Id is { } id)
        {
            // Locked, so two saves at once cannot both record a change from the same old value.
            var rows = await db.Projects.FromSql($"SELECT * FROM projects WHERE id = {id} AND department_id = {departmentId} AND report_date = {date} FOR UPDATE").ToListAsync();
            if (rows.Count == 0) return Gone;
            project = rows[0];
            before = Tracked(project);
        }
        else
        {
            project = new() { SeriesId = Guid.NewGuid(), DepartmentId = departmentId, ReportDate = date, SortOrder = order };
            db.Projects.Add(project);
        }

        project.Name = draft.Name.Trim();
        project.Status = draft.Finished ? ProjectState.Finish : ProjectState.OnTrack;
        project.Progress = draft.Finished ? 100 : draft.Progress;
        project.Priority = draft.Priority == "" ? null : draft.Priority;
        (project.StartDate, project.EndDate, project.OverallEndDate) = (draft.StartDate, draft.EndDate, draft.OverallEndDate);
        (project.Yesterday, project.Today) = (ProjectDraft.WorkText(draft.Yesterday), ProjectDraft.WorkText(draft.Today));
        project.UpdatedAt = now;
        await db.SaveChangesAsync();

        if (draft.Id is not null)
        {
            var moved = await db.Changes.Where(c => c.ProjectId == project.Id && c.OldValue != null).Select(c => c.Field).Distinct().ToListAsync();
            foreach (var (field, value) in Tracked(project))
            {
                // Setting a date for the first time is not a change of plan.
                var firstDate = field is "startDate" or "endDate" && before[field] is null && !moved.Contains(field);
                if (before[field] != value && !firstDate)
                    db.Changes.Add(new() { ProjectId = project.Id, DepartmentId = departmentId, ReportDate = date, Field = field, OldValue = before[field], NewValue = value, ChangedAt = now });
            }
        }

        var saved = await db.Tasks.Where(t => t.ProjectId == project.Id && t.DepartmentId == departmentId && t.ReportDate == date).ToListAsync();
        var kept = draft.Tasks.Select(t => t.Id).OfType<int>().ToHashSet();
        if (kept.Any(taskId => saved.All(t => t.Id != taskId))) return Gone;
        // Only what this person removed: a subtask that someone else added meanwhile stays.
        db.Tasks.RemoveRange(saved.Where(t => draft.RemovedTaskIds.Contains(t.Id)));
        foreach (var (item, index) in draft.Tasks.Select((item, index) => (item, index)))
        {
            var task = saved.SingleOrDefault(t => t.Id == item.Id);
            if (task is null) db.Tasks.Add(task = new() { ProjectId = project.Id, DepartmentId = departmentId, ReportDate = date, SortOrder = order + index });
            (task.Title, task.Status, task.StartDate, task.EndDate, task.UpdatedAt) = (item.Title.Trim(), item.Status, item.StartDate, item.EndDate, now);
        }
        await db.SaveChangesAsync();
        return null;
    });

    /// <summary>Deletes the project from this day only. The database removes its subtasks and history with it.</summary>
    public Task<string?> DeleteAsync(ClaimsPrincipal user, int departmentId, DateOnly date, int id) => RunAsync(user, departmentId, date, async db =>
        await db.Projects.Where(p => p.Id == id && p.DepartmentId == departmentId && p.ReportDate == date).ExecuteDeleteAsync() == 0 ? Gone : null);

    // Names and formats are the ones already stored in project_change_history.
    static Dictionary<string, string?> Tracked(Project p) => new()
    {
        ["name"] = p.Name,
        ["status"] = p.Status switch { ProjectState.OnTrack => "ON_TRACK", ProjectState.Attention => "ATTENTION", ProjectState.Delay => "DELAY", _ => "FINISH" },
        ["progress"] = p.Progress.ToString(CultureInfo.InvariantCulture),
        ["priority"] = p.Priority,
        ["startDate"] = p.StartDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        ["endDate"] = p.EndDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        ["overallEndDate"] = p.OverallEndDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        ["yesterday"] = p.Yesterday,
        ["today"] = p.Today,
    };
}
