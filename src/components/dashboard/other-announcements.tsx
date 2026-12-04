"use client";

import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { deleteAnnouncementAction, saveAnnouncementAction } from "@/app/announcement-actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ContextMenu } from "@/components/ui/context-menu";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { dashboardSectionNumbers } from "@/lib/dashboard-section-numbers";

type Announcement = { id: number; topic: string; detail: string; responsible: string };

// Lines starting with "*" or "-" become bullets; a leading "Label:" is emphasised.
function AnnouncementDetail({ detail }: { detail: string }) {
  return (
    <div className="announcement-detail">
      {detail.split("\n").filter((line) => line.trim()).map((line, index) => {
        const bullet = /^\s*[*\-•]\s+/.test(line);
        const text = line.replace(/^\s*[*\-•]\s+/, "").trim();
        const labelled = /^([^:]{1,40}):\s+(.*)$/.exec(text);
        return (
          <p key={index} className={bullet ? "announcement-bullet" : undefined}>
            {labelled ? <><strong>{labelled[1]}:</strong> {labelled[2]}</> : text}
          </p>
        );
      })}
    </div>
  );
}

export function OtherAnnouncements({ announcements }: { announcements: Announcement[] }) {
  const router = useRouter();
  // null = closed, "new" = adding, otherwise the announcement being edited
  const [editing, setEditing] = useState<Announcement | "new" | null>(null);
  const [pending, setPending] = useState(false);
  const [viewing, setViewing] = useState<Announcement | null>(null);
  const current = editing && editing !== "new" ? editing : null;

  async function run(action: () => Promise<{ ok: boolean; message: string }>) {
    setPending(true);
    try {
      const result = await action();
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      setEditing(null);
      setViewing(null);
      router.refresh();
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    void run(() => saveAnnouncementAction(formData));
  }

  function remove(announcement: Announcement) {
    if (pending || !window.confirm(`Delete "${announcement.topic}"?`)) return;
    void run(() => deleteAnnouncementAction(announcement.id));
  }

  return (
    <>
      <Card className="summary-card summary-other-card">
        <div className="announcement-header">
          <strong className="summary-breakdown-title">{dashboardSectionNumbers.other}. Other</strong>
          <button type="button" className="announcement-add" aria-label="Add announcement" title="Add announcement" onClick={() => setEditing("new")}>
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
        {announcements.length === 0 ? (
          <p className="announcement-empty">No announcements</p>
        ) : (
          <ul className="announcement-list">
            {announcements.map((announcement, index) => (
              <ContextMenu
                as="li"
                role="listitem"
                className="announcement-item"
                key={announcement.id}
                ariaLabel={`${announcement.topic}. Click to view details or right-click for actions.`}
                ariaHasPopup="dialog"
                onActivate={() => setViewing(announcement)}
                onEdit={() => setEditing(announcement)}
                onDelete={() => remove(announcement)}
              >
                <h4>{dashboardSectionNumbers.other}.{index + 1} {announcement.topic}</h4>
              </ContextMenu>
            ))}
          </ul>
        )}
      </Card>

      <Dialog open={viewing !== null} onOpenChange={(open) => { if (!open && !pending) setViewing(null); }}>
        <DialogContent className="detail-dialog-content announcement-dialog">
          {viewing && (
            <>
              <div className="detail-dialog-header">
                <div>
                  <DialogTitle>{viewing.topic}</DialogTitle>
                  <DialogDescription>{viewing.responsible ? `Responsible: ${viewing.responsible}` : "Announcement"}</DialogDescription>
                </div>
                <DialogClose className="icon-button project-tasks-close" aria-label="Close announcement"><X size={17} /></DialogClose>
              </div>
              <div className="announcement-view">
                {viewing.detail ? <AnnouncementDetail detail={viewing.detail} /> : <p className="announcement-empty">No details</p>}
                <div className="announcement-actions">
                  <button type="button" className="announcement-delete" onClick={() => remove(viewing)} disabled={pending}>Delete</button>
                  <Button type="button" onClick={() => { setEditing(viewing); setViewing(null); }} disabled={pending}>Edit</Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open && !pending) setEditing(null); }}>
        <DialogContent className="detail-dialog-content announcement-dialog">
          <div className="detail-dialog-header">
            <div>
              <DialogTitle>{current ? "Edit announcement" : "New announcement"}</DialogTitle>
              <DialogDescription>Start a line with * or - to show it as a bullet.</DialogDescription>
            </div>
            <DialogClose className="icon-button project-tasks-close" aria-label="Close announcement"><X size={17} /></DialogClose>
          </div>
          <form onSubmit={save} className="announcement-form" key={current?.id ?? "new"}>
            {current && <input type="hidden" name="id" value={current.id} />}
            <label className="field-label">Topic
              <Input name="topic" required maxLength={180} defaultValue={current?.topic ?? ""} />
            </label>
            <label className="field-label">Details
              <Textarea name="detail" rows={9} maxLength={4000} defaultValue={current?.detail ?? ""} placeholder={"* Schedule: ...\n* Activity: ...\n* Service Impact: ..."} />
            </label>
            <label className="field-label">Responsible
              <Input name="responsible" maxLength={120} defaultValue={current?.responsible ?? ""} placeholder="IT Department" />
            </label>
            <div className="announcement-actions">
              {current && <button type="button" className="announcement-delete" onClick={() => remove(current)} disabled={pending}>Delete</button>}
              <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
