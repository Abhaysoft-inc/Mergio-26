# Notifications, Follows & Announcements API

Mergio's in-app notification system, notification preferences, project follows, and announcements (F-13) live across four packages/apps:

| Where | What |
| --- | --- |
| `packages/db` | Canonical categories (`NOTIFICATION_CATEGORIES`), preference resolution & updates, notification creation (`notifyUser`, `notifyAndQueueEmail`), HMAC unsubscribe tokens (`@repo/db/unsubscribe`), project follows (`@repo/db/project-follows`), and shared feed/email announcement queries & mutations (`@repo/db/announcements`). |
| `apps/web` | Signed-in `/notifications` UI, public `/announcements` feed, `GET/PATCH` endpoints under `/api/v1/notifications`, `/api/v1/me/*`, `/api/v1/projects/{ref}/follow`, `/api/v1/announcements`, and `/api/v1/unsubscribe`. |
| `apps/super-admin` | Organizer announcement management at `/emails/announcements` (consolidating both Feed & Notification Announcements and Email Campaigns via `requireAdmin()` audit-logged Server Actions in `apps/super-admin/app/emails/actions.ts`). |
| `apps/backend` | Polls scheduled announcements and `EmailOutbox` every 15 s, dispatches weekly digest emails on Mondays after 08:00 IST, and publishes due scheduled feed announcements (`notifyAndQueueEmail`). |

## Conventions

- **Authentication**: User routes under `/api/v1` use `withRole("SIGNED_IN", ...)` with the `SameSite=Lax` session cookie. Unauthenticated callers receive `401` with `{"error": {"message": "Sign in first."}}`.
- **Write requests (CSRF protection)**: Authenticated write endpoints (`PATCH`, `POST`, `DELETE`) use `readJson(request)` and require `Content-Type: application/json` with a JSON object body (`{}` when no fields are needed). Missing/wrong content type returns `415` (`"Send the body as application/json."`); non-object or malformed JSON returns `400` (`"The body must be a JSON object."` or `"The body is not valid JSON."`).
- **Headers & errors**: All JSON responses set `Cache-Control: no-store`. Errors use `{"error": {"message": "..."}}`.
- **Canonical categories (`NotificationCategory`)**:
  - `registration-status` — `supportsInApp: true`, `supportsEmail: true`
  - `project-status` — `supportsInApp: true`, `supportsEmail: true`
  - `pr-scored` — `supportsInApp: true`, `supportsEmail: true`
  - `pr-invalidated` — `supportsInApp: true`, `supportsEmail: true`
  - `badge-earned` — `supportsInApp: true`, `supportsEmail: true`
  - `dispute-update` — `supportsInApp: true`, `supportsEmail: true`
  - `announcement` — `supportsInApp: true`, `supportsEmail: true`
  - `weekly-digest` — `supportsInApp: false`, `supportsEmail: true`

---

## Endpoints

### `GET /api/v1/notifications`

Lists the signed-in user's in-app notifications ordered newest first (`createdAt desc, id desc`) with cursor pagination.

- **Auth**: Signed-in user (`withRole("SIGNED_IN")`).
- **Query parameters**:
  - `unread` (optional): `"1"` or `"true"` filters to unread notifications (`readAt: null`).
  - `limit` (optional, default `20`): integer from `1` to `50`.
  - `cursor` (optional): notification `id` from a previous page's `nextCursor`.
- **Response (`200`)**:

```json
{
  "notifications": [
    {
      "id": "cm...",
      "category": "pr-scored",
      "title": "...",
      "body": "...",
      "href": "/dashboard",
      "readAt": null,
      "createdAt": "2026-12-04T12:00:00.000Z"
    }
  ],
  "unreadCount": 3,
  "nextCursor": "cm..."
}
```

- **Errors**:
  - `400`: `"limit must be an integer between 1 and 50."`
  - `401`: `"Sign in first."`

---

### `PATCH /api/v1/notifications/read`

Marks one or more (or all) of the signed-in user's unread notifications as read (`readAt = now()`). Updates are scoped to the authenticated `userId`.

- **Auth**: Signed-in user (`withRole("SIGNED_IN")`).
- **Headers**: `Content-Type: application/json`.
- **Body** (either form):
  - `{"all": true}` — marks all unread notifications for the signed-in user as read.
  - `{"ids": ["..."]}` — marks `1..100` non-empty notification IDs as read.
- **Response (`200`)**:

```json
{
  "updatedCount": 2,
  "unreadCount": 1
}
```

- **Errors**:
  - `400`: validation error such as `"Provide at least one notification id."`, `"Mark at most 100 notifications at a time."`, or `"Invalid request body."`
  - `401`: `"Sign in first."`
  - `415`: `"Send the body as application/json."`

