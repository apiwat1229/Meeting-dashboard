"use client";

import { ActionIcon, Box, Button, FileInput, Group, Image, Paper, SimpleGrid, Stack, Switch, Text, Textarea, TextInput, Title } from "@mantine/core";
import { DatePickerInput, TimePicker } from "@mantine/dates";
import { ImagePlus, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveCctvOperationsAction } from "@/app/actions";
import { formatCctvDate, type CctvMediaAttachment, type CctvMeeting } from "@/lib/cctv-operations";
import { FormShell, textLines, useSave, type BoardData } from "./forms";

export type BoardCase = BoardData["cctvMeetingCases"][number];
type CaseDraft = Pick<BoardCase, "id" | "title" | "detail" | "meetingDate" | "status" | "media"> & { files: File[] };
type MeetingDraft = Omit<CctvMeeting, "date"> & { date: string | null };

const maxPhotos = 20;
const maxPhotoBytes = 5 * 1024 * 1024;
// crypto.randomUUID is missing when the site is opened over plain HTTP.
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

async function uploadPhoto(file: File, reportDate: string): Promise<CctvMediaAttachment> {
  const formData = new FormData();
  formData.set("entityType", "cctv");
  formData.set("entityId", reportDate);
  formData.set("reportDate", reportDate);
  formData.set("imagesOnly", "true");
  formData.set("file", file);
  const response = await fetch("/api/images", { method: "POST", body: formData });
  const result = await response.json() as { ok?: boolean; message?: string; attachment?: CctvMediaAttachment };
  if (!response.ok || !result.attachment) throw new Error(result.message ?? "The photo could not be uploaded.");
  return result.attachment;
}

async function discardPhoto(attachment: CctvMediaAttachment, reportDate: string) {
  const formData = new FormData();
  formData.set("entityType", "cctv");
  formData.set("entityId", reportDate);
  formData.set("reportDate", reportDate);
  formData.set("remove", "true");
  formData.set("attachmentId", String(attachment.id));
  await fetch("/api/images", { method: "POST", body: formData }).catch(() => undefined);
}

