"use client";

import { useRef, useState, useTransition } from "react";
import { SubmitButton } from "@/components/submit-button";
import { addTimeOff, inviteToBook, saveAvailability, saveCalendarSettings, type CalendarResult } from "./actions";

// Submitting by hand keeps what was typed when a save fails (a form action would reset the form).
function useSubmit(action: (prev: CalendarResult, formData: FormData) => Promise<CalendarResult>, resetOnSave = false) {
  const [state, setState] = useState<CalendarResult>({ status: "idle" });
  const [pending, start] = useTransition();
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    start(async () => {
      const result = await action(state, formData);
      if (resetOnSave && result.status === "saved") form.reset();
      setState(result);
    });
  }
  const errors = state.fieldErrors ?? {};
  const invalid = (name: string) => (errors[name] ? { "aria-invalid": true as const, "aria-describedby": `${name}-error` } : {});
  const error = (name: string) =>
    errors[name] && (
      <p className="field-error" id={`${name}-error`}>
        {errors[name]}
      </p>
    );
  return { state, pending, onSubmit, invalid, error };
}

function Status({ state, saved = "Saved." }: { state: CalendarResult; saved?: string }) {
  return (
    <p role="status" className={state.status === "error" ? "field-error" : "field-hint"}>
      {state.status === "error" ? state.message : state.status === "saved" ? (state.message ?? saved) : ""}
    </p>
  );
}

// ── Settings ─────────────────────────────────────────────────────────────

export type CalendarSettings = {
  timezone: string;
  slotMinutes: number;
  bufferMinutes: number;
  minNoticeHours: number;
  bookingWindowDays: number;
  meetingUrl: string | null;
  meetingNote: string | null;
  meetingTitle: string;
  openToStudents: boolean;
};

