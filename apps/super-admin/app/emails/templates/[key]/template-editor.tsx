"use client";

import type { RenderedEmail, TemplateVariable } from "@repo/email";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { EmailFrame } from "../../action-button";
import {
  previewTemplateAction,
  resetTemplateAction,
  saveTemplateAction,
  testTemplateAction,
  type FormState,
} from "../../actions";

const SYNTAX = [
  ["{{name}}", "a variable"],
  ["{{#name}} … {{/name}}", "only if the variable has a value"],
  ["{{^name}} … {{/name}}", "only if it's empty"],
  ["**bold**", "bold text"],
  ["[text](https://…)", "a link"],
  ["> text", "a highlighted quote"],
  ["- item", "a list item"],
  ["[[Button text|https://…]]", "a button (own line)"],
];

export function TemplateEditor({
  templateKey,
  initial,
  defaults,
  customized,
  variables,
  initialPreview,
}: {
  templateKey: string;
  initial: { subject: string; body: string; enabled: boolean };
  defaults: { subject: string; body: string };
  customized: boolean;
  variables: TemplateVariable[];
  initialPreview: RenderedEmail;
}) {
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [preview, setPreview] = useState(initialPreview);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [state, formAction, saving] = useActionState<FormState, FormData>(saveTemplateAction.bind(null, templateKey), {});
  const [other, setOther] = useState<FormState>({});
  const [busy, startTransition] = useTransition();
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  // Re-render the preview a moment after typing stops.
  useEffect(() => {
    const timer = setTimeout(async () => {
      const result = await previewTemplateAction(templateKey, subject, body);
      if (result.rendered) setPreview(result.rendered);
      setUnknown(result.unknown);
    }, 400);
    return () => clearTimeout(timer);
  }, [templateKey, subject, body]);

  function insert(text: string) {
    const area = bodyRef.current;
    if (!area) return;
    const { selectionStart, selectionEnd } = area;
    const next = body.slice(0, selectionStart) + text + body.slice(selectionEnd);
    setBody(next);
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(selectionStart + text.length, selectionStart + text.length);
    });
  }

  const message = other.error || other.done ? other : state;

  return (
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <form action={formAction} className="auth-form" onSubmit={() => setOther({})}>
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

        <div className="field">
          <label htmlFor="subject">Subject</label>
          <input id="subject" name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>

        <div className="field">
          <label htmlFor="body">Email</label>
          <textarea
            ref={bodyRef}
            id="body"
            name="body"
            rows={18}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="font-mono text-sm"
          />
          {unknown.length > 0 && (
            <p className="field-error">
              Unknown {unknown.length === 1 ? "variable" : "variables"}: {unknown.map((name) => `{{${name}}}`).join(", ")}. They
              will be empty.
            </p>
          )}
        </div>

        <label className="check">
          <input type="checkbox" name="enabled" defaultChecked={initial.enabled} />
          <span>Send this email (untick to stop sending it altogether)</span>
        </label>

        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => startTransition(async () => setOther(await testTemplateAction(templateKey, subject, body)))}
          >
            Send a test to me
          </button>
          {(customized || subject !== defaults.subject || body !== defaults.body) && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                if (!window.confirm("Go back to the original text? Your changes to this template are deleted.")) return;
                startTransition(async () => {
                  setOther(await resetTemplateAction(templateKey));
                  setSubject(defaults.subject);
                  setBody(defaults.body);
                });
              }}
            >
              Reset to default
            </button>
          )}
        </div>

        <details className="panel p-4 text-sm" open>
          <summary className="cursor-pointer font-medium">Variables (click to insert)</summary>
          <ul className="m-0 mt-3 list-none p-0">
            {variables.map((variable) => (
              <li key={variable.name} className="mb-2 flex flex-wrap items-baseline gap-2">
                <button type="button" className="font-mono text-(color:--ice) hover:underline" onClick={() => insert(`{{${variable.name}}}`)}>
                  {`{{${variable.name}}}`}
                </button>
                <span className="text-(color:--muted)">
                  {variable.description} · e.g. “{variable.sample}”
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 mb-1 font-medium">Formatting</p>
          <ul className="m-0 list-none p-0">
            {SYNTAX.map(([code, meaning]) => (
              <li key={code} className="mb-1">
                <code className="font-mono">{code}</code> <span className="text-(color:--muted)">{meaning}</span>
              </li>
            ))}
          </ul>
        </details>
      </form>

      <div>
        <p className="m-0 mb-2 text-sm text-(color:--muted)">
          Preview with sample values · Subject: <b className="text-(color:--text)">{preview.subject}</b>
        </p>
        <EmailFrame html={preview.html} title="Email preview" />
      </div>
    </div>
  );
}
