"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { formatDateTime } from "../../lib/format";
import {
  notificationCategoryInfo,
  safeNotificationHref,
  type NotificationItem,
} from "../../lib/notifications";

export type NotificationDetailModalProps = {
  notification: NotificationItem | null;
  markingRead?: boolean;
  error?: string | null;
  onClose: () => void;
  onNavigate?: () => void;
};

function formatCreatedAt(createdAt: string): string {
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) return createdAt;
  return formatDateTime(parsed);
}

/**
 * Accessible Portal modal for inspecting a notification's full body text, category,
 * timestamp, and sanitized target link (`safeNotificationHref`). Locks body scroll,
 * closes on Escape or backdrop click, and restores focus to the trigger on close.
 */
export function NotificationDetailModal({
  notification,
  markingRead = false,
  error = null,
  onClose,
  onNavigate,
}: NotificationDetailModalProps) {
  const titleId = useId();
  const bodyId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!notification) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [notification, onClose]);

  if (!notification) return null;

  const category = notificationCategoryInfo(notification.category);
  const unread = notification.readAt === null;
  const safeHref = safeNotificationHref(notification.href);

  const modal = (
    <div
      data-testid="notification-detail-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#060911]/75 p-4 backdrop-blur-xs"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className="panel panel-featured w-full max-w-lg p-6 shadow-2xl sm:p-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-(color:--border-strong) px-2.5 py-0.5 font-mono text-[11px] tracking-wider text-(color:--muted) uppercase">
              {category?.label ?? notification.category}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium tracking-wider uppercase ${
                unread
                  ? "bg-(color:--ice-soft) text-(color:--ice)"
                  : "border border-(color:--border) text-(color:--dim)"
              }`}
            >
              {markingRead ? "Marking read…" : unread ? "Unread" : "Read"}
            </span>
          </div>
          <span className="text-xs text-(color:--dim)">
            {formatCreatedAt(notification.createdAt)}
          </span>
        </div>

        <h2
          id={titleId}
          className="mt-4 text-xl leading-snug font-semibold tracking-tight break-words sm:text-2xl"
        >
          {notification.title}
        </h2>

        <p
          id={bodyId}
          className="mt-3 text-sm leading-relaxed whitespace-pre-wrap break-words text-(color:--muted)"
        >
          {notification.body}
        </p>

        {error && (
          <p className="form-alert mt-4 mb-0" role="alert">
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-(color:--border) pt-4">
          {safeHref && (
            <Link
              href={safeHref}
              onClick={() => {
                onNavigate?.();
                onClose();
              }}
              className="btn btn-primary btn-sm"
            >
              Open related page
            </Link>
          )}
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="btn btn-ghost btn-sm"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
