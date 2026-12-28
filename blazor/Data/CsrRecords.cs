using System.ComponentModel.DataAnnotations.Schema;

namespace MeetingDashboard.Data;

/// <summary>One record on the monthly overview. The forms edit a copy, so these classes also hold the limits of src/app/csr-monthly-actions.ts.</summary>
public abstract class CsrRecord
{
    protected const int MaxNumber = 10_000_000;

    /// <summary>0 for a new record.</summary>
    [Column("id")] public int Id { get; set; }
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("updated_at")] public DateTime UpdatedAt { get; set; }

    /// <summary>What people call it, such as “follow-up”.</summary>
    [NotMapped] public abstract string Kind { get; }

    /// <summary>Trims the text and returns what is wrong, or null.</summary>
    public abstract string? Check();

    public virtual CsrRecord Copy() => (CsrRecord)MemberwiseClone();
}

[Table("csr_monthly_metrics")]
public class CsrMetric : CsrRecord
{
    /// <summary>The first day of the month.</summary>
    [Column("month")] public DateOnly Month { get; set; }
    [Column("label")] public string Label { get; set; } = "";
    [Column("value")] public int Value { get; set; }
    [Column("target")] public int? Target { get; set; }
    [Column("unit")] public string Unit { get; set; } = "";
    [Column("note")] public string Note { get; set; } = "";
    [Column("sort_order")] public int SortOrder { get; set; }

    public override string Kind => "result";

    public override string? Check()
    {
        (Label, Unit, Note) = (Label.Trim(), Unit.Trim(), Note.Trim());
        if (Label.Length is < 1 or > 80) return "Enter a name of up to 80 characters.";
        if (Value is < 0 or > MaxNumber || SortOrder is < 0 or > MaxNumber) return "Number and Position must be between 0 and 10,000,000.";
        if (Target is < 1 or > MaxNumber) return "Out of must be between 1 and 10,000,000, or empty.";
        return Unit.Length > 20 || Note.Length > 160 ? "Unit or Note has too much text." : null;
    }
}

[Table("csr_events")]
public class CsrEvent : CsrRecord
{
    [Column("start_date")] public DateOnly StartDate { get; set; }
    [Column("end_date")] public DateOnly? EndDate { get; set; }
    [Column("title")] public string Title { get; set; } = "";
    [Column("detail")] public string Detail { get; set; } = "";

    public override string Kind => "activity";

    public override string? Check()
    {
        (Title, Detail) = (Title.Trim(), Detail.Trim());
        if (Title.Length is < 1 or > 180) return "Enter a title of up to 180 characters.";
        if (Detail.Length > 4000) return "Result or detail can have up to 4,000 characters.";
        return EndDate < StartDate ? "The end date must not be before the start date." : null;
    }
}

[Table("csr_follow_ups")]
public class CsrFollowUp : CsrRecord
{
    [Column("title")] public string Title { get; set; } = "";
    [Column("detail")] public string Detail { get; set; } = "";
    [Column("responsible")] public string Responsible { get; set; } = "";
    [Column("is_safety")] public bool IsSafety { get; set; }
    [Column("raised_date")] public DateOnly RaisedDate { get; set; }
    [Column("due_date")] public DateOnly? DueDate { get; set; }
    [Column("closed_date")] public DateOnly? ClosedDate { get; set; }

    public override string Kind => "follow-up";

    public override string? Check()
    {
        (Title, Detail, Responsible) = (Title.Trim(), Detail.Trim(), Responsible.Trim());
        if (Title.Length is < 1 or > 180) return "Enter a title of up to 180 characters.";
        if (Detail.Length > 4000 || Responsible.Length > 120) return "Detail or Responsible has too much text.";
        return ClosedDate < RaisedDate ? "The closed date must not be before the raised date." : null;
    }
}

[Table("csr_patrols")]
public class CsrPatrol : CsrRecord
{
    [Column("patrol_date")] public DateOnly PatrolDate { get; set; }
    [Column("note")] public string Note { get; set; } = "";
    /// <summary>Areas without a finding were normal.</summary>
    [NotMapped] public List<PatrolFinding> Findings { get; set; } = [];

    public override string Kind => "patrol";

