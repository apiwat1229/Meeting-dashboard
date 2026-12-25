import "server-only";

import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  csrAnimalSightings, csrEvents, csrFollowUps, csrGroundsJobs, csrMonthlyMetrics, csrPatrolFindings, csrPatrols, mediaAttachments,
} from "@/db/schema";
import { monthEnd, monthStart, shiftMonth } from "@/lib/csr-monthly-config";

export const PATROL_MONTHS = 6;
export const SIGHTING_MONTHS = 10;

export async function getCsrMonthlyData(departmentId: number, month: string) {
  const start = monthStart(month);
  const end = monthEnd(month);
  const recentStart = monthStart(shiftMonth(month, 1 - PATROL_MONTHS));
  const sightingStart = monthStart(shiftMonth(month, 1 - SIGHTING_MONTHS));

  const [metrics, events, followUps, patrols, sightings, jobs] = await Promise.all([
    db.select().from(csrMonthlyMetrics)
      .where(and(eq(csrMonthlyMetrics.departmentId, departmentId), eq(csrMonthlyMetrics.month, start)))
      .orderBy(asc(csrMonthlyMetrics.sortOrder), asc(csrMonthlyMetrics.id)),
    db.select().from(csrEvents)
      .where(and(eq(csrEvents.departmentId, departmentId), lte(csrEvents.startDate, end), gte(sql`COALESCE(${csrEvents.endDate}, ${csrEvents.startDate})`, start)))
      .orderBy(desc(csrEvents.startDate), desc(csrEvents.id)),
    db.select().from(csrFollowUps)
      .where(and(eq(csrFollowUps.departmentId, departmentId), lte(csrFollowUps.raisedDate, end), or(isNull(csrFollowUps.closedDate), gte(csrFollowUps.closedDate, start))))
      .orderBy(desc(csrFollowUps.isSafety), asc(csrFollowUps.raisedDate), asc(csrFollowUps.id)),
    db.select().from(csrPatrols)
      .where(and(eq(csrPatrols.departmentId, departmentId), gte(csrPatrols.patrolDate, recentStart), lte(csrPatrols.patrolDate, end)))
      .orderBy(asc(csrPatrols.patrolDate), asc(csrPatrols.id)),
    db.select().from(csrAnimalSightings)
      .where(and(eq(csrAnimalSightings.departmentId, departmentId), gte(csrAnimalSightings.sightingDate, sightingStart), lte(csrAnimalSightings.sightingDate, end)))
      .orderBy(desc(csrAnimalSightings.sightingDate), desc(csrAnimalSightings.id)),
    db.select().from(csrGroundsJobs)
      .where(and(eq(csrGroundsJobs.departmentId, departmentId), gte(csrGroundsJobs.jobDate, recentStart), lte(csrGroundsJobs.jobDate, end)))
      .orderBy(desc(csrGroundsJobs.jobDate), desc(csrGroundsJobs.id)),
  ]);

  const [findings, media] = await Promise.all([
    patrols.length > 0
      ? db.select().from(csrPatrolFindings).where(inArray(csrPatrolFindings.patrolId, patrols.map(({ id }) => id))).orderBy(asc(csrPatrolFindings.id))
      : [],
    events.length > 0
      ? db.select({ id: mediaAttachments.id, url: mediaAttachments.url, eventId: mediaAttachments.csrEventId })
        .from(mediaAttachments).where(inArray(mediaAttachments.csrEventId, events.map(({ id }) => id))).orderBy(asc(mediaAttachments.id))
      : [],
  ]);

  // Pass only the fields the page uses, because these rows are sent to the browser.
  return {
    metrics: metrics.map(({ id, label, value, target, unit, note, sortOrder }) => ({ id, label, value, target, unit, note, sortOrder })),
    events: events.map(({ id, startDate, endDate, title, detail }) => ({
      id, startDate, endDate, title, detail,
      photos: media.filter(({ eventId }) => eventId === id).map(({ id: photoId, url }) => ({ id: photoId, url })),
    })),
    followUps: followUps.map(({ id, title, detail, responsible, isSafety, raisedDate, dueDate, closedDate }) => ({ id, title, detail, responsible, isSafety, raisedDate, dueDate, closedDate })),
    patrols: patrols.map(({ id, patrolDate, note }) => ({
      id, patrolDate, note,
      findings: findings.filter(({ patrolId }) => patrolId === id).map(({ area, category, detail, action }) => ({ area, category, detail, action })),
    })),
    sightings: sightings.map(({ id, sightingDate, animal, count, location, note }) => ({ id, sightingDate, animal, count, location, note })),
    jobs: jobs.map(({ id, jobDate, job, note }) => ({ id, jobDate, job, note })),
  };
}

export type CsrMonthlyData = Awaited<ReturnType<typeof getCsrMonthlyData>>;
