"use client";

import { ActionIcon, Alert, Button, Checkbox, Group, MultiSelect, NumberInput, Paper, SegmentedControl, Select, SimpleGrid, Stack, TagsInput, Text, Textarea, TextInput, Title } from "@mantine/core";
import { DatePickerInput } from "@mantine/dates";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { deleteProjectAction, saveCctvStatusAction, saveDashboardFocusProjectsAction, saveNetworkServerStatusAction } from "@/app/actions";
import { deleteAnnouncementAction, saveAnnouncementAction } from "@/app/announcement-actions";
import { saveActivityListAction, saveProjectBoardAction } from "@/app/board-actions";
import { toast } from "@/components/ui/toast";
import type { getDashboardData } from "@/lib/data";

export type BoardData = Awaited<ReturnType<typeof getDashboardData>>;
export type BoardProject = BoardData["projects"][number];
export type BoardTask = BoardData["projectTasks"][number];
export type BoardActivity = BoardData["activities"][number];
export type BoardAnnouncement = BoardData["announcements"][number];
type Result = { ok: boolean; message: string };

// A task is late when its due date has passed and it is not done yet.
export const isLateTask = (task: Pick<BoardTask, "status" | "endDate">, reportDate: string) => task.status !== "DONE" && task.endDate !== null && task.endDate < reportDate;
export const textLines = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
const dateFormat = "D MMM YYYY";

export function useSave(onDone: () => void) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<Result>) {
    setPending(true);
    setError("");
    try {
      const result = await action();
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success(result.message);
      onDone();
      router.refresh();
    } catch {
      setError("Could not reach the server. Your changes are still here, so try saving again.");
    } finally {
      setPending(false);
    }
  }
  return { pending, error, run };
}

export function FormShell({ saveLabel, pending, error, disabled, onSubmit, onCancel, onDelete, deleteLabel, children }: {
  saveLabel: string;
  pending: boolean;
  error: string;
  disabled?: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
  children: ReactNode;
}) {
  return (
    <form onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit(); }}>
      <Stack gap="md">
        {children}
        {error && <Alert color="red" role="alert">{error}</Alert>}
        <Group justify="space-between">
          {onDelete ? <Button variant="subtle" color="red" disabled={pending} onClick={onDelete}>{deleteLabel}</Button> : <span />}
          <Group gap="sm">
            <Button variant="default" disabled={pending} onClick={onCancel}>Cancel</Button>
            <Button type="submit" loading={pending} disabled={disabled}>{saveLabel}</Button>
          </Group>
        </Group>
      </Stack>
    </form>
  );
}

type TaskDraft = { key: string; id: number | null; title: string; status: BoardTask["status"]; startDate: string | null; endDate: string | null };
const taskStatuses = [{ value: "TODO", label: "To do" }, { value: "IN_PROGRESS", label: "In progress" }, { value: "DONE", label: "Done" }];

