import { redirect } from "next/navigation";
import { isValidReportDate } from "@/lib/daily-reports";

// The address this view had during its trial, kept for existing bookmarks.
export default async function OldBoardAddress({ params, searchParams }: {
  params: Promise<{ department: string }>;
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const [{ department }, { date }] = await Promise.all([params, searchParams]);
  redirect(`/dashboard/${encodeURIComponent(department)}${isValidReportDate(date) ? `?date=${date}` : ""}`);
}