---

### `GET /api/v1/me/notification-preferences`

Returns the signed-in user's effective notification channel preferences across all canonical categories (merging stored `NotificationPreference` rows with defaults).

- **Auth**: Signed-in user (`withRole("SIGNED_IN")`).
- **Response (`200`)**:

```json
{
  "preferences": [
    {
      "key": "registration-status",
      "label": "Registration status",
      "description": "Approvals and updates for your mentor or maintainer registration.",
      "supportsInApp": true,
      "supportsEmail": true,
      "inAppEnabled": true,
      "emailEnabled": true
    }
  ]
}
```

- **Errors**:
  - `401`: `"Sign in first."`

---

### `PATCH /api/v1/me/notification-preferences`

Updates per-category in-app and/or email notification toggles for the signed-in user, returning the full updated `preferences` array.

- **Auth**: Signed-in user (`withRole("SIGNED_IN")`).
- **Headers**: `Content-Type: application/json`.
- **Body** (batch or single object):
  - Batch: `{"preferences": [{"category": "pr-scored", "inAppEnabled": true, "emailEnabled": false}]}` (`1` to `NOTIFICATION_CATEGORIES.length` items)
  - Single: `{"category": "weekly-digest", "emailEnabled": false}`
  - Each item must include at least one of `inAppEnabled` or `emailEnabled` and cannot enable a channel where the category's `supportsInApp` or `supportsEmail` is `false` (for example, enabling `inAppEnabled: true` on `weekly-digest`).
- **Response (`200`)**: `{"preferences": [...]}` (same shape as `GET /api/v1/me/notification-preferences`).
- **Errors**:
  - `400`: `"Unknown notification category."`, `"Specify inAppEnabled or emailEnabled."`, `"Provide at least one preference update."`, or `"<Label> does not support in-app notifications."` / `"<Label> does not support email notifications."`
  - `401`: `"Sign in first."`
  - `415`: `"Send the body as application/json."`

---

### `GET /api/v1/me/followed-projects`

Lists the signed-in user's followed live projects in the active season with pagination and follower counts.

- **Auth**: Signed-in user (`withRole("SIGNED_IN")`).
- **Query parameters**:
  - `page` (optional, default `1`): positive integer (`>= 1`).
  - `pageSize` (optional, default `25`): integer from `1` to `50`.
- **Response (`200`)**:
  - When an active season exists:

```json
{
  "season": { "slug": "mergio-2026", "name": "Mergio 2026" },
  "projects": [
    {
      "followId": "cm...",
      "followedAt": "2026-12-04T12:00:00.000Z",
      "followed": true,
      "followerCount": 14,
      "project": {
        "id": "cm...",
        "slug": "example-project",
        "name": "Example Project",
        "description": "...",
        "techStack": ["TypeScript"],
        "difficulty": { "beginner": 2, "intermediate": 3, "advanced": 1 },
        "logoUrl": null,
        "discordChannel": null,
        "contributingUrl": null,
        "expectedMentors": 2,
        "license": "MIT",
        "approvedAt": "2026-12-01T00:00:00.000Z",
        "repos": [
          {
            "id": "cm...",
            "githubRepoId": "12345678",
            "fullName": "org/repo",
            "owner": "org",
            "name": "repo",
            "url": "https://github.com/org/repo",
            "trackingStatus": "ACTIVE"
          }
        ]
      }
    }
  ],
  "page": 1,
  "pageSize": 25,
  "total": 1,
  "pages": 1
}
```

  - When no active season exists: `{"season": null, "projects": [], "page": 1, "pageSize": pageSize, "total": 0, "pages": 1}`.
- **Errors**:
  - `400`: `"page must be a positive integer."` or `"pageSize must be an integer between 1 and 50."`
  - `401`: `"Sign in first."`

---

### `POST /api/v1/projects/{ref}/follow`

Idempotently follows a live, active-season project identified by project `id` or active-season `slug`. Draft, rejected, unpublished, archived, or missing projects return `404`.

- **Auth**: Signed-in user (`withRole("SIGNED_IN")`).
- **Headers**: `Content-Type: application/json` (for example, body `{}`).
- **Path parameter**: `ref` — project `id` or active-season `slug`.
- **Response (`200`)**:

```json
{
  "followed": true,
  "created": true,
  "projectId": "cm...",
  "slug": "example-project",
  "followerCount": 15
}
```

(`created` is `false` if the user already followed the project.)

- **Errors**:
  - `401`: `"Sign in first."`
  - `404`: `"Project not found."`
  - `415`: `"Send the body as application/json."`

---

### `DELETE /api/v1/projects/{ref}/follow`