export function ProjectForm({ project, tasks, reportDate, onClose }: { project: BoardProject | null; tasks: BoardTask[]; reportDate: string; onClose: () => void }) {
  const { pending, error, run } = useSave(onClose);
  const [draft, setDraft] = useState({
    name: project?.name ?? "",
    finished: project?.status === "FINISH",
    progress: project?.progress ?? 0,
    priority: project?.priority ?? null,
    startDate: project ? project.startDate : reportDate,
    endDate: project?.endDate ?? null,
    overallEndDate: project?.overallEndDate ?? null,
    yesterday: textLines(project?.yesterday ?? ""),
    today: textLines(project?.today ?? ""),
  });
  const [rows, setRows] = useState<TaskDraft[]>(() => tasks.map((task) => ({ key: String(task.id), id: task.id, title: task.title, status: task.status, startDate: task.startDate, endDate: task.endDate })));
  const [nextKey, setNextKey] = useState(1);
  const set = (change: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...change }));
  const setRow = (key: string, change: Partial<TaskDraft>) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const namedRows = rows.filter((row) => row.id !== null || row.title.trim());
  const taskTitles = [...new Set(namedRows.map((row) => row.title.trim()).filter(Boolean))];
  const badDates = Boolean(draft.startDate && draft.endDate && draft.startDate > draft.endDate);
  const fullButOpen = !draft.finished && draft.progress >= 100;

  // Yesterday and Today store task names, so renaming a task has to rename it there as well.
  function renamedLines(lines: string[]) {
    const renamed = new Map(rows.flatMap((row) => {
      const saved = tasks.find((task) => task.id === row.id)?.title;
      return saved && row.title.trim() && saved !== row.title.trim() ? [[saved, row.title.trim()] as const] : [];
    }));
    return [...new Set(lines.map((line) => renamed.get(line) ?? line))];
  }

  function submit() {
    const keptIds = new Set(rows.map((row) => row.id));
    void run(() => saveProjectBoardAction({
      ...draft,
      id: project?.id ?? null,
      progress: draft.finished ? 100 : draft.progress,
      yesterday: renamedLines(draft.yesterday),
      today: renamedLines(draft.today),
      tasks: namedRows.map(({ id, title, status, startDate, endDate }) => ({ id, title, status, startDate, endDate })),
      deletedTaskIds: tasks.filter((task) => !keptIds.has(task.id)).map((task) => task.id),
    }));
  }

  function remove() {
    if (!project || !window.confirm(`Delete ${project.name} and its tasks from this report?`)) return;
    const formData = new FormData();
    formData.set("id", String(project.id));
    void run(() => deleteProjectAction(formData));
  }

  function addRow() {
    setRows([...rows, { key: `new-${nextKey}`, id: null, title: "", status: "TODO", startDate: null, endDate: null }]);
    setNextKey(nextKey + 1);
  }

  return (
    <FormShell saveLabel="Save project" pending={pending} error={error} disabled={badDates || fullButOpen} onSubmit={submit} onCancel={onClose} onDelete={project ? remove : undefined} deleteLabel="Delete project">
      <TextInput label="Project name" required minLength={2} maxLength={140} value={draft.name} onChange={(event) => set({ name: event.currentTarget.value })} />
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <Select label="Status" allowDeselect={false} data={["In progress", "Finished"]} value={draft.finished ? "Finished" : "In progress"} onChange={(value) => set({ finished: value === "Finished" })} />
        <NumberInput label="Progress" suffix="%" min={0} max={100} allowDecimal={false} clampBehavior="strict" disabled={draft.finished} value={draft.finished ? 100 : draft.progress} onChange={(value) => set({ progress: Number(value) || 0 })} error={fullButOpen ? "100% means finished. Choose Finished or lower it." : undefined} />
      </SimpleGrid>
      <SimpleGrid cols={{ base: 1, sm: 3 }}>
        <DatePickerInput label="Start" clearable placeholder="Not set" valueFormat={dateFormat} value={draft.startDate} onChange={(startDate) => set({ startDate })} />
        <DatePickerInput label="Finish" clearable placeholder="Not set" valueFormat={dateFormat} value={draft.endDate} onChange={(endDate) => set({ endDate })} error={badDates ? "Finish must be on or after the start" : undefined} />
        <DatePickerInput label="Overall finish" clearable placeholder="Not set" valueFormat={dateFormat} value={draft.overallEndDate} onChange={(overallEndDate) => set({ overallEndDate })} />
      </SimpleGrid>

      <Group justify="space-between">
        <Title order={3} fz={18}>Tasks</Title>
        <Button variant="light" size="xs" leftSection={<Plus size={15} />} onClick={addRow}>Add task</Button>
      </Group>
      {rows.length === 0 && <Text c="dimmed">No tasks yet</Text>}
      {rows.map((row) => (
        <Group key={row.key} gap="sm" align="flex-start">
          <TextInput aria-label="Task name" placeholder="Task name" maxLength={220} value={row.title} onChange={(event) => setRow(row.key, { title: event.currentTarget.value })} style={{ flex: "1 1 280px" }} />
          <DatePickerInput aria-label="Task start date" clearable placeholder="Start" valueFormat={dateFormat} w={145} value={row.startDate} onChange={(startDate) => setRow(row.key, { startDate })} />
          <DatePickerInput aria-label="Task due date" clearable placeholder="Due" valueFormat={dateFormat} w={145} error={!draft.finished && isLateTask(row, reportDate) ? "Late" : undefined} value={row.endDate} onChange={(endDate) => setRow(row.key, { endDate })} />
          <SegmentedControl size="xs" data={taskStatuses} value={row.status} onChange={(status) => setRow(row.key, { status: status as TaskDraft["status"] })} />
          <ActionIcon variant="subtle" color="red" aria-label={`Delete task ${row.title}`} onClick={() => setRows(rows.filter((item) => item.key !== row.key))}><Trash2 size={17} /></ActionIcon>
        </Group>
      ))}

      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <TagsInput label="Yesterday" description="Choose a task, or type and press Enter" splitChars={[]} acceptValueOnBlur data={taskTitles} value={draft.yesterday} onChange={(yesterday) => set({ yesterday })} />
        <TagsInput label="Today" description="Choose a task, or type and press Enter" splitChars={[]} acceptValueOnBlur data={taskTitles} value={draft.today} onChange={(today) => set({ today })} />
      </SimpleGrid>
    </FormShell>
  );
}

