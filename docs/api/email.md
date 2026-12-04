# Email: endpoints and how it works

Mergio's email (F-13, partly) lives in four places:

| Where | What |
| --- | --- |
| `packages/email` | Templates (`src/templates.ts`, including scoring/badge/dispute notifications), the renderer, unsubscribe tokens, and the outbox: queueing and sending through Resend (`src/server`). |
| `apps/web` | Queues emails in the triggering transaction (project/registration decisions, welcome emails, dispute updates) and triggers non-blocking post-response fast-path delivery unless `EMAIL_FAST_PATH="false"`. Handles invitation links (`/invite/<token>`), per-category and global unsubscribes, and public announcements (`/announcements`, `/api/v1/announcements`). |
| `apps/super-admin` | The organizer email and announcements pages at `/emails` on the admin panel (`admin.mergio.in`): outbox, templates, consolidated feed & email announcements (`/emails/announcements`), and maintainer invitations. Queues campaigns, publishes/schedules feed announcements, invites maintainers, and writes audit-trail entries. |
| `apps/backend` worker | Every 15 s: publishes due scheduled announcements, recovers stale `SENDING` locks, retries failed emails within `EMAIL_DAILY_LIMIT`, sends bulk announcements/invitations/weekly digests, and expires emails unsent for 7 days. |

An email is written to `EmailOutbox` in the same transaction as the change it reports (with `skipDuplicates` when `dedupeKey` is provided so duplicate events never abort transactions). Sending claims rows atomically via `FOR UPDATE SKIP LOCKED` -> `SENDING` (`lockedAt`), skips banned recipients and suppressed addresses on bulk mail, and sends to Resend with the outbox id as `Idempotency-Key` and a 15 s request timeout, so an email is sent at most once even when web apps and workers run concurrently. Failures are retried with back-off (1, 2, 4, 8 min …) up to 5 tries; Resend 4xx answers other than 408/409/425/429 fail at once.

