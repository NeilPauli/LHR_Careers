"use client";

import { useState, useTransition } from "react";
import { SubmitButton } from "@/components/submit-button";
import { invitePortfolioCompany, type PortfolioResult } from "./actions";

export function PortfolioInviteForm() {
  const [state, setState] = useState<PortfolioResult>({ status: "idle" });
  const [pending, start] = useTransition();
  const errors = state.fieldErrors ?? {};

  // Submitting by hand keeps what was typed when the invite fails.
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    start(async () => {
      const result = await invitePortfolioCompany(state, formData);
      if (result.status === "saved") form.reset();
      setState(result);
    });
  }

  const invalid = (name: string) => (errors[name] ? { "aria-invalid": true as const, "aria-describedby": `${name}-error` } : {});
  const error = (name: string) =>
    errors[name] && (
      <p className="field-error" id={`${name}-error`}>
        {errors[name]}
      </p>
    );

  return (
    <form onSubmit={onSubmit} className="inline-form" noValidate>
      <div className="field">
        <label className="field-label" htmlFor="portfolio-name">
          Company
        </label>
        <input id="portfolio-name" name="name" className="input" maxLength={160} placeholder="Acme Robotics" autoComplete="off" {...invalid("name")} />
        {error("name")}
      </div>
      <div className="field">
        <label className="field-label" htmlFor="portfolio-email">
          Their recruiter&apos;s email
        </label>
        <input id="portfolio-email" name="email" type="email" className="input" placeholder="talent@acmerobotics.com" autoComplete="off" {...invalid("email")} />
        {error("email")}
      </div>
      <SubmitButton pendingLabel="Inviting" busy={pending}>
        Invite
      </SubmitButton>
      {state.message && (
        <p className={`inline-form-message ${state.status === "error" ? "field-error" : "field-hint"}`} role="status">
          {state.message}
        </p>
      )}
    </form>
  );
}
