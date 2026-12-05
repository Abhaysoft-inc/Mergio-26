# Organizing team cards

People who help run Mergio (organizers, volunteers, designers, speakers…) get a black-and-gold
**Organizing Team ID card** as proof that they were on the team. Organizers hand out codes; each
code adds its holder to the team with the role written on it.

| Who | Where | What |
| --- | --- | --- |
| Organizers | Console → **Organizing Team** (`apps/super-admin/app/team`) | **Invite by email** (below), or create codes to hand out yourself (role, optional team, how many, uses each, optional expiry). See who was sent and who used which code (Invited → Claimed), resend, revoke codes, remove members. Every change is in the audit log. |
| Helpers | `mergio.in/team/join` (sign-in required; `?code=` fills the code in) | Enter a code: they become a team member and land on their card. Entering another code later updates their role. |
| Anyone | `mergio.in/team/{login}` | Public proof: the card, "Verified organizing team member", role, team and joined date, with Download and Share. Its Open Graph tags use the `?variant=og` image. |
| Members | Dashboard → "Organizing team card" | Their card with Download and a link to the public page (also shown to members who aren't registered participants). |

Data: `TeamCode` and `TeamMember` (`packages/db/prisma/schema.prisma`, migrations `*_team_cards`
and `*_team_code_invites`).
Code: `apps/web/lib/team-card.ts`, `apps/web/app/team/`, `apps/web/app/api/v1/team-cards/[login]/route.tsx`,
`apps/super-admin/app/team/`, `apps/super-admin/lib/team-codes.ts`, `apps/super-admin/lib/team-invites.ts`,
template `team.invitation` in `packages/email/src/templates.ts`.

## Invite by email

Paste one person per line: `email, name, designation, team` (only the email is required; a
missing designation or team uses the defaults in the form). Each person gets their **own
single-use code** (`TeamCode` with `email`, `name`, `sentAt`, `sentCount`) and the
**`team.invitation`** email: their name, designation and team, the code, and a **Get my ID card**
button to `mergio.in/team/join?code=…`, which fills the code in (it survives the GitHub sign-in
redirect). The email text is editable under Emails → Templates ("Organizing team ID card").

- Skipped: people already on the team (matched by account email), and people with an unused,
  active code (use **Resend**, which emails the same code again and counts `sentCount`).
- Up to 200 people at a time. Emails are transactional and go through the outbox like every
  other email: without `RESEND_API_KEY` they wait in Emails → Outbox (the page says so).
- Codes table: emailed codes show the recipient and read **Invited**, then **Claimed**.

## Codes

- Format `MRG-XXXX-XXXX`, 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O or 1/I/L),
  generated with `crypto.randomInt`. Typing is forgiving: case, spaces and dashes don't matter, and
  the `MRG` prefix is optional.
- **Uses each**: 1 for a personal code; more for a shared code (e.g. all volunteers). Uses are
  counted atomically (`uses < maxUses` in the same update), so a single-use code can't be claimed
  twice, even at the same moment. Entering the code you already used changes nothing.
- A code is refused when it is unknown, revoked, expired or used up. Revoking stops the code;
  people who already used it keep their card. Removing a member deletes their card and page.

## `GET /api/v1/team-cards/{login}`

The member's team card as a PNG. Public, no session needed.

| Parameter | In | |
| --- | --- | --- |
| `login` | path | GitHub login, case-insensitive. |
| `variant` | query | Omitted: the card alone, **800×1240**, transparent outside its rounded corners (what Download saves). `og`: **1200×630** link preview. |
| `download` | query | `1` adds `Content-Disposition: attachment; filename="mergio-team-{login}.png"`. |

| Status | Body | When |
| --- | --- | --- |
| 200 | `image/png` | The login belongs to a member of the organizing team. Cached publicly for 5 minutes (1 hour at the CDN). |
| 404 | `No Mergio team card for this login.` (text) | Unknown login, not on the team, or banned. |

The card: gold foil frame; top strip with the GDG On Campus KNIT logo, mascot, MERGIO wordmark,
"2027 EDITION" and an "ORGANIZING TEAM" ribbon; GitHub photo in a gold ring with a verified seal;
name, login, role (gold) and team; "Building Mergio 2027 for students across India"; tiles for
**Team ID** (four digits, fixed and unique per member, `((n × 6151 + 1777) mod 9000) + 1000` over
join order) and **Member since**; a gold "ORGANIZER" band with the verification link and a barcode.

**Organizer edition**: when the designation contains the word "Organizer" (or "Organiser"),
e.g. "Organizer & Tech Lead" or "Co-Organizer", the card is drawn richer: a holographic foil frame
and band instead of plain gold, a "★ ORGANIZER ★" ribbon, gold sparkles in the sky, a star seal
instead of the check mark, corner brackets, a glowing name, "Leading Mergio 2027 for students
across India", and an **Organizer ID** tile. Nothing else changes (same URL, same data).

## Server actions (no JSON API)

| Action | Where | Auth | Does |
| --- | --- | --- | --- |
| `joinTeamAction(code)` | `apps/web/app/team/join/actions.ts` | signed in | Claims the code (rules above), then redirects to `/team/{login}?joined=1`. |
| `createTeamCodesAction(title, team?, count 1–50, maxUses 1–500, expiresInDays 0–365?)` | `apps/super-admin/app/team/actions.ts` | admin | Creates the codes and returns them to show and copy. |
| `inviteTeamAction(people, defaultTitle?, defaultTeam?, expiresInDays?)` | same | admin | One code and one `team.invitation` email per person; returns who was invited and who was skipped (and why). |
| `resendTeamInviteAction(id)` | same | admin | Emails an unused, active emailed code again. |
| `revokeTeamCodeAction(id)` | same | admin | Sets `revokedAt`. |
| `removeTeamMemberAction(id)` | same | admin | Deletes the `TeamMember`. |

**Photo**: the GitHub avatar by default; people can upload their own or use initials at
`/card-photo` (see `card-photos.md`). Image URLs carry `?v=` so caches refresh when it changes.