export function MeetingsForm({ settings, meetingCases, reportDate, onClose }: {
  settings: BoardData["settings"];
  meetingCases: BoardCase[];
  reportDate: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const { pending, error, run } = useSave(onClose);
  const [meetingVisible, setMeetingVisible] = useState(settings.cctvMeetingVisible);
  const [casesVisible, setCasesVisible] = useState(settings.cctvMeetingCasesVisible);
  const [meetings, setMeetings] = useState<MeetingDraft[]>(settings.cctvMeetings);
  const [cases, setCases] = useState<CaseDraft[]>(() => meetingCases.map(({ id, title, detail, meetingDate, status, media }) => ({ id, title, detail, meetingDate, status, media, files: [] })));
  const setMeeting = (id: string, change: Partial<MeetingDraft>) => setMeetings((current) => current.map((meeting) => (meeting.id === id ? { ...meeting, ...change } : meeting)));
  const setCase = (id: string, change: Partial<CaseDraft>) => setCases((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)));
  const photoError = (item: CaseDraft) => item.media.length + item.files.length > maxPhotos ? `Up to ${maxPhotos} photos per case`
    : item.files.some((file) => file.size > maxPhotoBytes) ? "Each photo must be 5 MB or smaller" : undefined;
  const timeError = (meeting: MeetingDraft) => !meeting.startTime || !meeting.endTime ? "Enter a time" : meeting.endTime <= meeting.startTime ? "Must be after the start" : undefined;
  const invalid = meetings.some((meeting) => !meeting.date || timeError(meeting)) || cases.some((item) => !item.title.trim() || photoError(item));

  function store(caseList: CaseDraft[]) {
    const formData = new FormData();
    formData.set("cctvOperations", JSON.stringify({
      // Recorder details are edited in the classic view and are passed through unchanged.
      recorderItems: settings.cctvRecorderItems,
      meetings,
      meetingVisible,
      meetingCasesVisible: casesVisible,
      meetingCases: caseList.map(({ files: _files, ...item }) => item),
    }));
    return saveCctvOperationsAction(formData);
  }

  // The text is saved first, so a photo that fails to upload never costs what was typed.
  async function save() {
    const saved = await store(cases);
    if (!saved.ok) return { ok: false, message: "Could not save the meetings. Check the dates and times, then try again." };
    if (cases.every((item) => item.files.length === 0)) return { ok: true, message: "Meetings and cases saved." };

    const failures: string[] = [];
    const uploaded: CctvMediaAttachment[] = [];
    const next: CaseDraft[] = [];
    for (const item of cases) {
      const media = [...item.media];
      const files: File[] = [];
      for (const file of item.files) {
        try {
          const attachment = await uploadPhoto(file, reportDate);
          uploaded.push(attachment);
          media.push(attachment);
        } catch (uploadError) {
          files.push(file);
          failures.push(`${file.name}: ${uploadError instanceof Error ? uploadError.message : "upload failed"}`);
        }
      }
      next.push({ ...item, media, files });
    }
    if (uploaded.length > 0 && !(await store(next)).ok) {
      await Promise.all(uploaded.map((attachment) => discardPhoto(attachment, reportDate)));
      router.refresh();
      return { ok: false, message: "The text was saved, but the photos were not. Try saving again." };
    }
    setCases(next);
    if (failures.length === 0) return { ok: true, message: "Meetings and cases saved." };
    router.refresh();
    return { ok: false, message: `Everything else was saved. These photos were not: ${failures.join("; ")}` };
  }

  return (
    <FormShell saveLabel="Save" pending={pending} error={error} disabled={invalid} onSubmit={() => void run(save)} onCancel={onClose}>
      <Group justify="space-between">
        <Title order={3} fz={18}>Meetings</Title>
        <Group>
          <Switch label="Show on dashboard" checked={meetingVisible} onChange={(event) => setMeetingVisible(event.currentTarget.checked)} />
          <Button variant="light" size="xs" leftSection={<Plus size={15} />} onClick={() => setMeetings([...meetings, { id: newId("meeting"), date: null, startTime: "13:00", endTime: "15:00", members: "" }])}>Add meeting</Button>
        </Group>
      </Group>
      {meetings.length === 0 && <Text c="dimmed">No meetings</Text>}
      {meetings.map((meeting) => (
        <Group key={meeting.id} gap="sm" align="flex-start">
          <DatePickerInput label="Date" required placeholder="Choose a date" valueFormat="D MMM YYYY" w={160} value={meeting.date} onChange={(date) => setMeeting(meeting.id, { date })} />
          <TimePicker label="Start" format="24h" withDropdown w={130} value={meeting.startTime} onChange={(startTime) => setMeeting(meeting.id, { startTime: startTime.slice(0, 5) })} />
          <TimePicker label="End" format="24h" withDropdown w={130} value={meeting.endTime} onChange={(endTime) => setMeeting(meeting.id, { endTime: endTime.slice(0, 5) })} error={timeError(meeting)} />
          <Textarea label="Members" autosize minRows={1} maxLength={1000} value={meeting.members} onChange={(event) => setMeeting(meeting.id, { members: event.currentTarget.value })} style={{ flex: "1 1 240px" }} />
          <ActionIcon variant="subtle" color="red" mt={30} aria-label="Delete meeting" onClick={() => setMeetings(meetings.filter((item) => item.id !== meeting.id))}><Trash2 size={17} /></ActionIcon>
        </Group>
      ))}

      <Group justify="space-between" mt="sm">
        <Title order={3} fz={18}>Cases</Title>
        <Group>
          <Switch label="Show on dashboard" checked={casesVisible} onChange={(event) => setCasesVisible(event.currentTarget.checked)} />
          <Button variant="light" size="xs" leftSection={<Plus size={15} />} disabled={cases.length >= 100} onClick={() => setCases([...cases, { id: newId("case"), title: "", detail: "", meetingDate: null, status: "IN_PROGRESS", media: [], files: [] }])}>Add case</Button>
        </Group>
      </Group>
      {cases.length === 0 && <Text c="dimmed">No cases</Text>}
      {cases.map((item, index) => (
        <Paper key={item.id} withBorder p="md">
          <Stack gap="sm">
            <Group gap="sm" align="flex-start">
              <TextInput label={`Case ${index + 1}`} required maxLength={180} value={item.title} onChange={(event) => setCase(item.id, { title: event.currentTarget.value })} style={{ flex: "1 1 320px" }} />
              <DatePickerInput label="Meeting date" clearable placeholder="Not set" valueFormat="D MMM YYYY" w={170} value={item.meetingDate} onChange={(meetingDate) => setCase(item.id, { meetingDate })} />
              <ActionIcon variant="subtle" color="red" mt={30} aria-label={`Delete case ${index + 1}`} onClick={() => { if (item.media.length === 0 || window.confirm("This case has photos. They are deleted with it when you save.")) setCases(cases.filter((other) => other.id !== item.id)); }}><Trash2 size={17} /></ActionIcon>
            </Group>
            <Textarea label="Details" autosize minRows={2} maxLength={4000} value={item.detail} onChange={(event) => setCase(item.id, { detail: event.currentTarget.value })} />
            {item.media.length > 0 && (
              <Group gap="sm">
                {item.media.map((photo, photoIndex) => (
                  <Box key={photo.id} pos="relative">
                    <Image src={photo.url} alt={`Case ${index + 1}, photo ${photoIndex + 1}`} w={120} h={84} fit="cover" radius="sm" />
                    <ActionIcon size="sm" color="red" pos="absolute" top={4} right={4} aria-label={`Remove photo ${photoIndex + 1}`} onClick={() => setCase(item.id, { media: item.media.filter((other) => other.id !== photo.id) })}><X size={14} /></ActionIcon>
                  </Box>
                ))}
              </Group>
            )}
            <FileInput label="Add photos" placeholder="Choose JPG, PNG, WebP or GIF" leftSection={<ImagePlus size={16} />} multiple clearable accept="image/jpeg,image/png,image/webp,image/gif" value={item.files} onChange={(files) => setCase(item.id, { files })} error={photoError(item)} />
          </Stack>
        </Paper>
      ))}
    </FormShell>
  );
}

export function CaseDetails({ meetingCase }: { meetingCase: BoardCase }) {
  return (
    <Stack gap="md">
      <Text fz={20} fw={700} lh={1.4}>{meetingCase.title}</Text>
      {meetingCase.meetingDate && <Text c="dimmed">Meeting {formatCctvDate(meetingCase.meetingDate)}</Text>}
      {textLines(meetingCase.detail).map((line, index) => <Text key={index} fz={18}>{line}</Text>)}
      {meetingCase.media.length > 0 && (
        <SimpleGrid cols={{ base: 1, sm: meetingCase.media.length === 1 ? 1 : 2 }}>
          {meetingCase.media.map((photo, index) => (
            <a key={photo.id} href={photo.url} target="_blank" rel="noreferrer" aria-label={`Open photo ${index + 1} in a new tab`}>
              <Image src={photo.url} alt={`Photo ${index + 1}`} mah="60vh" fit="contain" radius="sm" />
            </a>
          ))}
        </SimpleGrid>
      )}
      {!meetingCase.detail.trim() && meetingCase.media.length === 0 && <Text c="dimmed">No details or photos</Text>}
    </Stack>
  );
}
