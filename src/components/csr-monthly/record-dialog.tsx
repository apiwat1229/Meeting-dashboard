"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Plus, Trash2, X } from "lucide-react";
import { deleteCsrRecordAction, saveCsrRecordAction } from "@/app/csr-monthly-actions";
import { MediaFilePicker, currentReportDateKey, uploadMediaFiles } from "@/components/dashboard/media-file-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import type { CsrMonthlyData } from "@/lib/csr-monthly";
import { csrAnimals, csrAreas, csrFindingCategories, csrGroundsJobTypes, keysOf, monthEnd, monthStart, type CsrArea, type CsrFindingCategory } from "@/lib/csr-monthly-config";

type RowOf<K extends keyof CsrMonthlyData> = CsrMonthlyData[K][number];
export type Editing =
  | { kind: "metric"; row: RowOf<"metrics"> | null }
  | { kind: "event"; row: RowOf<"events"> | null }
  | { kind: "followUp"; row: RowOf<"followUps"> | null }
  | { kind: "patrol"; row: RowOf<"patrols"> | null }
  | { kind: "sighting"; row: RowOf<"sightings"> | null }
  | { kind: "job"; row: RowOf<"jobs"> | null };

const names: Record<Editing["kind"], string> = {
  metric: "result", event: "activity", followUp: "follow-up", patrol: "resident patrol", sighting: "animal sighting", job: "grounds job",
};

type Field = {
  name: string;
  label: string;
  type?: "text" | "textarea" | "date" | "number";
  value?: string | number | null;
  max?: number;
  min?: number;
  required?: boolean;
  options?: Record<string, string>;
};