type ActivityDraft = { key: string; id: number | null; content: string; completed: boolean; carryover: boolean; hasMedia: boolean };
const emptyActivity = (key: string): ActivityDraft => ({ key, id: null, content: "", completed: false, carryover: false, hasMedia: false });

export function ActivityForm({ section, activities, onClose }: { section: "YESTERDAY" | "TODAY"; activities: BoardActivity[]; onClose: () => void }) {
  const { pending, error, run } = useSave(onClose);
  const [rows, setRows] = useState<ActivityDraft[]>(() => activities.length === 0 ? [emptyActivity("new-0")] : activities.map((activity) => ({
    key: String(activity.id),
    id: activity.id,
    content: activity.content,
    completed: activity.completed,
    carryover: activity.isCarryover,
    hasMedia: activity.media.length + activity.beforeMedia.length + activity.afterMedia.length > 0,
  })));
  const [nextKey, setNextKey] = useState(1);
  const setRow = (key: string, change: Partial<ActivityDraft>) => setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));

  function remove(row: ActivityDraft) {
    if (row.hasMedia && !window.confirm("This activity has photos. They are deleted with it when you save.")) return;
    setRows(rows.filter((item) => item.key !== row.key));
  }

  function submit() {
    const keptIds = new Set(rows.map((row) => row.id));
    void run(() => saveActivityListAction({
      section,
      items: rows.filter((row) => row.id !== null || row.content.trim()).map(({ id, content, completed }) => ({ id, content, completed })),
      deletedIds: activities.filter((activity) => !keptIds.has(activity.id)).map((activity) => activity.id),
    }));
  }

  return (
    <FormShell saveLabel="Save activities" pending={pending} error={error} onSubmit={submit} onCancel={onClose}>
      {rows.length === 0 && <Text c="dimmed">No activities</Text>}
      {rows.map((row) => (
        <Group key={row.key} gap="sm" align="flex-start" wrap="nowrap">
          <TextInput aria-label="Activity" placeholder="Activity" maxLength={220} value={row.content} onChange={(event) => setRow(row.key, { content: event.currentTarget.value })} description={row.carryover ? "Unfinished from yesterday" : undefined} inputWrapperOrder={["input", "description"]} style={{ flex: 1 }} />
          <Checkbox label="Done" mt={8} checked={row.completed} onChange={(event) => setRow(row.key, { completed: event.currentTarget.checked })} />
          {/* A carried-over item belongs to Yesterday, so it is deleted from that card. */}
          <ActionIcon variant="subtle" color="red" mt={4} aria-label={`Delete ${row.content}`} style={{ visibility: row.carryover ? "hidden" : undefined }} onClick={() => remove(row)}><Trash2 size={17} /></ActionIcon>
        </Group>
      ))}
      <Button variant="light" size="sm" leftSection={<Plus size={15} />} style={{ alignSelf: "flex-start" }} onClick={() => { setRows([...rows, emptyActivity(`new-${nextKey}`)]); setNextKey(nextKey + 1); }}>Add activity</Button>
    </FormShell>
  );
}

