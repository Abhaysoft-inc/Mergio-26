"use client";

import { useActionState, useEffect, useRef } from "react";
import { inviteTeamAction, type InviteTeamState } from "./actions";

export function TeamInviteForm() {
  const [state, formAction, pending] = useActionState<
    InviteTeamState,
    FormData
  >(inviteTeamAction, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.summary?.invited.length && !state.error) form.current?.reset();
  }, [state]);

  return (
    <form ref={form} action={formAction} className="auth-form mt-4">
      {state.error && (
        <p className="form-alert" role="alert">
          {state.error}
        </p>
      )}
      {state.summary && (
        <div
          className="form-alert border-(color:--green)! text-(color:--green)!"
          role="status"
        >
          {state.summary.invited.length
            ? `Invited ${state.summary.invited.length} ${state.summary.invited.length === 1 ? "person" : "people"}: each gets their own code by email.`
            : "Nobody new was invited."}
          {state.summary.skipped.length > 0 && (
            <ul className="m-0 mt-2 pl-5 text-(color:--muted)">
              {state.summary.skipped.map((s) => (
                <li key={s.email}>
                  {s.email}: {s.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="field">
        <label htmlFor="people">People</label>
        <textarea
          id="people"
          name="people"
          rows={6}
          className="font-mono text-sm"
          placeholder={
            "asha@example.com, Asha Verma, Tech Lead, Tech\nravi@example.com, Ravi Kumar, Volunteer, Outreach\nneha@example.com, Neha Singh"
          }
          aria-describedby="people-hint"
          required
        />
        <p className="field-hint" id="people-hint">
          One person per line:{" "}
          <span className="font-mono">email, name, designation, team</span>.
          Name, designation and team are optional; missing ones use the defaults
          below. Up to 200 at a time. People already on the team, or with an
          unused code, are skipped.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="field">
          <label htmlFor="defaultTitle">
            Default designation <span className="opt">optional</span>
          </label>
          <input
            id="defaultTitle"
            name="defaultTitle"
            maxLength={40}
            placeholder="Volunteer"
          />
        </div>
        <div className="field">
          <label htmlFor="defaultTeam">
            Default team <span className="opt">optional</span>
          </label>
          <input
            id="defaultTeam"
            name="defaultTeam"
            maxLength={30}
            placeholder="Outreach"
          />
        </div>
        <div className="field">
          <label htmlFor="inviteExpires">
            Code expires <span className="opt">days</span>
          </label>
          <input
            id="inviteExpires"
            name="expiresInDays"
            type="number"
            min={0}
            max={365}
            placeholder="never"
          />
        </div>
      </div>
      <button
        className="btn btn-primary self-start"
        type="submit"
        disabled={pending}
      >
        {pending ? "Sending…" : "Send ID card invitations"}
      </button>
    </form>
  );
}
