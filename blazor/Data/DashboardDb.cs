using System.ComponentModel.DataAnnotations.Schema;
using Microsoft.EntityFrameworkCore;
using NpgsqlTypes;

namespace MeetingDashboard.Data;

// Maps to the tables that db/migrations creates. This app never changes the schema.
public class DashboardDb(DbContextOptions<DashboardDb> options) : DbContext(options)
{
    public DbSet<Department> Departments => Set<Department>();
    public DbSet<UserAccount> Users => Set<UserAccount>();
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<ProjectTask> Tasks => Set<ProjectTask>();
    public DbSet<ProjectChange> Changes => Set<ProjectChange>();
    public DbSet<Activity> Activities => Set<Activity>();
    public DbSet<Issue> Issues => Set<Issue>();
    public DbSet<ServiceStatus> Services => Set<ServiceStatus>();
    public DbSet<ReportSettings> Settings => Set<ReportSettings>();
    public DbSet<Announcement> Announcements => Set<Announcement>();
    public DbSet<ReportDay> Days => Set<ReportDay>();
    public DbSet<MediaAttachment> Media => Set<MediaAttachment>();
    public DbSet<MeetingCase> Cases => Set<MeetingCase>();
    public DbSet<CsrMetric> CsrMetrics => Set<CsrMetric>();
    public DbSet<CsrEvent> CsrEvents => Set<CsrEvent>();
    public DbSet<CsrFollowUp> CsrFollowUps => Set<CsrFollowUp>();
    public DbSet<CsrPatrol> CsrPatrols => Set<CsrPatrol>();
    public DbSet<PatrolFinding> PatrolFindings => Set<PatrolFinding>();
    public DbSet<AnimalSighting> AnimalSightings => Set<AnimalSighting>();
    public DbSet<GroundsJob> GroundsJobs => Set<GroundsJob>();
}

public enum ProjectState { [PgName("ON_TRACK")] OnTrack, [PgName("ATTENTION")] Attention, [PgName("DELAY")] Delay, [PgName("FINISH")] Finish }
public enum TaskState { [PgName("TODO")] Todo, [PgName("IN_PROGRESS")] InProgress, [PgName("DONE")] Done }
public enum Section { [PgName("YESTERDAY")] Yesterday, [PgName("TODAY")] Today, [PgName("OTHER")] Other }
public enum WorkArea { [PgName("CSR")] Csr, [PgName("GA")] Ga, [PgName("SUPPORT")] Support, [PgName("GENERAL")] General }
public enum Severity { [PgName("HIGH")] High, [PgName("MEDIUM")] Medium, [PgName("LOW")] Low }
public enum IssueState { [PgName("OPEN")] Open, [PgName("CLOSED")] Closed }

[Table("departments")]
public class Department
{
    /// <summary>The code of CSR and GA, which has its own daily page and a monthly overview.</summary>
    public const string Csr = "CSR-GA";

    [Column("id")] public int Id { get; set; }
    [Column("code")] public string Code { get; set; } = "";
    [Column("name")] public string Name { get; set; } = "";
    [Column("is_active")] public bool IsActive { get; set; }
    [Column("sort_order")] public int SortOrder { get; set; }
}

[Table("dashboard_users")]
public class UserAccount
{
    [Column("id")] public int Id { get; set; }
    [Column("username")] public string Username { get; set; } = "";
    [Column("display_name")] public string DisplayName { get; set; } = "";
    [Column("password_hash")] public string PasswordHash { get; set; } = "";
    [Column("role")] public string Role { get; set; } = "USER";
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("is_active")] public bool IsActive { get; set; }
    public Department Department { get; set; } = null!;
}

