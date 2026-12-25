"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { RecordDialog, type Editing } from "@/components/csr-monthly/record-dialog";
import type { CsrMonthlyData } from "@/lib/csr-monthly";
import {
  CSR_DEPARTMENT_CODE, csrAnimals, csrAreas, csrFindingCategories, csrGroundsJobTypes, formatDay, formatMonth, keysOf, monthEnd, monthName, monthsEnding, shiftMonth, type CsrArea,
} from "@/lib/csr-monthly-config";

const basePath = `/dashboard/${CSR_DEPARTMENT_CODE}`;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="button button-secondary csrm-add" onClick={onClick}><Plus size={15} aria-hidden="true" />{label}</button>;
}

/** How many patrols in a row, up to the latest, had a finding in the area. */
function currentStreak(patrols: CsrMonthlyData["patrols"], area: CsrArea) {
  let streak = 0;
  for (let index = patrols.length - 1; index >= 0; index -= 1) {
    if (!patrols[index].findings.some((finding) => finding.area === area)) break;
    streak += 1;
  }
  return streak;
}

type Edit = (editing: Editing) => void;

function PatrolSection({ patrols, onEdit }: { patrols: CsrMonthlyData["patrols"]; onEdit: Edit }) {
  const [selected, setSelected] = useState<{ patrolId: number; area: CsrArea } | null>(null);
  const areas = keysOf(csrAreas);
  const longest = areas.map((area) => ({ area, streak: currentStreak(patrols, area) })).sort((a, b) => b.streak - a.streak)[0];
  const all = patrols.flatMap((patrol) => patrol.findings);
  const types = keysOf(csrFindingCategories)
    .map((category) => ({ category, count: all.filter((finding) => finding.category === category).length }))
    .filter(({ count }) => count > 0).sort((a, b) => b.count - a.count);
  const patrol = patrols.find(({ id }) => id === selected?.patrolId);
  const details = patrol?.findings.filter(({ area }) => area === selected?.area) ?? [];

  return (
    <section className="csrm-panel">
      <div className="csrm-heading">
        <div>
          <h2>{longest.streak >= 3 ? `${csrAreas[longest.area]} has had a finding in each of the last ${longest.streak} resident patrols` : "Resident patrols"}</h2>
          <p>{plural(patrols.length, "patrol")} in six months. Select a colored cell to read it, or a date to edit the patrol.</p>
        </div>
        <AddButton label="Add patrol" onClick={() => onEdit({ kind: "patrol", row: null })} />
      </div>
      {patrols.length === 0 ? <p className="csrm-empty">No patrols recorded in these six months.</p> : (
        <div className="csrm-patrol">
          <div>
            <div className="csrm-scroll">
              <table className="csrm-heat" style={{ minWidth: 170 + patrols.length * 32 }}>
                <thead><tr>
                  <th scope="col">Area</th>
                  {patrols.map((item) => {
                    const [day, name] = formatDay(item.patrolDate).split(" ");
                    return <th scope="col" key={item.id}><button type="button" title={item.note || undefined} aria-label={`Edit patrol on ${day} ${name}`} onClick={() => onEdit({ kind: "patrol", row: item })}>{day}{item.note && "*"}<br />{name}</button></th>;
                  })}
                  <th scope="col">Total</th>
                </tr></thead>
                <tbody>
                  {areas.map((area) => (
                    <tr key={area}>
                      <th scope="row">{csrAreas[area]}</th>
                      {patrols.map((item) => {
                        const count = item.findings.filter((finding) => finding.area === area).length;
                        const pressed = selected?.patrolId === item.id && selected.area === area;
                        return <td key={item.id}>{count > 0
                          ? <button type="button" className={`csrm-cell csrm-level-${Math.min(count, 3)}`} aria-pressed={pressed} aria-label={`${csrAreas[area]}, ${formatDay(item.patrolDate)}, ${plural(count, "finding")}`} onClick={() => setSelected({ patrolId: item.id, area })}>{count}</button>
                          : <span className="csrm-cell" title="Normal"><span className="sr-only">Normal</span></span>}</td>;
                      })}
                      <td className="csrm-total">{all.filter((finding) => finding.area === area).length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="csrm-key" aria-hidden="true"><span><i />Normal</span><span><i className="csrm-level-1" />1 finding</span><span><i className="csrm-level-2" />2</span><span><i className="csrm-level-3" />3 or more</span></div>
            <div className="csrm-detail" aria-live="polite">
              {patrol && details.length > 0 && selected ? (
                <>
                  <strong>{csrAreas[selected.area]}, {formatDay(patrol.patrolDate)}</strong>
                  <ul>{details.map((finding, index) => <li key={index}>{finding.detail}{finding.action && <small>Action: {finding.action}</small>}</li>)}</ul>
                  <button type="button" className="button button-secondary" onClick={() => onEdit({ kind: "patrol", row: patrol })}>Edit patrol</button>
                </>
              ) : <p>No cell selected.</p>}
            </div>
            {patrols.some(({ note }) => note) && <ul className="csrm-notes">{patrols.filter(({ note }) => note).map(({ id, patrolDate, note }) => <li key={id}>* {formatDay(patrolDate)}: {note}</li>)}</ul>}
          </div>
          <div>
            <h3>What patrols find</h3>
            {types.length === 0 ? <p className="csrm-empty">No findings recorded.</p> : (
              <dl className="csrm-bars">
                {types.map(({ category, count }) => <div key={category}><dt>{csrFindingCategories[category]}</dt><dd><i style={{ width: `${(count / types[0].count) * 100}%` }} /><b>{count}</b></dd></div>)}
              </dl>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function SightingSection({ sightings, month, onEdit }: { sightings: CsrMonthlyData["sightings"]; month: string; onEdit: Edit }) {
  const months = monthsEnding(month, 10).map((key) => ({ key, count: sightings.filter(({ animal, sightingDate }) => animal === "DOG" && sightingDate.startsWith(key)).reduce((sum, { count }) => sum + count, 0) }));
  const peak = Math.max(1, ...months.map(({ count }) => count));
  const [previous, current] = months.slice(-2);
  const entries = sightings.filter(({ sightingDate }) => sightingDate.startsWith(month));
  return (
    <section className="csrm-panel">
      <div className="csrm-heading">
        <div>
          <h2>{current.count > 0 ? `${plural(current.count, "dog")} seen in ${monthName(month)}, ${previous.count} in ${monthName(previous.key)}` : `No dogs recorded in ${monthName(month)}`}</h2>
          <p>Dogs seen per month</p>
        </div>
        <AddButton label="Add sighting" onClick={() => onEdit({ kind: "sighting", row: null })} />
      </div>
      <ol className="csrm-columns">
        {months.map(({ key, count }) => <li key={key}><b>{count || "–"}</b><i style={{ height: `${(count / peak) * 120}px` }} /><span>{formatMonth(key, "short")}</span></li>)}
      </ol>
      {entries.length > 0 && (
        <ul className="csrm-entries" aria-label={`Sightings in ${formatMonth(month)}`}>
          {entries.map((entry) => <li key={entry.id}><button type="button" onClick={() => onEdit({ kind: "sighting", row: entry })}><time>{formatDay(entry.sightingDate)}</time><span>{plural(entry.count, csrAnimals[entry.animal].toLowerCase())}{entry.location && `, ${entry.location}`}</span></button></li>)}
        </ul>
      )}
    </section>
  );
}

function GroundsSection({ jobs, month, onEdit }: { jobs: CsrMonthlyData["jobs"]; month: string; onEdit: Edit }) {
  const months = monthsEnding(month, 6);
  const daysOf = (job: string, key: string) => new Set(jobs.filter((entry) => entry.job === job && entry.jobDate.startsWith(key)).map(({ jobDate }) => jobDate)).size;
  const deadFish = daysOf("DEAD_FISH", month);
  const entries = jobs.filter(({ jobDate }) => jobDate.startsWith(month));
  return (
    <section className="csrm-panel">
      <div className="csrm-heading">
        <div>
          <h2>{deadFish > 0 ? `Dead fish removed on ${plural(deadFish, "day")} in ${monthName(month)}, ${daysOf("DEAD_FISH", months[4])} in ${monthName(months[4])}` : "Pond and grounds work"}</h2>
          <p>Days each job was done</p>
        </div>
        <AddButton label="Add job" onClick={() => onEdit({ kind: "job", row: null })} />
      </div>
      <div className="csrm-scroll">
        <table className="csrm-heat csrm-jobs">
          <thead><tr><th scope="col">Job</th>{months.map((key) => <th scope="col" key={key}>{formatMonth(key, "short")}</th>)}</tr></thead>
          <tbody>{keysOf(csrGroundsJobTypes).map((job) => (
            <tr key={job}><th scope="row">{csrGroundsJobTypes[job]}</th>{months.map((key) => {
              const days = daysOf(job, key);
              return <td key={key}><span className={`csrm-cell${days ? ` csrm-level-${days > 3 ? 3 : days > 1 ? 2 : 1}` : ""}`}>{days || <span className="sr-only">0</span>}</span></td>;
            })}</tr>
          ))}</tbody>
        </table>
      </div>
      {entries.length > 0 && (
        <ul className="csrm-entries" aria-label={`Jobs in ${formatMonth(month)}`}>
          {entries.map((entry) => <li key={entry.id}><button type="button" onClick={() => onEdit({ kind: "job", row: entry })}><time>{formatDay(entry.jobDate)}</time><span>{csrGroundsJobTypes[entry.job]}</span></button></li>)}
        </ul>
      )}
    </section>
  );
}

export function CsrMonthly({ data, month, currentMonth, today }: { data: CsrMonthlyData; month: string; currentMonth: string; today: string }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const end = monthEnd(month);
  const isOpen = (item: CsrMonthlyData["followUps"][number]) => !item.closedDate || item.closedDate > end;
  const followUps = [...data.followUps.filter(isOpen), ...data.followUps.filter((item) => !isOpen(item))];
  const openCount = data.followUps.filter(isOpen).length;
  const photos = data.events.flatMap((event) => {
    const cover = event.photos.find(({ url }) => !/\.(mp4|webm)$/i.test(url));
    return cover ? [{ event, cover }] : [];
  });

  return (
    <main className="page-shell csrm">
      <header className="csrm-header">
        <div><h1>CSR &amp; GA overview, {formatMonth(month)}</h1><p>Select any item to edit it.</p></div>
        <nav aria-label="Month and view">
          <Link className="button button-secondary" href={`${basePath}/monthly?month=${shiftMonth(month, -1)}`} aria-label={`Previous month, ${formatMonth(shiftMonth(month, -1))}`}><ChevronLeft size={16} aria-hidden="true" />{formatMonth(shiftMonth(month, -1), "short")}</Link>
          {month !== currentMonth && <Link className="button button-secondary" href={`${basePath}/monthly`}>This month</Link>}
          <Link className="button button-secondary" href={`${basePath}/monthly?month=${shiftMonth(month, 1)}`} aria-label={`Next month, ${formatMonth(shiftMonth(month, 1))}`}>{formatMonth(shiftMonth(month, 1), "short")}<ChevronRight size={16} aria-hidden="true" /></Link>
          <Link className="button button-primary" href={`${basePath}/classic`}>Daily view</Link>
        </nav>
      </header>

      <section className="csrm-panel">
        <div className="csrm-heading"><h2>Results this month</h2><AddButton label="Add result" onClick={() => setEditing({ kind: "metric", row: null })} /></div>
        {data.metrics.length === 0 ? <p className="csrm-empty">No results yet. Add numbers such as farmers trained or trees donated.</p> : (
          <ul className="csrm-metrics">
            {data.metrics.map((metric) => (
              <li key={metric.id}><button type="button" onClick={() => setEditing({ kind: "metric", row: metric })}>
                <span>{metric.label}</span>
                <strong>{metric.value.toLocaleString("en-US")}{(metric.target || metric.unit) && <small>{metric.target ? ` of ${metric.target.toLocaleString("en-US")}` : ""}{metric.unit && ` ${metric.unit}`}</small>}</strong>
                {metric.note && <em>{metric.note}</em>}
              </button></li>
            ))}
          </ul>
        )}
      </section>

      <div className="csrm-two">
        <section className="csrm-panel">
          <div className="csrm-heading"><div><h2>Requests and repairs</h2><p>{openCount} open at the end of the month</p></div><AddButton label="Add follow-up" onClick={() => setEditing({ kind: "followUp", row: null })} /></div>
          {followUps.length === 0 ? <p className="csrm-empty">Nothing to follow up this month.</p> : (
            <ul className="csrm-list">
              {followUps.map((item) => (
                <li key={item.id} className={isOpen(item) ? undefined : "is-closed"}><button type="button" onClick={() => setEditing({ kind: "followUp", row: item })}>
                  <span><strong>{item.title}</strong>{item.detail && <small>{item.detail}</small>}</span>
                  <span className="csrm-tags">
                    {item.isSafety && <b className="csrm-tag csrm-tag-safety">Safety</b>}
                    {item.responsible && <b className="csrm-tag">{item.responsible}</b>}
                    <small>{!isOpen(item) && item.closedDate ? `Closed ${formatDay(item.closedDate)}` : item.dueDate ? `${item.dueDate < today ? "Overdue, was due" : "Due"} ${formatDay(item.dueDate)}` : `Raised ${formatDay(item.raisedDate)}`}</small>
                  </span>
                </button></li>
              ))}
            </ul>
          )}
        </section>
        <section className="csrm-panel">
          <div className="csrm-heading"><h2>CSR activities</h2><AddButton label="Add activity" onClick={() => setEditing({ kind: "event", row: null })} /></div>
          {data.events.length === 0 ? <p className="csrm-empty">No activities recorded this month.</p> : (
            <ul className="csrm-list csrm-events">
              {data.events.map((event) => (
                <li key={event.id}><button type="button" onClick={() => setEditing({ kind: "event", row: event })}>
                  <time>{event.endDate && event.endDate !== event.startDate ? `${formatDay(event.startDate)} – ${formatDay(event.endDate)}` : formatDay(event.startDate)}</time>
                  <span><strong>{event.title}</strong>{event.detail && <small>{event.detail}</small>}</span>
                </button></li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {photos.length > 0 && (
        <section className="csrm-panel">
          <div className="csrm-heading"><h2>From the field</h2></div>
          <ul className="csrm-photos">
            {photos.map(({ event, cover }) => (
              <li key={event.id}><button type="button" onClick={() => setEditing({ kind: "event", row: event })}>
                <span className="csrm-photo"><Image src={cover.url} alt="" fill sizes="(max-width: 700px) 50vw, 25vw" unoptimized /></span>
                <strong>{event.title}</strong><small>{formatDay(event.startDate)}{event.photos.length > 1 && `, ${event.photos.length} photos`}</small>
              </button></li>
            ))}
          </ul>
        </section>
      )}

      <PatrolSection patrols={data.patrols} onEdit={setEditing} />
      <div className="csrm-two">
        <SightingSection sightings={data.sightings} month={month} onEdit={setEditing} />
        <GroundsSection jobs={data.jobs} month={month} onEdit={setEditing} />
      </div>

      {editing && <RecordDialog key={`${editing.kind}-${editing.row?.id ?? "new"}`} editing={editing} month={month} today={today} onClose={() => setEditing(null)} />}
    </main>
  );
}