const COMMON_ZONES = ["America/Chicago", "America/New_York", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"];

const ZONE_NAMES: Record<string, string> = {
  "America/Chicago": "Central (Austin, Chicago)",
  "America/New_York": "Eastern (New York)",
  "America/Denver": "Mountain (Denver)",
  "America/Phoenix": "Arizona (Phoenix)",
  "America/Los_Angeles": "Pacific (Los Angeles)",
  "America/Anchorage": "Alaska (Anchorage)",
  "Pacific/Honolulu": "Hawaii (Honolulu)",
};

function zoneLabel(zone: string) {
  return ZONE_NAMES[zone] ?? zone.replace(/_/g, " ");
}

export function SettingsForm({ settings, zones }: { settings: CalendarSettings; zones: string[] }) {
  const { state, pending, onSubmit, invalid, error } = useSubmit(saveCalendarSettings);
  // The zone list comes from the server, so the server render and the browser agree.
  const others = zones.filter((zone) => !COMMON_ZONES.includes(zone));
  return (
    <form onSubmit={onSubmit} className="profile-section-body" noValidate>
      <div className="field">
        <label className="check">
          <input type="checkbox" name="open_to_students" defaultChecked={settings.openToStudents} />
          Show my open times to students
        </label>
        <p className="field-hint">Any LHR member can book one from their Meetings page. Turn this off and only students you invite can book.</p>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="meeting_title">
          What students book
        </label>
        <input id="meeting_title" name="meeting_title" className="input" maxLength={80} defaultValue={settings.meetingTitle} placeholder="Coffee chat" {...invalid("meeting_title")} />
        <p className="field-hint">Coffee chat, office hours, resume review: whatever fits.</p>
        {error("meeting_title")}
      </div>
      <div className="field">
        <label className="field-label" htmlFor="timezone">
          Your timezone
        </label>
        <select id="timezone" name="timezone" className="input" defaultValue={settings.timezone} {...invalid("timezone")}>
          <optgroup label="United States">
            {COMMON_ZONES.map((zone) => (
              <option key={zone} value={zone}>
                {zoneLabel(zone)}
              </option>
            ))}
          </optgroup>
          {others.length > 0 && (
            <optgroup label="Everywhere else">
              {others.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replace(/_/g, " ")}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {error("timezone")}
      </div>
      <div className="form-row">
        <div className="field">
          <label className="field-label" htmlFor="slot_minutes">
            Meeting length
          </label>
          <select id="slot_minutes" name="slot_minutes" className="input" defaultValue={settings.slotMinutes}>
            {[15, 20, 30, 45, 60, 90].map((n) => (
              <option key={n} value={n}>
                {n} minutes
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="buffer_minutes">
            Gap between meetings
          </label>
          <select id="buffer_minutes" name="buffer_minutes" className="input" defaultValue={settings.bufferMinutes}>
            {[0, 5, 10, 15, 30, 60].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "None" : `${n} minutes`}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="form-row">
        <div className="field">
          <label className="field-label" htmlFor="min_notice_hours">
            Earliest booking
          </label>
          <select id="min_notice_hours" name="min_notice_hours" className="input" defaultValue={settings.minNoticeHours}>
            {[0, 2, 4, 12, 24, 48, 72].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "Any time" : n < 24 ? `${n} hours ahead` : `${n / 24} ${n === 24 ? "day" : "days"} ahead`}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="booking_window_days">
            Latest booking
          </label>
          <select id="booking_window_days" name="booking_window_days" className="input" defaultValue={settings.bookingWindowDays}>
            {[7, 14, 21, 30, 45, 60].map((n) => (
              <option key={n} value={n}>
                {n} days out
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="meeting_url">
          Meeting link
        </label>
        <input id="meeting_url" name="meeting_url" className="input" inputMode="url" defaultValue={settings.meetingUrl ?? ""} placeholder="zoom.us/j/123456789" {...invalid("meeting_url")} />
        <p className="field-hint">Your standing Zoom, Teams or Meet room. It goes in every calendar invite.</p>
        {error("meeting_url")}
      </div>
      <div className="field">
        <label className="field-label" htmlFor="meeting_note">
          Anything else students should know <span className="field-optional">(optional)</span>
        </label>
        <input id="meeting_note" name="meeting_note" className="input" maxLength={300} defaultValue={settings.meetingNote ?? ""} placeholder="I'll call you at the number on your resume." {...invalid("meeting_note")} />
        {error("meeting_note")}
      </div>
      <div className="member-form-foot">
        <Status state={state} />
        <SubmitButton pendingLabel="Saving" busy={pending}>
          Save settings
        </SubmitButton>
      </div>
    </form>
  );
}

// ── Weekly hours ─────────────────────────────────────────────────────────

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type HoursRow = { weekday: number; starts: string; ends: string };

export function HoursForm({ rows: initial }: { rows: HoursRow[] }) {
  const { state, pending, onSubmit } = useSubmit(saveAvailability);
  const [rows, setRows] = useState(() => initial.map((row, i) => ({ ...row, key: i })));
  const nextKey = useRef(initial.length);

  function add(weekday: number) {
    const key = nextKey.current++;
    setRows((current) => {
      const last = current.filter((row) => row.weekday === weekday).at(-1);
      // A second window on a day starts where the first ends.
      const row = { weekday, starts: last ? last.ends : "09:00", ends: last ? (last.ends < "17:00" ? "17:00" : "23:45") : "12:00", key };
      return [...current, row].sort((x, y) => x.weekday - y.weekday || x.starts.localeCompare(y.starts));
    });
  }

  return (
    <form onSubmit={onSubmit} className="profile-section-body" noValidate>
      <ul className="hours-list">
        {[1, 2, 3, 4, 5, 6, 0].map((weekday) => {
          const windows = rows.filter((row) => row.weekday === weekday);
          return (
            <li key={weekday} className="hours-day">
              <span className="hours-day-name">{WEEKDAYS[weekday]}</span>
              <div className="hours-windows">
                
                {windows.map((row) => (
                  <div key={row.key} className="hours-window">
                    <input type="hidden" name="weekday" value={weekday} />
                    <label className="sr-only" htmlFor={`starts-${row.key}`}>
                      {WEEKDAYS[weekday]} from
                    </label>
                    <input id={`starts-${row.key}`} name="starts" type="time" step={900} className="input" defaultValue={row.starts} />
                    <span aria-hidden="true">to</span>
                    <label className="sr-only" htmlFor={`ends-${row.key}`}>
                      {WEEKDAYS[weekday]} until
                    </label>
                    <input id={`ends-${row.key}`} name="ends" type="time" step={900} className="input" defaultValue={row.ends} />
                    <button type="button" className="btn btn-quiet" onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}>
                      Remove<span className="sr-only"> this window on {WEEKDAYS[weekday]}</span>
                    </button>
                  </div>
                ))}
                <button type="button" className="btn btn-quiet hours-add" onClick={() => add(weekday)}>
                  {windows.length ? "Add more hours" : "Add hours"}
                  <span className="sr-only"> on {WEEKDAYS[weekday]}</span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="member-form-foot">
        <Status state={state} />
        <SubmitButton pendingLabel="Saving" busy={pending}>
          Save hours
        </SubmitButton>
      </div>
    </form>
  );
}

// ── Time off ─────────────────────────────────────────────────────────────

export function TimeOffForm({ today }: { today: string }) {
  const { state, pending, onSubmit, invalid, error } = useSubmit(addTimeOff, true);
  return (
    <form onSubmit={onSubmit} className="inline-form timeoff-form" noValidate>
      <div className="field">
        <label className="field-label" htmlFor="first">
          First day
        </label>
        <input id="first" name="first" type="date" min={today} className="input" {...invalid("first")} />
        {error("first")}
      </div>
      <div className="field">
        <label className="field-label" htmlFor="last">
          Last day <span className="field-optional">(optional)</span>
        </label>
        <input id="last" name="last" type="date" min={today} className="input" {...invalid("last")} />
        {error("last")}
      </div>
      <div className="field">
        <label className="field-label" htmlFor="note">
          Note <span className="field-optional">(optional)</span>
        </label>
        <input id="note" name="note" className="input" maxLength={120} placeholder="Career fair" />
      </div>
      <SubmitButton variant="secondary" pendingLabel="Adding" busy={pending}>
        Add time off
      </SubmitButton>
      {state.status === "error" && state.message && (
        <p className="field-error inline-form-message" role="alert">
          {state.message}
        </p>
      )}
    </form>
  );
}

// ── Inviting a student (on their profile) ────────────────────────────────

export function InviteToBookForm({ studentId, firstName, company, jobs, minutes, defaultTitle }: { studentId: string; firstName: string; company: string; jobs: { id: string; title: string }[]; minutes: number; defaultTitle: string }) {
  const { state, pending, onSubmit, invalid, error } = useSubmit(inviteToBook);
  if (state.status === "saved") {
    return (
      <p className="notice notice-success" role="status">
        {state.message}
      </p>
    );
  }
  return (
    <form onSubmit={onSubmit} className="profile-section-body" noValidate>
      <input type="hidden" name="studentId" value={studentId} />
      <div className="field">
        <label className="field-label" htmlFor="book-title">
          Meeting
        </label>
        <input id="book-title" name="title" className="input" maxLength={120} defaultValue={defaultTitle} {...invalid("title")} />
        {error("title")}
      </div>
      {jobs.length > 0 && (
        <div className="field">
          <label className="field-label" htmlFor="book-job">
            For a post <span className="field-optional">(optional)</span>
          </label>
          <select id="book-job" name="jobId" className="input" defaultValue="">
            <option value="">Not about a particular post</option>
            {jobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.title}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field">
        <label className="field-label" htmlFor="book-message">
          Note to {firstName} <span className="field-optional">(optional)</span>
        </label>
        <textarea id="book-message" name="message" className="input" rows={3} maxLength={1000} placeholder={`Hi ${firstName}, I'd like to hear about your work on the car.`} {...invalid("message")} />
        {error("message")}
      </div>
      <p className="field-hint">
        {firstName} gets an email from {company} with your open {minutes}-minute times. If they&apos;d like to talk, they pick one and you both get a calendar invite. An unused invitation simply expires.
      </p>
      <div className="member-form-foot">
        <Status state={state} />
        <SubmitButton pendingLabel="Sending" busy={pending}>
          Send the invitation
        </SubmitButton>
      </div>
    </form>
  );
}