Idempotently unfollows a project identified by project `id` or active-season `slug` (allows cleaning up follows on previously approved/archived projects while protecting never-approved drafts and rejected applications).

- **Auth**: Signed-in user (`withRole("SIGNED_IN")`).
- **Headers**: `Content-Type: application/json` (for example, body `{}`).
- **Path parameter**: `ref` — project `id` or active-season `slug`.
- **Response (`200`)**:

```json
{
  "followed": false,
  "removed": true,
  "projectId": "cm...",
  "slug": "example-project",
  "followerCount": 14
}
```

- **Errors**:
  - `401`: `"Sign in first."`
  - `404`: `"Project not found."`
  - `415`: `"Send the body as application/json."`

---

### `GET /api/v1/announcements`

Lists published feed announcements (`kind: "FEED"`, `published: true`), ordered pinned first then newest (`pinned desc, publishedAt desc, createdAt desc`), filtered server-side to the viewer's eligible audiences.

- **Auth**: Public (`EVERYONE` for signed-out visitors; role-derived audiences from `visibleAudiencesForRoles` for signed-in users, including pending/approved maintainer registrations for `MAINTAINERS`).
- **Query parameters**:
  - `audience` (optional): one of `EVERYONE`, `CONTRIBUTORS`, `MENTORS`, `MAINTAINERS`, `PROJECT_ADMINS`.
  - `limit` (optional, default `20`): integer from `1` to `50`.
- **Response (`200`)**:

```json
{
  "announcements": [
    {
      "id": "cm...",
      "title": "Mid-season check-in",
      "content": "Markdown body...",
      "audience": "EVERYONE",
      "pinned": true,
      "publishedAt": "2026-12-04T12:00:00.000Z",
      "createdAt": "2026-12-04T11:30:00.000Z",
      "author": {
        "name": "Organizer",
        "githubLogin": "organizer"
      }
    }
  ],
  "allowedAudiences": ["EVERYONE", "CONTRIBUTORS"]
}
```

- **Errors**:
  - `400`: `"limit must be an integer between 1 and 50."` or `"Invalid announcement audience."`
  - `401`: `"Sign in with an eligible role to view this audience."` (unauthenticated caller explicitly filtering for a restricted `audience`)
  - `403`: `"You do not have access to this announcement audience."` (authenticated caller explicitly filtering for an ineligible `audience`)

---

### `GET /api/v1/unsubscribe` / `POST /api/v1/unsubscribe`

Per-category HMAC-signed email unsubscribe for notification categories (`pr-scored`, `announcement`, `weekly-digest`, etc.). `GET` validates the token without mutating preferences and renders an explicit HTML confirmation form; `POST` mutates `NotificationPreference` for HTML form submissions (`confirm=1`), RFC 8058 `List-Unsubscribe=One-Click`, and JSON (`{"token": "..."}`). See [docs/api/email.md](./email.md) for details.

---

## Organizer announcement administration (`/admin/announcements` consolidated)

The legacy `apps/web` admin UI (`/admin/announcements`) and JSON routes (`/api/v1/admin/announcements` and `/api/v1/admin/announcements/{id}`) were removed and consolidated into **`apps/super-admin`** at **`/emails/announcements`** (`admin.mergio.in`).

- Organizers manage both **Feed & Notification Announcements** (`kind: "FEED"`) and **Email Campaigns** (`kind: "EMAIL_CAMPAIGN"`) on `/emails/announcements`.
- All feed mutations run through `requireAdmin()`-protected, audit-logged Next.js Server Actions in `apps/super-admin/app/emails/actions.ts` backed by `@repo/db/announcements`:
  - `createFeedAnnouncementAction(rawBody)` — creates a draft, scheduled announcement (`scheduledAt`), or immediately published announcement (`publishNow: true`) with optional email blast (`sendEmail`), triggers `deliverAfterResponse(result.emailIds)`, writes audit action `PUBLISH_FEED_ANNOUNCEMENT` or `CREATE_FEED_ANNOUNCEMENT`, and revalidates `/emails/announcements` and `/emails`.
  - `updateFeedAnnouncementAction(id, rawBody)` — updates, pins/unpins, schedules, or publishes a feed announcement (returns conflict error if changing `audience`, `scheduledAt`, `sendEmail`, or `publishNow` after publication), triggers `deliverAfterResponse`, and writes `PUBLISH_FEED_ANNOUNCEMENT` or `UPDATE_FEED_ANNOUNCEMENT` audit log entries.
  - `deleteFeedAnnouncementAction(id)` — deletes a feed announcement and writes `DELETE_FEED_ANNOUNCEMENT` audit log entries.
- Email campaigns continue using `sendAnnouncementAction` in `apps/super-admin/app/emails/actions.ts`.