export function FocusForm({ projects, tasks, projectIds, taskIds, notes, onClose }: { projects: BoardProject[]; tasks: BoardTask[]; projectIds: number[]; taskIds: number[]; notes: string; onClose: () => void }) {
  const { pending, error, run } = useSave(onClose);
  const [text, setText] = useState(notes);
  const [selected, setSelected] = useState<string[]>(() => projects.filter((project) => projectIds.includes(project.id)).flatMap((project) => {
    const chosen = tasks.filter((task) => task.projectId === project.id && taskIds.includes(task.id));
    return chosen.length > 0 ? chosen.map((task) => `task:${task.id}`) : [`project:${project.id}`];
  }));
  const options = projects.map((project, index) => ({
    group: `1.${index + 1} ${project.name}`,
    items: [
      { value: `project:${project.id}`, label: `${project.name} (no specific task)` },
      ...tasks.filter((task) => task.projectId === project.id).map((task) => ({ value: `task:${task.id}`, label: task.title })),
    ],
  }));

  function submit() {
    const idsOf = (kind: string) => selected.filter((value) => value.startsWith(`${kind}:`)).map((value) => Number(value.split(":")[1]));
    const chosenTasks = idsOf("task");
    const chosenProjects = new Set([...idsOf("project"), ...tasks.filter((task) => chosenTasks.includes(task.id)).map((task) => task.projectId)]);
    const formData = new FormData();
    formData.set("projectIds", JSON.stringify([...chosenProjects]));
    formData.set("taskIds", JSON.stringify(chosenTasks));
    formData.set("notes", text);
    void run(() => saveDashboardFocusProjectsAction(formData));
  }

  return (
    <FormShell saveLabel="Save focus" pending={pending} error={error} onSubmit={submit} onCancel={onClose}>
      <MultiSelect label="Tasks from projects" placeholder="Choose tasks" searchable data={options} value={selected} onChange={setSelected} />
      <Textarea label="Other items" description="One per line" autosize minRows={3} maxLength={2000} value={text} onChange={(event) => setText(event.currentTarget.value)} />
    </FormShell>
  );
}

export function NetworkForm({ services, onClose }: { services: BoardData["networkServices"]; onClose: () => void }) {
  const { pending, error, run } = useSave(onClose);
  const [rows, setRows] = useState(() => services.map(({ serviceKey, label, status, reason, detail }) => ({ key: serviceKey, label, status, reason, detail })));
  const setRow = (key: string, change: Partial<(typeof rows)[number]>) => setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));

  function submit() {
    const formData = new FormData();
    formData.set("services", JSON.stringify(rows.map(({ key, status, reason, detail }) => ({ key, status, reason, detail }))));
    void run(() => saveNetworkServerStatusAction(formData));
  }

  return (
    <FormShell saveLabel="Save status" pending={pending} error={error} onSubmit={submit} onCancel={onClose}>
      {rows.map((row) => (
        <Paper key={row.key} withBorder p="sm">
          <Group justify="space-between">
            <Text fw={600}>{row.label}</Text>
            <SegmentedControl size="xs" aria-label={`${row.label} status`} data={[{ value: "UNKNOWN", label: "Not set" }, { value: "NORMAL", label: "Normal" }, { value: "ABNORMAL", label: "Abnormal" }]} value={row.status} onChange={(status) => setRow(row.key, { status })} />
          </Group>
          {row.status === "ABNORMAL" && (
            <Stack gap="xs" mt="sm">
              <TextInput label="Reason" required maxLength={240} value={row.reason} onChange={(event) => setRow(row.key, { reason: event.currentTarget.value })} />
              <Textarea label="Details" required autosize minRows={2} maxLength={2000} value={row.detail} onChange={(event) => setRow(row.key, { detail: event.currentTarget.value })} />
            </Stack>
          )}
        </Paper>
      ))}
    </FormShell>
  );
}

