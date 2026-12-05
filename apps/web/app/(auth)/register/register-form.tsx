"use client";

import { useActionState, useState, useTransition } from "react";
import { CollegePicker } from "@/components/colleges/college-picker";
import { Icon, type IconName } from "@/components/landing/icon";
import { links } from "@/lib/content";
import {
  ROLES,
  roleInfo,
  type RegistrationState,
  type RoleName,
} from "@/lib/registration";
import { registerAction } from "../actions";

const GRADUATION_YEARS = [2025, 2026, 2027, 2028, 2029, 2030, 2031];

const ROLE_ICONS: Record<RoleName, IconName> = {
  CONTRIBUTOR: "pr",
  MAINTAINER: "repo",
  MENTOR: "mentor",
};

export function RegisterForm({
  defaults,
  heldRoles,
  preselect,
  hasProfile,
}: {
  defaults: {
    college: string;
    collegeId: string | null;
    graduationYear: string;
    phone: string;
    discord: string;
    updatesOptIn: boolean;
    /** From a maintainer invitation, if they came through one. */
    repoUrl?: string;
  };
  heldRoles: RoleName[];
  preselect: RoleName | null;
  hasProfile: boolean;
}) {
  const [state, formAction, pending] = useActionState<RegistrationState, FormData>(
    registerAction,
    {},
  );
  const [submitting, startTransition] = useTransition();
  const errors = state.errors ?? {};

  const [selected, setSelected] = useState<RoleName[]>(() =>
    preselect && !heldRoles.includes(preselect) ? [preselect] : [],
  );
  const toggle = (role: RoleName) =>
    setSelected((current) =>
      current.includes(role) ? current.filter((r) => r !== role) : [...current, role],
    );

  const allHeld = ROLES.every((role) => heldRoles.includes(role));
  const busy = pending || submitting;

  // Submitting through onSubmit instead of <form action> stops React from resetting the form
  // after a failed validation, which would clear the checkboxes and lose the person's focus.
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  return (
    <form onSubmit={onSubmit} className="reg-form" noValidate>
      {errors.form && (
        <p className="form-alert" role="alert">
          {errors.form}
        </p>
      )}

      {/* 1 · Role */}
      <section className="reg-section" role="group" aria-labelledby="reg-step-1">
        <div className="reg-section-head" id="reg-step-1">
          <span className="reg-num">1</span>
          <span>
            <b>Your role</b>
            <small>Pick one or more. You can add the others later.</small>
          </span>
        </div>
        <div className="reg-roles">
          {ROLES.map((role) => {
            const held = heldRoles.includes(role);
            const checked = held || selected.includes(role);
            return (
              <label key={role} className={`reg-role${checked ? " on" : ""}${held ? " held" : ""}`}>
                <input
                  type="checkbox"
                  name="role"
                  value={role}
                  checked={checked}
                  disabled={held}
                  onChange={() => toggle(role)}
                />
                <span className="tile-icon">
                  <Icon name={ROLE_ICONS[role]} size={18} />
                </span>
                <span className="reg-role-text">
                  <b>{roleInfo[role].label}</b>
                  <span>{roleInfo[role].blurb}</span>
                  <span className={`reg-role-badge${role === "CONTRIBUTOR" || held ? " instant" : ""}`}>
                    {held ? "Registered" : roleInfo[role].review}
                  </span>
                </span>
                <span className="reg-check" aria-hidden="true">
                  <Icon name="check" size={13} />
                </span>
              </label>
            );
          })}
        </div>
        {errors.roles && <p className="field-error">{errors.roles}</p>}
        {allHeld && <p className="field-hint">You are registered for every role.</p>}

        {selected.includes("MAINTAINER") && (
          <div className="field reg-repo">
            <label htmlFor="repoUrl">
              Your repository <span className="opt">optional</span>
            </label>
            <input
              id="repoUrl"
              name="repoUrl"
              type="url"
              inputMode="url"
              placeholder="https://github.com/owner/repo"
              defaultValue={defaults.repoUrl ?? ""}
              aria-invalid={Boolean(errors.repoUrl)}
              aria-describedby={errors.repoUrl ? "repoUrl-err" : "repoUrl-hint"}
            />
            {errors.repoUrl ? (
              <p className="field-error" id="repoUrl-err">{errors.repoUrl}</p>
            ) : (
              <p className="field-hint" id="repoUrl-hint">You can submit the project properly later. This just helps us plan.</p>
            )}
          </div>
        )}
      </section>

      {/* 2 · About you */}
      <section className="reg-section" role="group" aria-labelledby="reg-step-2">
        <div className="reg-section-head" id="reg-step-2">
          <span className="reg-num">2</span>
          <span>
            <b>About you</b>
            <small>Used for the college leaderboard and certificates.</small>
          </span>
        </div>
        <div className="field">
          <label htmlFor="college">College or university</label>
          <CollegePicker
            defaultValue={defaults.college}
            defaultId={defaults.collegeId}
            invalid={Boolean(errors.college)}
            describedBy={errors.college ? "college-err" : undefined}
          />
          {errors.college && <p className="field-error" id="college-err">{errors.college}</p>}
        </div>
        <fieldset className="field reg-years" aria-describedby={errors.graduationYear ? "year-err" : undefined}>
          <legend className="reg-label">Graduation year</legend>
          <div className="reg-year-list">
            {GRADUATION_YEARS.map((year) => (
              <label key={year} className="reg-year">
                <input
                  type="radio"
                  name="graduationYear"
                  value={year}
                  defaultChecked={defaults.graduationYear === String(year)}
                />
                <span>{year}</span>
              </label>
            ))}
          </div>
          {errors.graduationYear && <p className="field-error" id="year-err">{errors.graduationYear}</p>}
        </fieldset>
      </section>

      {/* 3 · Contact */}
      <section className="reg-section" role="group" aria-labelledby="reg-step-3">
        <div className="reg-section-head" id="reg-step-3">
          <span className="reg-num">3</span>
          <span>
            <b>Stay in touch <span className="opt">optional</span></b>
            <small>So mentors and organizers can reach you during the month.</small>
          </span>
        </div>
        <div className="reg-pair">
          <div className="field">
            <label htmlFor="phone">Phone</label>
            <span className="reg-input">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
              </svg>
              <input
                id="phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                placeholder="+91 98765 43210"
                defaultValue={defaults.phone}
                aria-invalid={Boolean(errors.phone)}
                aria-describedby={errors.phone ? "phone-err" : undefined}
              />
            </span>
            {errors.phone && <p className="field-error" id="phone-err">{errors.phone}</p>}
          </div>
          <div className="field">
            <label htmlFor="discord">Discord username</label>
            <span className="reg-input">
              <span className="reg-at" aria-hidden="true">@</span>
              <input
                id="discord"
                name="discord"
                autoComplete="off"
                placeholder="username"
                defaultValue={defaults.discord}
                aria-invalid={Boolean(errors.discord)}
                aria-describedby={errors.discord ? "discord-err" : undefined}
              />
            </span>
            {errors.discord && <p className="field-error" id="discord-err">{errors.discord}</p>}
          </div>
        </div>
      </section>

      {/* Finish */}
      <div className="reg-finish">
        <label className="reg-consent">
          <input type="checkbox" name="codeOfConduct" defaultChecked={hasProfile} />
          <span>
            I accept the{" "}
            <a href={links.codeOfConduct} target="_blank" rel="noreferrer">
              code of conduct
            </a>
          </span>
        </label>
        {errors.codeOfConduct && <p className="field-error">{errors.codeOfConduct}</p>}
        <label className="reg-consent">
          <input type="checkbox" name="updatesOptIn" defaultChecked={defaults.updatesOptIn} />
          <span>Email me when Mergio opens and about important dates</span>
        </label>
        <button className="btn btn-primary reg-submit" type="submit" disabled={busy || allHeld}>
          {busy ? "Saving…" : hasProfile ? "Save and add roles" : "Complete registration"}
          {!busy && <span aria-hidden="true">→</span>}
        </button>
        <p className="reg-note">You can change these details any time from your profile.</p>
      </div>
    </form>
  );
}
