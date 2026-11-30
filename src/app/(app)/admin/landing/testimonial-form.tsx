"use client";

import { useState, useTransition } from "react";
import { SubmitButton } from "@/components/submit-button";
import { addTestimonial, type TestimonialResult } from "./actions";

// Submitting by hand keeps what was typed when a save fails; a success clears the form.
export function TestimonialForm() {
  const [state, setState] = useState<TestimonialResult>({ status: "idle" });
  const [pending, start] = useTransition();

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    start(async () => {
      const result = await addTestimonial(state, formData);
      if (result.status === "saved") form.reset();
      setState(result);
    });
  }

  return (
    <form onSubmit={onSubmit} className="profile-section-body" noValidate>
      <div className="field">
        <label className="field-label" htmlFor="t-quote">
          Quote
        </label>
        <p className="field-hint" id="t-quote-hint">
          In their words, with their permission to show it on the landing page.
        </p>
        <textarea id="t-quote" name="quote" className="input" maxLength={400} rows={4} aria-describedby="t-quote-hint" />
      </div>
      <div className="field-pair">
        <div className="field">
          <label className="field-label" htmlFor="t-name">
            Name
          </label>
          <input id="t-name" name="name" className="input" maxLength={80} autoComplete="off" />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="t-role">
            Role <span className="field-optional">(optional)</span>
          </label>
          <input id="t-role" name="role" className="input" maxLength={80} placeholder="Engineering recruiter" />
        </div>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="t-company">
          Company <span className="field-optional">(optional)</span>
        </label>
        <input id="t-company" name="company" className="input" maxLength={80} />
      </div>
      <div>
        <SubmitButton variant="secondary" pendingLabel="Saving" busy={pending}>
          Save quote
        </SubmitButton>
      </div>
      {state.message && (
        <p className={state.status === "error" ? "field-error" : "field-hint"} role="status">
          {state.message}
        </p>
      )}
    </form>
  );
}
