import {
  Building2,
  CircleAlert,
  FolderKanban,
  ListTodo,
  LogOut,
  Users,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { logoutAction } from "@/app/auth-actions";
import type { getDashboardData } from "@/lib/data";
import { Card } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ReportDatePicker } from "@/components/dashboard/report-date-picker";
import { ActivityCreateProvider, ActivityEditor, AddActivityButton, AddActivityMenu } from "@/components/dashboard/activity-crud";
import { AddProjectMenu, ProjectCreateProvider, ProjectEditor } from "@/components/dashboard/project-crud";
import { ColumnResizeHandle } from "@/components/dashboard/column-resize-handle";
import { DailyRefresh } from "@/components/dashboard/daily-refresh";
import { FullScreenToggle } from "@/components/dashboard/full-screen-toggle";
import { TodayFocus } from "@/components/dashboard/today-focus";
import { SystemStatusPanel } from "@/components/dashboard/system-status";
import { OtherAnnouncements } from "@/components/dashboard/other-announcements";
import { ProjectDailyUpdateDisplay } from "@/components/dashboard/project-subtasks";
import { ProjectTaskSchedule } from "@/components/dashboard/project-task-schedule";
import { dashboardSectionNumbers } from "@/lib/dashboard-section-numbers";
import type { DepartmentSummary } from "@/lib/dashboard-scope";
import { getBangkokDateKey } from "@/lib/date-key";
import { formatProjectDate } from "@/lib/project-dates";

type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;
type ProjectStatus = DashboardData["projects"][number]["status"];
type IssueRow = DashboardData["issues"][number];
type ProjectDateChange = DashboardData["projectDateChanges"][number];

function projectProgressTone(status: ProjectStatus): "success" | "warning" | "danger" | "info" {
  if (status === "DELAY") return "danger";
  if (status === "ATTENTION") return "warning";
  if (status === "FINISH") return "info";
  return "success";
}

function issueTone(issue: IssueRow) {
  if (issue.state === "CLOSED") return "success" as const;
  return issue.severity === "HIGH" ? "danger" as const : "warning" as const;
}

function SummaryBreakdown({
  items,
  label,
  columns = 3,
}: {
  items: Array<{ value: string | number; label: string; tone: "neutral" | "success" | "warning" | "danger" | "rescheduled"; title?: string; detail?: string }>;
  label: string;
  columns?: 2 | 3 | 4;
}) {
  return (
    <div className={`summary-breakdown summary-breakdown-${columns}`} role="group" aria-label={label}>
      {items.map((item) => (
        <div className={`summary-breakdown-item summary-${item.tone}`} key={item.label}>
          {item.title && <strong className="summary-breakdown-title">{item.title}</strong>}
          <strong>{item.value}</strong>
          <span>{item.label}</span>
          {item.detail && <small>{item.detail}</small>}
        </div>
      ))}
    </div>
  );
}

