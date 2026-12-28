using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace MeetingDashboard.Data;

public record MonthlyReport(
    List<CsrMetric> Metrics, List<CsrEvent> Events, ILookup<int, Photo> Photos, List<CsrFollowUp> FollowUps,
    List<CsrPatrol> Patrols, List<AnimalSighting> Sightings, List<GroundsJob> Jobs);

/// <summary>Reads the CSR and GA monthly overview, with the same rules as src/lib/csr-monthly.ts.</summary>
public class MonthlyReportReader(IDbContextFactory<DashboardDb> factory)
{
    /// <summary>How many months the patrol and grounds tables show, and the sightings chart.</summary>
    public const int TableMonths = 6, ChartMonths = 10;

    /// <param name="month">The first day of the month.</param>
    public async Task<MonthlyReport> ReadAsync(int departmentId, DateOnly month)
    {
        var (end, tables, chart) = (month.AddMonths(1).AddDays(-1), month.AddMonths(1 - TableMonths), month.AddMonths(1 - ChartMonths));
        await using var db = await factory.CreateDbContextAsync();
        db.ChangeTracker.QueryTrackingBehavior = QueryTrackingBehavior.NoTracking;

        var metrics = await db.CsrMetrics.Where(m => m.DepartmentId == departmentId && m.Month == month).OrderBy(m => m.SortOrder).ThenBy(m => m.Id).ToListAsync();
        // An activity shows in every month that its dates touch.
        var events = await db.CsrEvents.Where(e => e.DepartmentId == departmentId && e.StartDate <= end && (e.EndDate ?? e.StartDate) >= month).OrderByDescending(e => e.StartDate).ThenByDescending(e => e.Id).ToListAsync();
        var eventIds = events.Select(e => e.Id).ToList();
        var photos = await db.Media.Where(m => eventIds.Contains(m.EventId!.Value)).OrderBy(m => m.Id).ToListAsync();
        // A follow-up shows from the month it was raised until the month it is closed.
        var followUps = await db.CsrFollowUps.Where(f => f.DepartmentId == departmentId && f.RaisedDate <= end && (f.ClosedDate == null || f.ClosedDate >= month))
            .OrderByDescending(f => f.IsSafety).ThenBy(f => f.RaisedDate).ThenBy(f => f.Id).ToListAsync();
        var patrols = await db.CsrPatrols.Where(p => p.DepartmentId == departmentId && p.PatrolDate >= tables && p.PatrolDate <= end).OrderBy(p => p.PatrolDate).ThenBy(p => p.Id).ToListAsync();
        var patrolIds = patrols.Select(p => p.Id).ToList();
        var findings = (await db.PatrolFindings.Where(f => patrolIds.Contains(f.PatrolId)).OrderBy(f => f.Id).ToListAsync()).ToLookup(f => f.PatrolId);
        foreach (var patrol in patrols) patrol.Findings = findings[patrol.Id].ToList();
        var sightings = await db.AnimalSightings.Where(s => s.DepartmentId == departmentId && s.Date >= chart && s.Date <= end).OrderByDescending(s => s.Date).ThenByDescending(s => s.Id).ToListAsync();
        var jobs = await db.GroundsJobs.Where(j => j.DepartmentId == departmentId && j.Date >= tables && j.Date <= end).OrderByDescending(j => j.Date).ThenByDescending(j => j.Id).ToListAsync();

        return new(metrics, events, photos.ToLookup(m => m.EventId!.Value, m => new Photo(m.Id, m.Url, null)), followUps, patrols, sightings, jobs);
    }
}

/// <summary>Saves and deletes one record of the monthly overview.</summary>
public class MonthlyReportWriter(IDbContextFactory<DashboardDb> factory, PhotoStore photos, ILogger<MonthlyReportWriter> logger) : ReportWriter(factory, logger)
{
    public Task<string?> SaveAsync(ClaimsPrincipal user, int departmentId, CsrRecord draft) => RunAsync(user, departmentId, null, async db =>
    {
        // Saved from a copy, so the form stays as it is when saving fails.
        var record = draft.Copy();
        if (record.Check() is { } problem) return problem;
        (record.DepartmentId, record.UpdatedAt) = (departmentId, DateTime.UtcNow);
        if (record.Id == 0) db.Add(record);
        else if (await FindAsync(db, departmentId, record) is { } saved) db.Entry(saved).CurrentValues.SetValues(record);
        else return Gone;
        await db.SaveChangesAsync();

        if (record is CsrPatrol patrol)
        {
            await db.PatrolFindings.Where(f => f.PatrolId == patrol.Id).ExecuteDeleteAsync();
            foreach (var finding in patrol.Findings) finding.PatrolId = patrol.Id;
            db.PatrolFindings.AddRange(patrol.Findings);
            await db.SaveChangesAsync();
        }
        return null;
    });

    public async Task<string?> DeleteAsync(ClaimsPrincipal user, int departmentId, CsrRecord record)
    {
        List<string> files = [];
        var problem = await RunAsync(user, departmentId, null, async db =>
        {
            if (await FindAsync(db, departmentId, record) is not { } saved) return Gone;
            if (record is CsrEvent) files = await db.Media.Where(m => m.EventId == record.Id).Select(m => m.Url).ToListAsync();
            // The database removes the findings and photo records too.
            db.Remove(saved);
            await db.SaveChangesAsync();
            return null;
        });
        if (problem is null) await photos.DeleteUnusedAsync(files);
        return problem;
    }

    static async Task<CsrRecord?> FindAsync(DashboardDb db, int departmentId, CsrRecord record) =>
        await db.FindAsync(record.GetType(), record.Id) is CsrRecord saved && saved.DepartmentId == departmentId ? saved : null;
}
