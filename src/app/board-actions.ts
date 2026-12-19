"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { activities, mediaAttachments, projects, projectTasks } from "@/db/schema";
import { deleteMediaIfUnreferenced, getRequestedDashboardContext } from "@/lib/daily-reports";
import { requireAuthenticatedSession } from "@/lib/dashboard-auth";
import { shiftDateKey } from "@/lib/date-key";
import { applyProjectChanges } from "@/lib/project-history";

type Result = { ok: boolean; message: string };

const dateSchema = z.iso.date().nullable();
const idSchema = z.number().int().positive();

const projectSchema = z.object({
  id: idSchema.nullable(),
  name: z.string().trim().min(2, "Enter a project name.").max(140),
  finished: z.boolean(),
  progress: z.number().int().min(0).max(100),
  priority: z.enum(["HIGH", "MEDIUM", "LOW"]).nullable(),
  startDate: dateSchema,
  endDate: dateSchema,
  overallEndDate: dateSchema,
  yesterday: z.array(z.string().trim().min(1)).max(50),
  today: z.array(z.string().trim().min(1)).max(50),
  tasks: z.array(z.object({
    id: idSchema.nullable(),
    title: z.string().trim().min(2, "Task names need at least 2 characters.").max(220),
    status: z.enum(["TODO", "IN_PROGRESS", "DONE"]),
    startDate: dateSchema,
    endDate: dateSchema,
  }).refine((task) => !task.startDate || !task.endDate || task.startDate <= task.endDate, "A task’s due date must be on or after its start date.")).max(100),
  deletedTaskIds: z.array(idSchema).max(100),
})
  .refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, "Finish must be on or after the start.")
  .refine((value) => value.finished || value.progress < 100, "100% means finished. Choose Finished or lower the progress.")
  .refine((value) => value.yesterday.join("\n").length <= 2000 && value.today.join("\n").length <= 2000, "Yesterday or Today has too much text.");

export type ProjectBoardInput = z.input<typeof projectSchema>;

// Saves a project together with its task list, so a failed save never leaves half of the form stored.
export async function saveProjectBoardAction(input: ProjectBoardInput): Promise<Result> {
  await requireAuthenticatedSession();
  const { reportDate, departmentId } = await getRequestedDashboardContext();
  const parsed = projectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the form and try again." };

  const { id, finished, tasks, deletedTaskIds, yesterday, today, ...fields } = parsed.data;
  const values = {
    ...fields,
    status: finished ? "FINISH" as const : "ON_TRACK" as const,
    progress: finished ? 100 : fields.progress,
    yesterday: yesterday.join("\n"),
    today: today.join("\n"),
  };

  try {
    await db.transaction(async (tx) => {
      const now = Math.floor(Date.now() / 1000);
      let projectId = id;
      if (projectId === null) {
        const [created] = await tx.insert(projects).values({ ...values, departmentId, reportDate, sortOrder: now }).returning({ id: projects.id });
        if (!created) throw new Error("Project was not created.");
        projectId = created.id;
      } else {
        await applyProjectChanges(tx, projectId, reportDate, departmentId, values);
      }

      const ownTask = (taskId: number) => and(eq(projectTasks.id, taskId), eq(projectTasks.projectId, projectId), eq(projectTasks.departmentId, departmentId), eq(projectTasks.reportDate, reportDate));
      for (const taskId of deletedTaskIds) await tx.delete(projectTasks).where(ownTask(taskId));
      for (const [index, { id: taskId, ...task }] of tasks.entries()) {
        if (taskId === null) {
          await tx.insert(projectTasks).values({ ...task, projectId, departmentId, reportDate, sortOrder: now + index });
          continue;
        }
        const updated = await tx.update(projectTasks).set({ ...task, updatedAt: new Date() }).where(ownTask(taskId)).returning({ id: projectTasks.id });
        if (updated.length === 0) throw new Error("Task no longer exists.");
      }
    });
  } catch {
    return { ok: false, message: "Could not save the project. Reload the page and try again." };
  }
  revalidatePath("/");
  return { ok: true, message: id === null ? "Project added." : "Project saved." };
}

const activityListSchema = z.object({
  section: z.enum(["YESTERDAY", "TODAY"]),
  items: z.array(z.object({
    id: idSchema.nullable(),
    content: z.string().trim().min(2, "Activities need at least 2 characters.").max(220),
    completed: z.boolean(),
  })).max(100),
  deletedIds: z.array(idSchema).max(100),
});

