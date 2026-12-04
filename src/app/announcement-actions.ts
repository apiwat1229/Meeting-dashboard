"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { dashboardAnnouncements } from "@/db/schema";
import { requireAuthenticatedSession } from "@/lib/dashboard-auth";
import { getRequestedDashboardContext } from "@/lib/daily-reports";

type Result = { ok: boolean; message: string };

const idSchema = z.coerce.number().int().positive();
const announcementSchema = z.object({
  topic: z.string().trim().min(1).max(180),
  detail: z.string().trim().max(4000),
  responsible: z.string().trim().max(120),
});

export async function saveAnnouncementAction(formData: FormData): Promise<Result> {
  await requireAuthenticatedSession();
  const { departmentId } = await getRequestedDashboardContext();
  const parsed = announcementSchema.safeParse({
    topic: formData.get("topic"),
    detail: formData.get("detail") ?? "",
    responsible: formData.get("responsible") ?? "",
  });
  const rawId = formData.get("id");
  const id = rawId ? idSchema.safeParse(rawId) : null;
  if (!parsed.success || (id && !id.success)) return { ok: false, message: "Please enter a topic and check the text length." };

  try {
    if (id) {
      const updated = await db.update(dashboardAnnouncements)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(dashboardAnnouncements.id, id.data), eq(dashboardAnnouncements.departmentId, departmentId)))
        .returning({ id: dashboardAnnouncements.id });
      if (updated.length === 0) return { ok: false, message: "Announcement not found." };
    } else {
      await db.insert(dashboardAnnouncements).values({ ...parsed.data, departmentId });
    }
  } catch {
    return { ok: false, message: "Could not save the announcement." };
  }
  revalidatePath("/");
  return { ok: true, message: "Announcement saved." };
}

export async function deleteAnnouncementAction(announcementId: number): Promise<Result> {
  await requireAuthenticatedSession();
  const { departmentId } = await getRequestedDashboardContext();
  const id = idSchema.safeParse(announcementId);
  if (!id.success) return { ok: false, message: "Announcement not found." };

  try {
    await db.delete(dashboardAnnouncements)
      .where(and(eq(dashboardAnnouncements.id, id.data), eq(dashboardAnnouncements.departmentId, departmentId)));
  } catch {
    return { ok: false, message: "Could not delete the announcement." };
  }
  revalidatePath("/");
  return { ok: true, message: "Announcement deleted." };
}
