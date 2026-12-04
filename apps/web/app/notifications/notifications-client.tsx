"use client";

import { useCallback, useEffect, useState } from "react";
import { NotificationDetailModal } from "../../components/notifications/notification-detail-modal";
import { formatDateTime } from "../../lib/format";
import {
  NOTIFICATIONS_UPDATED_EVENT,
  dispatchNotificationsUpdated,
  markAllNotificationsReadRequest,
  markNotificationReadRequest,
  notificationCategoryInfo,
  type NotificationCategory,
  type NotificationItem,
  type NotificationPreferenceItem,
  type NotificationsUpdatedDetail,
} from "../../lib/notifications";

/**
 * Client workspace for `/notifications`: manages All/Unread filters, cursor pagination,
 * modal detail inspection, read-state sync with NotificationBell, and per-category mute toggles.
 */
export function NotificationsClient({
  initialNotifications,
  initialUnreadCount,
  initialNextCursor,
  initialPreferences,
}: {
  initialNotifications: NotificationItem[];
  initialUnreadCount: number;
  initialNextCursor: string | null;
  initialPreferences: NotificationPreferenceItem[];
}) {
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [items, setItems] = useState<NotificationItem[]>(initialNotifications);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedNotification, setSelectedNotification] = useState<NotificationItem | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const [preferences, setPreferences] =
    useState<NotificationPreferenceItem[]>(initialPreferences);
  const [savingCategory, setSavingCategory] = useState<string | null>(null);
  const [prefMessage, setPrefMessage] = useState<string | null>(null);
  const [prefError, setPrefError] = useState<string | null>(null);

  function syncBell(
    nextUnread: number,
    extra?: { markedId?: string; markedAll?: boolean },
  ) {
    setUnreadCount(nextUnread);
    dispatchNotificationsUpdated({ unreadCount: nextUnread, ...extra });
  }

  useEffect(() => {
    const onBellUpdate = (event: Event) => {
      const detail = (event as CustomEvent<NotificationsUpdatedDetail>).detail;
      if (typeof detail?.unreadCount === "number") {
        setUnreadCount(detail.unreadCount);
      }
      if (detail?.markedAll) {
        const now = new Date().toISOString();
        setItems((prev) =>
          filter === "unread"
            ? []
            : prev.map((item) => ({ ...item, readAt: item.readAt ?? now })),
        );
        setSelectedNotification((current) =>
          current ? { ...current, readAt: current.readAt ?? now } : null,
        );
        if (filter === "unread") setNextCursor(null);
      } else if (detail?.markedId) {
        const now = new Date().toISOString();
        setItems((prev) =>
          filter === "unread"
            ? prev.filter((item) => item.id !== detail.markedId)
            : prev.map((item) =>
                item.id === detail.markedId ? { ...item, readAt: item.readAt ?? now } : item,
              ),
        );
        setSelectedNotification((current) =>
          current && current.id === detail.markedId
            ? { ...current, readAt: current.readAt ?? now }
            : current,
        );
      }
    };
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onBellUpdate);
    return () => window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onBellUpdate);
  }, [filter]);

  async function switchFilter(next: "all" | "unread") {
    setFilter(next);
    setLoadingList(true);
    setListError(null);
    try {
      const qs = next === "unread" ? "?unread=1&limit=20" : "?limit=20";
      const response = await fetch(`/api/v1/notifications${qs}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Couldn't load notifications.");
      const data = (await response.json()) as {
        notifications: NotificationItem[];
        unreadCount: number;
        nextCursor: string | null;
      };
      setItems(data.notifications);
      setNextCursor(data.nextCursor);
      syncBell(data.unreadCount);
    } catch {
      setListError("Couldn't load notifications.");
    } finally {
      setLoadingList(false);
    }
  }

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setListError(null);
    try {
      const params = new URLSearchParams({ limit: "20", cursor: nextCursor });
      if (filter === "unread") params.set("unread", "1");
      const response = await fetch(`/api/v1/notifications?${params.toString()}`, {
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Couldn't load more notifications.");
      const data = (await response.json()) as {
        notifications: NotificationItem[];
        unreadCount: number;
        nextCursor: string | null;
      };
      setItems((prev) => [...prev, ...data.notifications]);
      setNextCursor(data.nextCursor);
      syncBell(data.unreadCount);
    } catch {
      setListError("Couldn't load more notifications.");
    } finally {
      setLoadingMore(false);
    }
  }

  const handleCloseModal = useCallback(() => {
    setSelectedNotification(null);
    setModalError(null);
  }, []);

  async function markOneRead(id: string, options?: { fromModal?: boolean }) {
    if (markingId === id || markingAll) return;
    setMarkingId(id);
    if (options?.fromModal) {
      setModalError(null);
    } else {
      setListError(null);
    }
    try {
      const data = await markNotificationReadRequest([id]);
      const now = new Date().toISOString();
      setItems((prev) =>
        filter === "unread"
          ? prev.filter((item) => item.id !== id)
          : prev.map((item) => (item.id === id ? { ...item, readAt: item.readAt ?? now } : item)),
      );
      setSelectedNotification((current) =>
        current && current.id === id ? { ...current, readAt: current.readAt ?? now } : current,
      );
      syncBell(data.unreadCount, { markedId: id });
    } catch {
      if (options?.fromModal) {
        setModalError("Couldn't mark notification as read.");
      } else {
        setListError("Couldn't mark notification as read.");
      }
    } finally {
      setMarkingId((current) => (current === id ? null : current));
    }
  }

  function openNotification(item: NotificationItem) {
    setModalError(null);
    setSelectedNotification(item);
    if (item.readAt === null) {
      void markOneRead(item.id, { fromModal: true });
    }
  }

  async function markAllRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    setListError(null);
    try {
      const data = await markAllNotificationsReadRequest();
      const now = new Date().toISOString();
      setItems((prev) =>
        filter === "unread"
          ? []
          : prev.map((item) => ({ ...item, readAt: item.readAt ?? now })),
      );
      setSelectedNotification((current) =>
        current ? { ...current, readAt: current.readAt ?? now } : null,
      );
      if (filter === "unread") setNextCursor(null);
      syncBell(data.unreadCount, { markedAll: true });
    } catch {
      setListError("Couldn't mark all notifications as read.");
    } finally {
      setMarkingAll(false);
    }
  }

  async function togglePreference(
    category: NotificationCategory,
    channel: "inAppEnabled" | "emailEnabled",
    nextValue: boolean,
  ) {
    setSavingCategory(`${category}:${channel}`);
    setPrefMessage(null);
    setPrefError(null);
    try {
      const response = await fetch("/api/v1/me/notification-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferences: [{ category, [channel]: nextValue }],
        }),
      });
      if (!response.ok) throw new Error("Couldn't save preference.");
      const data = (await response.json()) as {
        preferences: NotificationPreferenceItem[];
      };
      setPreferences(data.preferences);
      setPrefMessage("Preferences saved.");
    } catch {
      setPrefError("Couldn't save notification preference.");
    } finally {
      setSavingCategory(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="panel p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(color:--border) pb-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void switchFilter("all")}
              aria-pressed={filter === "all"}
              className={`rounded-full border px-3.5 py-1 text-sm font-medium transition-colors ${
                filter === "all"
                  ? "border-(color:--ice) bg-(color:--ice-soft) text-(color:--text)"
                  : "border-(color:--border-strong) text-(color:--muted) hover:text-(color:--text)"
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => void switchFilter("unread")}
              aria-pressed={filter === "unread"}
              className={`rounded-full border px-3.5 py-1 text-sm font-medium transition-colors ${
                filter === "unread"
                  ? "border-(color:--ice) bg-(color:--ice-soft) text-(color:--text)"
                  : "border-(color:--border-strong) text-(color:--muted) hover:text-(color:--text)"
              }`}
            >
              Unread{unreadCount > 0 ? ` · ${unreadCount}` : ""}
            </button>
          </div>

          <button
            type="button"
            onClick={() => void markAllRead()}
            disabled={markingAll || unreadCount === 0}
            className="btn btn-ghost btn-sm"
          >
            {markingAll ? "Marking…" : "Mark all as read"}
          </button>
        </div>

        {listError && (
          <p className="form-alert mt-4" role="alert">
            {listError}
          </p>
        )}

        {loadingList ? (
          <p className="py-10 text-center text-sm text-(color:--muted)">Loading notifications…</p>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-(color:--muted)">
            {filter === "unread" ? "You're all caught up." : "No notifications yet."}
          </p>
        ) : (
          <ul className="m-0 list-none divide-y divide-(color:--border) p-0">
            {items.map((item) => {
              const meta = notificationCategoryInfo(item.category);
              const unread = item.readAt === null;
              return (
                <li
                  key={item.id}
                  className={`flex flex-wrap items-start justify-between gap-3 rounded-xl px-3 py-1 -mx-3 transition-colors ${
                    unread ? "bg-(color:--ice-soft)/25" : ""
                  } hover:bg-white/[0.03]`}
                >
                  <button
                    type="button"
                    onClick={() => openNotification(item)}
                    className="min-w-0 flex-1 cursor-pointer appearance-none border-0 bg-transparent py-3 text-left font-sans text-inherit"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {unread && (
                        <span
                          aria-label="Unread"
                          className="size-2 shrink-0 rounded-full bg-(color:--ice)"
                        />
                      )}
                      <span className="font-mono text-[11px] tracking-widest text-(color:--dim) uppercase">
                        {meta?.label ?? item.category}
                      </span>
                      <span className="text-xs text-(color:--dim)">
                        · {formatDateTime(new Date(item.createdAt))}
                      </span>
                    </div>

                    <h2 className="m-0 mt-1 text-base font-semibold text-(color:--text)">
                      {item.title}
                    </h2>

                    <p className="m-0 mt-1 text-sm text-(color:--muted)">{item.body}</p>
                  </button>

                  {unread && (
                    <button
                      type="button"
                      disabled={markingAll || markingId === item.id}
                      onClick={() => void markOneRead(item.id)}
                      className="btn btn-ghost btn-sm mt-3 shrink-0"
                    >
                      {markingId === item.id ? "Marking…" : "Mark read"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {nextCursor && (
          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="btn btn-ghost btn-sm"
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          </div>
        )}
      </section>

      <section className="panel p-6 sm:p-8" aria-labelledby="notification-preferences-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="notification-preferences-heading"
              className="font-mono text-[13px] font-medium tracking-widest text-(color:--muted) uppercase"
            >
              Category preferences
            </h2>
            <p className="m-0 mt-1 text-sm text-(color:--muted)">
              Mute categories you don&apos;t want to receive. Unmuted categories remain on by
              default.
            </p>
          </div>
          {prefMessage && (
            <span className="text-sm text-(color:--green)" role="status">
              {prefMessage}
            </span>
          )}
        </div>

        {prefError && (
          <p className="form-alert mt-4" role="alert">
            {prefError}
          </p>
        )}

        <ul className="m-0 mt-5 list-none divide-y divide-(color:--border) p-0">
          {preferences.map((pref) => (
            <li
              key={pref.key}
              className="flex flex-wrap items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0"
            >
              <div className="min-w-0 flex-1">
                <p className="m-0 font-medium">{pref.label}</p>
                <p className="m-0 mt-0.5 text-sm text-(color:--muted)">{pref.description}</p>
              </div>
              <div className="flex items-center gap-4 text-sm">
                {pref.supportsInApp && (
                  <label className="inline-flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={pref.inAppEnabled}
                      disabled={savingCategory === `${pref.key}:inAppEnabled`}
                      onChange={(event) =>
                        void togglePreference(pref.key, "inAppEnabled", event.target.checked)
                      }
                    />
                    <span>In-app</span>
                  </label>
                )}
                {pref.supportsEmail && (
                  <label className="inline-flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={pref.emailEnabled}
                      disabled={savingCategory === `${pref.key}:emailEnabled`}
                      onChange={(event) =>
                        void togglePreference(pref.key, "emailEnabled", event.target.checked)
                      }
                    />
                    <span>Email</span>
                  </label>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <NotificationDetailModal
        notification={
          selectedNotification
            ? (items.find((item) => item.id === selectedNotification.id) ?? selectedNotification)
            : null
        }
        markingRead={selectedNotification !== null && markingId === selectedNotification.id}
        error={modalError}
        onClose={handleCloseModal}
      />
    </div>
  );
}
