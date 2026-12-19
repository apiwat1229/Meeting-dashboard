import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { projectChangeHistory, projects } from "@/db/schema";

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ProjectTrackedField = "name" | "status" | "progress" | "yesterday" | "today" | "startDate" | "endDate" | "priority" | "overallEndDate";
export type ProjectChangeValues = Partial<Pick<typeof projects.$inferInsert, ProjectTrackedField>>;

export async function applyProjectChanges(tx: Transaction, id: number, reportDate: string, departmentId: number, values: ProjectChangeValues) {
  const [current] = await tx.select().from(projects).where(and(eq(projects.id, id), eq(projects.departmentId, departmentId), eq(projects.reportDate, reportDate))).for("update").limit(1);
  if (!current) throw new Error("Project not found.");

  const currentValues: Record<ProjectTrackedField, string | number | null> = {
    name: current.name,
    status: current.status,
    progress: current.progress,
    yesterday: current.yesterday,
    today: current.today,
    startDate: current.startDate,
    endDate: current.endDate,
    priority: current.priority,
    overallEndDate: current.overallEndDate,
  };
  // Lowering the progress of a finished project reopens it, otherwise "Finish" would keep it at 100%.
  if (values.status === "FINISH" && values.progress !== undefined && values.progress < 100 && (current.status === "FINISH" || current.progress >= 100)) {
    values = { ...values, status: "ON_TRACK" };
  }
  const nextValues = values as Partial<Record<ProjectTrackedField, string | number | null>>;
  const newlySetDates = (Object.keys(values) as ProjectTrackedField[]).filter((field) =>
    (field === "startDate" || field === "endDate") && currentValues[field] === null && nextValues[field] != null,
  );
  const previouslyChangedDateFields = new Set<string>();
  if (newlySetDates.length > 0) {
    const priorDateChanges = await tx.select({ field: projectChangeHistory.field, oldValue: projectChangeHistory.oldValue })
      .from(projectChangeHistory)
      .where(and(eq(projectChangeHistory.projectId, id), eq(projectChangeHistory.departmentId, departmentId), eq(projectChangeHistory.reportDate, reportDate)));
    for (const change of priorDateChanges) {
      if ((change.field === "startDate" || change.field === "endDate") && change.oldValue !== null) {
        previouslyChangedDateFields.add(change.field);
      }
    }
  }
  const changes = (Object.keys(values) as ProjectTrackedField[])
    .filter((field) => {
      if (currentValues[field] === nextValues[field]) return false;
      const isScheduleDate = field === "startDate" || field === "endDate";
      // Setting an unset date for the first time is initialization, not a change.
      return !(
        isScheduleDate && currentValues[field] === null &&
        !previouslyChangedDateFields.has(field)
      );
    })
    .map((field) => ({
      projectId: id,
      departmentId,
      field,
      oldValue: currentValues[field] === null ? null : String(currentValues[field]),
      newValue: nextValues[field] == null ? null : String(nextValues[field]),
    }));

  await tx.update(projects).set({ ...values, updatedAt: new Date() }).where(and(eq(projects.id, id), eq(projects.departmentId, departmentId), eq(projects.reportDate, reportDate)));
  if (changes.length > 0) await tx.insert(projectChangeHistory).values(changes.map((change) => ({ ...change, reportDate, departmentId })));
}

export async function updateProjectWithHistory(id: number, reportDate: string, departmentId: number, values: ProjectChangeValues) {
  await db.transaction((tx) => applyProjectChanges(tx, id, reportDate, departmentId, values));
}
