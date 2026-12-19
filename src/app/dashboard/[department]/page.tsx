import "@mantine/core/styles.css";
import "@mantine/dates/styles.css";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Board } from "@/components/board/board";
import { BoardProvider } from "@/components/board/board-provider";
import { getDashboardData, getPreviousToday } from "@/lib/data";
import { isValidReportDate } from "@/lib/daily-reports";
import { requireAuthenticatedSession } from "@/lib/dashboard-auth";
import { getAccessibleDepartment, listActiveDepartments } from "@/lib/dashboard-scope";
import type { DashboardUser } from "@/lib/dashboard-users";
import { getBangkokDateKey } from "@/lib/date-key";

export async function generateMetadata({ params }: { params: Promise<{ department: string }> }): Promise<Metadata> {
  const user = await requireAuthenticatedSession() as DashboardUser | null;
  const department = await getAccessibleDepartment(user, (await params).department);
  return { title: `${department.name} Daily Status & Operations Summary` };
}

export default async function BoardPage({ params, searchParams }: {
  params: Promise<{ department: string }>;
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const user = await requireAuthenticatedSession() as DashboardUser | null;
  const [{ department: requestedCode }, { date }] = await Promise.all([params, searchParams]);
  const requestedDate = typeof date === "string" && isValidReportDate(date) ? date : undefined;
  const department = await getAccessibleDepartment(user, requestedCode);
  const query = requestedDate ? `?date=${requestedDate}` : "";
  const classicPath = `/dashboard/${encodeURIComponent(department.code)}/classic${query}`;

  // CSR-GA has its own dashboard, which is only available in the classic view.
  if (department.code === "CSR-GA") redirect(classicPath);
  if (requestedCode !== department.code) redirect(`/dashboard/${encodeURIComponent(department.code)}${query}`);

  const today = getBangkokDateKey();
  const data = await getDashboardData(requestedDate ?? today, department.id, department.name);
  const previousToday = await getPreviousToday(data.reportDateKey, department.id);
  const isAdministrator = user?.role === "ADMIN";
  const departments = isAdministrator ? await listActiveDepartments() : [];
  return (
    <BoardProvider>
      <Board data={data} previousToday={previousToday} isAdministrator={isAdministrator} departments={departments.map(({ code, name }) => ({ code, name }))} departmentCode={department.code} departmentName={department.name} classicPath={classicPath} today={today} />
    </BoardProvider>
  );
}