    public override string? Check()
    {
        Note = Note.Trim();
        if (Note.Length > 240) return "The note can have up to 240 characters.";
        if (Findings.Count > 100) return "A patrol can have up to 100 findings.";
        foreach (var finding in Findings) (finding.Detail, finding.Action) = (finding.Detail.Trim(), finding.Action.Trim());
        if (Findings.Any(f => f.Detail == "")) return "Describe each finding.";
        if (Findings.Any(f => f.Detail.Length > 500 || f.Action.Length > 500)) return "A finding or its action has too much text.";
        return Findings.All(f => CsrNames.Areas.ContainsKey(f.Area) && CsrNames.Findings.ContainsKey(f.Category)) ? null : "Choose an area and type from the list.";
    }

    public override CsrRecord Copy()
    {
        var copy = (CsrPatrol)base.Copy();
        copy.Findings = Findings.Select(f => new PatrolFinding { Area = f.Area, Category = f.Category, Detail = f.Detail, Action = f.Action }).ToList();
        return copy;
    }
}

[Table("csr_patrol_findings")]
public class PatrolFinding
{
    [Column("id")] public int Id { get; set; }
    [Column("patrol_id")] public int PatrolId { get; set; }
    [Column("area")] public string Area { get; set; } = "ZONE_1";
    [Column("category")] public string Category { get; set; } = "WASTE";
    [Column("detail")] public string Detail { get; set; } = "";
    [Column("action")] public string Action { get; set; } = "";
}

[Table("csr_animal_sightings")]
public class AnimalSighting : CsrRecord
{
    [Column("sighting_date")] public DateOnly Date { get; set; }
    [Column("animal")] public string Animal { get; set; } = "DOG";
    [Column("count")] public int Count { get; set; } = 1;
    [Column("location")] public string Location { get; set; } = "";
    [Column("note")] public string Note { get; set; } = "";

    public override string Kind => "sighting";

    public override string? Check()
    {
        (Location, Note) = (Location.Trim(), Note.Trim());
        if (!CsrNames.Animals.ContainsKey(Animal)) return "Choose an animal from the list.";
        if (Count is < 1 or > MaxNumber) return "Enter how many animals, 1 or more.";
        return Location.Length > 120 || Note.Length > 500 ? "Location or What was done has too much text." : null;
    }
}

[Table("csr_grounds_jobs")]
public class GroundsJob : CsrRecord
{
    [Column("job_date")] public DateOnly Date { get; set; }
    [Column("job")] public string Job { get; set; } = "POND_WATER";
    [Column("note")] public string Note { get; set; } = "";

    public override string Kind => "job";

    public override string? Check()
    {
        Note = Note.Trim();
        if (!CsrNames.Jobs.ContainsKey(Job)) return "Choose a job from the list.";
        return Note.Length > 500 ? "The note can have up to 500 characters." : null;
    }
}

/// <summary>The fixed choices, in the order they are shown. The database checks the same keys.</summary>
public static class CsrNames
{
    public static readonly OrderedDictionary<string, string> Areas = new()
    {
        ["ZONE_1"] = "Zone 1", ["ZONE_2"] = "Zone 2", ["ZONE_3"] = "Zone 3", ["ZONE_4"] = "Zone 4", ["RECYCLING"] = "Recycling", ["SLUDGE"] = "Sludge", ["STAFF"] = "Staff residence",
    };
    public static readonly OrderedDictionary<string, string> Findings = new()
    {
        ["WASTE"] = "Waste and food scraps", ["SHARPS"] = "Knives, tools, nails", ["ELECTRICAL"] = "Electrical", ["STRUCTURE"] = "Structure and covers", ["TAPS"] = "Taps", ["CHEMICALS"] = "Chemicals", ["OTHER"] = "Other",
    };
    public static readonly OrderedDictionary<string, string> Animals = new() { ["DOG"] = "Dog", ["CAT"] = "Cat" };
    public static readonly OrderedDictionary<string, string> Jobs = new()
    {
        ["POND_WATER"] = "Adjust pond water (KEEN)", ["POND_GRASS"] = "Cut grass at pond edge", ["SEDIMENT"] = "Remove floating sediment", ["DEAD_FISH"] = "Remove dead fish",
        ["WEED_KILLER"] = "Spray weed killer", ["WASTE"] = "Collect waste", ["OTHER"] = "Other",
    };

    public static string Plural(int count, string word) => $"{count} {word}{(count == 1 ? "" : "s")}";
}
