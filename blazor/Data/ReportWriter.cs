using System.Globalization;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace MeetingDashboard.Data;

/// <summary>Runs one change in a transaction after checking that this person may still make it.</summary>
public abstract class ReportWriter(IDbContextFactory<DashboardDb> factory, ILogger logger)
{
    protected const string Gone = "Someone else changed or deleted part of this. Close this form and open it again.";

    /// <summary>Returns an error to show, or null. Without a date, the change does not belong to one day’s report.</summary>
    protected async Task<string?> RunAsync(ClaimsPrincipal user, int departmentId, DateOnly? date, Func<DashboardDb, Task<string?>> change)
    {
        try
        {
            await using var db = await factory.CreateDbContextAsync();
            // The page can stay open for hours, so the account is checked again for every change.
            var userId = int.Parse(user.FindFirstValue("id")!, CultureInfo.InvariantCulture);
            var expires = long.Parse(user.FindFirstValue("expires")!, CultureInfo.InvariantCulture);
            var allowed = expires > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                && await db.Users.AnyAsync(u => u.Id == userId && u.IsActive && u.Department.IsActive && (u.Role == "ADMIN" || u.DepartmentId == departmentId));
            if (!allowed) return "Your sign-in has ended. Reload the page and sign in again.";
            if (date is not null && !await db.Days.AnyAsync(d => d.DepartmentId == departmentId && d.ReportDate == date)) return "This day’s report has not been created yet, so nothing can be saved in it.";

            await using var transaction = await db.Database.BeginTransactionAsync();
            var problem = await change(db);
            if (problem is null) await transaction.CommitAsync();
            return problem;
        }
        catch (Exception error)
        {
            logger.LogError(error, "Could not save a change");
            return "Could not save. Your changes are still here, so try again.";
        }
    }
}