function ProjectRow({ project, tasks, index, dateChanges, reportDateKey }: { project: DashboardData["projects"][number]; tasks: DashboardData["projectTasks"]; index: number; dateChanges: ProjectDateChange[]; reportDateKey: string }) {
  const isRescheduled = project.isRescheduled;
  const scheduleLabel = project.status === "DELAY"
      ? "Delayed"
      : project.status === "ATTENTION"
        ? "Needs attention"
        : project.status === "FINISH"
          ? "Complete"
          : isRescheduled
            ? "Rescheduled"
            : "On Schedule";
  const scheduleTone = isRescheduled && project.status !== "DELAY" && project.status !== "FINISH" ? "rescheduled" : projectProgressTone(project.status);
  const priorityLabel = project.priority === "HIGH" ? "High Priority" : project.priority === "MEDIUM" ? "Medium Priority" : project.priority === "LOW" ? "Low Priority" : null;

  return (
    <ProjectEditor project={project} tasks={tasks}>
      <td>
        <div className="project-name type-body">
          <span className="project-index">{dashboardSectionNumbers.activeProjects}.{index + 1}</span>
          <span className="project-name-label">{project.name}</span>
        </div>
        {priorityLabel && <span className={`project-priority-badge project-priority-${project.priority?.toLowerCase()}`}>{priorityLabel}</span>}
      </td>
      <td><ProjectDailyUpdateDisplay projectName={project.name} title="Yesterday" value={project.yesterday} tasks={tasks} /></td>
      <td><ProjectDailyUpdateDisplay projectName={project.name} title="Today" value={project.today} tasks={tasks} /></td>
      <td>
        <ProjectTaskSchedule
          startDate={project.startDate}
          endDate={project.endDate}
          endChanges={dateChanges.filter((change) => change.field === "endDate")}
          reportDateKey={reportDateKey}
          finished={project.status === "FINISH"}
        />
      </td>
      <td>
        <div className="project-overall">
          <span className="project-overall-main">
            <strong className={`project-overall-percent status-${projectProgressTone(project.status)}`} aria-label={`Progress ${project.progress}%`}>{project.progress}%</strong>
            <span className={`project-overall-pill project-overall-${scheduleTone}`}>{scheduleLabel}</span>
          </span>
          {project.overallEndDate && <span className="project-overall-finish">Finish: {formatProjectDate(project.overallEndDate)}</span>}
        </div>
      </td>
    </ProjectEditor>
  );
}

