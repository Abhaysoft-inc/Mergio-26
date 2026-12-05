"use client";

import { useActionState } from "react";
import { joinTeamAction, type JoinTeamState } from "./actions";

export function JoinTeamForm({ defaultCode = "" }: { defaultCode?: string }) {
  const [state, formAction, pending] = useActionState<JoinTeamState, FormData>(
    joinTeamAction,
    {},
  );
  return (
    <form action={formAction} className="auth-form mt-6">
      {state.error && (
        <p className="form-alert" role="alert">
          {state.error}
        </p>
      )}
      <div className="field">
        <label htmlFor="code">Team code</label>
        <input
          id="code"
          name="code"
          required
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="MRG-XXXX-XXXX"
          defaultValue={defaultCode}
          className="font-mono tracking-widest uppercase"
          aria-describedby="code-hint"
        />
        <p className="field-hint" id="code-hint">
          The organizers give each helper a code. It adds you to the organizing
          team with your role.
        </p>
      </div>
      <button
        className="btn btn-primary join-submit"
        type="submit"
        disabled={pending}
      >
        {pending ? "Checking…" : "Get my team card"}
      </button>
    </form>
  );
}
