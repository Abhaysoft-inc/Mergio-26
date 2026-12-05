# Mergio ID cards

Every participant with an approved registration gets a shareable ID card: a conference-style
badge (organizer and Mergio branding in a top strip, GitHub photo, name, login, approved roles,
participant ID, season dates, and a role-coloured band at the bottom). It shows only what their
public leaderboard profile already shows (the college only when it matched our college list).
Banned users have no card.

| Where | What |
| --- | --- |
| Dashboard → "Your Mergio ID card" | The card, with Download, Share on LinkedIn, Share on X and Copy link. |
| `/id/{login}` | Public page with the card. Its Open Graph and Twitter tags use the `?variant=og` image, so sharing the link shows the card as the preview. |
| `GET /api/v1/id-cards/{login}` | The card image (below). |

Code: `apps/web/lib/id-card.ts` (data), `apps/web/app/api/v1/id-cards/[login]/route.tsx` (image),
`apps/web/components/dashboard/id-card-panel.tsx`, `apps/web/app/id/[login]/page.tsx`. Fonts and
logos for the image are in `apps/web/assets/id-card/` (Geist, SIL Open Font License).

## `GET /api/v1/id-cards/{login}`

The participant's ID card as a PNG. Public, no session needed.

| Parameter | In | |
| --- | --- | --- |
| `login` | path | GitHub login, case-insensitive. |
| `variant` | query | Omitted: the card alone, **800×1240**, transparent outside its rounded corners (what Download saves). `og`: **1200×630** link preview, the card centred on a winter-night background. |
| `download` | query | `1` adds `Content-Disposition: attachment; filename="mergio-id-{login}.png"`. |

| Status | Body | When |
| --- | --- | --- |
| 200 | `image/png` | The login belongs to a registered participant with at least one approved role. Cached publicly for 5 minutes (1 hour at the CDN). |
| 404 | `No Mergio ID card for this login.` (text) | Unknown login, no profile, no approved registration, or a banned user. |

**Participant ID**: four digits (1000–9999) that look random but are fixed per person and unique
for the first 9000 participants: the profile's position in sign-up order `n` becomes
`((n × 7919 + 4243) mod 9000) + 1000` (`participantNumber()` in `lib/id-card.ts`).

**Roles** shown: approved registrations only. The card's colour and bottom band follow the first
of Maintainer (green), Mentor (purple), Contributor (blue), with a matching line ("Shipping real
code to real open-source projects", "Reviewing, guiding and merging contributions to my project",
"Helping students land their first open-source pull requests"). The college tile appears only
when the college matched our list.

**Photo**: the GitHub avatar by default; people can upload their own or use initials at
`/card-photo` (see `card-photos.md`). Image URLs carry `?v=` so caches refresh when it changes.
