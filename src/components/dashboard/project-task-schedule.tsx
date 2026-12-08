import { daysBetween, formatProjectDate, formatScheduleDate } from "@/lib/project-dates";

type ScheduleChange = { id: number; oldValue: string | null };

// Start → end of the current task period, the previous end date when it was moved,
// and how many days are left (or overdue) at the report date.
export function ProjectTaskSchedule({ startDate, endDate, endChanges, reportDateKey, finished }: {
  startDate: string | null;
  endDate: string | null;
  endChanges: ScheduleChange[];
  reportDateKey: string;
  finished: boolean;
}) {
  if (!startDate && !endDate) return <span className="project-task-schedule-empty">—</span>;

  const previousEnds = endChanges
    .map((change) => change.oldValue)
    .filter((value): value is string => Boolean(value) && value !== endDate);
  const previousEnd = previousEnds.at(-1) ?? null;
  const sameYear = Boolean(startDate && endDate && startDate.slice(0, 4) === endDate.slice(0, 4));
  const daysLeft = endDate ? daysBetween(reportDateKey, endDate) : null;
  const dueLabel = daysLeft === null ? null
    : daysLeft > 0 ? `${daysLeft}d left`
      : daysLeft === 0 ? "Due today"
        : `${-daysLeft}d overdue`;
  const dueTone = daysLeft === null ? "" : daysLeft < 0 ? "overdue" : daysLeft <= 7 ? "soon" : "";
  const history = [...previousEnds, endDate].map((date) => date ? formatProjectDate(date) : "not set").join(" → ");

  return (
    <div className="project-task-schedule" title={previousEnds.length > 0 ? `Finish date history: ${history}` : undefined}>
      <div className="project-task-schedule-range">
        <span className="project-task-schedule-start">{startDate ? formatScheduleDate(startDate, !sameYear) : "—"}</span>
        <span aria-hidden="true">→</span>
        <strong>{endDate ? formatScheduleDate(endDate, true) : "—"}</strong>
      </div>
      {(previousEnd || (dueLabel && !finished)) && (
        <div className="project-task-schedule-meta">
          {previousEnd ? <del>{formatScheduleDate(previousEnd, true)}</del> : <span aria-hidden="true" />}
          {dueLabel && !finished && <span className={`project-due-pill${dueTone ? ` project-due-${dueTone}` : ""}`}>{dueLabel}</span>}
        </div>
      )}
    </div>
  );
}
