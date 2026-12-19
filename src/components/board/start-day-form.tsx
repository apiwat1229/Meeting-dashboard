"use client";

import { Checkbox, Group, NumberInput, Paper, SimpleGrid, Stack, TagsInput, Text, Title } from "@mantine/core";
import { useState } from "react";
import { startDayAction } from "@/app/board-actions";
import { FormShell, textLines, useSave, type BoardProject, type BoardTask } from "./forms";

type Row = { id: number; name: string; progress: number; yesterday: string[]; today: string[]; doneIds: number[]; tasks: BoardTask[] };

const taskFor = (tasks: BoardTask[], line: string) => tasks.find((task) => task.title === line);

// Carries on with unfinished lines. When none are left, offers the tasks in progress, or else the next one to do.
function suggestToday(lines: string[], tasks: BoardTask[], doneIds: number[]) {
  const unfinished = lines.filter((line) => {
    const task = taskFor(tasks, line);
    return !task || !doneIds.includes(task.id);
  });
  if (unfinished.length > 0) return unfinished;
  const open = tasks.filter((task) => !doneIds.includes(task.id));
  const started = open.filter((task) => task.status === "IN_PROGRESS");
  return [...new Set((started.length > 0 ? started : open.slice(0, 1)).map((task) => task.title))];
}

export function StartDayForm({ projects, tasks, previousToday, onClose }: {
  projects: BoardProject[];
  tasks: BoardTask[];
  previousToday: Record<string, string>;
  onClose: () => void;
}) {
  const { pending, error, run } = useSave(onClose);
  const [rows, setRows] = useState<Row[]>(() => projects.map((project) => {
    const ownTasks = tasks.filter((task) => task.projectId === project.id);
    const doneIds = ownTasks.filter((task) => task.status === "DONE").map((task) => task.id);
    // Yesterday always comes from the previous report, so starting the same day twice gives the same result.
    const previous = previousToday[project.projectSeriesId];
    const yesterday = textLines(previous ?? project.yesterday);
    const alreadyPlanned = previous !== undefined && project.today !== previous;
    return {
      id: project.id, name: project.name, progress: project.progress, tasks: ownTasks, doneIds, yesterday,
      today: alreadyPlanned ? textLines(project.today) : suggestToday(yesterday, ownTasks, doneIds),
    };
  }));
  const setRow = (id: number, change: Partial<Row>) => setRows((current) => current.map((row) => (row.id === id ? { ...row, ...change } : row)));

  function toggleDone(row: Row, task: BoardTask, done: boolean) {
    const doneIds = done ? [...row.doneIds, task.id] : row.doneIds.filter((id) => id !== task.id);
    const others = row.today.filter((line) => line !== task.title);
    const today = !done ? [...others, task.title] : others.length > 0 ? others : suggestToday([], row.tasks, doneIds);
    setRow(row.id, { doneIds, today });
  }

  function submit() {
    void run(() => startDayAction({
      projects: rows.map((row) => ({
        id: row.id,
        progress: row.progress,
        yesterday: row.yesterday,
        today: row.today,
        doneTaskIds: row.tasks.filter((task) => task.status !== "DONE" && row.doneIds.includes(task.id)).map((task) => task.id),
        reopenedTaskIds: row.tasks.filter((task) => task.status === "DONE" && !row.doneIds.includes(task.id)).map((task) => task.id),
      })),
    }));
  }

  return (
    <FormShell saveLabel="Start day" pending={pending} error={error} disabled={rows.length === 0} onSubmit={submit} onCancel={onClose}>
      <Text>Tick what was finished yesterday, then check the plan for today.</Text>
      {rows.length === 0 && <Text c="dimmed">No open projects</Text>}
      {rows.map((row) => (
        <Paper key={row.id} withBorder p="md">
          <Group justify="space-between" mb="sm">
            <Title order={3} fz={18}>{row.name}</Title>
            <Group gap="xs">
              <Text size="sm">Progress</Text>
              <NumberInput aria-label={`${row.name} progress`} w={90} suffix="%" min={0} max={99} allowDecimal={false} clampBehavior="strict" value={row.progress} onChange={(value) => setRow(row.id, { progress: Number(value) || 0 })} />
            </Group>
          </Group>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <Stack gap={8}>
              <Text size="sm" fw={500}>Yesterday</Text>
              {row.yesterday.length === 0 && <Text c="dimmed">Nothing was planned</Text>}
              {row.yesterday.map((line) => {
                const task = taskFor(row.tasks, line);
                return task
                  ? <Checkbox key={line} label={line} checked={row.doneIds.includes(task.id)} onChange={(event) => toggleDone(row, task, event.currentTarget.checked)} />
                  : <Text key={line} size="sm">{line}</Text>;
              })}
            </Stack>
            <TagsInput label="Today" placeholder="Choose a task, or type and press Enter" splitChars={[]} acceptValueOnBlur data={[...new Set(row.tasks.filter((task) => !row.doneIds.includes(task.id)).map((task) => task.title))]} value={row.today} onChange={(today) => setRow(row.id, { today })} />
          </SimpleGrid>
        </Paper>
      ))}
    </FormShell>
  );
}