[Table("projects")]
public class Project
{
    [Column("id")] public int Id { get; set; }
    [Column("project_series_id")] public Guid SeriesId { get; set; }
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("report_date")] public DateOnly ReportDate { get; set; }
    [Column("name")] public string Name { get; set; } = "";
    [Column("status")] public ProjectState Status { get; set; }
    [Column("yesterday")] public string Yesterday { get; set; } = "";
    [Column("today")] public string Today { get; set; } = "";
    [Column("start_date")] public DateOnly? StartDate { get; set; }
    [Column("end_date")] public DateOnly? EndDate { get; set; }
    [Column("overall_end_date")] public DateOnly? OverallEndDate { get; set; }
    [Column("priority")] public string? Priority { get; set; }
    [Column("progress")] public int Progress { get; set; }
    [Column("sort_order")] public int SortOrder { get; set; }
    [Column("updated_at")] public DateTime UpdatedAt { get; set; }
}

[Table("project_tasks")]
public class ProjectTask
{
    [Column("id")] public int Id { get; set; }
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("report_date")] public DateOnly ReportDate { get; set; }
    [Column("project_id")] public int ProjectId { get; set; }
    [Column("title")] public string Title { get; set; } = "";
    [Column("status")] public TaskState Status { get; set; }
    [Column("start_date")] public DateOnly? StartDate { get; set; }
    [Column("end_date")] public DateOnly? EndDate { get; set; }
    [Column("sort_order")] public int SortOrder { get; set; }
    [Column("updated_at")] public DateTime UpdatedAt { get; set; }
}

[Table("project_change_history")]
public class ProjectChange
{
    [Column("id")] public int Id { get; set; }
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("report_date")] public DateOnly ReportDate { get; set; }
    [Column("project_id")] public int ProjectId { get; set; }
    [Column("field")] public string Field { get; set; } = "";
    [Column("old_value")] public string? OldValue { get; set; }
    [Column("new_value")] public string? NewValue { get; set; }
    [Column("changed_at")] public DateTime ChangedAt { get; set; }
}

[Table("activities")]
public class Activity
{
    [Column("id")] public int Id { get; set; }
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("report_date")] public DateOnly ReportDate { get; set; }
    [Column("section")] public Section Section { get; set; }
    [Column("content")] public string Content { get; set; } = "";
    [Column("completed")] public bool Completed { get; set; }
    [Column("progress")] public int Progress { get; set; }
    [Column("activity_date")] public DateOnly ActivityDate { get; set; }
    /// <summary>Only CSR and GA sorts its work into areas.</summary>
    [Column("category")] public WorkArea Area { get; set; } = WorkArea.General;
    [Column("description")] public string Description { get; set; } = "";
    [Column("start_date")] public DateOnly? StartDate { get; set; }
    [Column("finish_date")] public DateOnly? FinishDate { get; set; }
    [Column("supplier_required")] public bool SupplierRequired { get; set; }
    [Column("supplier_name")] public string? SupplierName { get; set; }
    [Column("supplier_phone")] public string? SupplierPhone { get; set; }
    /// <summary>The Next.js app shows before and after photos only when these are on, and then needs a reason.</summary>
    [Column("before_enabled")] public bool BeforeEnabled { get; set; }
    [Column("before_reason")] public string BeforeReason { get; set; } = "";
    [Column("after_enabled")] public bool AfterEnabled { get; set; }
    [Column("after_reason")] public string AfterReason { get; set; } = "";
    [Column("sort_order")] public int SortOrder { get; set; }
}

[Table("issues")]
public class Issue
{
    [Column("id")] public int Id { get; set; }
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("report_date")] public DateOnly ReportDate { get; set; }
    [Column("project_id")] public int? ProjectId { get; set; }
    [Column("related_section")] public Section? RelatedSection { get; set; }
    [Column("related_activity_id")] public int? RelatedActivityId { get; set; }
    [Column("title")] public string Title { get; set; } = "";
    [Column("detail")] public string Detail { get; set; } = "";
    [Column("next_step")] public string NextStep { get; set; } = "";
    [Column("prevention")] public string Prevention { get; set; } = "";
    [Column("updated_at")] public DateTime UpdatedAt { get; set; }
    [Column("severity")] public Severity Severity { get; set; }
    [Column("state")] public IssueState State { get; set; }
    [Column("sort_order")] public int SortOrder { get; set; }
}

