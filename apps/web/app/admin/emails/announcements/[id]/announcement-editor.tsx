"use client";

import type { AnnouncementAudience } from "@repo/db";
import type { RenderedEmail } from "@repo/email";
import { useActionState, useEffect, useState, useTransition } from "react";
import { EmailFrame } from "../../action-button";
import {
  deleteAnnouncementAction,
  previewAnnouncementAction,
  saveAnnouncementAction,
  sendAnnouncementAction,
  testAnnouncementAction,
  type FormState,
} from "../../actions";

export function AnnouncementEditor({
  id,
  initial,
  audiences,
  counts,
}: {
  id: string;
  initial: { subject: string; body: string; audience: AnnouncementAudience; optedInOnly: boolean };
  audiences: { value: AnnouncementAudience; label: string; hint: string }[];
  /** Recipients per "AUDIENCE:optedInOnly". */
  counts: Record<string, number>;
}) {
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [audience, setAudience] = useState(initial.audience);
  const [optedInOnly, setOptedInOnly] = useState(initial.optedInOnly);
  const [preview, setPreview] = useState<RenderedEmail | null>(null);
  const [saveState, saveAction, saving] = useActionState<FormState, FormData>(saveAnnouncementAction.bind(null, id), {});
  const [sendState, sendAction, sending] = useActionState<FormState, FormData>(sendAnnouncementAction.bind(null, id), {});
  const [other, setOther] = useState<FormState>({});
  const [busy, startTransition] = useTransition();
  const recipients = counts[`${audience}:${optedInOnly}`] ?? 0;

  useEffect(() => {
    const timer = setTimeout(async () => setPreview(await previewAnnouncementAction(subject, body)), 400);
    return () => clearTimeout(timer);
  }, [subject, body]);

  const message = sendState.error || sendState.done ? sendState : other.error || other.done ? other : saveState;
  const sent = Boolean(sendState.done);

  return (
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <form className="auth-form" action={saveAction} onSubmit={() => setOther({})}>
        {message.error && (
          <p className="form-alert" role="alert">
            {message.error}
          </p>
        )}
        {message.done && (
          <p className="form-alert border-(color:--green)! text-(color:--green)!" role="status">
            {message.done}
          </p>
        )}

        <fieldset className="role-set" disabled={sent}>
          <legend>Send to</legend>
          <div className="flex flex-col gap-2">
            {audiences.map((a) => (
              <label key={a.value} className="check">
                <input
                  type="radio"
                  name="audience"
                  value={a.value}
                  checked={audience === a.value}
                  onChange={() => setAudience(a.value)}
                />
                <span>
                  {a.label} <span className="text-(color:--muted)">· {a.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="check">
          <input
            type="checkbox"
            name="optedInOnly"
            checked={optedInOnly}
            onChange={(e) => setOptedInOnly(e.target.checked)}
            disabled={sent}
          />
          <span>Only people who ticked “Email me about important dates” at registration (recommended)</span>
        </label>
        <p className="field-hint m-0">
          Goes to <b>{recipients}</b> {recipients === 1 ? "person" : "people"}. Banned and unsubscribed addresses are always left
          out.
        </p>

        <div className="field">
          <label htmlFor="subject">Subject</label>
          <input id="subject" name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} disabled={sent} />
        </div>
        <div className="field">
          <label htmlFor="body">Message</label>
          <textarea
            id="body"
            name="body"
            rows={14}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="font-mono text-sm"
            disabled={sent}
          />
          <p className="field-hint">
            <code>{"{{firstName}}"}</code> is the recipient&apos;s first name. Formatting: <code>**bold**</code>,{" "}
            <code>[text](https://…)</code>, <code>- list</code>, <code>&gt; quote</code>, <code>[[Button|https://…]]</code>.
          </p>
        </div>

        {!sent && (
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost" type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save draft"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => startTransition(async () => setOther(await testAnnouncementAction(subject, body)))}
            >
              Send a test to me
            </button>
            <button
              type="submit"
              formAction={sendAction}
              className="btn btn-primary"
              disabled={sending || recipients === 0}
              onClick={(event) => {
                if (!window.confirm(`Send “${subject}” to ${recipients} ${recipients === 1 ? "person" : "people"}? This can't be undone.`)) {
                  event.preventDefault();
                }
              }}
            >
              {sending ? "Sending…" : `Send to ${recipients}`}
            </button>
            <button
              type="button"
              className="btn btn-ghost text-[#E5484D]"
              onClick={() => {
                if (window.confirm("Delete this draft?")) startTransition(() => deleteAnnouncementAction(id));
              }}
            >
              Delete draft
            </button>
          </div>
        )}
      </form>

      <div>
        <p className="m-0 mb-2 text-sm text-(color:--muted)">
          Preview (as “Asha”) · Subject: <b className="text-(color:--text)">{preview?.subject || "—"}</b>
        </p>
        {preview && <EmailFrame html={preview.html} title="Announcement preview" />}
      </div>
    </div>
  );
}
