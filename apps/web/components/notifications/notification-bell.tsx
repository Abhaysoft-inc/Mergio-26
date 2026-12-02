"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatDateTime } from "../../lib/format";
import {
  NOTIFICATIONS_UPDATED_EVENT,
  dispatchNotificationsUpdated,
  markAllNotificationsReadRequest,
  markNotificationReadRequest,
  notificationCategoryInfo,
  type NotificationItem,
  type NotificationsUpdatedDetail,
} from "../../lib/notifications";
import { NotificationDetailModal } from "./notification-detail-modal";

export { NOTIFICATIONS_UPDATED_EVENT };

/**
 * Header bell dropdown: fetches recent notifications on open, opens full message previews
 * in NotificationDetailModal, marks items read optimistically, and stays synchronized
 * with the `/notifications` page via `NOTIFICATIONS_UPDATED_EVENT`.
 */
export function NotificationBell({
  initialUnreadCount,
  placement = "bottom-right",
}: {
  initialUnreadCount: number;
  /** Sidebar placement anchors left on desktop (`>960px`) and right on mobile topbars (`<=960px`). */
  placement?: "bottom-right" | "sidebar";
}) {
  const [open, setOpen] = useState(false);
  const [unreadOverride, setUnreadOverride] = useState<{
    base: number;
    count: number;
  } | null>(null);
  const unreadCount =
    unreadOverride && unreadOverride.base === initialUnreadCount
      ? unreadOverride.count
      : initialUnreadCount;
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedNotification, setSelectedNotification] = useState<NotificationItem | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const setUnreadCount = useCallback(
    (count: number) => setUnreadOverride({ base: initialUnreadCount, count }),
    [initialUnreadCount],
  );

  useEffect(() => {
    const onExternalUpdate = (event: Event) => {
      const detail = (event as CustomEvent<NotificationsUpdatedDetail>).detail;
      if (typeof detail?.unreadCount === "number") {
        setUnreadCount(detail.unreadCount);
      }
      if (detail?.markedAll) {
        const now = new Date().toISOString();
        setItems((prev) => prev.map((item) => ({ ...item, readAt: item.readAt ?? now })));
      } else if (detail?.markedId) {
        const now = new Date().toISOString();
        setItems((prev) =>
          prev.map((item) =>
            item.id === detail.markedId ? { ...item, readAt: item.readAt ?? now } : item,
          ),
        );
      }
    };
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onExternalUpdate);
    return () => window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onExternalUpdate);
  }, [setUnreadCount]);

  const loadRecent = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/notifications?limit=8", { cache: "no-store" });
      if (!response.ok) throw new Error("Couldn't load notifications.");
      const data = (await response.json()) as {
        notifications: NotificationItem[];
        unreadCount: number;
      };
      setItems(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch {
      setError("Couldn't load notifications.");
    } finally {
      setLoading(false);
    }
  }, [setUnreadCount]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function toggleOpen() {
    const next = !open;
    setOpen(next);
    if (next) void loadRecent();
  }

  const handleCloseModal = useCallback(() => {
    setSelectedNotification(null);
    setModalError(null);
  }, []);

  async function markRead(id: string, options?: { fromModal?: boolean }) {
    if (markingId === id || markingAll) return;
    const prevItems = items;
    const prevUnread = unreadCount;
    const wasUnread =
      prevItems.some((item) => item.id === id && item.readAt === null) ||
      (selectedNotification?.id === id && selectedNotification.readAt === null);

    setMarkingId(id);
    if (options?.fromModal) {
      setModalError(null);
    } else {
      setError(null);
    }

    try {
      const data = await markNotificationReadRequest([id]);
      const now = new Date().toISOString();
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, readAt: item.readAt ?? now } : item)),
      );
      setSelectedNotification((current) =>
        current && current.id === id ? { ...current, readAt: current.readAt ?? now } : current,
      );
      setUnreadCount(data.unreadCount);
      dispatchNotificationsUpdated({ unreadCount: data.unreadCount, markedId: id });
    } catch {
      if (wasUnread) {
        setItems(prevItems);
        setUnreadCount(prevUnread);
      }
      if (options?.fromModal) {
        setModalError("Couldn't mark notification as read.");
      } else {
        setError("Couldn't mark notification as read.");
      }
    } finally {
      setMarkingId((current) => (current === id ? null : current));
    }
  }

  function openNotification(item: NotificationItem) {
    setOpen(false);
    setModalError(null);
    setSelectedNotification(item);
    if (item.readAt === null) {
      void markRead(item.id, { fromModal: true });
    }
  }

  async function markAllRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    setError(null);
    try {
      const data = await markAllNotificationsReadRequest();
      const now = new Date().toISOString();
      setItems((prev) => prev.map((item) => ({ ...item, readAt: item.readAt ?? now })));
      setSelectedNotification((current) =>
        current ? { ...current, readAt: current.readAt ?? now } : null,
      );
      setUnreadCount(data.unreadCount);
      dispatchNotificationsUpdated({ unreadCount: data.unreadCount, markedAll: true });
    } catch {
      setError("Couldn't mark notifications as read.");
    } finally {
      setMarkingAll(false);
    }
  }

  const badgeLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"
        }
        className="theme-btn relative"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 grid min-w-[18px] place-items-center rounded-full bg-(color:--ice) px-1 text-[10px] leading-[18px] font-bold text-[#060a16]">
            {badgeLabel}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Recent notifications"
          className={`panel absolute z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] p-3 shadow-2xl sm:w-96 ${
            placement === "sidebar" ? "max-[960px]:right-0 min-[961px]:left-0" : "right-0"
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-(color:--border) px-1 pb-2.5">
            <span className="text-sm font-semibold">Notifications</span>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void markAllRead()}
                className="text-xs font-medium text-(color:--ice) hover:underline disabled:opacity-50"
              >
                {markingAll ? "Marking…" : "Mark all read"}
              </button>
            )}
          </div>

          {error && items.length > 0 && (
            <p className="m-0 border-b border-(color:--border) px-2 py-2 text-xs text-[#E5484D]" role="alert">
              {error}
            </p>
          )}

          <div className="max-h-80 overflow-y-auto py-1">
            {loading && items.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-(color:--muted)">Loading…</p>
            ) : error && items.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-[#E5484D]">{error}</p>
            ) : items.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-(color:--muted)">
                No notifications yet.
              </p>
            ) : (
              <ul className="m-0 list-none divide-y divide-(color:--border) p-0">
                {items.map((item) => {
                  const category = notificationCategoryInfo(item.category);
                  const unread = item.readAt === null;
                  return (
                    <li
                      key={item.id}
                      className={`flex items-start gap-2 rounded-lg transition-colors ${
                        unread ? "bg-(color:--ice-soft)/40" : ""
                      } hover:bg-white/[0.04]`}
                    >
                      <button
                        type="button"
                        onClick={() => openNotification(item)}
                        className="min-w-0 flex-1 cursor-pointer appearance-none border-0 bg-transparent px-2 py-2.5 text-left font-sans text-inherit"
                      >
                        <div className="flex items-center gap-1.5">
                          {unread && (
                            <span
                              aria-label="Unread"
                              className="size-1.5 shrink-0 rounded-full bg-(color:--ice)"
                            />
                          )}
                          <span className="font-mono text-[10px] tracking-wider text-(color:--dim) uppercase">
                            {category?.label ?? item.category}
                          </span>
                        </div>
                        <p className="m-0 mt-0.5 text-sm font-medium text-(color:--text)">
                          {item.title}
                        </p>
                        <p className="m-0 mt-0.5 line-clamp-2 text-xs text-(color:--muted)">
                          {item.body}
                        </p>
                        <p className="m-0 mt-1 text-[11px] text-(color:--dim)">
                          {formatDateTime(new Date(item.createdAt))}
                        </p>
                      </button>
                      {unread && (
                        <button
                          type="button"
                          disabled={markingAll || markingId === item.id}
                          onClick={() => void markRead(item.id)}
                          className="mt-2.5 mr-2 shrink-0 cursor-pointer appearance-none border-0 bg-transparent px-1 py-0.5 text-[11px] font-medium text-(color:--muted) hover:text-(color:--text) disabled:opacity-50"
                        >
                          {markingId === item.id ? "…" : "Read"}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="border-t border-(color:--border) pt-2.5 text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-(color:--ice) hover:underline"
            >
              View all notifications &amp; preferences
            </Link>
          </div>
        </div>
      )}

      <NotificationDetailModal
        notification={
          selectedNotification
            ? (items.find((item) => item.id === selectedNotification.id) ?? selectedNotification)
            : null
        }
        markingRead={selectedNotification !== null && markingId === selectedNotification.id}
        error={modalError}
        onClose={handleCloseModal}
        onNavigate={() => setOpen(false)}
      />
    </div>
  );
}
