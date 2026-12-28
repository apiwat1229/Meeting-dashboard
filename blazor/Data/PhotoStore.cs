using System.Security.Claims;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

namespace MeetingDashboard.Data;

/// <summary>The upload folder, with the same file names and addresses as src/lib/image-uploads.ts.</summary>
public partial class PhotoStore(string folder, IDbContextFactory<DashboardDb> factory, ILogger<PhotoStore> logger)
{
    const string Prefix = "/api/images/";

    static readonly Dictionary<string, string> Types = new(StringComparer.OrdinalIgnoreCase)
    {
        [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".png"] = "image/png", [".webp"] = "image/webp", [".gif"] = "image/gif", [".mp4"] = "video/mp4", [".webm"] = "video/webm",
    };

    [GeneratedRegex(@"^[0-9a-f-]{36}\.(jpg|jpeg|png|webp|gif|mp4|webm)\z", RegexOptions.IgnoreCase)]
    private static partial Regex StoredName { get; }

    public static bool IsVideo(string url) => Types.GetValueOrDefault(Path.GetExtension(url))?.StartsWith("video/") == true;

    /// <summary>Decides the file type from the content, because a file’s name can be wrong. Returns null when it is not a photo.</summary>
    static string? Extension(ReadOnlySpan<byte> bytes) =>
        bytes.StartsWith((ReadOnlySpan<byte>)[0xff, 0xd8, 0xff]) ? ".jpg"
        : bytes.StartsWith((ReadOnlySpan<byte>)[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ? ".png"
        : bytes.StartsWith("GIF87a"u8) || bytes.StartsWith("GIF89a"u8) ? ".gif"
        : bytes.Length >= 12 && bytes.StartsWith("RIFF"u8) && bytes[8..12].SequenceEqual("WEBP"u8) ? ".webp" : null;

    /// <summary>Returns a new address for this photo, or null when the file is not a photo.</summary>
    public static string? NewUrl(byte[] bytes) => Extension(bytes) is { } extension ? $"{Prefix}{Guid.NewGuid()}{extension}" : null;

    public async Task SaveAsync(string url, byte[] bytes)
    {
        Directory.CreateDirectory(folder);
        await using var file = new FileStream(PathOf(url)!, FileMode.CreateNew);
        await file.WriteAsync(bytes);
    }

    /// <summary>Deletes files that no report uses any more. Days are copies that share files, so a photo removed today can still be in yesterday’s report.</summary>
    public async Task DeleteUnusedAsync(IEnumerable<string> urls)
    {
        try
        {
            await using var db = await factory.CreateDbContextAsync();
            foreach (var url in urls.Distinct())
                if (PathOf(url) is { } path && !await db.Media.AnyAsync(m => m.Url == url)) File.Delete(path);
        }
        // The change itself is saved. Only an unused file stays behind.
        catch (Exception error) { logger.LogError(error, "Could not delete unused photo files"); }
    }

    /// <summary>Sends one photo of an activity, a follow-up, a CCTV case or a monthly CSR activity to someone who may see that department.</summary>
    public async Task<IResult> SendAsync(string name, HttpContext context)
    {
        var url = Prefix + name;
        var (admin, code) = (context.User.IsInRole("ADMIN"), context.User.FindFirst("department")!.Value);
        await using var db = await factory.CreateDbContextAsync();
        var departments = db.Departments.Where(d => d.IsActive && (admin || d.Code == code)).Select(d => d.Id);
        var allowed = await db.Media.AnyAsync(m => m.Url == url && (db.Activities.Any(a => a.Id == m.ActivityId && departments.Contains(a.DepartmentId)) || db.Cases.Any(c => c.Id == m.CaseId && departments.Contains(c.DepartmentId))
            || db.CsrEvents.Any(e => e.Id == m.EventId && departments.Contains(e.DepartmentId)) || db.Issues.Any(i => i.Id == m.IssueId && departments.Contains(i.DepartmentId))));
        if (!allowed || PathOf(url) is not { } path || !File.Exists(path)) return Results.NotFound();
        context.Response.Headers.CacheControl = "private, no-store";
        context.Response.Headers.XContentTypeOptions = "nosniff";
        return Results.File(path, Types[Path.GetExtension(path)], enableRangeProcessing: true);
    }

    string? PathOf(string url) => url.StartsWith(Prefix) && StoredName.IsMatch(url[Prefix.Length..]) ? Path.Combine(folder, url[Prefix.Length..]) : null;
}

/// <summary>What photos belong to: an activity or follow-up in one day’s report, or a CCTV case or monthly CSR activity, which have no report day.</summary>
public record PhotoOwner(DateOnly? Date, int? ActivityId = null, string? CaseId = null, int? EventId = null, int? IssueId = null)
{
    public static PhotoOwner Of(Activity activity) => new(activity.ReportDate, ActivityId: activity.Id);
    public static PhotoOwner Of(MeetingCase item) => new(null, CaseId: item.Id);
    public static PhotoOwner Of(CsrEvent item) => new(null, EventId: item.Id);
    public static PhotoOwner Of(Issue item) => new(item.ReportDate, IssueId: item.Id);
}

/// <summary>Marks photos as taken before or after the work, and says why they were taken.</summary>
public record PhotoPhase(string Name, string Reason)
{
    public const string Before = "BEFORE", After = "AFTER";
    public const int MaxReason = 2000;
}

/// <summary>Adds and deletes photos, with the same limits as src/app/api/images/route.ts.</summary>
public class PhotoWriter(IDbContextFactory<DashboardDb> factory, PhotoStore store, ILogger<PhotoWriter> logger) : ReportWriter(factory, logger)
{
    public const int MaxBytes = 5 * 1024 * 1024;
    /// <summary>The Next.js app cannot save a case with more photos than this.</summary>
    const int MaxPerCase = 20;

    public async Task<string?> AddAsync(ClaimsPrincipal user, int departmentId, PhotoOwner owner, byte[] bytes, PhotoPhase? phase = null)
    {
        if (PhotoStore.NewUrl(bytes) is not { } url) return "This is not a JPG, PNG, WebP or GIF photo.";
        var problem = await RunAsync(user, departmentId, owner.Date, async db =>
        {
            if (!await ExistsAsync(db, departmentId, owner)) return Gone;
            if (owner.CaseId is not null && await db.Media.CountAsync(m => m.CaseId == owner.CaseId) >= MaxPerCase) return $"A case can have up to {MaxPerCase} photos.";
            if (phase is not null && await SetReasonAsync(db, owner, phase) is { } refused) return refused;
            await store.SaveAsync(url, bytes);
            db.Media.Add(new() { ActivityId = owner.ActivityId, CaseId = owner.CaseId, EventId = owner.EventId, IssueId = owner.IssueId, Phase = phase?.Name ?? "GENERAL", Url = url });
            await db.SaveChangesAsync();
            return null;
        });
        if (problem is not null) await store.DeleteUnusedAsync([url]);
        return problem;
    }

    /// <summary>Changes only the reason, for photos that are already there.</summary>
    public Task<string?> SaveReasonAsync(ClaimsPrincipal user, int departmentId, PhotoOwner owner, PhotoPhase phase) => RunAsync(user, departmentId, owner.Date, async db =>
        await ExistsAsync(db, departmentId, owner) ? await SetReasonAsync(db, owner, phase) : Gone);

    static async Task<string?> SetReasonAsync(DashboardDb db, PhotoOwner owner, PhotoPhase phase)
    {
        var reason = phase.Reason.Trim();
        if (reason == "") return $"Enter a reason for the {phase.Name.ToLowerInvariant()} photos.";
        if (reason.Length > PhotoPhase.MaxReason) return "The reason can have up to 2,000 characters.";
        var activity = db.Activities.Where(a => a.Id == owner.ActivityId);
        var changed = phase.Name == PhotoPhase.Before
            ? await activity.ExecuteUpdateAsync(a => a.SetProperty(x => x.BeforeEnabled, true).SetProperty(x => x.BeforeReason, reason))
            : await activity.ExecuteUpdateAsync(a => a.SetProperty(x => x.AfterEnabled, true).SetProperty(x => x.AfterReason, reason));
        return changed == 0 ? Gone : null;
    }

    public async Task<string?> DeleteAsync(ClaimsPrincipal user, int departmentId, PhotoOwner owner, int photoId)
    {
        string? url = null;
        var problem = await RunAsync(user, departmentId, owner.Date, async db =>
        {
            var photo = await db.Media.SingleOrDefaultAsync(m => m.Id == photoId && m.ActivityId == owner.ActivityId && m.CaseId == owner.CaseId && m.EventId == owner.EventId && m.IssueId == owner.IssueId);
            if (photo is null || !await ExistsAsync(db, departmentId, owner)) return Gone;
            url = photo.Url;
            db.Media.Remove(photo);
            await db.SaveChangesAsync();
            return null;
        });
        if (problem is null) await store.DeleteUnusedAsync([url!]);
        return problem;
    }

    static async Task<bool> ExistsAsync(DashboardDb db, int departmentId, PhotoOwner owner)
    {
        if (owner.EventId is not null) return await db.CsrEvents.AnyAsync(e => e.Id == owner.EventId && e.DepartmentId == departmentId);
        if (owner.IssueId is not null) return await db.Issues.AnyAsync(i => i.Id == owner.IssueId && i.DepartmentId == departmentId && i.ReportDate == owner.Date);
        if (owner.CaseId is null) return await db.Activities.AnyAsync(a => a.Id == owner.ActivityId && a.DepartmentId == departmentId && a.ReportDate == owner.Date);
        // Locked, so two people adding photos at once cannot pass the limit together.
        return (await db.Cases.FromSql($"SELECT * FROM cctv_meeting_cases WHERE id = {owner.CaseId} AND department_id = {departmentId} FOR UPDATE").AsNoTracking().ToListAsync()).Count > 0;
    }
}