const cameraFields = [
  ["cameraFaultyCount", "Faulty"],
  ["cameraWaitingRepairCount", "Waiting for repair"],
  ["cameraRepairingCount", "Being repaired"],
  ["cameraInstallingCount", "New installation"],
] as const;

export function CctvForm({ settings, onClose }: { settings: BoardData["settings"]; onClose: () => void }) {
  const { pending, error, run } = useSave(onClose);
  const [counts, setCounts] = useState({
    cameraCount: settings.cameraCount,
    cameraFaultyCount: settings.cameraFaultyCount,
    cameraWaitingRepairCount: settings.cameraWaitingRepairCount,
    cameraRepairingCount: settings.cameraRepairingCount,
    cameraInstallingCount: settings.cameraInstallingCount,
  });
  const [reason, setReason] = useState(settings.cameraFaultReason);
  const countInput = (key: keyof typeof counts, label: string) => <NumberInput key={key} label={label} min={0} max={100000} allowDecimal={false} value={counts[key]} onChange={(value) => setCounts({ ...counts, [key]: Number(value) || 0 })} />;

  function submit() {
    const formData = new FormData();
    for (const [key, value] of Object.entries(counts)) formData.set(key, String(value));
    formData.set("cameraFaultReason", reason);
    void run(() => saveCctvStatusAction(formData));
  }

  return (
    <FormShell saveLabel="Save status" pending={pending} error={error} onSubmit={submit} onCancel={onClose}>
      {countInput("cameraCount", "Total cameras")}
      <SimpleGrid cols={2}>{cameraFields.map(([key, label]) => countInput(key, label))}</SimpleGrid>
      {counts.cameraFaultyCount > 0 && <Textarea label="Reason for faulty cameras" required autosize minRows={2} maxLength={2000} value={reason} onChange={(event) => setReason(event.currentTarget.value)} />}
    </FormShell>
  );
}

export function AnnouncementForm({ announcement, onClose }: { announcement: BoardAnnouncement | null; onClose: () => void }) {
  const { pending, error, run } = useSave(onClose);
  const [draft, setDraft] = useState({ topic: announcement?.topic ?? "", detail: announcement?.detail ?? "", responsible: announcement?.responsible ?? "" });

  function submit() {
    const formData = new FormData();
    if (announcement) formData.set("id", String(announcement.id));
    for (const [key, value] of Object.entries(draft)) formData.set(key, value);
    void run(() => saveAnnouncementAction(formData));
  }
  function remove() {
    if (announcement && window.confirm(`Delete ${announcement.topic}?`)) void run(() => deleteAnnouncementAction(announcement.id));
  }

  return (
    <FormShell saveLabel="Save" pending={pending} error={error} onSubmit={submit} onCancel={onClose} onDelete={announcement ? remove : undefined} deleteLabel="Delete">
      <TextInput label="Topic" required maxLength={180} value={draft.topic} onChange={(event) => setDraft({ ...draft, topic: event.currentTarget.value })} />
      <Textarea label="Details" autosize minRows={3} maxLength={4000} value={draft.detail} onChange={(event) => setDraft({ ...draft, detail: event.currentTarget.value })} />
      <TextInput label="Responsible" maxLength={120} value={draft.responsible} onChange={(event) => setDraft({ ...draft, responsible: event.currentTarget.value })} />
    </FormShell>
  );
}