export type ActivityListInput = z.input<typeof activityListSchema>;

// Only the text and done state are edited here; photos, supplier and dates on an activity are left as they are.
export async function saveActivityListAction(input: ActivityListInput): Promise<Result> {
  await requireAuthenticatedSession();
  const { reportDate, departmentId } = await getRequestedDashboardContext();
  const parsed = activityListSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the list and try again." };
  const { section, items, deletedIds } = parsed.data;
  const inReport = and(eq(activities.departmentId, departmentId), eq(activities.reportDate, reportDate));

  let mediaUrls: string[] = [];
  try {
    await db.transaction(async (tx) => {
      const now = Math.floor(Date.now() / 1000);
      if (deletedIds.length > 0) {
        const owned = await tx.select({ id: activities.id, imageUrl: activities.imageUrl }).from(activities).where(and(inReport, inArray(activities.id, deletedIds)));
        const ownedIds = owned.map((activity) => activity.id);
        if (ownedIds.length > 0) {
          const attachments = await tx.select({ url: mediaAttachments.url }).from(mediaAttachments).where(inArray(mediaAttachments.activityId, ownedIds));
          mediaUrls = [...owned.map((activity) => activity.imageUrl), ...attachments.map((attachment) => attachment.url)].filter(Boolean);
          await tx.delete(activities).where(and(inReport, inArray(activities.id, ownedIds)));
        }
      }
      for (const [index, { id, content, completed }] of items.entries()) {
        if (id === null) {
          await tx.insert(activities).values({
            section, content, completed, progress: completed ? 100 : 0, departmentId, reportDate,
            activityDate: section === "YESTERDAY" ? shiftDateKey(reportDate, -1) : reportDate,
            sortOrder: now + index,
          });
          continue;
        }
        const updated = await tx.update(activities).set({ content, completed, ...(completed ? { progress: 100 } : {}) }).where(and(inReport, eq(activities.id, id))).returning({ id: activities.id });
        if (updated.length === 0) throw new Error("Activity no longer exists.");
      }
    });
  } catch {
    return { ok: false, message: "Could not save the activities. Reload the page and try again." };
  }
  await Promise.all(mediaUrls.map(deleteMediaIfUnreferenced));
  revalidatePath("/");
  return { ok: true, message: "Activities saved." };
}

const startDaySchema = z.object({
  projects: z.array(z.object({
    id: idSchema,
    progress: z.number().int().min(0).max(99, "Use Edit project to finish a project."),
    yesterday: z.array(z.string().trim().min(1)).max(50),
    today: z.array(z.string().trim().min(1)).max(50),
    doneTaskIds: z.array(idSchema).max(100),
    reopenedTaskIds: z.array(idSchema).max(100),
  }).refine((value) => value.yesterday.join("\n").length <= 2000 && value.today.join("\n").length <= 2000, "Yesterday or Today has too much text.")).min(1).max(100),
});

export type StartDayInput = z.input<typeof startDaySchema>;

export async function startDayAction(input: StartDayInput): Promise<Result> {
  await requireAuthenticatedSession();
  const { reportDate, departmentId } = await getRequestedDashboardContext();
  const parsed = startDaySchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the form and try again." };

  try {
    await db.transaction(async (tx) => {
      for (const { id, progress, yesterday, today, doneTaskIds, reopenedTaskIds } of parsed.data.projects) {
        await applyProjectChanges(tx, id, reportDate, departmentId, { progress, yesterday: yesterday.join("\n"), today: today.join("\n") });
        for (const [status, taskIds] of [["DONE", doneTaskIds], ["IN_PROGRESS", reopenedTaskIds]] as const) {
          if (taskIds.length === 0) continue;
          await tx.update(projectTasks).set({ status, updatedAt: new Date() })
            .where(and(inArray(projectTasks.id, taskIds), eq(projectTasks.projectId, id), eq(projectTasks.departmentId, departmentId), eq(projectTasks.reportDate, reportDate)));
        }
      }
    });
  } catch {
    return { ok: false, message: "Could not start the day. Reload the page and try again." };
  }
  revalidatePath("/");
  return { ok: true, message: "New day started." };
}
