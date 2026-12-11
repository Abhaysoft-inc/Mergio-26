<div align="center">

  # Mergio

  **A Nationwide Open-Source Initiative Presented by Google Developer Groups (GDG) on Campus — KNIT Sultanpur, Uttar Pradesh**

  
  Building a nationwide community where developers, maintainers, and mentors collaborate on production-grade open-source software.

  <img src="./assets/mergio-banner.jpeg" width="100%" alt="Mergio Welcome Banner">
  <p>
    <a href="https://mergio.in"><img src="https://img.shields.io/badge/Website-mergio.in-0A66C2?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Mergio Website"></a>
    <a href="https://github.com/mergio-org"><img src="https://img.shields.io/badge/GitHub-Organization-181717?style=for-the-badge&logo=github&logoColor=white" alt="Mergio GitHub"></a>
    <a href="https://www.instagram.com/gdgoncampusknitsul/"><img src="https://img.shields.io/badge/Instagram-Follow-E4405F?style=for-the-badge&logo=instagram&logoColor=white" alt="GDG on Campus KNIT Instagram"></a>
    <a href="https://www.linkedin.com/company/mergio/posts/"><img src="https://img.shields.io/badge/LinkedIn-Follow-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white" alt="Mergio LinkedIn"></a>
    <a href="https://x.com/gdgoncampusknit"><img src="https://img.shields.io/badge/X-Follow-000000?style=for-the-badge&logo=x&logoColor=white" alt="GDG on Campus KNIT on X"></a>
    <a href="mailto:gdgknit@knit.ac.in"><img src="https://img.shields.io/badge/Email-Contact-D14836?style=for-the-badge&logo=gmail&logoColor=white" alt="Email the Mergio organizing team"></a>
  </p>
</div>

---

## About Mergio

Mergio is a premier nationwide open-source program designed to foster engineering excellence, open-source adoption, and large-scale collaborative development across India. Built to connect ambitious developers, active repository maintainers, and seasoned mentors, Mergio provides a high-impact platform where talent collaborates on production-grade software.

Open-source software powers modern technology infrastructure. Mergio is architected to scale open-source culture across universities and developer communities throughout India. The initiative bridges the gap between academic learning and industry engineering standards by creating an environment where:

- **Developers** solve real architectural challenges, work within production Git workflows, submit high-quality pull requests, and gain nationwide recognition.
- **Project Maintainers** scale their codebases, accelerate product roadmaps, and build sustained contributor communities around impactful open-source repositories.
- **Domain Mentors** guide technical design decisions, maintain review rigor, and uphold engineering best practices across domains.

All contributions are tracked through a transparent, merit-based scoring system and showcased on a public nationwide leaderboard.

## Table of Contents