[Table("network_service_statuses")]
public class ServiceStatus
{
    [Column("id")] public int Id { get; set; }
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("report_date")] public DateOnly ReportDate { get; set; }
    [Column("service_key")] public string Key { get; set; } = "";
    [Column("label")] public string Label { get; set; } = "";
    [Column("status")] public string Status { get; set; } = "";
    [Column("reason")] public string Reason { get; set; } = "";
    [Column("detail")] public string Detail { get; set; } = "";
    [Column("updated_at")] public DateTime UpdatedAt { get; set; }
}

[Table("dashboard_settings")]
public class ReportSettings
{
    [Column("id")] public string Id { get; set; } = "";
    [Column("focus_project_ids", TypeName = "jsonb")] public string FocusProjectIds { get; set; } = "[]";
    [Column("focus_task_ids", TypeName = "jsonb")] public string FocusTaskIds { get; set; } = "[]";
    [Column("focus_notes")] public string FocusNotes { get; set; } = "";
    [Column("camera_count")] public int CameraCount { get; set; }
    [Column("camera_faulty_count")] public int CamerasFaulty { get; set; }
    [Column("camera_fault_reason")] public string CameraFaultReason { get; set; } = "";
    [Column("camera_waiting_repair_count")] public int CamerasWaiting { get; set; }
    [Column("camera_repairing_count")] public int CamerasRepairing { get; set; }
    [Column("camera_installing_count")] public int CamerasInstalling { get; set; }
    [Column("cctv_meetings", TypeName = "jsonb")] public string Meetings { get; set; } = "[]";
    [Column("cctv_meeting_visible")] public bool MeetingsVisible { get; set; }
    [Column("cctv_meeting_cases_visible")] public bool CasesVisible { get; set; }
}

[Table("dashboard_report_days"), PrimaryKey(nameof(DepartmentId), nameof(ReportDate))]
public class ReportDay
{
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("report_date")] public DateOnly ReportDate { get; set; }
}

[Table("cctv_meeting_cases")]
public class MeetingCase
{
    [Column("id")] public string Id { get; set; } = "";
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("title")] public string Title { get; set; } = "";
    [Column("detail")] public string Detail { get; set; } = "";
    [Column("meeting_date")] public DateOnly? MeetingDate { get; set; }
    /// <summary>READY, IN_PROGRESS or FOLLOW_UP.</summary>
    [Column("status")] public string Status { get; set; } = "IN_PROGRESS";
    [Column("sort_order")] public int SortOrder { get; set; }
    [Column("updated_at")] public DateTime UpdatedAt { get; set; }
}

[Table("dashboard_announcements")]
public class Announcement
{
    [Column("id")] public int Id { get; set; }
    [Column("department_id")] public int DepartmentId { get; set; }
    [Column("topic")] public string Topic { get; set; } = "";
    [Column("detail")] public string Detail { get; set; } = "";
    [Column("responsible")] public string Responsible { get; set; } = "";
    [Column("updated_at")] public DateTime UpdatedAt { get; set; }
}

[Table("media_attachments")]
public class MediaAttachment
{
    [Column("id")] public int Id { get; set; }
    [Column("activity_id")] public int? ActivityId { get; set; }
    [Column("issue_id")] public int? IssueId { get; set; }
    [Column("cctv_meeting_case_id")] public string? CaseId { get; set; }
    [Column("csr_event_id")] public int? EventId { get; set; }
    /// <summary>GENERAL, BEFORE or AFTER.</summary>
    [Column("activity_phase")] public string Phase { get; set; } = "GENERAL";
    [Column("url")] public string Url { get; set; } = "";
}
