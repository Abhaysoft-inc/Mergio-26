"use client";

import { useActionState, useState } from "react";
import { createTeamCodesAction, type CreateCodesState } from "./actions";

export function CreateCodesForm({ webUrl }: { webUrl: string }) {
  const [state, formAction, pending] = useActionState<
    CreateCodesState,
    FormData
  >(createTeamCodesAction, {});
  const [copied, setCopied] = useState(false);
  const joinUrl = `${webUrl}/team/join`;
  const message = state.codes?.map((c) => `${c.code}  (${c.title})`).join("\n");

  return (
    <div className="mt-4 grid gap-6 lg:grid-cols-2">
      <form action={formAction} className="auth-form">
        {state.error && (
          <p className="form-alert" role="alert">
            {state.error}
          </p>
        )}
        <div className="field">
          <label htmlFor="title">Role on the card</label>
          <input
            id="title"
            name="title"
            required
            maxLength={40}
            placeholder="Tech Lead, Design, Volunteer…"
          />
        </div>
        <div className="field">
          <label htmlFor="team">
            Team <span className="opt">optional</span>
          </label>
          <input
            id="team"
            name="team"
            maxLength={30}
            placeholder="Tech, Design, Outreach…"
          />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="field">
            <label htmlFor="count">Codes</label>
            <input
              id="count"
              name="count"
              type="number"
              min={1}
              max={50}
              defaultValue={1}
            />
          </div>
          <div className="field">
            <label htmlFor="maxUses">Uses each</label>
            <input
              id="maxUses"
              name="maxUses"
              type="number"
              min={1}
              max={500}
              defaultValue={1}
            />
          </div>
          <div className="field">
            <label htmlFor="expiresInDays">
              Expires <span className="opt">days</span>
            </label>
            <input
              id="expiresInDays"
              name="expiresInDays"
              type="number"
              min={0}
              max={365}
              placeholder="never"
            />
          </div>
        </div>
        <p className="field-hint m-0">
          One person, one code: keep &ldquo;uses each&rdquo; at 1. For a group
          (e.g. all volunteers), one code with more uses works too.
        </p>
        <button
          className="btn btn-primary self-start"
          type="submit"
          disabled={pending}
        >
          {pending ? "Creating…" : "Create codes"}
        </button>
      </form>

      <div className="panel p-5" aria-live="polite">
        {state.codes?.length ? (
          <>
            <p className="m-0 text-sm text-(color:--muted)">
              Send each person their code. They sign in at{" "}
              <span className="font-mono">{joinUrl}</span> and enter it.
            </p>
            <ul className="m-0 mt-3 list-none space-y-1 p-0">
              {state.codes.map((c) => (
                <li
                  key={c.code}
                  className="flex items-center justify-between gap-3 rounded-lg border border-(color:--border) px-3 py-2"
                >
                  <span className="font-mono text-lg tracking-widest">
                    {c.code}
                  </span>
                  <span className="text-sm text-(color:--muted)">
                    {c.title}
                  </span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="btn btn-ghost btn-sm mt-3"
              onClick={async () => {
                await navigator.clipboard.writeText(
                  `${message}\n\nClaim your Mergio Organizing Team card: ${joinUrl}`,
                );
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? "Copied" : "Copy codes with the link"}
            </button>
          </>
        ) : (
          <p className="m-0 text-sm text-(color:--muted)">
            New codes appear here. Each code gives its holder an Organizing Team
            ID card with the role above, at{" "}
            <span className="font-mono">{joinUrl}</span>.
          </p>
        )}
      </div>
    </div>
  );
}