- [Program Structure & Governance](#program-structure--governance)
- [Technical Architecture](#technical-architecture)
- [Local Development Setup](#local-development-setup)
- [GitHub Authentication & Authorization](#github-authentication--authorization)
- [Repository Commands](#repository-commands)
- [Organizing Body & Contact](#organizing-body--contact)

---

## Program Structure & Governance

Mergio is organized and governed by **GDG on Campus KNIT** (Kamla Nehru Institute of Technology, Sultanpur, Uttar Pradesh). The team oversees repository curation, platform infrastructure, issue standardization, and review integrity.

### Core Ecosystem Roles

Participation in Mergio is organized across three specialized tracks:

<details>
  <summary><strong>1. Contributors</strong></summary>

  - Developers and engineers across India contributing to curated open-source projects.
  - Tackle challenges across distributed systems, modern web platforms, mobile frameworks, developer tooling, and AI/ML pipelines.
  - Deliver clean, tested code, participate in peer reviews, and accumulate points based on issue complexity and impact.
</details>

<details>
  <summary><strong>2. Maintainers</strong></summary>

  - Authors and core leads of established open-source repositories.
  - Define technical roadmaps, curate issues categorized by complexity (`easy`, `medium`, `hard`), and establish contribution standards.
  - Review incoming pull requests, provide architectural feedback, and merge high-standard code into production branches.
</details>

<details>
  <summary><strong>3. Mentors</strong></summary>

  - Senior engineers, alumni, and domain specialists across core technical disciplines.
  - Provide architectural guidance, assist with complex code reviews, and unblock teams on technical roadblocks.
  - Ensure contributions adhere to security standards, performance benchmarks, and clean code principles.
</details>

### Program Milestones

The program operates across structured, synchronized phases:

| Phase | Milestone | Description |
|---|---|---|
| 01 | **Repository Onboarding & Audit** | Maintainers submit repositories; the organizing committee audits project roadmaps, contribution documentation, and issue readiness. |
| 02 | **National Registration & Orientation** | Registrations open nationwide via GitHub OAuth, allowing participants to assemble profiles and browse vetted codebases. |
| 03 | **Contribution Sprints** | Intensive engineering cycles where developers claim issues, open pull requests, collaborate with maintainers, and score points on the leaderboard. |
| 04 | **Code Freeze & Final Audits** | Contribution cutoff followed by final maintainer reviews and audit verification. |
| 05 | **Leaderboard Finalization & Certification** | Publication of nationwide rankings and distribution of verifiable, official credentials recognizing contributors, maintainers, and mentors. |

---

## Technical Architecture

The Mergio platform is architected as a high-performance monorepo uniting the public participant portal, the administrative console, backend services, and shared libraries.

### Technology Stack

<div align="center">

![Technology stack](https://skillicons.dev/icons?i=nextjs,react,ts,express,prisma,postgres,redis,tailwind,docker)

</div>

- **Participant Web Portal:** Next.js 16, React, and shared UI components built with Tailwind CSS v4.
- **Organizer Admin Console:** Next.js 16.
- **Backend API:** Express 5 and TypeScript.
- **Database & ORM:** PostgreSQL and Prisma 7.
- **Supporting services:** Redis, Resend, and Docker Compose.
- **Workspace tooling:** pnpm, shared ESLint configuration, and shared TypeScript configuration.

### Monorepo Structure

```text
Mergio-26/
├── apps/
│   ├── web/                 Next.js 16 public participant portal (http://localhost:3001)
│   ├── super-admin/         Next.js 16 organizer admin console (http://localhost:3002)
│   └── backend/             Express 5 + TypeScript API service (http://localhost:4000)
├── packages/
│   ├── db/                  Prisma 7 schema, PostgreSQL migrations and shared Prisma client
│   ├── email/               Editable email templates, renderer, outbox queueing and Resend sender
│   ├── scoring/             Pure, unit-tested scoring engine and shared ranking/queue helpers
│   ├── ui/                  Shared React components (Tailwind CSS v4)
│   ├── tailwind-config/     Shared Tailwind theme and PostCSS configuration
│   ├── eslint-config/       Shared ESLint configurations
│   └── typescript-config/   Shared TypeScript configurations
└── docker-compose.yml       Local PostgreSQL 16 and Redis for development
```

### Application Stack

- **Participant Web Portal (`apps/web`)**: Public platform for project discovery, registration, guidelines, milestone timelines, and real-time national leaderboard analytics.
- **Organizer Admin Console (`apps/super-admin`)**: Secured operations hub for the GDG KNIT organizing committee to manage:
  - Project review and maintainer approval queues.
  - Mentor application screening.
  - Nationwide participant search and profile inspection with full score ledgers.
  - Program season management and event timelines with change history diff tracking.
  - Manual score adjustments with mandatory audit justifications.
  - GitHub App webhook health, delivery logs, failure rate tracking, and repository resyncs.
  - Comprehensive CSV exports for participants, merged pull requests, final rankings, and certificate issuing batches.
  - Immutable audit trail recording every administrative state mutation.
- **Backend API (`apps/backend`)**: Express 5 service powering webhook processing, external integrations, and background automations.

---

## Local Development Setup

### Prerequisites

- [Node.js](https://nodejs.org/) 24 or newer
- [pnpm](https://pnpm.io/) (`npm install -g pnpm` or `corepack enable`)
- [Docker](https://docs.docker.com/get-docker/) (for local PostgreSQL database)

### Step-by-Step Setup

#### 1. Clone the repository and install dependencies

From the project root:

```sh
git clone git@github.com:TheCodeHeist-Coder/Mergio-26.git
cd Mergio-26
pnpm install
```

> **Note:** As a pnpm monorepo, dependencies for all applications and packages are resolved and installed simultaneously from the **root directory**.

#### 2. Configure environment variables

Generate the environment configuration files for each workspace:

```sh
cp packages/db/.env.example packages/db/.env
cp apps/web/.env.example apps/web/.env
cp apps/super-admin/.env.example apps/super-admin/.env
cp apps/backend/.env.example apps/backend/.env
```

Ensure the `DATABASE_URL` matches across all `.env` files. The default connection string configured for the local Docker environment is:

```env
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/mergio?schema=public"
```

### GitHub Sign-in & Sessions

Registration uses [Better Auth](https://www.better-auth.com) with GitHub as the only provider. We request only `read:user` and `user:email`, never repository access.

1. On GitHub, go to **Settings > Developer settings > OAuth Apps > New OAuth App**.
2. Set **Homepage URL** to `https://mergio.in`. Under **Redirect URIs** add `http://localhost:3001/api/auth/callback/github` and `https://mergio.in/api/auth/callback/github`. Leave wildcard matching, device flow and token expiry off.
3. Copy the **Client ID** into `GITHUB_CLIENT_ID`. Generate a **Client secret** and copy it into `GITHUB_CLIENT_SECRET`.
4. Generate `BETTER_AUTH_SECRET` with `openssl rand -base64 32`, and set `BETTER_AUTH_URL="http://localhost:3001"`.
5. Optional: list GitHub usernames in `ADMIN_GITHUB_LOGINS` (comma separated) to make those people super admins the next time they sign in.

Returning people sign in at `/login`; new people start at `/register`, which asks for a role first. Both accept a `next` path to come back to, and only paths on this site are followed.

#### Sessions & Bans

Sessions are rows in the `Session` table, referenced by an httpOnly, `SameSite=Lax` cookie (`Secure` whenever `BETTER_AUTH_URL` is https). They last 30 days and roll: a session used after it is a day old is extended to 30 days from then, with a 60-second cookie cache so bans and revocations take effect within a minute.

Organizers can ban a person (`User.bannedAt`, `banReason`), which deletes all of their sessions in one transaction and blocks future sign-ins.

#### Auth and Admin API

JSON endpoints under `/api/v1` (authenticated with the session cookie; writes require `Content-Type: application/json`; see [docs/api/notifications.md](docs/api/notifications.md) and [docs/api/email.md](docs/api/email.md)):

- `GET /auth/github?next=/dashboard` — starts GitHub sign-in and redirects back to `next`.
- `POST /auth/logout` — deletes the current session and clears the cookie (`204`).
- `GET /me` — returns `{id, githubId, githubLogin, name, email, image, staffRole, roles, registrations, createdAt}`.
- `GET /notifications` — returns `{notifications, unreadCount, nextCursor}` for the signed-in user (supports `?unread=1&limit=20&cursor=...`).
- `PATCH /notifications/read` — marks the signed-in user's notifications as read (`{"ids": [...]}` or `{"all": true}`), returning `{updatedCount, unreadCount}`.
- `GET /me/notification-preferences` — returns per-category `{inAppEnabled, emailEnabled}` preferences for the signed-in user.
- `PATCH /me/notification-preferences` — updates per-category mute settings (`{"preferences": [{"category": "...", "inAppEnabled"?: boolean, "emailEnabled"?: boolean}]}`).
- `GET /unsubscribe?token=...` — validates a signed per-category unsubscribe token without modifying preferences and renders an explicit HTML confirmation form (mail-scanner safe; no active session required).
- `POST /unsubscribe` — idempotently disables `emailEnabled` for the token's category (`confirm=1` form submission returning HTML, `List-Unsubscribe=One-Click` form body for RFC 8058 returning `{"ok": true, "category"}`, or JSON `{"token": "..."}`).
- `GET /email/unsubscribe?email=...&token=...` / `POST /email/unsubscribe?email=...&token=...` — global RFC 8058 bulk-email unsubscribe adding the address to `EmailSuppression`.
- `GET /announcements` — returns `{announcements, allowedAudiences}` for published announcements visible to the viewer's eligible audiences (`?audience=...&limit=20`).
- `POST /projects/{ref}/follow` — idempotently follows a live active-season project by id or slug (`Content-Type: application/json`, e.g. `{}`).
- `DELETE /projects/{ref}/follow` — idempotently unfollows a project by id or slug (`Content-Type: application/json`, e.g. `{}`).
- `GET /me/followed-projects` — paginated list of the signed-in user's followed live active-season projects (`?page=1&pageSize=25`).
- Organizer feed and email announcements are consolidated in `apps/super-admin` at `/emails/announcements` (protected by `requireAdmin()` audit-logged Server Actions; see [docs/api/notifications.md](docs/api/notifications.md) and [docs/api/email.md](docs/api/email.md)).
- `POST /admin/users/{id}/ban` / `DELETE /admin/users/{id}/ban` — ban or unban a user.
- `DELETE /admin/users/{id}/sessions` — revoke all sessions for a user.
- `PUT /admin/users/{id}/staff-role` — set `staffRole` (`"ORGANIZER" | "SUPER_ADMIN" | null`).

#### Email Delivery Strategy

Emails are rendered through `@repo/email` and persisted in `EmailOutbox` alongside the triggering transaction. Next.js (`apps/web` and `apps/super-admin`) runs non-blocking post-response fast-path delivery (`deliverAfterResponse`) unless `EMAIL_FAST_PATH="false"` is set. `apps/backend` polls scheduled announcements and `EmailOutbox` every 15 seconds, recovers stale `SENDING` locks, retries transient Resend failures within `EMAIL_DAILY_LIMIT`, expires stale unsent emails after 7 days, and dispatches weekly digest emails on Mondays after 08:00 IST. Required env: `RESEND_API_KEY`, `EMAIL_FROM`, `BETTER_AUTH_URL` (or `NEXT_PUBLIC_WEB_URL`), and `BETTER_AUTH_SECRET` (plus optional `NOTIFICATION_UNSUBSCRIBE_SECRET` and `EMAIL_DAILY_LIMIT`). See [docs/api/email.md](docs/api/email.md).

Configure your GitHub OAuth credentials in `apps/web/.env` and `apps/super-admin/.env` (see [GitHub Authentication & Authorization](#github-authentication--authorization) below).

#### 3. Initialize the database

Start the PostgreSQL service using Docker Compose:

```sh
docker compose up -d
```

Run schema migrations and generate the Prisma Client:

```sh
pnpm db:migrate
pnpm db:generate
```

#### 4. Launch development services

Start all platform applications concurrently:

```sh
pnpm dev
```

Available endpoints:

- **Participant Web Portal**: http://localhost:3001
- **Organizer Super-Admin**: http://localhost:3002
- **Backend API**: http://localhost:4000

To launch an individual service:

```sh
pnpm dev --filter web          # Participant portal only
pnpm dev --filter super-admin  # Admin console only
pnpm dev --filter backend      # Backend API only
```

---

## GitHub Authentication & Authorization

Authentication is handled via [Better Auth](https://www.better-auth.com) backed by GitHub OAuth.

1. Register a GitHub OAuth App (**Settings > Developer settings > OAuth Apps > New OAuth App**).
2. Set **Homepage URL** to `http://localhost:3001` (or your production domain).
3. Under **Redirect URIs**, register:
   - `http://localhost:3001/api/auth/callback/github`
   - `https://mergio.in/api/auth/callback/github`
4. Copy the **Client ID** into `GITHUB_CLIENT_ID` and **Client Secret** into `GITHUB_CLIENT_SECRET`.
5. Set `BETTER_AUTH_SECRET` to a cryptographically secure random value (`openssl rand -base64 32`).
6. **Administrator Privileges**: In `apps/web/.env`, add your GitHub username to `ADMIN_GITHUB_LOGINS`:

   ```env
   ADMIN_GITHUB_LOGINS="your_github_username"
   ```

   Upon sign-in, your account will be granted `isAdmin: true` in the database, granting access to the Super-Admin operations console at `http://localhost:3002`.

---

## Repository Commands

All project workflows can be triggered from the monorepo root:

| Command | Description |
|---|---|
| `pnpm dev` | Launch all applications in development mode |
| `pnpm build` | Compile and build all applications and packages |
| `pnpm lint` | Execute ESLint verification across workspaces |
| `pnpm check-types` | Run TypeScript type checks across workspaces |
| `pnpm test` | Run the unit tests across all workspaces |
| `pnpm format` | Enforce code formatting with Prettier |
| `pnpm db:migrate` | Apply schema migrations in development |
| `pnpm db:generate` | Rebuild Prisma client types |
| `pnpm db:push` | Push the Prisma schema to the database without creating a migration |
| `pnpm db:studio` | Launch Prisma Studio database inspector at `http://localhost:5555` |
| `pnpm export:registrations` | Write every registration to CSV on stdout |

---

## Organizing Body & Contact

**Mergio** is organized and spearheaded by **Google Developer Groups (GDG) on Campus — KNIT Sultanpur, Uttar Pradesh**.

For partnerships, institutional participation, or project submissions, connect with the organizing committee through the official channels below or the portal.

<div align="center">
  <a href="https://mergio.in"><img src="https://img.shields.io/badge/Website-mergio.in-0A66C2?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Mergio Website"></a>
  <a href="https://www.instagram.com/gdgoncampusknitsul/"><img src="https://img.shields.io/badge/Instagram-@gdgoncampusknitsul-E4405F?style=for-the-badge&logo=instagram&logoColor=white" alt="Instagram"></a>
  <a href="https://www.linkedin.com/company/mergio/posts/"><img src="https://img.shields.io/badge/LinkedIn-Mergio-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white" alt="LinkedIn"></a>
  <a href="https://x.com/gdgoncampusknit"><img src="https://img.shields.io/badge/X-@gdgoncampusknit-000000?style=for-the-badge&logo=x&logoColor=white" alt="X"></a>
  <a href="mailto:gdgknit@knit.ac.in"><img src="https://img.shields.io/badge/Email-gdgknit%40knit.ac.in-D14836?style=for-the-badge&logo=gmail&logoColor=white" alt="Email"></a>
</div>

<div align="center">

**Built by GDG on Campus — KNIT Sultanpur, Uttar Pradesh**

*Learn together. Build together. Contribute to open source.*

</div>
