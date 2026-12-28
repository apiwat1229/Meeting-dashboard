using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace MeetingDashboard.Data;

/// <summary>One meeting as it is stored in dashboard_settings.cctv_meetings.</summary>
public record CctvMeeting(string Id, string Date, string StartTime, string EndTime, string Members)
{
    public static List<CctvMeeting> Read(string? json) => JsonSerializer.Deserialize<List<CctvMeeting>>(json ?? "[]", JsonSerializerOptions.Web)!;
}

public class MeetingDraft
{
    public string Id { get; init; } = Guid.NewGuid().ToString();
    public DateOnly? Date { get; set; }
    public TimeOnly? Start { get; set; } = new(13, 0);
    public TimeOnly? End { get; set; } = new(15, 0);
    public string Members { get; set; } = "";

    public MeetingDraft() { }

    public MeetingDraft(CctvMeeting meeting)
    {
        Id = meeting.Id;
        Date = DateOnly.TryParseExact(meeting.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date) ? date : null;
        (Start, End, Members) = (Time(meeting.StartTime), Time(meeting.EndTime), meeting.Members ?? "");
    }

    static TimeOnly? Time(string text) => TimeOnly.TryParseExact(text, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var time) ? time : null;
}

public class CaseDraft
{
    /// <summary>Null for a new case.</summary>
    public string? Id { get; init; }
    public string Title { get; set; } = "";
    public DateOnly? MeetingDate { get; set; }
    public string Status { get; set; } = "IN_PROGRESS";
    public string Detail { get; set; } = "";
}

public static class CaseStatus
{
    /// <summary>Every status in the order to choose from, with its name on the page and its colour.</summary>
    public static readonly (string Value, string Name, string? Tone)[] All = [("IN_PROGRESS", "In progress", null), ("FOLLOW_UP", "Follow-up", "warn"), ("READY", "Ready", "good")];
    public static (string Value, string Name, string? Tone) Of(MeetingCase item) => All.First(s => s.Value == item.Status);
}

/// <summary>Saves CCTV meetings and cases with the same limits as saveCctvOperationsAction in src/app/actions.ts. Meetings belong to one day. Cases belong to the department and show on every day.</summary>
public class CctvWriter(IDbContextFactory<DashboardDb> factory, PhotoStore photos, ILogger<CctvWriter> logger) : ReportWriter(factory, logger)
{
    public Task<string?> SaveMeetingsAsync(ClaimsPrincipal user, int departmentId, DateOnly date, List<MeetingDraft> drafts, bool showMeetings, bool showCases) => RunAsync(user, departmentId, date, async db =>
    {
        if (drafts.Count > 30) return "A day can have up to 30 meetings.";
        if (drafts.Any(d => d.Date is null || d.Start is null || d.End is null)) return "Enter a date, start and end for every meeting.";
        if (drafts.Any(d => d.End <= d.Start)) return "Every meeting must end after it starts.";
        if (drafts.Any(d => d.Members.Trim().Length > 1000)) return "Members can have up to 1,000 characters.";

        var json = JsonSerializer.Serialize(drafts.Select(d => new CctvMeeting(d.Id, Text(d.Date!.Value, "yyyy-MM-dd"), Text(d.Start!.Value, "HH:mm"), Text(d.End!.Value, "HH:mm"), d.Members.Trim())), JsonSerializerOptions.Web);
        var id = SectionWriter.SettingsId(departmentId, date);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO dashboard_settings (id, department_id, report_date, purpose, focus_title, focus_detail, meeting_flow, footnote, cctv_meetings, cctv_meeting_visible, cctv_meeting_cases_visible)
            VALUES ({id}, {departmentId}, {date}, '', '', '', '', '', {json}::jsonb, {showMeetings}, {showCases})
            ON CONFLICT (id) DO UPDATE SET cctv_meetings = excluded.cctv_meetings, cctv_meeting_visible = excluded.cctv_meeting_visible, cctv_meeting_cases_visible = excluded.cctv_meeting_cases_visible, updated_at = now()
            """);
        return null;
    });

    public Task<string?> SaveCaseAsync(ClaimsPrincipal user, int departmentId, CaseDraft draft) => RunAsync(user, departmentId, null, async db =>
    {
        var (title, detail) = (draft.Title.Trim(), draft.Detail.Trim());
        if (title.Length is < 1 or > 180) return "Enter a title of up to 180 characters.";
        if (detail.Length > 4000) return "Details can have up to 4,000 characters.";
        if (!CaseStatus.All.Any(s => s.Value == draft.Status)) return "Choose a status.";
        MeetingCase? row;
        if (draft.Id is null)
        {
            var orders = await db.Cases.Where(c => c.DepartmentId == departmentId).Select(c => c.SortOrder).ToListAsync();
            if (orders.Count >= 100) return "There can be up to 100 cases. Delete one that is finished first.";
            row = new() { Id = Guid.NewGuid().ToString(), DepartmentId = departmentId, SortOrder = orders.Count == 0 ? 0 : orders.Max() + 1 };
            db.Cases.Add(row);
        }
        else
        {
            row = await db.Cases.SingleOrDefaultAsync(c => c.Id == draft.Id && c.DepartmentId == departmentId);
            if (row is null) return Gone;
        }
        (row.Title, row.Detail, row.MeetingDate, row.Status, row.UpdatedAt) = (title, detail, draft.MeetingDate, draft.Status, DateTime.UtcNow);
        await db.SaveChangesAsync();
        return null;
    });

    public async Task<string?> DeleteCaseAsync(ClaimsPrincipal user, int departmentId, string id)
    {
        List<string> files = [];
        var problem = await RunAsync(user, departmentId, null, async db =>
        {
            files = await db.Media.Where(m => m.CaseId == id).Select(m => m.Url).ToListAsync();
            // The database removes the photo records too.
            return await db.Cases.Where(c => c.Id == id && c.DepartmentId == departmentId).ExecuteDeleteAsync() == 0 ? Gone : null;
        });
        if (problem is null) await photos.DeleteUnusedAsync(files);
        return problem;
    }

    static string Text(IFormattable value, string format) => value.ToString(format, CultureInfo.InvariantCulture);
}
