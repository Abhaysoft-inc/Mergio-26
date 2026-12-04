"use client";

import { useMemo, useState } from "react";
import {
  FEED_AUDIENCE_LABELS,
  FEED_AUDIENCE_OPTIONS,
  type FeedAnnouncementItem,
  type FeedAudienceValue,
} from "@/lib/emails/feed-announcements-schema";
import {
  createFeedAnnouncementAction,
  deleteFeedAnnouncementAction,
  updateFeedAnnouncementAction,
} from "../actions";

type PublishMode = "now" | "schedule" | "draft";
type StatusFilter = "all" | "published" | "scheduled" | "draft";

function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatDateTimeLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

function statusBadge(item: FeedAnnouncementItem) {
  if (item.published) {
    return {
      label: "Published",
      cls: "border-(color:--green) text-(color:--green)",
    };
  }
  if (item.scheduledAt) {
    return {
      label: "Scheduled",
      cls: "border-(color:--gold) text-(color:--gold)",
    };
  }
  return {
    label: "Draft",
    cls: "border-(color:--border-strong) text-(color:--dim)",
  };
}

export function FeedAnnouncementsClient({
  initialAnnouncements,
}: {
  initialAnnouncements: FeedAnnouncementItem[];
}) {
  const [items, setItems] = useState<FeedAnnouncementItem[]>(initialAnnouncements);
  const [filter, setFilter] = useState<StatusFilter>("all");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [preview, setPreview] = useState(false);
  const [audience, setAudience] = useState<FeedAudienceValue>("EVERYONE");
  const [pinned, setPinned] = useState(false);
  const [sendEmail, setSendEmail] = useState(false);
  const [mode, setMode] = useState<PublishMode>("now");
  const [scheduledLocal, setScheduledLocal] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const editingItem = useMemo(
    () => (editingId ? items.find((item) => item.id === editingId) ?? null : null),
    [editingId, items],
  );
  const editingPublished = Boolean(editingItem?.published);

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (filter === "published") return item.published;
      if (filter === "scheduled") return !item.published && item.scheduledAt !== null;
      if (filter === "draft") return !item.published && item.scheduledAt === null;
      return true;
    });
  }, [items, filter]);

  function resetForm() {
    setEditingId(null);
    setTitle("");
    setContent("");
    setPreview(false);
    setAudience("EVERYONE");
    setPinned(false);
    setSendEmail(false);
    setMode("now");
    setScheduledLocal("");
    setFormError(null);
  }

  function startEdit(item: FeedAnnouncementItem) {
    setEditingId(item.id);
    setTitle(item.title);
    setContent(item.content);
    setPreview(false);
    setAudience(item.audience);
    setPinned(item.pinned);
    setSendEmail(item.sendEmail);
    if (item.published) {
      setMode("now");
      setScheduledLocal("");
    } else if (item.scheduledAt) {
      setMode("schedule");
      setScheduledLocal(toLocalDateTimeInput(item.scheduledAt));
    } else {
      setMode("draft");
      setScheduledLocal("");
    }
    setFormError(null);
    setStatusMessage(null);
  }

  function upsertItem(next: FeedAnnouncementItem) {
    setItems((prev) => {
      const exists = prev.some((row) => row.id === next.id);
      return exists ? prev.map((row) => (row.id === next.id ? next : row)) : [next, ...prev];
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setStatusMessage(null);

    let scheduledAtIso: string | null = null;
    if (!editingPublished && mode === "schedule") {
      if (!scheduledLocal) {
        setFormError("Pick a date and time when scheduling an announcement.");
        return;
      }
      const parsed = new Date(scheduledLocal);
      if (Number.isNaN(parsed.getTime())) {
        setFormError("Invalid scheduled date/time.");
        return;
      }
      scheduledAtIso = parsed.toISOString();
    }

    setSubmitting(true);
    try {
      if (editingId) {
        const payload = editingPublished
          ? { title, content, pinned }
          : {
              title,
              content,
              audience,
              pinned,
              sendEmail,
              publishNow: mode === "now",
              scheduledAt: mode === "schedule" ? scheduledAtIso : null,
            };

        const res = await updateFeedAnnouncementAction(editingId, payload);
        if (!res.ok) {
          setFormError(res.error);
          return;
        }
        upsertItem(res.announcement);
        resetForm();
        if (!editingPublished && mode === "now") {
          setStatusMessage(
            `Published announcement (${res.notificationCount} in-app, ${res.queuedEmailCount} email(s) queued).`,
          );
        } else {
          setStatusMessage("Feed announcement updated.");
        }
      } else {
        const res = await createFeedAnnouncementAction({
          title,
          content,
          audience,
          pinned,
          sendEmail,
          publishNow: mode === "now",
          scheduledAt: mode === "schedule" ? scheduledAtIso : null,
        });
        if (!res.ok) {
          setFormError(res.error);
          return;
        }
        upsertItem(res.announcement);
        resetForm();
        if (mode === "now") {
          setStatusMessage(
            `Published announcement (${res.notificationCount} in-app, ${res.queuedEmailCount} email(s) queued).`,
          );
        } else if (mode === "schedule") {
          setStatusMessage("Feed announcement scheduled.");
        } else {
          setStatusMessage("Feed announcement draft saved.");
        }
      }
    } catch {
      setFormError("Request failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function togglePin(item: FeedAnnouncementItem) {
    setBusyId(item.id);
    setStatusMessage(null);
    setFormError(null);
    try {
      const res = await updateFeedAnnouncementAction(item.id, { pinned: !item.pinned });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      upsertItem(res.announcement);
      setStatusMessage(res.announcement.pinned ? "Announcement pinned." : "Announcement unpinned.");
    } catch {
      setFormError("Could not update pin status.");
    } finally {
      setBusyId(null);
    }
  }

  async function publishNow(item: FeedAnnouncementItem) {
    setBusyId(item.id);
    setStatusMessage(null);
    setFormError(null);
    try {
      const res = await updateFeedAnnouncementAction(item.id, { publishNow: true });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      upsertItem(res.announcement);
      if (editingId === item.id) resetForm();
      setStatusMessage(
        `Published "${res.announcement.title}" (${res.notificationCount} in-app, ${res.queuedEmailCount} email(s) queued).`,
      );
    } catch {
      setFormError("Could not publish announcement.");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteAnnouncement(id: string) {
    setBusyId(id);
    setStatusMessage(null);
    setFormError(null);
    try {
      const res = await deleteFeedAnnouncementAction(id);
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setItems((prev) => prev.filter((row) => row.id !== id));
      if (editingId === id) resetForm();
      setConfirmDeleteId(null);
      setStatusMessage("Feed announcement deleted.");
    } catch {
      setFormError("Could not delete announcement.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <section className="panel h-fit p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="m-0 font-mono text-xs font-medium tracking-widest text-(color:--muted) uppercase">
            {editingId ? "Edit feed announcement" : "New feed announcement"}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="btn btn-ghost btn-sm"
              disabled={submitting}
            >
              Cancel edit
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Title</span>
            <input
              type="text"
              required
              minLength={3}
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Week 2 checkpoint & scoring update"
              className="rounded-xl border border-(color:--border-strong) bg-(color:--surface-2) px-3.5 py-2 text-sm text-(color:--text)"
            />
          </label>

          <div className="flex flex-col gap-1.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium">Content (Markdown)</span>
              <button
                type="button"
                onClick={() => setPreview((v) => !v)}
                className="text-xs font-medium text-(color:--ice) hover:underline"
              >
                {preview ? "Edit Markdown" : "Preview"}
              </button>
            </div>
            {preview ? (
              <div className="min-h-36 rounded-xl border border-(color:--border-strong) bg-(color:--surface-2) p-3.5 text-sm whitespace-pre-wrap text-(color:--muted)">
                {content.trim() || "Nothing to preview yet."}
              </div>
            ) : (
              <textarea
                required
                rows={6}
                maxLength={20_000}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write Markdown announcement body..."
                className="rounded-xl border border-(color:--border-strong) bg-(color:--surface-2) px-3.5 py-2 text-sm text-(color:--text)"
              />
            )}
          </div>

          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Target audience</span>
            <select
              value={audience}
              disabled={editingPublished || submitting}
              onChange={(e) => setAudience(e.target.value as FeedAudienceValue)}
              className="rounded-xl border border-(color:--border-strong) bg-(color:--surface-2) px-3 py-2 text-sm text-(color:--text) disabled:opacity-60"
            >
              {FEED_AUDIENCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} — {option.description}
                </option>
              ))}
            </select>
            {editingPublished && (
              <span className="text-xs text-(color:--dim)">
                Audience cannot be changed after notifications have been dispatched.
              </span>
            )}
          </label>

          <div className="flex flex-col gap-2 text-sm">
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
              />
              <span>Pin prominently on announcements feed</span>
            </label>

            <label
              className={`flex items-center gap-2.5 ${editingPublished ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
            >
              <input
                type="checkbox"
                checked={sendEmail}
                disabled={editingPublished || submitting}
                onChange={(e) => setSendEmail(e.target.checked)}
              />
              <span>Send optional email blast (honours user unsubscribe preferences)</span>
            </label>
          </div>

          {!editingPublished && (
            <div className="flex flex-col gap-2 rounded-xl border border-(color:--border) p-3.5 text-sm">
              <span className="font-mono text-xs tracking-wider text-(color:--muted) uppercase">
                Delivery timing
              </span>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { key: "now", label: "Publish now" },
                    { key: "schedule", label: "Schedule" },
                    { key: "draft", label: "Save draft" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setMode(opt.key)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      mode === opt.key
                        ? "bg-(color:--ice-soft) text-(color:--text)"
                        : "border border-(color:--border-strong) text-(color:--muted) hover:text-(color:--text)"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {mode === "schedule" && (
                <label className="mt-1 flex flex-col gap-1 text-xs text-(color:--muted)">
                  <span>Publish at (your local timezone)</span>
                  <input
                    type="datetime-local"
                    required
                    value={scheduledLocal}
                    onChange={(e) => setScheduledLocal(e.target.value)}
                    className="rounded-lg border border-(color:--border-strong) bg-(color:--surface-2) px-3 py-1.5 text-sm text-(color:--text)"
                  />
                </label>
              )}
            </div>
          )}

          {formError && (
            <p role="alert" className="m-0 text-xs text-rose-400">
              {formError}
            </p>
          )}
          {statusMessage && <p className="m-0 text-xs text-emerald-400">{statusMessage}</p>}

          <button type="submit" disabled={submitting} className="btn btn-primary">
            {submitting
              ? "Saving..."
              : editingId
                ? !editingPublished && mode === "now"
                  ? "Save & publish now"
                  : "Save changes"
                : mode === "now"
                  ? "Publish announcement"
                  : mode === "schedule"
                    ? "Schedule announcement"
                    : "Save draft"}
          </button>
        </form>
      </section>

      <section className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1 rounded-3xl border border-(color:--border-strong) p-1">
            {(
              [
                { key: "all", label: `All (${items.length})` },
                {
                  key: "published",
                  label: `Published (${items.filter((i) => i.published).length})`,
                },
                {
                  key: "scheduled",
                  label: `Scheduled (${items.filter((i) => !i.published && i.scheduledAt !== null).length})`,
                },
                {
                  key: "draft",
                  label: `Drafts (${items.filter((i) => !i.published && i.scheduledAt === null).length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${
                  filter === tab.key
                    ? "bg-(color:--ice-soft) text-(color:--text)"
                    : "text-(color:--muted) hover:text-(color:--text)"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <div className="panel p-8 text-center text-sm text-(color:--muted)">
            No feed announcements match this filter.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {visibleItems.map((item) => {
              const badge = statusBadge(item);
              const busy = busyId === item.id;
              return (
                <article id={`feed-${item.id}`} key={item.id} className="panel p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium uppercase ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        {item.pinned && (
                          <span className="rounded-full bg-(color:--ice-soft) px-2.5 py-0.5 font-mono text-[11px] text-(color:--ice) uppercase">
                            Pinned
                          </span>
                        )}
                        <span className="rounded-full border border-(color:--border-strong) px-2.5 py-0.5 font-mono text-[11px] text-(color:--muted) uppercase">
                          {FEED_AUDIENCE_LABELS[item.audience]}
                        </span>
                        {item.sendEmail && (
                          <span className="rounded-full border border-(color:--border-strong) px-2.5 py-0.5 font-mono text-[11px] text-(color:--muted) uppercase">
                            {item.emailDispatchedAt ? "Email queued" : "Email blast"}
                          </span>
                        )}
                      </div>
                      <h4 className="mt-2.5 mb-0 text-lg font-semibold">{item.title}</h4>
                      <p className="mt-1 mb-0 text-xs text-(color:--dim)">
                        {item.published && item.publishedAt
                          ? `Published ${formatDateTimeLabel(item.publishedAt)}`
                          : item.scheduledAt
                            ? `Scheduled for ${formatDateTimeLabel(item.scheduledAt)}`
                            : `Draft updated ${formatDateTimeLabel(item.updatedAt)}`}
                        {item.author &&
                          ` · ${item.author.githubLogin ? `@${item.author.githubLogin}` : item.author.name}`}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!item.published && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => publishNow(item)}
                          className="btn btn-primary btn-sm"
                        >
                          Publish now
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => togglePin(item)}
                        className="btn btn-ghost btn-sm"
                      >
                        {item.pinned ? "Unpin" : "Pin"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => startEdit(item)}
                        className="btn btn-ghost btn-sm"
                      >
                        Edit
                      </button>
                      {confirmDeleteId === item.id ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => deleteAnnouncement(item.id)}
                            className="btn btn-sm bg-rose-600 text-white hover:bg-rose-500"
                          >
                            Confirm delete
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="btn btn-ghost btn-sm"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="btn btn-ghost btn-sm text-rose-400"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="mt-3 mb-0 whitespace-pre-wrap text-sm text-(color:--muted)">
                    {item.content}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
