using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace MeetingDashboard.Data;

public class ActivityDetailsDraft
{
    public int? Id { get; init; }
    public WorkArea Area { get; set; }
    public string Content { get; set; } = "";
    public string Description { get; set; } = "";
    public DateOnly? Start { get; set; }
    public DateOnly? Finish { get; set; }
    public int Progress { get; set; }
    public bool Completed { get; set; }
    public bool SupplierRequired { get; set; }
    public string SupplierName { get; set; } = "";
    public string SupplierPhone { get; set; } = "";
}

public class FollowUpDraft
{
    public int? Id { get; init; }
    public string Title { get; set; } = "";
    public Severity Severity { get; set; } = Severity.Medium;
    public IssueState State { get; set; }
    public int? ProjectId { get; set; }
    public int? ActivityId { get; set; }
    public string Detail { get; set; } = "";
    public string NextStep { get; set; } = "";
    public string Prevention { get; set; } = "";
}

/// <summary>Saves the activities and follow-ups on the CSR and GA page, with the same limits as src/app/actions.ts. Each item is saved on its own.</summary>
public class CsrWriter(IDbContextFactory<DashboardDb> factory, PhotoStore photos, ILogger<CsrWriter> logger) : ReportWriter(factory, logger)
{
    public const int MaxDescription = 2000;

    public Task<string?> SaveActivityAsync(ClaimsPrincipal user, int departmentId, DateOnly date, ActivityDetailsDraft draft) => RunAsync(user, departmentId, date, async db =>
    {
        var (content, description, supplier, phone) = (draft.Content.Trim(), draft.Description.Trim(), draft.SupplierName.Trim(), draft.SupplierPhone.Trim());
        if (content.Length is < 2 or > 220) return "Enter 2 to 220 characters for the activity.";
        if (draft.Progress is < 0 or > 100) return "Progress must be between 0 and 100.";
        if (draft is { Start: { } start, Finish: { } finish } && finish < start) return "The finish date must be on or after the start date.";
        if (draft.SupplierRequired && supplier == "") return "Enter the supplier’s name.";
        if (supplier.Length > 180 || phone.Length > 80) return "The supplier’s name or phone number is too long.";

        var row = draft.Id is null
            ? new Activity { DepartmentId = departmentId, ReportDate = date, ActivityDate = date, Section = Section.Today, SortOrder = Now() }
            : await db.Activities.SingleOrDefaultAsync(a => a.Id == draft.Id && a.DepartmentId == departmentId && a.ReportDate == date);
        if (row is null) return Gone;
        // Some imported reports have longer details, which can stay as they are.
        if (description.Length > MaxDescription && description != row.Description.Trim()) return "Details can have up to 2,000 characters.";
        if (draft.Id is null) db.Activities.Add(row);
        (row.Area, row.Content, row.StartDate, row.FinishDate) = (draft.Area, content, draft.Start, draft.Finish);
        if (description != row.Description.Trim()) row.Description = description;
        (row.Completed, row.Progress) = (draft.Completed, draft.Completed ? 100 : draft.Progress);
        (row.SupplierRequired, row.SupplierName, row.SupplierPhone) = draft.SupplierRequired ? (true, supplier, phone == "" ? null : phone) : (false, null, null);
        await db.SaveChangesAsync();
        return null;
    });

    public async Task<string?> DeleteActivityAsync(ClaimsPrincipal user, int departmentId, DateOnly date, int id)
    {
        List<string> files = [];
        var problem = await RunAsync(user, departmentId, date, async db =>
        {
            files = await db.Media.Where(m => m.ActivityId == id).Select(m => m.Url).ToListAsync();
            // The database removes the photo records too.
            return await db.Activities.Where(a => a.Id == id && a.DepartmentId == departmentId && a.ReportDate == date).ExecuteDeleteAsync() == 0 ? Gone : null;
        });
        if (problem is null) await photos.DeleteUnusedAsync(files);
        return problem;
    }

    public Task<string?> SaveFollowUpAsync(ClaimsPrincipal user, int departmentId, DateOnly date, FollowUpDraft draft) => RunAsync(user, departmentId, date, async db =>
    {
        var (title, detail, next, prevention) = (draft.Title.Trim(), draft.Detail.Trim(), draft.NextStep.Trim(), draft.Prevention.Trim());
        if (title.Length is < 3 or > 180) return "Enter 3 to 180 characters for the title.";
        if (detail.Length > 1000 || next.Length > 500 || prevention.Length > 1000) return "Details, Next step or Prevention has too much text.";
        if (draft.ProjectId is { } project && !await db.Projects.AnyAsync(p => p.Id == project && p.DepartmentId == departmentId && p.ReportDate == date)) return Gone;
        var activity = await db.Activities.AsNoTracking().SingleOrDefaultAsync(a => a.Id == draft.ActivityId && a.DepartmentId == departmentId && a.ReportDate == date);
        if (draft.ActivityId is not null && activity is null) return Gone;

        var row = draft.Id is null
            ? new Issue { DepartmentId = departmentId, ReportDate = date, SortOrder = Now() }
            : await db.Issues.SingleOrDefaultAsync(i => i.Id == draft.Id && i.DepartmentId == departmentId && i.ReportDate == date);
        if (row is null) return Gone;
        if (draft.Id is null) db.Issues.Add(row);
        // The Next.js app expects the section of the linked activity here.
        if (row.RelatedActivityId != activity?.Id) (row.RelatedActivityId, row.RelatedSection) = (activity?.Id, activity?.Section);
        (row.Title, row.Severity, row.State, row.ProjectId) = (title, draft.Severity, draft.State, draft.ProjectId);
        (row.Detail, row.NextStep, row.Prevention, row.UpdatedAt) = (detail, next, prevention, DateTime.UtcNow);
        await db.SaveChangesAsync();
        return null;
    });

    public async Task<string?> DeleteFollowUpAsync(ClaimsPrincipal user, int departmentId, DateOnly date, int id)
    {
        List<string> files = [];
        var problem = await RunAsync(user, departmentId, date, async db =>
        {
            files = await db.Media.Where(m => m.IssueId == id).Select(m => m.Url).ToListAsync();
            return await db.Issues.Where(i => i.Id == id && i.DepartmentId == departmentId && i.ReportDate == date).ExecuteDeleteAsync() == 0 ? Gone : null;
        });
        if (problem is null) await photos.DeleteUnusedAsync(files);
        return problem;
    }

    static int Now() => (int)DateTimeOffset.UtcNow.ToUnixTimeSeconds();
}
