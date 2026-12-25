import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CsrMonthly } from "@/components/csr-monthly/csr-monthly";
import { getCsrMonthlyData } from "@/lib/csr-monthly";
import { CSR_DEPARTMENT_CODE, isValidMonth } from "@/lib/csr-monthly-config";
import { requireAuthenticatedSession } from "@/lib/dashboard-auth";
import { getAccessibleDepartment } from "@/lib/dashboard-scope";
import type { DashboardUser } from "@/lib/dashboard-users";
import { getBangkokDateKey } from "@/lib/date-key";
import "@/app/csr-monthly.css";

export const metadata: Metadata = {
  title: "CSR & GA Monthly Overview",
  description: "Monthly results, follow-ups and site care for CSR & GA.",
};

export default async function CsrMonthlyPage({ params, searchParams }: {
  params: Promise<{ department: string }>;
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const user = await requireAuthenticatedSession() as DashboardUser | null;
  const [{ department: requestedCode }, { month: requestedMonth }] = await Promise.all([params, searchParams]);
  const department = await getAccessibleDepartment(user, requestedCode);
  // Only CSR & GA has a monthly page. Everyone else goes to their own dashboard.
  if (department.code !== CSR_DEPARTMENT_CODE || requestedCode !== department.code) {
    redirect(`/dashboard/${encodeURIComponent(department.code)}`);
  }

  const currentMonth = getBangkokDateKey().slice(0, 7);
  const month = isValidMonth(requestedMonth) ? requestedMonth : currentMonth;
  return <CsrMonthly key={month} data={await getCsrMonthlyData(department.id, month)} month={month} currentMonth={currentMonth} today={getBangkokDateKey()} />;
}