**Kinds.** `TRANSACTIONAL` (decisions about the person's own account or project) is always sent.
`BULK` (announcements, invitations) carries an unsubscribe link and `List-Unsubscribe` headers,
skips suppressed addresses, and is sent after transactional email.

## Settings

| Variable | Where | |
| --- | --- | --- |
| `RESEND_API_KEY` | web, super-admin, and backend | Without it, emails only queue. |
| `EMAIL_FROM` | web, super-admin, and backend | e.g. `Mergio <noreply@mergio.in>`; the domain must be verified in Resend. |
| `EMAIL_DAILY_LIMIT` | backend (web shows it) | Default 100, Resend's free plan. |
| `EMAIL_FAST_PATH` | web and super-admin | Set to `"false"` to disable post-response sending and let backend handle all delivery. |
| `BETTER_AUTH_SECRET` | web | Signs session cookies and fallback unsubscribe links. |
| `NOTIFICATION_UNSUBSCRIBE_SECRET` | web and backend | Optional dedicated HMAC secret for per-category unsubscribe tokens (falls back to `BETTER_AUTH_SECRET`). |

## Endpoints

### `GET /invite/{token}`

The link in a maintainer invitation email. Public.

- **Valid token** (invitation not revoked): sets the `mergio_invite` cookie (HttpOnly, 30 days,
  `SameSite=Lax`) and redirects (307) to `/register?role=maintainer`. When the person registers
  as a maintainer, the invitation is linked to them (`REGISTERED`), and the repo it named
  pre-fills the form. Invitations sent to the same email address are linked too, with or
  without the cookie.
- **Unknown or revoked token**: the same redirect, without the cookie.

Tokens are 24 random bytes (base64url); only their SHA-256 is stored. Sending a reminder makes a
new token, so the previous link stops working.

### `GET /unsubscribe?email={email}&token={token}`

The footer link of announcement and invitation emails. Public page; it asks for a click before
unsubscribing (mail scanners open links on their own). With an invalid token it says so and
changes nothing.

### `POST /api/v1/email/unsubscribe?email={email}&token={token}`

One-click unsubscribe ([RFC 8058](https://www.rfc-editor.org/rfc/rfc8058)), called by mail apps
from the `List-Unsubscribe` header. No session, no body.

| Status | Body | When |
| --- | --- | --- |
| 200 | `{"unsubscribed": true}` | Token valid. The address is added to `EmailSuppression`, its profile's `updatesOptIn` is cleared, and its pending BULK emails are cancelled. Repeating it is harmless. |
| 400 | `{"error": "Invalid unsubscribe link."}` | Missing email, or a token not signed for this address. |

`GET` on the same URL redirects (303) to the `/unsubscribe` page.

The token is `base64url(HMAC-SHA256(BETTER_AUTH_SECRET, "unsubscribe:" + lower-case email))`.

### `GET /api/v1/unsubscribe?token={token}` / `POST /api/v1/unsubscribe`

Per-category unsubscribe for notification emails (`pr-scored`, `announcement`, `weekly-digest`, etc.), signed via `@repo/db/unsubscribe` (`HMAC-SHA256` over `(userId, category)`). Updates `NotificationPreference` (`emailEnabled: false`) for that category without requiring an active session or exposing user IDs/emails.

- **`GET /api/v1/unsubscribe?token={token}`**: validates the HMAC token without mutating preferences and renders an explicit HTML confirmation form (`POST /api/v1/unsubscribe` with `confirm=1`), preventing email security scanners and link prefetchers from mutating preferences. Sets `Cache-Control: no-store`.
- **`POST /api/v1/unsubscribe`**: idempotently disables `emailEnabled` for the signed category. Accepts `token` via query string (`?token=...`), `application/x-www-form-urlencoded` body, or JSON body (`{"token": "..."}`). Form submissions from the `GET` page (`confirm=1` without `List-Unsubscribe`) return an HTML `"Unsubscribed"` confirmation page (`200`); RFC 8058 `List-Unsubscribe=One-Click` POSTs and JSON/API POSTs return `200` `{"ok": true, "category": "..."}` (or `400` on missing/invalid tokens).

## Organizer pages (server actions)

All organizer email and announcement administration lives under `/emails` in the admin panel (`apps/super-admin`, `admin.mergio.in`), protected by `requireAdmin()` (every page/action writes audit-trail entries; the legacy `apps/web` `/admin/announcements` page and `/api/v1/admin/announcements` routes were removed and consolidated here). Both `apps/web` and `apps/super-admin` need the same `RESEND_API_KEY` (when fast-path is enabled), `EMAIL_FROM`, `EMAIL_DAILY_LIMIT`, and `BETTER_AUTH_URL` pointing at `mergio.in` so links in emails and signed unsubscribe links resolve to the web app:

- **Outbox**: every email, filter by status (`PENDING`, `SENDING`, `SENT`, `FAILED`, `CANCELLED`) or category, search; open one to see it as sent, retry a failed or cancelled one, send a pending one now, or cancel it.
- **Templates**: edit subject and body of each automatic email with a live preview, send a test to yourself, switch an email off, or reset it to the default (`EmailTemplate` stores only edits).
- **Announcements** (`/emails/announcements` in `super-admin`): manages both **Feed & Notification Announcements** (`kind: "FEED"`, with drafts, scheduling, pinning, optional notification/email dispatch via `createFeedAnnouncementAction` / `updateFeedAnnouncementAction` / `deleteFeedAnnouncementAction`) and **Email Campaigns** (`kind: "EMAIL_CAMPAIGN"` via `sendAnnouncementAction`), targeting `EVERYONE`, `CONTRIBUTORS`, `MAINTAINERS`, `PROJECT_ADMINS`, or `MENTORS`. See [docs/api/notifications.md](./notifications.md).
- **Invitations**: invite maintainers by email (one per line: `email, name, repo`), follow each
  invitation (invited → registered → submitted → approved), remind (new link) or revoke.

## Template syntax

```
{{name}}                     a variable (HTML-escaped)
{{#name}} … {{/name}}        only when the variable has a value
{{^name}} … {{/name}}        only when it's empty
**bold**   [text](https://…)   bare https://… links become clickable
> quote      - list item
[[Button text|https://…]]    a button, on a line of its own
```

Links must be `http(s)` or `mailto`; anything else becomes `#`. Each template's variables are
listed in `packages/email/src/templates.ts` and on its editor page.
