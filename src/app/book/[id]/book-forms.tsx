"use client";

import { useState, useTransition } from "react";
import { SubmitButton } from "@/components/submit-button";
import type { SlotDay } from "@/lib/slot-days";
import { cancelMeeting, pickTime, type BookResult } from "./actions";

type Hidden = { id: string; as: string; t: string };

function HiddenFields({ id, as, t }: Hidden) {
  return (
    <>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="as" value={as} />
      <input type="hidden" name="t" value={t} />
    </>
  );
}

function useAction(action: (prev: BookResult, formData: FormData) => Promise<BookResult>) {
  const [state, setState] = useState<BookResult>({ status: "idle" });
  const [pending, start] = useTransition();
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    start(async () => setState(await action(state, formData)));
  }
  return { state, pending, onSubmit };
}


const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

// "2026-12-03" → its parts, worked in UTC so the browser's own timezone never shifts the day.
function parts(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d };
}
const monthKey = (key: string) => key.slice(0, 7);

// The weeks of one month as day keys, with nulls before the 1st and after the last day.
function weeksOf(month: string) {
  const { y, m } = parts(`${month}-01`);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: first }, () => null);
  for (let d = 1; d <= count; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

// Open times as a month calendar: days with times are the ones you can press; the chosen day's
// times list beside it.
export function SlotPicker({
  days,
  current,
  today,
  submitLabel,
  fields,
  action = pickTime,
}: {
  days: SlotDay[];
  current: string | null;
  today: string;
  submitLabel: string;
  fields: Record<string, string>;
  action?: (prev: BookResult, formData: FormData) => Promise<BookResult>;
}) {
  const { state, pending, onSubmit } = useAction(action);
  const [chosen, setChosen] = useState<string | null>(null);
  const [dayKey, setDayKey] = useState(() => days.find((day) => day.slots.some((slot) => slot.value === current))?.key ?? days[0]?.key);
  const months = [...new Set(days.map((d) => monthKey(d.key)))];
  const [month, setMonth] = useState(() => monthKey(dayKey ?? today));
  if (days.length === 0) {
    return <p className="notice notice-pending">No open times right now. The recruiter may be away; check back in a day or two, or reply to their email.</p>;
  }
  const byKey = new Map(days.map((d) => [d.key, d]));
  const day = byKey.get(dayKey ?? "") ?? days[0];
  const at = months.indexOf(month);
  const pick = (key: string) => {
    setDayKey(key);
    setChosen(null);
  };

  return (
    <form onSubmit={onSubmit} className="slot-form" noValidate>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div className="slot-cal-wrap">
        <div className="slot-cal">
          <div className="slot-cal-head">
            <p className="slot-cal-month" aria-live="polite">
              {MONTH.format(new Date(`${month}-01T12:00:00Z`))}
            </p>
            {months.length > 1 && (
              <div className="slot-cal-nav">
                <button type="button" className="slot-cal-step" disabled={at <= 0} onClick={() => setMonth(months[at - 1])} aria-label="Previous month">
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>
                </button>
                <button type="button" className="slot-cal-step" disabled={at >= months.length - 1} onClick={() => setMonth(months[at + 1])} aria-label="Next month">
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
                </button>
              </div>
            )}
          </div>
          <table className="slot-cal-grid">
            <thead>
              <tr>
                {WEEKDAYS.map((w) => (
                  <th key={w} scope="col">
                    <abbr title={w}>{w.slice(0, 2)}</abbr>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeksOf(month).map((week, i) => (
                <tr key={i}>
                  {week.map((key, j) => {
                    if (!key) return <td key={j} />;
                    const open = byKey.get(key);
                    const n = parts(key).d;
                    return (
                      <td key={key}>
                        {open ? (
                          <button
                            type="button"
                            className={`slot-cal-day${key === day.key ? " is-active" : ""}${key === today ? " is-today" : ""}`}
                            aria-pressed={key === day.key}
                            aria-label={`${open.label}, ${open.slots.length} open ${open.slots.length === 1 ? "time" : "times"}`}
                            onClick={() => pick(key)}
                          >
                            {n}
                          </button>
                        ) : (
                          <span className={`slot-cal-day is-closed${key === today ? " is-today" : ""}${key < today ? " is-past" : ""}`}>{n}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <fieldset className="slot-days">
          <legend className="slot-day-name">{day.label}</legend>
          <div className="slot-times">
            {day.slots.map((slot) => (
              <label key={slot.value} className={`slot${slot.value === current ? " is-current" : ""}`}>
                <input type="radio" name="slot" value={slot.value} checked={chosen === slot.value} onChange={() => setChosen(slot.value)} />
                <span>
                  {slot.label}
                  {slot.value === current && <span className="slot-current-tag"> Current</span>}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="slot-foot">
        <p role="status" className={state.status === "error" ? "field-error" : "field-hint"}>
          {state.status === "error" ? state.message : chosen ? "" : "Pick a day, then a time."}
        </p>
        <SubmitButton pendingLabel="Booking" busy={pending}>
          {submitLabel}
        </SubmitButton>
      </div>
    </form>
  );
}

export function CancelForm({ label, ...hidden }: Hidden & { label: string }) {
  const { state, pending, onSubmit } = useAction(cancelMeeting);
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  }
  return (
    <form onSubmit={onSubmit} className="cancel-form" noValidate>
      <HiddenFields {...hidden} />
      <div className="field">
        <label className="field-label" htmlFor="cancel-reason">
          Reason <span className="field-optional">(optional, they&apos;ll see it)</span>
        </label>
        <input id="cancel-reason" name="reason" className="input" maxLength={300} placeholder="I have an exam that day" />
      </div>
      <div className="member-form-foot">
        <p role="status" className="field-error">
          {state.status === "error" ? state.message : ""}
        </p>
        <button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>
          Keep it
        </button>
        <SubmitButton variant="danger" pendingLabel="Cancelling" busy={pending}>
          {label}
        </SubmitButton>
      </div>
    </form>
  );
}
