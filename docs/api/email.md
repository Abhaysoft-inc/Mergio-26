# Email: endpoints and how it works

Mergio's email (F-13, partly) lives in four places:

| Where | What |
| --- | --- |
| `packages/email` | Templates (`src/templates.ts`), the renderer, unsubscribe tokens, and the outbox: queueing and sending through Resend (`src/server`). |
| `apps/web` | Queues emails as things happen (project and registration decisions, welcome emails) and sends them right after the response. Handles invitation links (`/invite/<token>`) and unsubscribes. |
| `apps/super-admin` | The organizer pages at `/emails` on the admin panel (admin.mergio.in): outbox, templates, announcements, maintainer invitations. Queues announcements and invitations. |
| `apps/backend` worker | Every 15 s: retries what failed, sends announcements and invitations in batches within `EMAIL_DAILY_LIMIT`, expires emails unsent for 7 days. |

An email is written to `EmailOutbox` in the same transaction as the change it reports. Sending
claims the row first, and Resend gets the outbox id as its `Idempotency-Key`, so an email is sent
at most once even when the web app and the worker both try. Failures are retried with back-off
(1, 2, 4, 8 min …) up to 5 tries; Resend 4xx answers other than 429 fail at once.

**Kinds.** `TRANSACTIONAL` (decisions about the person's own account or project) is always sent.
`BULK` (announcements, invitations) carries an unsubscribe link and `List-Unsubscribe` headers,
skips suppressed addresses, and is sent after transactional email.

## Settings

| Variable | Where | |
| --- | --- | --- |
| `RESEND_API_KEY` | web (Vercel) and backend | Without it, emails only queue. |
| `EMAIL_FROM` | web and backend | e.g. `Mergio <noreply@mergio.in>`; the domain must be verified in Resend. |
| `EMAIL_DAILY_LIMIT` | backend (web shows it) | Default 100, Resend's free plan. |
| `BETTER_AUTH_SECRET` | web | Also signs unsubscribe links. |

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

## Organizer pages (server actions, no JSON API)

All under `/emails` in the admin panel (`apps/super-admin`, admin.mergio.in), for organizers
(`requireAdmin()` in every page and action; every change is written to the audit trail). The
admin panel needs the same `RESEND_API_KEY`, `EMAIL_FROM` and `EMAIL_DAILY_LIMIT` as the web app,
and `BETTER_AUTH_URL` pointing at mergio.in so links in emails (and signed unsubscribe links) are
the web app's:

- **Outbox**: every email, filter by status/category, search; open one to see it as sent, retry
  a failed or cancelled one, send a pending one now, or cancel it.
- **Templates**: edit subject and body of each automatic email with a live preview, send a test to
  yourself, switch an email off, or reset it to the default (`EmailTemplate` stores only edits).
- **Announcements**: write to everyone / contributors / maintainers / mentors (by default only
  people who opted in at registration), preview, test, send. Sending queues one email per
  recipient; the worker sends them in batches.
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
