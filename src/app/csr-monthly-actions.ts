"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  csrAnimalSightings, csrEvents, csrFollowUps, csrGroundsJobs, csrMonthlyMetrics, csrPatrolFindings, csrPatrols, mediaAttachments,
} from "@/db/schema";
import {
  CSR_DEPARTMENT_CODE, csrAnimals, csrAreas, csrFindingCategories, csrGroundsJobTypes, isValidMonth, keysOf, monthStart, type CsrRecordKind,
} from "@/lib/csr-monthly-config";
import { deleteMediaIfUnreferenced } from "@/lib/daily-reports";
import { requireAuthenticatedSession } from "@/lib/dashboard-auth";
import { getAccessibleDepartment } from "@/lib/dashboard-scope";
import type { DashboardUser } from "@/lib/dashboard-users";

type Result = { ok: true; message: string; id: number } | { ok: false; message: string };

const idSchema = z.coerce.number().int().positive();
const text = (max: number) => z.string().trim().max(max);
const day = z.iso.date("Choose a valid date.");
const blankToNull = (value: unknown) => (value === "" || value === undefined ? null : value);
const optionalDay = z.preprocess(blankToNull, day.nullable());
const count = (min: number) => z.preprocess(blankToNull, z.coerce.number("Enter a number.").int("Use a whole number.").min(min, `Enter ${min} or more.`).max(10_000_000));

const metricSchema = z.object({
  month: z.string().refine(isValidMonth, "Choose a valid month.").transform(monthStart),
  label: text(80).min(1, "Enter a name."),
  value: count(0),
  target: z.preprocess(blankToNull, z.coerce.number().int().min(1).max(10_000_000).nullable()),
  unit: text(20),
  note: text(160),
  sortOrder: count(0),
});
const eventSchema = z.object({ startDate: day, endDate: optionalDay, title: text(180).min(1, "Enter a title."), detail: text(4000) })
  .refine(({ startDate, endDate }) => !endDate || endDate >= startDate, "The end date must not be before the start date.");
const followUpSchema = z.object({
  title: text(180).min(1, "Enter a title."),
  detail: text(4000),
  responsible: text(120),
  isSafety: z.preprocess((value) => value === "on", z.boolean()),
  raisedDate: day,
  dueDate: optionalDay,
  closedDate: optionalDay,
}).refine(({ raisedDate, closedDate }) => !closedDate || closedDate >= raisedDate, "The closed date must not be before the raised date.");
const patrolSchema = z.object({ patrolDate: day, note: text(240) });
const findingsSchema = z.array(z.object({
  area: z.enum(keysOf(csrAreas)),
  category: z.enum(keysOf(csrFindingCategories)),
  detail: text(500).min(1, "Describe each finding."),
  action: text(500),
})).max(100);
const sightingSchema = z.object({ sightingDate: day, animal: z.enum(keysOf(csrAnimals)), count: count(1), location: text(120), note: text(500) });
const jobSchema = z.object({ jobDate: day, job: z.enum(keysOf(csrGroundsJobTypes)), note: text(500) });

const records = {
  metric: { table: csrMonthlyMetrics, schema: metricSchema },
  event: { table: csrEvents, schema: eventSchema },
  followUp: { table: csrFollowUps, schema: followUpSchema },
  patrol: { table: csrPatrols, schema: patrolSchema },
  sighting: { table: csrAnimalSightings, schema: sightingSchema },
  job: { table: csrGroundsJobs, schema: jobSchema },
} as const;

async function csrDepartmentId() {
  const user = await requireAuthenticatedSession() as DashboardUser | null;
  // Users outside CSR & GA always resolve to their own department, so the code check rejects them.
  const department = await getAccessibleDepartment(user, CSR_DEPARTMENT_CODE);
  return department.code === CSR_DEPARTMENT_CODE ? department.id : null;
}

function parseFindings(value: FormDataEntryValue | null) {
  try {
    return findingsSchema.safeParse(JSON.parse(typeof value === "string" ? value : "[]"));
  } catch {
    return findingsSchema.safeParse(null);
  }
}

export async function saveCsrRecordAction(kind: CsrRecordKind, formData: FormData): Promise<Result> {
  const departmentId = await csrDepartmentId();
  if (departmentId === null) return { ok: false, message: "You do not have access to CSR & GA." };
  if (!Object.hasOwn(records, kind)) return { ok: false, message: "Unknown record type." };

  const record = records[kind];
  const parsed = record.schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const findings = kind === "patrol" ? parseFindings(formData.get("findings")) : null;
  if (findings && !findings.success) return { ok: false, message: findings.error.issues[0]?.message ?? "Check the findings and try again." };
  const rawId = formData.get("id");
  const id = rawId ? idSchema.safeParse(rawId) : null;
  if (id && !id.success) return { ok: false, message: "Record not found." };

  // Every table here has id, departmentId and updatedAt; each schema matches its own table's other columns.
  const table = record.table as typeof csrPatrols;
  const values = parsed.data as z.infer<typeof patrolSchema>;
  try {
    const savedId = await db.transaction(async (tx) => {
      const [saved] = id
        ? await tx.update(table).set({ ...values, updatedAt: new Date() })
          .where(and(eq(table.id, id.data), eq(table.departmentId, departmentId))).returning({ id: table.id })
        : await tx.insert(table).values({ ...values, departmentId }).returning({ id: table.id });
      if (!saved) return null;
      if (findings) {
        await tx.delete(csrPatrolFindings).where(eq(csrPatrolFindings.patrolId, saved.id));
        if (findings.data.length > 0) await tx.insert(csrPatrolFindings).values(findings.data.map((finding) => ({ ...finding, patrolId: saved.id })));
      }
      return saved.id;
    });
    if (savedId === null) return { ok: false, message: "Record not found. It may have been deleted." };
    revalidatePath("/dashboard/[department]/monthly", "page");
    return { ok: true, message: "Saved.", id: savedId };
  } catch {
    return { ok: false, message: "Could not save. Please try again." };
  }
}

export async function deleteCsrRecordAction(kind: CsrRecordKind, recordId: number): Promise<Result> {
  const departmentId = await csrDepartmentId();
  if (departmentId === null) return { ok: false, message: "You do not have access to CSR & GA." };
  const id = idSchema.safeParse(recordId);
  if (!id.success || !Object.hasOwn(records, kind)) return { ok: false, message: "Record not found." };

  const table = records[kind].table as typeof csrPatrols;
  let photos: Array<{ url: string }> = [];
  try {
    if (kind === "event") photos = await db.select({ url: mediaAttachments.url }).from(mediaAttachments).where(eq(mediaAttachments.csrEventId, id.data));
    const deleted = await db.delete(table).where(and(eq(table.id, id.data), eq(table.departmentId, departmentId))).returning({ id: table.id });
    if (deleted.length === 0) return { ok: false, message: "Record not found. It may have been deleted." };
  } catch {
    return { ok: false, message: "Could not delete. Please try again." };
  }
  await Promise.all(photos.map(({ url }) => deleteMediaIfUnreferenced(url)));
  revalidatePath("/dashboard/[department]/monthly", "page");
  return { ok: true, message: "Deleted.", id: id.data };
}