function FormField({ name, label, type = "text", value, max, min, required, options }: Field) {
  const shared = { name, required, defaultValue: value ?? "" };
  return (
    <label className={`field-label${type === "textarea" ? " csrm-wide" : ""}`}>
      <span>{label}{!required && <em> (optional)</em>}</span>
      {options
        ? <select className="ui-input" {...shared}>{Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select>
        : type === "textarea"
          ? <Textarea rows={3} maxLength={max} {...shared} />
          : <Input type={type} min={min} step={type === "number" ? 1 : undefined} maxLength={max} {...shared} />}
    </label>
  );
}

function fieldsFor(editing: Editing, defaultDay: string): Field[] {
  switch (editing.kind) {
    case "metric": {
      const { row } = editing;
      return [
        { name: "label", label: "Result name", value: row?.label, max: 80, required: true },
        { name: "value", label: "Number", type: "number", min: 0, value: row?.value, required: true },
        { name: "target", label: "Out of", type: "number", min: 1, value: row?.target },
        { name: "unit", label: "Unit", value: row?.unit, max: 20 },
        { name: "note", label: "Note", value: row?.note, max: 160 },
        { name: "sortOrder", label: "Position", type: "number", min: 0, value: row?.sortOrder ?? 0, required: true },
      ];
    }
    case "event": {
      const { row } = editing;
      return [
        { name: "title", label: "Title", value: row?.title, max: 180, required: true },
        { name: "startDate", label: "Date", type: "date", value: row?.startDate ?? defaultDay, required: true },
        { name: "endDate", label: "End date", type: "date", value: row?.endDate },
        { name: "detail", label: "Result or detail", type: "textarea", value: row?.detail, max: 4000 },
      ];
    }
    case "followUp": {
      const { row } = editing;
      return [
        { name: "title", label: "Title", value: row?.title, max: 180, required: true },
        { name: "responsible", label: "Responsible", value: row?.responsible, max: 120 },
        { name: "raisedDate", label: "Raised", type: "date", value: row?.raisedDate ?? defaultDay, required: true },
        { name: "dueDate", label: "Due", type: "date", value: row?.dueDate },
        { name: "closedDate", label: "Closed", type: "date", value: row?.closedDate },
        { name: "detail", label: "Detail or next step", type: "textarea", value: row?.detail, max: 4000 },
      ];
    }
    case "patrol": {
      const { row } = editing;
      return [
        { name: "patrolDate", label: "Patrol date", type: "date", value: row?.patrolDate ?? defaultDay, required: true },
        { name: "note", label: "Note", value: row?.note, max: 240 },
      ];
    }
    case "sighting": {
      const { row } = editing;
      return [
        { name: "sightingDate", label: "Date", type: "date", value: row?.sightingDate ?? defaultDay, required: true },
        { name: "animal", label: "Animal", options: csrAnimals, value: row?.animal ?? "DOG", required: true },
        { name: "count", label: "How many", type: "number", min: 1, value: row?.count ?? 1, required: true },
        { name: "location", label: "Location", value: row?.location, max: 120 },
        { name: "note", label: "What was done", type: "textarea", value: row?.note, max: 500 },
      ];
    }
    case "job": {
      const { row } = editing;
      return [
        { name: "jobDate", label: "Date", type: "date", value: row?.jobDate ?? defaultDay, required: true },
        { name: "job", label: "Job", options: csrGroundsJobTypes, value: row?.job ?? "POND_WATER", required: true },
        { name: "note", label: "Note", type: "textarea", value: row?.note, max: 500 },
      ];
    }
  }
}

type FindingDraft = { key: number; area: CsrArea; category: CsrFindingCategory; detail: string; action: string };

function FindingsEditor({ findings, onChange }: { findings: FindingDraft[]; onChange: (findings: FindingDraft[]) => void }) {
  const update = (key: number, change: Partial<FindingDraft>) => onChange(findings.map((finding) => finding.key === key ? { ...finding, ...change } : finding));
  const add = () => onChange([...findings, { key: Math.max(0, ...findings.map(({ key }) => key)) + 1, area: "ZONE_1", category: "WASTE", detail: "", action: "" }]);
  return (
    <fieldset className="csrm-findings">
      <legend>Findings</legend>
      <p>Areas without a finding are recorded as normal.</p>
      {findings.map((finding, index) => (
        <div className="csrm-finding" key={finding.key} role="group" aria-label={`Finding ${index + 1}`}>
          <label className="field-label">Area
            <select className="ui-input" value={finding.area} onChange={(event) => update(finding.key, { area: event.target.value as CsrArea })}>
              {keysOf(csrAreas).map((key) => <option key={key} value={key}>{csrAreas[key]}</option>)}
            </select>
          </label>
          <label className="field-label">Type
            <select className="ui-input" value={finding.category} onChange={(event) => update(finding.key, { category: event.target.value as CsrFindingCategory })}>
              {keysOf(csrFindingCategories).map((key) => <option key={key} value={key}>{csrFindingCategories[key]}</option>)}
            </select>
          </label>
          <Button type="button" variant="ghost" aria-label={`Remove finding ${index + 1}`} onClick={() => onChange(findings.filter(({ key }) => key !== finding.key))}><Trash2 size={15} aria-hidden="true" /></Button>
          <label className="field-label csrm-wide">What was found
            <Input value={finding.detail} required maxLength={500} onChange={(event) => update(finding.key, { detail: event.target.value })} />
          </label>
          <label className="field-label csrm-wide"><span>Action <em>(optional)</em></span>
            <Input value={finding.action} maxLength={500} onChange={(event) => update(finding.key, { action: event.target.value })} />
          </label>
        </div>
      ))}
      <Button type="button" variant="secondary" onClick={add}><Plus size={15} aria-hidden="true" />Add finding</Button>
    </fieldset>
  );
}

export function RecordDialog({ editing, month, today, onClose }: { editing: Editing; month: string; today: string; onClose: () => void }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [photos, setPhotos] = useState(editing.kind === "event" ? editing.row?.photos ?? [] : []);
  const [findings, setFindings] = useState<FindingDraft[]>(() => editing.kind === "patrol" ? (editing.row?.findings ?? []).map((finding, key) => ({ ...finding, key })) : []);
  const { kind, row } = editing;
  const defaultDay = today.startsWith(month) ? today : today < monthStart(month) ? monthStart(month) : monthEnd(month);

  async function run(work: () => Promise<boolean>) {
    if (pending) return;
    setPending(true);
    try {
      const finished = await work();
      router.refresh();
      if (finished) onClose();
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    if (row) formData.set("id", String(row.id));
    if (kind === "metric") formData.set("month", month);
    if (kind === "patrol") formData.set("findings", JSON.stringify(findings.map(({ area, category, detail, action }) => ({ area, category, detail, action }))));
    void run(async () => {
      const result = await saveCsrRecordAction(kind, formData);
      if (!result.ok) {
        toast.error(result.message);
        return false;
      }
      if (files.length > 0) {
        const { failed } = await uploadMediaFiles("csrEvent", result.id, files);
        // The activity itself is saved, so close instead of risking a second copy on retry.
        if (failed.length > 0) {
          toast.error(`Activity saved, but ${failed.length} photo(s) were not. ${failed[0].message}`);
          return true;
        }
      }
      toast.success(result.message);
      return true;
    });
  }

  function remove() {
    if (!row || !window.confirm(`Delete this ${names[kind]}? This cannot be undone.`)) return;
    void run(async () => {
      const result = await deleteCsrRecordAction(kind, row.id);
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
      return result.ok;
    });
  }

  function removePhoto(photoId: number) {
    if (!row || !window.confirm("Delete this photo? This cannot be undone.")) return;
    void run(async () => {
      const formData = new FormData();
      formData.set("entityType", "csrEvent");
      formData.set("entityId", String(row.id));
      formData.set("reportDate", currentReportDateKey());
      formData.set("attachmentId", String(photoId));
      formData.set("remove", "true");
      const response = await fetch("/api/images", { method: "POST", body: formData });
      if (response.ok) setPhotos((current) => current.filter(({ id }) => id !== photoId));
      else toast.error("Could not delete the photo.");
      return false;
    });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose(); }}>
      <DialogContent className="detail-dialog-content">
        <div className="detail-dialog-header">
          <div>
            <DialogTitle>{row ? "Edit" : "Add"} {names[kind]}</DialogTitle>
            <DialogDescription>{kind === "followUp" ? "Set a closed date when the work is finished." : "Changes appear on the monthly overview."}</DialogDescription>
          </div>
          <DialogClose className="icon-button" aria-label="Close" disabled={pending}><X size={17} aria-hidden="true" /></DialogClose>
        </div>
        <form className="csrm-form" onSubmit={save}>
          {fieldsFor(editing, defaultDay).map((field) => <FormField key={field.name} {...field} />)}
          {editing.kind === "followUp" && <label className="csrm-check csrm-wide"><input type="checkbox" name="isSafety" defaultChecked={editing.row?.isSafety} />Safety risk</label>}
          {kind === "patrol" && <FindingsEditor findings={findings} onChange={setFindings} />}
          {kind === "event" && (
            <div className="csrm-wide">
              {photos.length > 0 && (
                <ul className="csrm-photo-edit">
                  {photos.map((photo, index) => (
                    <li key={photo.id}>
                      <Image src={photo.url} alt={`Photo ${index + 1}`} fill sizes="160px" unoptimized />
                      <button type="button" onClick={() => removePhoto(photo.id)} disabled={pending} aria-label={`Delete photo ${index + 1}`}><Trash2 size={14} aria-hidden="true" /></button>
                    </li>
                  ))}
                </ul>
              )}
              <MediaFilePicker files={files} pending={pending} onFilesChange={setFiles} label="New photos" imagesOnly />
            </div>
          )}
          <div className="csrm-form-actions">
            {row && <Button type="button" variant="danger" onClick={remove} disabled={pending}>Delete</Button>}
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
