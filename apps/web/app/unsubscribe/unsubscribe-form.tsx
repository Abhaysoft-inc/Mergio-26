"use client";

import { useActionState } from "react";
import { unsubscribeAction, type UnsubscribeState } from "./actions";

export function UnsubscribeForm({ email, token }: { email: string; token: string }) {
  const [state, formAction, pending] = useActionState<UnsubscribeState, FormData>(unsubscribeAction, {});

  if (state.done === "unsubscribed") {
    return (
      <form action={formAction} className="auth-form">
        <p className="form-alert border-(color:--green)! text-(color:--green)!" role="status">
          Done. {email} won&apos;t get Mergio announcements or invitations any more. Emails about your
          own account and project still arrive.
        </p>
        <input type="hidden" name="email" value={email} />
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="intent" value="resubscribe" />
        <button className="btn btn-ghost self-start" type="submit" disabled={pending}>
          Subscribe again
        </button>
      </form>
    );
  }

  return (
    <form action={formAction} className="auth-form">
      {state.error && (
        <p className="form-alert" role="alert">
          {state.error}
        </p>
      )}
      {state.done === "resubscribed" && (
        <p className="form-alert border-(color:--green)! text-(color:--green)!" role="status">
          You&apos;re subscribed again.
        </p>
      )}
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="token" value={token} />
      <button className="btn btn-primary self-start" type="submit" disabled={pending}>
        {pending ? "Unsubscribing…" : "Unsubscribe"}
      </button>
    </form>
  );
}
