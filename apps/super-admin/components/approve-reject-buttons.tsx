"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { approveRegistration, rejectRegistration } from "@/app/queues/actions";
import { Check, X } from "lucide-react";

export function ApproveRejectButtons({
  registrationId,
}: {
  registrationId: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleDecision(action: "approve" | "reject") {
    setPending(action);
    setError(null);
    try {
      const result =
        action === "approve"
          ? await approveRegistration(registrationId)
          : await rejectRegistration(registrationId);
      if (!result.ok) {
        setError(result.error);
      }
      router.refresh();
    } catch {
      setError("Failed to update registration. Please try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleDecision("approve")}
          disabled={pending !== null}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50"
          style={{
            backgroundColor: "rgba(91, 212, 154, 0.15)",
            color: "var(--green)",
            border: "1px solid rgba(91, 212, 154, 0.35)",
          }}
        >
          <Check className="h-3.5 w-3.5" />
          {pending === "approve" ? "Approving…" : "Approve"}
        </button>

        <button
          type="button"
          onClick={() => void handleDecision("reject")}
          disabled={pending !== null}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50"
          style={{
            backgroundColor: "rgba(255, 107, 107, 0.15)",
            color: "var(--red)",
            border: "1px solid rgba(255, 107, 107, 0.35)",
          }}
        >
          <X className="h-3.5 w-3.5" />
          {pending === "reject" ? "Rejecting…" : "Reject"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs" style={{ color: "var(--red)" }}>
          {error}
        </p>
      )}
    </div>
  );
}
