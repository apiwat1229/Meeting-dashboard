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

    /// <summary>Sends one activity photo to someone who may see that department.</summary>
    public async Task<IResult> SendAsync(string name, HttpContext context)
    {
        var url = Prefix + name;
        var (admin, code) = (context.User.IsInRole("ADMIN"), context.User.FindFirst("department")!.Value);
        await using var db = await factory.CreateDbContextAsync();
        var allowed = await db.Media.AnyAsync(m => m.Url == url && db.Activities.Any(a => a.Id == m.ActivityId && db.Departments.Any(d => d.Id == a.DepartmentId && d.IsActive && (admin || d.Code == code))));
        if (!allowed || PathOf(url) is not { } path || !File.Exists(path)) return Results.NotFound();
        context.Response.Headers.CacheControl = "private, no-store";
        context.Response.Headers.XContentTypeOptions = "nosniff";
        return Results.File(path, Types[Path.GetExtension(path)], enableRangeProcessing: true);
    }

    string? PathOf(string url) => url.StartsWith(Prefix) && StoredName.IsMatch(url[Prefix.Length..]) ? Path.Combine(folder, url[Prefix.Length..]) : null;
}

/// <summary>Adds and deletes photos of activities, with the same limits as src/app/api/images/route.ts.</summary>
public class PhotoWriter(IDbContextFactory<DashboardDb> factory, PhotoStore store, ILogger<PhotoWriter> logger) : ReportWriter(factory, logger)
{
    public const int MaxBytes = 5 * 1024 * 1024;

    public async Task<string?> AddAsync(ClaimsPrincipal user, int departmentId, DateOnly date, int activityId, byte[] bytes)
    {
        if (PhotoStore.NewUrl(bytes) is not { } url) return "This is not a JPG, PNG, WebP or GIF photo.";
        var problem = await RunAsync(user, departmentId, date, async db =>
        {
            if (!await db.Activities.AnyAsync(a => a.Id == activityId && a.DepartmentId == departmentId && a.ReportDate == date)) return Gone;
            await store.SaveAsync(url, bytes);
            db.Media.Add(new() { ActivityId = activityId, Url = url });
            await db.SaveChangesAsync();
            return null;
        });
        if (problem is not null) await store.DeleteUnusedAsync([url]);
        return problem;
    }

    public async Task<string?> DeleteAsync(ClaimsPrincipal user, int departmentId, DateOnly date, int photoId)
    {
        string? url = null;
        var problem = await RunAsync(user, departmentId, date, async db =>
        {
            var photo = await db.Media.SingleOrDefaultAsync(m => m.Id == photoId && db.Activities.Any(a => a.Id == m.ActivityId && a.DepartmentId == departmentId && a.ReportDate == date));
            if (photo is null) return Gone;
            url = photo.Url;
            db.Media.Remove(photo);
            await db.SaveChangesAsync();
            return null;
        });
        if (problem is null) await store.DeleteUnusedAsync([url!]);
        return problem;
    }
}
