"use client";

import { ActionIcon, Anchor, Badge, Box, Button, Container, Group, Modal, Paper, Progress, Select, SimpleGrid, Stack, Table, Text, Title, Tooltip, UnstyledButton } from "@mantine/core";
import { DatePickerInput } from "@mantine/dates";
import { Building2, CalendarDays, Check, LogOut, Maximize2, Minimize2, Pencil, Plus, Sunrise, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useSyncExternalStore, useState, type ReactNode } from "react";
import { logoutAction } from "@/app/auth-actions";
import { toast } from "@/components/ui/toast";
import { DailyRefresh } from "@/components/dashboard/daily-refresh";
import { formatCctvDate, formatCctvDuration } from "@/lib/cctv-operations";
import { daysBetween, formatScheduleDate } from "@/lib/project-dates";
import {
  ActivityForm, AnnouncementForm, CctvForm, FocusForm, NetworkForm, ProjectForm, isLateTask, textLines,
  type BoardActivity, type BoardAnnouncement, type BoardData, type BoardProject, type BoardTask,
} from "./forms";
import { CaseDetails, MeetingsForm, type BoardCase } from "./meetings-form";
import { StartDayForm } from "./start-day-form";

type Editing =
  | { kind: "start-day" }
  | { kind: "project"; project: BoardProject | null }
  | { kind: "activities"; section: "YESTERDAY" | "TODAY" }
  | { kind: "focus" }
  | { kind: "network" }
  | { kind: "cctv" }
  | { kind: "meetings" }
  | { kind: "case"; meetingCase: BoardCase }
  | { kind: "announcement"; announcement: BoardAnnouncement | null };

function editingTitle(editing: Editing | null) {
  switch (editing?.kind) {
    case "start-day": return "Start new day";
    case "project": return editing.project ? "Edit project" : "Add project";
    case "activities": return editing.section === "TODAY" ? "Today Activities" : "Yesterday Activities";
    case "focus": return "Today’s Focus";
    case "network": return "Network & Server";
    case "cctv": return "CCTV";
    case "meetings": return "CCTV meetings and cases";
    case "case": return "CCTV case";
    case "announcement": return editing.announcement ? "Edit announcement" : "Add announcement";
    default: return "";
  }
}

function projectStatus(project: BoardProject) {
  if (project.status === "FINISH") return { label: "Complete", color: "blue" };
  if (project.status === "DELAY") return { label: "Delayed", color: "red" };
  if (project.status === "ATTENTION") return { label: "Needs attention", color: "yellow.9" };
  if (project.isRescheduled) return { label: "Rescheduled", color: "violet" };
  return { label: "On schedule", color: "green" };
}

// Icon-only so the projected page stays quiet; the name shows on hover and to screen readers.
function IconButton({ label, icon, variant = "light", onClick }: { label: string; icon: ReactNode; variant?: "light" | "filled"; onClick: () => void }) {
  return <Tooltip label={label}><ActionIcon variant={variant} size={34} aria-label={label} onClick={onClick}>{icon}</ActionIcon></Tooltip>;
}

function Section({ title, beside, action, children }: { title: string; beside?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Paper component="section" withBorder p="lg">
      <Group justify="space-between" mb="sm" mih={34}><Group gap="md"><Title order={2} fz={22} c="navy.9">{title}</Title>{beside}</Group>{action}</Group>
      {children}
    </Paper>
  );
}

function CountBox({ count, label, color }: { count: number; label: string; color: string }) {
  return <Paper withBorder px="sm" py={4}><Group gap={8} wrap="nowrap" align="baseline"><Text span fw={700} fz={24} lh={1.3} c={color}>{count}</Text><Text span fz={18}>{label}</Text></Group></Paper>;
}

// Same colours as the status badges and progress bars in the table.
const legend = [["On schedule", "green"], ["Rescheduled", "violet"], ["Delayed", "red"], ["Complete", "blue"]] as const;

