"use client";

import { useState, useTransition } from "react";
import type { FormState } from "./actions";

/** A button that runs one server action and shows its result next to it. */
export function ActionButton({
  action,
  label,
  pendingLabel,
  confirm,
  variant = "ghost",
}: {
  action: () => Promise<FormState | void>;
  label: string;
  pendingLabel?: string;
  /** Asks first, for actions that can't be undone. */
  confirm?: string;
  variant?: "ghost" | "primary" | "danger";
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<FormState | null>(null);
  const style =
    variant === "primary" ? "btn btn-primary btn-sm" : variant === "danger" ? "btn btn-ghost btn-sm text-[#E5484D]" : "btn btn-ghost btn-sm";

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={style}
        disabled={pending}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          startTransition(async () => setResult((await action()) ?? null));
        }}
      >
        {pending ? (pendingLabel ?? `${label}…`) : label}
      </button>
      {result?.error && (
        <span role="alert" className="text-xs text-[#E5484D]">
          {result.error}
        </span>
      )}
      {result?.done && (
        <span role="status" className="text-xs text-(color:--green)">
          {result.done}
        </span>
      )}
    </span>
  );
}

/** An email's HTML, shown sandboxed (no scripts, no same-origin access). */
export function EmailFrame({ html, title }: { html: string; title: string }) {
  return (
    <iframe
      title={title}
      srcDoc={html}
      sandbox=""
      className="h-[560px] w-full rounded-xl border border-(color:--border) bg-white"
    />
  );
}