function ProjectSection({ data }: { data: DashboardData }) {
  const completedCount = data.projects.filter((project) => project.status === "FINISH" || project.progress >= 100).length;
  const activeProjectCount = data.projects.length - completedCount;
  const delayCount = data.projects.filter((project) => project.status === "DELAY").length;
  const inProgressCount = activeProjectCount - delayCount;

  return (
    <ProjectCreateProvider>
      <Card className="content-card project-card main-overview-projects" aria-labelledby="active-projects-title">
        <div className="section-heading project-heading">
          <div className="project-heading-copy">
            <AddProjectMenu>
              <h2 className="type-h2" id="active-projects-title">{dashboardSectionNumbers.activeProjects}. Active Projects</h2>
            </AddProjectMenu>
          </div>
          <div className="project-status-summary">
            <SummaryBreakdown
              label={`${activeProjectCount} Projects, ${delayCount} Delayed, ${inProgressCount} Ongoing`}
              columns={3}
              items={[
                { value: activeProjectCount, label: "Projects", tone: "neutral" },
                { value: delayCount, label: "Delayed", tone: "danger" },
                { value: inProgressCount, label: "Ongoing", tone: "success" },
              ]}
            />
          </div>
          <div className="project-legend" role="group" aria-label="Project status legend">
            <span className="project-legend-item"><span className="project-legend-swatch legend-in-progress" aria-hidden="true" />On schedule</span>
            <span className="project-legend-item"><span className="project-legend-swatch legend-rescheduled" aria-hidden="true" />Rescheduled</span>
            <span className="project-legend-item"><span className="project-legend-swatch legend-delay" aria-hidden="true" />Delayed</span>
            <span className="project-legend-item"><span className="project-legend-swatch legend-finish" aria-hidden="true" />Complete</span>
          </div>
        </div>
        <div className="project-table-scroll">
          <table className="project-table" aria-label="Project progress">
            <thead>
              <tr className="project-header type-caption">
                <th scope="col">Project Name<ColumnResizeHandle index={0} label="Project Name" /></th>
                <th scope="col">Yesterday Task<ColumnResizeHandle index={1} label="Yesterday Task" /></th>
                <th scope="col">Today Task<ColumnResizeHandle index={2} label="Today Task" /></th>
                <th scope="col">
                  Task Schedule
                  <ColumnResizeHandle index={3} label="Task Schedule" />
                </th>
                <th scope="col">Overall Project</th>
              </tr>
            </thead>
            <tbody className="project-body">
              {data.projects.map((project, index) => (
                <ProjectRow
                  key={project.id}
                  project={project}
                  tasks={data.projectTasks.filter((task) => task.projectId === project.id)}
                  index={index}
                  dateChanges={data.projectDateChanges.filter((change) => change.projectSeriesId === project.projectSeriesId)}
                  reportDateKey={data.reportDateKey}
                />
              ))}
              {data.projects.length === 0 && (
                <tr className="project-empty-row">
                  <td colSpan={5}>
                    <Empty className="dashboard-empty">
                      <EmptyMedia variant="icon"><FolderKanban size={16} /></EmptyMedia>
                      <EmptyHeader>
                        <EmptyTitle>No active projects</EmptyTitle>
                        <EmptyDescription>Add a project to start tracking progress.</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </ProjectCreateProvider>
  );
}

function ActivitySection({
  section,
  title,
  data,
}: {
  section: "YESTERDAY" | "TODAY";
  title: string;
  data: DashboardData;
}) {
  const entries = data.activities.filter(
    (item): item is (typeof data.activities)[number] & { section: "YESTERDAY" | "TODAY" } => item.section === section,
  );
  const relatedIssues = data.issues.filter((issue) => issue.relatedSection === section);
  const sectionNumber = section === "TODAY"
    ? dashboardSectionNumbers.todayActivities
    : dashboardSectionNumbers.yesterdayActivities;

  return (
    <ActivityCreateProvider section={section} supplierNames={data.supplierNames}>
      <Card className="activity-card" aria-label={`${sectionNumber}. ${title}`}>
        <div className="section-heading activity-heading">
          <AddActivityMenu>
            <h2 className="type-h2">{sectionNumber}. {title}</h2>
          </AddActivityMenu>
          <AddActivityButton label={`Add to ${title}`} />
        </div>
        <ul className="activity-list">
          {entries.map((activity, index) => (
            <ActivityEditor
              key={activity.id}
              activity={activity}
              supplierNames={data.supplierNames}
              relatedIssues={data.issues.filter((issue) => issue.relatedActivityId === activity.id).map((issue) => ({
                id: issue.id,
                title: issue.title,
                severity: issue.severity,
                state: issue.state,
              }))}
            >
              <span className="activity-number" aria-hidden="true">{sectionNumber}.{index + 1}</span>
              <span className="activity-content type-body">{activity.content}</span>
            </ActivityEditor>
          ))}
          {entries.length === 0 && relatedIssues.length === 0 && (
            <li className="activity-empty-item">
              <Empty className="dashboard-empty">
                <EmptyMedia variant="icon"><ListTodo size={16} /></EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>No items yet</EmptyTitle>
                  <EmptyDescription>Add an item to this section.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            </li>
          )}
        </ul>
        {relatedIssues.length > 0 && (
          <section className="section-linked-issues" aria-label={`Issues related to ${title}`}>
            <h3><CircleAlert size={14} aria-hidden="true" /> Related issues</h3>
            <ul className="section-linked-issue-list">
              {relatedIssues.map((issue, index) => (
                <li key={issue.id} className={`section-linked-issue section-linked-${issueTone(issue)}`}>
                  <span className="section-linked-issue-dot" aria-hidden="true" />
                  <div>
                    <strong>{sectionNumber}.{entries.length + index + 1} {issue.title}</strong>
                    {issue.relatedActivityTitle && <span>{issue.relatedActivityTitle}</span>}
                  </div>
                  <span className="section-linked-issue-status">
                    {issue.state === "CLOSED" ? "Done" : issue.severity === "HIGH" ? "High" : "Medium"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Card>
    </ActivityCreateProvider>
  );
}

export function Dashboard({
  data,
  isAdministrator,
  currentDepartmentCode,
  currentDepartmentName,
  availableDepartments,
}: {
  data: DashboardData;
  isAdministrator: boolean;
  currentDepartmentCode: string;
  currentDepartmentName: string;
  availableDepartments: DepartmentSummary[];
}) {
  const reportDateKey = data.reportDateKey;
  const focusProjectOptions = data.projects.map((project) => ({
    id: project.id,
    name: project.name,
    progress: project.progress,
    tasks: data.projectTasks
      .filter((task) => task.projectId === project.id)
      .map(({ id, title, status }) => ({ id, title, status })),
  }));
  const selectedFocusProjectIds = data.settings.focusProjectIds ?? [];
  const selectedFocusTaskIds = data.settings.focusTaskIds ?? [];

  return (
    <main className="page-shell">
      <DailyRefresh initialDateKey={reportDateKey} />
      <section className="dashboard-frame" aria-label={`${currentDepartmentName} daily operations dashboard`}>
        <header className="dashboard-topbar">
          <div className="dashboard-name">
            <h2 className="type-h2">{currentDepartmentName} Daily Status &amp; Operations Summary</h2>
          </div>
          <div className="report-meta type-caption">
            {/* A full page load, so the two views never share each other's styles. */}
            <a className="button button-secondary" href={`/dashboard/${encodeURIComponent(currentDepartmentCode)}${reportDateKey === getBangkokDateKey() ? "" : `?date=${reportDateKey}`}`}>New view</a>
            {isAdministrator && availableDepartments.length > 1 && (
              <form className="dashboard-department-switcher" action="/" method="get">
                <input type="hidden" name="date" value={reportDateKey} />
                <label htmlFor="dashboard-department"><Building2 size={15} aria-hidden="true" /><span className="sr-only">Department</span></label>
                <select id="dashboard-department" name="department" defaultValue={currentDepartmentCode} aria-label="Choose department">
                  {availableDepartments.map((department) => <option key={department.id} value={department.code}>{department.name}</option>)}
                </select>
                <button className="button button-secondary" type="submit">Open</button>
              </form>
            )}
            <ReportDatePicker initialDateKey={reportDateKey} departmentCode={currentDepartmentCode} />
            {isAdministrator && (
              <Link className="button button-secondary dashboard-admin-link" href="/admin/users" title="Manage users and departments">
                <Users size={17} aria-hidden="true" /><span>Users</span>
              </Link>
            )}
            <FullScreenToggle />
            <form action={logoutAction}>
              <button className="button button-secondary dashboard-logout-button" type="submit" title="Log out" aria-label="Log out">
                <LogOut size={17} aria-hidden="true" />
              </button>
            </form>
          </div>
        </header>

        <div className="dashboard-content">
          <section className="main-grid" aria-label="Active Projects">
            <ProjectSection data={data} />
          </section>

          <section className="activity-grid" aria-label="Today’s focus and daily activities">
            <ActivitySection section="YESTERDAY" title="Yesterday Activities" data={data} />
            <ActivitySection section="TODAY" title="Today Activities" data={data} />
            <Card className="content-card today-focus-card">
              <TodayFocus
                projects={focusProjectOptions}
                selectedProjectIds={selectedFocusProjectIds}
                selectedTaskIds={selectedFocusTaskIds}
                notes={data.settings.focusNotes}
              />
            </Card>
          </section>

          <section className="dashboard-lower-grid" aria-label="System status">
            <SystemStatusPanel
              reportDateKey={data.reportDateKey}
              networkServices={data.networkServices}
              cctv={{
                cameraCount: data.settings.cameraCount,
                cameraFaultyCount: data.settings.cameraFaultyCount,
                cameraFaultReason: data.settings.cameraFaultReason,
                cameraWaitingRepairCount: data.settings.cameraWaitingRepairCount,
                cameraRepairingCount: data.settings.cameraRepairingCount,
                cameraInstallingCount: data.settings.cameraInstallingCount,
                recorderItems: data.settings.cctvRecorderItems,
                meetings: data.settings.cctvMeetings,
                meetingVisible: data.settings.cctvMeetingVisible,
                meetingCasesVisible: data.settings.cctvMeetingCasesVisible,
                meetingCases: data.cctvMeetingCases,
                media: data.cctvMedia,
              }}
            />
            <OtherAnnouncements announcements={data.announcements} />
          </section>

        </div>
      </section>
    </main>
  );
}
