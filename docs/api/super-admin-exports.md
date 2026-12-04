# Super-Admin CSV Exports

`apps/super-admin` exposes a single route handler for downloading CSV reports from the `/exports` page (`admin.mergio.in` in production; `http://localhost:3002` in dev).

Source: [`apps/super-admin/app/api/export/[type]/route.ts`](../../apps/super-admin/app/api/export/%5Btype%5D/route.ts)

## Endpoint

`GET /api/export/{type}`

### Auth & Required Role

Protected by `requireAdmin()` in [`apps/super-admin/lib/dal.ts`](../../apps/super-admin/lib/dal.ts):

- Requires a valid Better Auth session for a non-banned user with `isAdmin === true` (or a `githubLogin` listed in `ADMIN_GITHUB_LOGINS`).
- Any organizer (`isAdmin === true`) can call this endpoint; `isSuperAdmin` is not required.

### Parameters

| Location | Name       | Required | Description                                                                                                                                                             |
| -------- | ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Path     | `type`     | Yes      | Export dataset: `contributors`, `prs`, `leaderboard`, or `certificates`.                                                                                                |
| Query    | `seasonId` | No       | Filters `ScoreEvent` rows to a single season for `prs`, `leaderboard`, and `certificates`. When omitted or empty, all seasons are included. Ignored for `contributors`. |

> **Format:** Only CSV is supported. There is no `format` query parameter and no JSON response mode.

### Response Format

On success (`200 OK`), the endpoint returns a UTF-8 CSV attachment:

- `Content-Type: text/csv; charset=utf-8`
- `Content-Disposition: attachment; filename="<type>-YYYY-MM-DD.csv"` (UTC date)

Cell serialization (`toCsvRow`):

- `null` and `undefined` values become empty quoted strings (`""`).
- Numbers and booleans are written unquoted.
- Strings are double-quoted with internal `"` escaped as `""`. String values starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'` to prevent CSV formula injection.
- Rows are separated by `\n`.

---

## Export Types

### `GET /api/export/contributors`

All `User` records ordered by `createdAt` descending. Ignores `seasonId`.

- **Filename:** `contributors-YYYY-MM-DD.csv`

| Column            | Source                                                              |
| ----------------- | ------------------------------------------------------------------- |
| `User ID`         | `User.id`                                                           |
| `Name`            | `User.name`                                                         |
| `Email`           | `User.email`                                                        |
| `GitHub Login`    | `User.githubLogin`                                                  |
| `College`         | `UserProfile.college`                                               |
| `Graduation Year` | `UserProfile.graduationYear`                                        |
| `Phone`           | `UserProfile.phone`                                                 |
| `Discord`         | `UserProfile.discord`                                               |
| `Roles`           | `Registration` entries formatted as `ROLE(STATUS)` joined by `"; "` |
| `Is Admin`        | `User.isAdmin` (`true` / `false`)                                   |
| `Is Banned`       | `Boolean(User.bannedAt)` (`true` / `false`)                         |
| `Ban Reason`      | `User.banReason`                                                    |
| `Registered At`   | `User.createdAt.toISOString()`                                      |

### `GET /api/export/prs`

All `ScoreEvent` rows (optionally filtered by `seasonId`), ordered by `createdAt` descending. Includes both PR-linked score events and manual adjustments.

- **Filename:** `prs-YYYY-MM-DD.csv`

| Column         | Source                                 |
| -------------- | -------------------------------------- |
| `Event ID`     | `ScoreEvent.id`                        |
| `User Name`    | `User.name`                            |
| `User Email`   | `User.email`                           |
| `GitHub Login` | `User.githubLogin`                     |
| `PR Number`    | `PullRequest.number` (or `""` if none) |
| `PR Title`     | `PullRequest.title` (or `""` if none)  |
| `Points`       | `ScoreEvent.points`                    |
| `Kind`         | `ScoreEvent.kind`                      |
| `Rule Key`     | `ScoreEvent.ruleKey`                   |
| `Description`  | `ScoreEvent.description`               |
| `Season`       | `Season.name`                          |
| `Created At`   | `ScoreEvent.createdAt.toISOString()`   |

### `GET /api/export/leaderboard`

Aggregated `ScoreEvent` totals grouped by `userId` (optionally filtered by `seasonId`), ordered by total points descending. Only users with at least one matching `ScoreEvent` appear.

- **Filename:** `leaderboard-YYYY-MM-DD.csv`

| Column               | Source                                               |
| -------------------- | ---------------------------------------------------- |
| `Rank`               | 1-based position ordered by `Total Score` descending |
| `User ID`            | `ScoreEvent.userId`                                  |
| `Name`               | `User.name`                                          |
| `Email`              | `User.email`                                         |
| `GitHub Login`       | `User.githubLogin`                                   |
| `College`            | `UserProfile.college`                                |
| `Graduation Year`    | `UserProfile.graduationYear`                         |
| `Total Score`        | Sum of `ScoreEvent.points` (defaults to `0`)         |
| `Score Events Count` | Count of `ScoreEvent` rows (defaults to `0`)         |

### `GET /api/export/certificates`

All `Registration` records with `status = "APPROVED"`, ordered by `createdAt` ascending. When `seasonId` is provided, only that season's `ScoreEvent` rows are summed for `Total Score` and eligibility.

- **Filename:** `certificates-YYYY-MM-DD.csv`

| Column            | Source                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------ |
| `Registration ID` | `Registration.id`                                                                                      |
| `Name`            | `User.name`                                                                                            |
| `Email`           | `User.email`                                                                                           |
| `GitHub Login`    | `User.githubLogin`                                                                                     |
| `Role`            | `Registration.role`                                                                                    |
| `College`         | `UserProfile.college`                                                                                  |
| `Graduation Year` | `UserProfile.graduationYear`                                                                           |
| `Total Score`     | Sum of the user's `ScoreEvent.points` (scoped by `seasonId` if set)                                    |
| `Is Eligible`     | `"YES"` if `!User.bannedAt` and either `Role !== "CONTRIBUTOR"` or `Total Score > 0`; otherwise `"NO"` |

---

## Error & Auth Responses

| Status | Body / Location                   | When                                                                      |
| ------ | --------------------------------- | ------------------------------------------------------------------------- |
| `400`  | Plain text: `Invalid export type` | `type` is not `contributors`, `prs`, `leaderboard`, or `certificates`.    |
| `307`  | Redirect to `/login`              | No active Better Auth session (`requireAdmin()`).                         |
| `307`  | Redirect to `/unauthorized`       | Signed-in user is banned or is not an admin/organizer (`requireAdmin()`). |
