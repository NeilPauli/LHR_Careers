"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { SubmitButton } from "@/components/submit-button";
import { addToShortlist, createShortlist, renameShortlist, saveEntryNote, shareShortlist, type ShortlistResult } from "./actions";

// Submitting by hand keeps what was typed when a save fails.
function useSubmit(action: (prev: ShortlistResult, formData: FormData) => Promise<ShortlistResult>, resetOnSave = false) {
  const [state, setState] = useState<ShortlistResult>({ status: "idle" });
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

export function NewShortlistForm() {
  const { state, pending, onSubmit, invalid, error } = useSubmit(createShortlist);
  return (
    <form onSubmit={onSubmit} className="inline-form inline-form-one" noValidate>
      <div className="field">
        <label className="field-label" htmlFor="list-name">
          New list
        </label>
        <input id="list-name" name="name" className="input" maxLength={80} placeholder="Summer 2027 interns" autoComplete="off" {...invalid("name")} />
        {error("name")}
      </div>
      <SubmitButton pendingLabel="Creating" busy={pending}>
        Create list
      </SubmitButton>
      {state.status === "error" && state.message && (
        <p className="field-error inline-form-message" role="alert">
          {state.message}
        </p>
      )}
    </form>
  );
}

export function RenameForm({ listId, name }: { listId: string; name: string }) {
  const { state, pending, onSubmit, invalid, error } = useSubmit(renameShortlist);
  return (
    <form onSubmit={onSubmit} className="inline-form inline-form-one" noValidate>
      <input type="hidden" name="listId" value={listId} />
      <div className="field">
        <label className="field-label" htmlFor="rename">
          Name
        </label>
        <input id="rename" name="name" className="input" maxLength={80} defaultValue={name} {...invalid("name")} />
        {error("name")}
      </div>
      <SubmitButton variant="secondary" pendingLabel="Saving" busy={pending}>
        Rename
      </SubmitButton>
      <p className={`inline-form-message ${state.status === "error" ? "field-error" : "field-hint"}`} role="status">
        {state.status === "error" ? state.message : state.status === "saved" ? "Saved." : ""}
      </p>
    </form>
  );
}

export function NoteForm({ listId, studentId, note, name }: { listId: string; studentId: string; note: string | null; name: string }) {
  const { state, pending, onSubmit } = useSubmit(saveEntryNote);
  const field = `note-${studentId}`;
  return (
    <form onSubmit={onSubmit} className="entry-note" noValidate>
      <input type="hidden" name="listId" value={listId} />
      <input type="hidden" name="studentId" value={studentId} />
      <label className="sr-only" htmlFor={field}>
        Note on {name}
      </label>
      <textarea id={field} name="note" className="input" rows={2} maxLength={500} defaultValue={note ?? ""} placeholder="Why they're on the list" />
      <div className="entry-note-foot">
        <span role="status" className={state.status === "error" ? "field-error" : "field-hint"}>
          {state.status === "error" ? state.message : state.status === "saved" ? "Saved." : ""}
        </span>
        <SubmitButton variant="secondary" pendingLabel="Saving" busy={pending}>
          Save note<span className="sr-only"> on {name}</span>
        </SubmitButton>
      </div>
    </form>
  );
}

export function ShareForm({ listId, domain }: { listId: string; domain: string }) {
  const { state, pending, onSubmit, invalid, error } = useSubmit(shareShortlist, true);
  return (
    <form onSubmit={onSubmit} className="profile-section-body" noValidate>
      <input type="hidden" name="listId" value={listId} />
      <div className="field">
        <label className="field-label" htmlFor="share-email">
          Colleague&apos;s email
        </label>
        <input id="share-email" name="email" type="email" className="input" placeholder={`hiring.manager@${domain}`} autoComplete="off" {...invalid("email")} />
        <p className="field-hint">Anyone at @{domain}. They don&apos;t need an account.</p>
        {error("email")}
      </div>
      <div className="field">
        <label className="field-label" htmlFor="share-note">
          Note <span className="field-optional">(optional)</span>
        </label>
        <textarea id="share-note" name="note" className="input" rows={2} maxLength={500} placeholder="These four stood out for the controls role." {...invalid("note")} />
        {error("note")}
      </div>
      <div className="member-form-foot">
        <p role="status" className={state.status === "error" ? "field-error" : "field-hint"}>
          {state.status === "error" ? state.message : state.status === "saved" ? state.message : ""}
        </p>
        <SubmitButton pendingLabel="Sharing" busy={pending}>
          Share the list
        </SubmitButton>
      </div>
    </form>
  );
}

// On a student's page.
export function AddToShortlistForm({ studentId, firstName, lists }: { studentId: string; firstName: string; lists: { id: string; name: string; has: boolean }[] }) {
  const { state, pending, onSubmit, invalid, error } = useSubmit(addToShortlist);
  const [choice, setChoice] = useState(lists.find((list) => !list.has)?.id ?? "new");
  const added = state.status === "saved" ? lists.find((list) => list.id === state.message) : undefined;
  return (
    <form onSubmit={onSubmit} className="profile-section-body" noValidate>
      <input type="hidden" name="studentId" value={studentId} />
      <div className="field">
        <label className="field-label" htmlFor="add-list">
          List
        </label>
        <select id="add-list" name="listId" className="input" value={choice} onChange={(event) => setChoice(event.target.value)}>
          {lists.map((list) => (
            <option key={list.id} value={list.id}>
              {list.name}
              {list.has ? " (already on it)" : ""}
            </option>
          ))}
          <option value="new">A new list</option>
        </select>
      </div>
      {choice === "new" && (
        <div className="field">
          <label className="field-label" htmlFor="add-new-name">
            New list&apos;s name
          </label>
          <input id="add-new-name" name="newName" className="input" maxLength={80} placeholder="Summer 2027 interns" {...invalid("newName")} />
          {error("newName")}
        </div>
      )}
      <div className="field">
        <label className="field-label" htmlFor="add-note">
          Note <span className="field-optional">(optional)</span>
        </label>
        <textarea id="add-note" name="note" className="input" rows={2} maxLength={500} placeholder={`What stood out about ${firstName}`} {...invalid("note")} />
        {error("note")}
      </div>
      <div className="member-form-foot">
        <p role="status" className={state.status === "error" ? "field-error" : "field-hint"}>
          {state.status === "error" && state.message}
          {state.status === "saved" && (
            <>
              Added.{" "}
              <Link className="link" href={`/partner/shortlists/${state.message}`}>
                Open {added ? added.name : "the list"}
              </Link>
            </>
          )}
        </p>
        <SubmitButton variant="secondary" pendingLabel="Adding" busy={pending}>
          Add to list
        </SubmitButton>
      </div>
    </form>
  );
}
