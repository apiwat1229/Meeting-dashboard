namespace MeetingDashboard.Data;

/// <summary>How dates read on a report. The report’s own day decides what is left and which years to name.</summary>
public static class DateText
{
    public static string Range(DateOnly report, DateOnly? start, DateOnly? end) => (start, end) switch
    {
        ({ } from, { } to) => $"{Day(report, from)} to {Day(report, to)}", ({ } from, null) => $"From {Day(report, from)}", (null, { } to) => $"Due {Day(report, to)}", _ => "No dates",
    };

    public static string Day(DateOnly report, DateOnly day) => day.ToString(day.Year == report.Year ? "d MMM" : "d MMM yyyy");

    public static string Left(DateOnly report, DateOnly due) => (due.DayNumber - report.DayNumber) switch
    {
        0 => "Due today", 1 => "1 day left", -1 => "1 day overdue", > 0 and var days => $"{days} days left", var days => $"{-days} days overdue",
    };

    /// <summary>The colour class for the days left.</summary>
    public static string Tone(DateOnly report, DateOnly due) => (due.DayNumber - report.DayNumber) switch { < 0 => "is-late", <= 7 => "is-soon", _ => "" };
}