function StatusLegend() {
  return (
    <Group component="ul" gap="md" m={0} p={0} aria-label="Project status colours" style={{ listStyle: "none" }}>
      {legend.map(([label, color]) => <Group component="li" key={label} gap={6} wrap="nowrap"><Box w={14} h={14} bg={`${color}.7`} style={{ borderRadius: 14 }} /><Text span fz={18}>{label}</Text></Group>)}
    </Group>
  );
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function DueBadge({ days }: { days: number }) {
  const count = plural(Math.abs(days), "day");
  const label = days === 0 ? "Due today" : days > 0 ? `${count} left` : `${count} late`;
  return <Badge variant="light" size="lg" radius="sm" tt="none" color={days < 0 ? "red" : days <= 7 ? "yellow.9" : "navy"}>{label}</Badge>;
}

function Line({ done, children }: { done: boolean; children: ReactNode }) {
  return (
    <Group gap={10} wrap="nowrap" align="flex-start">
      <Box pt={5} style={{ flex: "0 0 18px" }}>
        {done
          ? <Check size={18} strokeWidth={3} color="var(--mantine-color-green-7)" aria-label="Done" />
          : <Box w={7} h={7} mt={6} ml={5} bg="navy.7" style={{ borderRadius: 7 }} />}
      </Box>
      <Text fz={18} lh={1.4} style={{ overflowWrap: "anywhere" }}>{children}</Text>
    </Group>
  );
}

function LateNote({ task, reportDate }: { task: BoardTask; reportDate: string }) {
  return <Text span fz={16} fw={600} c="red.8" style={{ whiteSpace: "nowrap" }}> ({plural(daysBetween(task.endDate!, reportDate), "day")} late)</Text>;
}

function DailyLines({ value, tasks, lateTasks, reportDate }: { value: string; tasks: BoardTask[]; lateTasks: BoardTask[]; reportDate: string }) {
  const lines = textLines(value);
  if (lines.length === 0) return <Text c="dimmed">No task selected</Text>;
  return (
    <Stack gap={6}>
      {lines.map((line, index) => {
        const late = lateTasks.find((task) => task.title === line);
        return <Line key={index} done={tasks.some((task) => task.title === line && task.status === "DONE")}>{line}{late && <LateNote task={late} reportDate={reportDate} />}</Line>;
      })}
    </Stack>
  );
}

function Numbered({ section, items, empty }: { section: number; items: ReactNode[]; empty: string }) {
  if (items.length === 0) return empty === "" ? null : <Text c="dimmed">{empty}</Text>;
  return (
    <Stack gap={8}>
      {items.map((item, index) => (
        <Group key={index} gap={10} wrap="nowrap" align="flex-start">
          <Text fw={700} fz={18}>{section}.{index + 1}</Text>
          <Box fz={18} style={{ flex: 1, overflowWrap: "anywhere" }}>{item}</Box>
        </Group>
      ))}
    </Stack>
  );
}

function Health({ state, summary, children }: { state: "ok" | "issue" | "unknown"; summary: string; children?: ReactNode }) {
  const badge = { ok: ["Working normally", "green"], issue: ["Needs attention", "red"], unknown: ["Not fully reported", "gray"] }[state];
  return (
    <Stack gap="sm">
      <Group gap="sm"><Badge color={badge[1]} variant="light" size="xl" radius="sm" tt="none">{badge[0]}</Badge><Text fz={18}>{summary}</Text></Group>
      {children}
    </Stack>
  );
}

function ProjectRow({ project, index, data, onEdit }: { project: BoardProject; index: number; data: BoardData; onEdit: () => void }) {
  const status = projectStatus(project);
  const tasks = data.projectTasks.filter((task) => task.projectId === project.id);
  const lateTasks = project.status === "FINISH" ? [] : tasks.filter((task) => isLateTask(task, data.reportDateKey));
  const previousEnd = data.projectDateChanges
    .filter((change) => change.projectSeriesId === project.projectSeriesId && change.field === "endDate" && change.oldValue && change.oldValue !== project.endDate)
    .at(-1)?.oldValue;
  const sameYear = project.startDate?.slice(0, 4) === project.endDate?.slice(0, 4);

  return (
    <Table.Tr>
      <Table.Td>
        <Text fw={700} fz={19} lh={1.35}>1.{index + 1} {project.name}</Text>
      </Table.Td>
      <Table.Td><DailyLines value={project.yesterday} tasks={tasks} lateTasks={lateTasks} reportDate={data.reportDateKey} /></Table.Td>
      <Table.Td><DailyLines value={project.today} tasks={tasks} lateTasks={lateTasks} reportDate={data.reportDateKey} /></Table.Td>
      <Table.Td>
        {project.startDate || project.endDate
          ? <Text fz={17}>{project.startDate ? formatScheduleDate(project.startDate, !sameYear) : "Not set"} to <b>{project.endDate ? formatScheduleDate(project.endDate, true) : "not set"}</b></Text>
          : <Text c="dimmed">No dates set</Text>}
        <Group gap={10} mt={4}>
          {project.endDate && project.status !== "FINISH" && <DueBadge days={daysBetween(data.reportDateKey, project.endDate)} />}
          {previousEnd && <Text td="line-through" c="red.6" fz={16}>{formatScheduleDate(previousEnd, false)}</Text>}
        </Group>
      </Table.Td>
      <Table.Td>
        <Group justify="space-between" gap={6}><Text fw={700} fz={22}>{project.progress}%</Text><Badge size="lg" radius="sm" tt="none" px={8} variant="light" color={status.color}>{status.label}</Badge></Group>
        <Progress value={project.progress} color={status.color} mt={6} aria-label={`${project.name} progress`} />
        {project.overallEndDate && <Text c="dimmed" fz={15} mt={6}>Finish {formatScheduleDate(project.overallEndDate, true)}</Text>}
      </Table.Td>
      <Table.Td><IconButton label={`Edit ${project.name}`} icon={<Pencil size={17} />} onClick={onEdit} /></Table.Td>
    </Table.Tr>
  );
}

function watchFullscreen(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

function FullscreenButton() {
  const active = useSyncExternalStore(watchFullscreen, () => document.fullscreenElement !== null, () => false);
  const label = active ? "Exit full screen" : "Full screen";

  async function toggle() {
    try {
      if (active) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast.error("This browser did not allow full screen. Press F11 instead.");
    }
  }
  return <Tooltip label={label}><ActionIcon variant="white" size={36} aria-label={label} onClick={() => void toggle()}>{active ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</ActionIcon></Tooltip>;
}

export function Board({ data, previousToday, isAdministrator, departments, departmentCode, departmentName, classicPath, today }: { data: BoardData; previousToday: Record<string, string>; isAdministrator: boolean; departments: Array<{ code: string; name: string }>; departmentCode: string; departmentName: string; classicPath: string; today: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing | null>(null);
  const close = () => setEditing(null);
  const { projects, projectTasks, settings, networkServices, announcements, reportDateKey } = data;

  // A full page load, because CSR-GA opens in its own dashboard with different styles.
  function openDepartment(code: string | null) {
    if (!code || code === departmentCode) return;
    window.location.assign(`/dashboard/${encodeURIComponent(code)}${reportDateKey === today ? "" : `?date=${reportDateKey}`}`);
  }

  const active = projects.filter((project) => project.status !== "FINISH").length;
  const delayed = projects.filter((project) => project.status === "DELAY").length;
  const activitiesIn = (section: "YESTERDAY" | "TODAY") => data.activities.filter((activity) => activity.section === section);
  const activityLine = (activity: BoardActivity) => <span>{activity.content}{activity.completed && <Check size={18} strokeWidth={3} color="var(--mantine-color-green-7)" aria-label="Done" style={{ display: "inline", marginLeft: 8, verticalAlign: "-3px" }} />}</span>;
  const focusItems: ReactNode[] = [
    ...projects.filter((project) => settings.focusProjectIds.includes(project.id)).map((project) => (
      <div key={project.id}>
        <Text fw={700} fz={18}>{project.name}</Text>
        {projectTasks.filter((task) => task.projectId === project.id && settings.focusTaskIds.includes(task.id)).map((task) => <Text key={task.id} fz={17}>{task.title}</Text>)}
      </div>
    )),
    ...textLines(settings.focusNotes),
  ];
  const abnormal = networkServices.filter((service) => service.status === "ABNORMAL");
  const normal = networkServices.filter((service) => service.status === "NORMAL").length;
  const networkState = abnormal.length > 0 ? "issue" : networkServices.length > 0 && normal === networkServices.length ? "ok" : "unknown";
  const cameraIssues = ([
    ["faulty", settings.cameraFaultyCount],
    ["waiting for repair", settings.cameraWaitingRepairCount],
    ["being repaired", settings.cameraRepairingCount],
    ["being installed", settings.cameraInstallingCount],
  ] as const).filter(([, count]) => count > 0);
  const cctvState = settings.cameraCount === 0 ? "unknown" : cameraIssues.length > 0 ? "issue" : "ok";
  const editButton = (next: Editing) => <IconButton label={`Edit ${editingTitle(next)}`} icon={<Pencil size={17} />} onClick={() => setEditing(next)} />;

  return (
    <Box component="main" bg="gray.0" mih="100vh" c="navy.9">
      <DailyRefresh initialDateKey={today} />
      <Container size={1880} p="lg">
        <Stack gap="lg">
          <Paper component="header" bg="navy.9" c="white" px="xl" py="md">
            <Group justify="space-between">
              <Title order={1} fz={24}>{departmentName} Daily Status &amp; Operations Summary</Title>
              <Group gap="sm">
                <Anchor href={classicPath} c="white" underline="always" mr="sm">Classic view</Anchor>
                {isAdministrator && departments.length > 1 && (
                  <Select aria-label="Department" w={160} allowDeselect={false} leftSection={<Building2 size={16} />} data={departments.map(({ code, name }) => ({ value: code, label: name }))} value={departmentCode} onChange={openDepartment} />
                )}
                <DatePickerInput aria-label="Report date" valueFormat="D MMM YYYY" maxDate={today} value={reportDateKey} w={150} onChange={(date) => { if (date) router.push(`/dashboard/${encodeURIComponent(departmentCode)}?date=${date}`); }} />
                {isAdministrator && <Button component="a" href="/admin/users" variant="white" leftSection={<Users size={16} />}>Users</Button>}
                <FullscreenButton />
                <form action={logoutAction}><Tooltip label="Log out"><ActionIcon type="submit" variant="white" size={36} aria-label="Log out"><LogOut size={17} /></ActionIcon></Tooltip></form>
              </Group>
            </Group>
          </Paper>

          <Section
            title="1. Active Projects"
            beside={<Group gap={8}><CountBox count={active} label="Projects" color="navy.9" /><CountBox count={delayed} label="Delayed" color="red.7" /><CountBox count={active - delayed} label="Ongoing" color="green.7" /></Group>}
            action={<Group gap="lg"><StatusLegend /><Group gap="sm">{reportDateKey === today && <IconButton label="Start new day" icon={<Sunrise size={18} />} onClick={() => setEditing({ kind: "start-day" })} />}<IconButton label="Add project" variant="filled" icon={<Plus size={18} />} onClick={() => setEditing({ kind: "project", project: null })} /></Group></Group>}
          >
            <Table.ScrollContainer minWidth={1100}>
              <Table withColumnBorders verticalSpacing="md" horizontalSpacing="md" layout="fixed" highlightOnHover>
                <Table.Thead bg="gray.1">
                  <Table.Tr fz={17}><Table.Th w="17%">Project</Table.Th><Table.Th>Yesterday Task</Table.Th><Table.Th>Today Task</Table.Th><Table.Th w={250}>Task Schedule</Table.Th><Table.Th w={200}>Overall Project</Table.Th><Table.Th w={66} aria-label="Edit" /></Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {projects.length === 0 && <Table.Tr><Table.Td colSpan={6}><Text c="dimmed">No projects yet. Add one to start tracking it.</Text></Table.Td></Table.Tr>}
                  {projects.map((project, index) => <ProjectRow key={project.id} project={project} index={index} data={data} onEdit={() => setEditing({ kind: "project", project })} />)}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Section>

          <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg">
            <Section title="2. Yesterday Activities" action={editButton({ kind: "activities", section: "YESTERDAY" })}><Numbered section={2} items={activitiesIn("YESTERDAY").map(activityLine)} empty="No activities" /></Section>
            <Section title="3. Today Activities" action={editButton({ kind: "activities", section: "TODAY" })}><Numbered section={3} items={activitiesIn("TODAY").map(activityLine)} empty="No activities" /></Section>
            <Section title="4. Today’s Focus" action={editButton({ kind: "focus" })}><Numbered section={4} items={focusItems} empty="No focus selected" /></Section>
          </SimpleGrid>

          <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg" style={{ alignItems: "start" }}>
            <Section title="5. Network & Server" action={editButton({ kind: "network" })}>
              <Health state={networkState} summary={`${normal} of ${networkServices.length} services normal`}>
                {abnormal.map((service) => <div key={service.id}><Text fw={700} fz={18} c="red.8">{service.label}: {service.reason}</Text><Text fz={17}>{service.detail}</Text></div>)}
              </Health>
            </Section>
            <Section title="6. CCTV" action={<Group gap="xs"><IconButton label="CCTV meetings and cases" icon={<CalendarDays size={17} />} onClick={() => setEditing({ kind: "meetings" })} />{editButton({ kind: "cctv" })}</Group>}>
              <Health state={cctvState} summary={`${settings.cameraCount} cameras`}>
                {cameraIssues.length > 0 && <Text fz={18}>{cameraIssues.map(([label, count]) => `${count} ${label}`).join(", ")}</Text>}
                {settings.cameraFaultyCount > 0 && <Text fz={17}>{settings.cameraFaultReason}</Text>}
                {settings.cctvMeetingVisible && settings.cctvMeetings.map((meeting) => (
                  <div key={meeting.id}>
                    <Text fz={17}><b>Meeting {formatCctvDate(meeting.date)}</b>, {meeting.startTime} to {meeting.endTime} ({formatCctvDuration(meeting.startTime, meeting.endTime)})</Text>
                    {meeting.members && <Text fz={17}>{meeting.members}</Text>}
                  </div>
                ))}
                {settings.cctvMeetingCasesVisible && <Numbered section={6} empty="" items={data.cctvMeetingCases.map((meetingCase) => <UnstyledButton key={meetingCase.id} fz={18} c="navy.7" td="underline" onClick={() => setEditing({ kind: "case", meetingCase })}>{meetingCase.title}</UnstyledButton>)} />}
              </Health>
            </Section>
            <Section title="7. Other" action={<IconButton label="Add announcement" icon={<Plus size={18} />} onClick={() => setEditing({ kind: "announcement", announcement: null })} />}>
              <Numbered section={7} empty="No announcements" items={announcements.map((announcement) => <UnstyledButton key={announcement.id} fz={18} c="navy.7" td="underline" onClick={() => setEditing({ kind: "announcement", announcement })}>{announcement.topic}</UnstyledButton>)} />
            </Section>
          </SimpleGrid>
        </Stack>
      </Container>

      <Modal opened={editing !== null} onClose={close} closeOnClickOutside={false} title={<Text span fw={700} fz={20}>{editingTitle(editing)}</Text>} size={editing && ["project", "start-day", "meetings"].includes(editing.kind) ? 1060 : editing?.kind === "case" ? 900 : "lg"}>
        {editing?.kind === "start-day" && <StartDayForm projects={projects.filter((project) => project.status !== "FINISH")} tasks={projectTasks} previousToday={previousToday} onClose={close} />}
        {editing?.kind === "project" && <ProjectForm project={editing.project} tasks={projectTasks.filter((task) => task.projectId === editing.project?.id)} reportDate={reportDateKey} onClose={close} />}
        {editing?.kind === "activities" && <ActivityForm section={editing.section} activities={activitiesIn(editing.section)} onClose={close} />}
        {editing?.kind === "focus" && <FocusForm projects={projects} tasks={projectTasks} projectIds={settings.focusProjectIds} taskIds={settings.focusTaskIds} notes={settings.focusNotes} onClose={close} />}
        {editing?.kind === "network" && <NetworkForm services={networkServices} onClose={close} />}
        {editing?.kind === "cctv" && <CctvForm settings={settings} onClose={close} />}
        {editing?.kind === "meetings" && <MeetingsForm settings={settings} meetingCases={data.cctvMeetingCases} reportDate={reportDateKey} onClose={close} />}
        {editing?.kind === "case" && <CaseDetails meetingCase={editing.meetingCase} />}
        {editing?.kind === "announcement" && <AnnouncementForm announcement={editing.announcement} onClose={close} />}
      </Modal>
    </Box>
  );
}
