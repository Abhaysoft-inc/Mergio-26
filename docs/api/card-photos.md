# Card photos

The participant ID card (`/id/{login}`) and the organizing team card (`/team/{login}`) show the
person's **GitHub avatar** by default. People without a GitHub photo get GitHub's generated
pattern, so anyone signed in can choose instead, at **`/card-photo`**:

- **Upload a photo:** JPEG, PNG or WebP, up to **15 MB** as picked. The browser shows a round crop
  with zoom and drag, then sends only a **512×512 JPEG under 150 KB**: it lowers the JPEG quality
  step by step until it fits. Nothing else is uploaded.
- **Use my initials:** a monogram in the card's colours.
- **Use my GitHub photo:** back to the default.

One choice is used by both cards. It is stored in `CardPhoto` (`userId`, `data` bytes or null,
`initials`, `updatedAt`; migration `*_card_photos`) and is only ever drawn inside the card images
(`GET /api/v1/id-cards/{login}`, `GET /api/v1/team-cards/{login}`, see `id-cards.md` and
`team-cards.md`); the raw photo is never served on its own.

Links to `/card-photo`: "Change photo" in both dashboard card panels, and "Change card photo" on a
card page when its owner is looking at it. The team-card invitation email mentions it too.

## Caching

Card image URLs carry `?v={version}`, which changes when the photo choice changes
(`updatedAt` in base 36, or `gh` for the GitHub avatar). Pages always link the current version,
so the 1-hour CDN cache never shows an old photo.

## Server actions (no JSON API)

All in `apps/web/app/card-photo/actions.ts`; signed in (`requireUser`), for the current user only.

| Action | Does | Errors |
| --- | --- | --- |
| `saveCardPhotoAction(dataUrl)` | Stores the photo; clears `initials`. | Not a `data:image/jpeg;base64,` URL; not a JPEG (signature `FF D8 FF`) or under 1 KB; over **150 KB** (`MAX_PHOTO_BYTES`). |
| `chooseInitialsAction()` | Shows initials instead of a photo. | — |
| `chooseGithubPhotoAction()` | Deletes the choice: back to the GitHub avatar. | — |

Each refreshes `/card-photo`, `/dashboard`, `/id/{login}` and `/team/{login}`.
