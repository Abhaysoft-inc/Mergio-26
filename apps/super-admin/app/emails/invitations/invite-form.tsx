"use client";

import { useActionState, useEffect, useRef } from "react";
import { inviteAction, type InviteState } from "../actions";

export function InviteForm() {
  const [state, formAction, pending] = useActionState<InviteState, FormData>(inviteAction, {});
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.done && !state.error) form.current?.reset();
  }, [state]);

  return (
    <form ref={form} action={formAction} className="auth-form mt-4">
      {state.error && (
        <p className="form-alert" role="alert">
          {state.error}
        </p>
      )}
      {state.done && (
        <div className="form-alert border-(color:--green)! text-(color:--green)!" role="status">
          {state.done}
          {state.skipped && state.skipped.length > 0 && (
            <ul className="m-0 mt-2 pl-5 text-(color:--muted)">
              {state.skipped.map((s) => (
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
          rows={5}
          className="font-mono text-sm"
          placeholder={"asha@example.com, Asha Verma, https://github.com/asha/cool-lib\nravi@example.com"}
          aria-describedby="people-hint"
          required
        />
        <p className="field-hint" id="people-hint">
          One person per line: email, then optionally their name and their GitHub repo, separated by commas. Up to 200 at a
          time. People already invited or already registered as maintainers are skipped.
        </p>
      </div>
      <div className="field">
        <label htmlFor="note">
          Personal note <span className="opt">optional</span>
        </label>
        <textarea id="note" name="note" rows={3} maxLength={1000} aria-describedby="note-hint" />
        <p className="field-hint" id="note-hint">
          Shown in the invitation email, the same for everyone in this batch.
        </p>
      </div>
      <button className="btn btn-primary self-start" type="submit" disabled={pending}>
        {pending ? "Sending invitations…" : "Send invitations"}
      </button>
    </form>
  );
}
