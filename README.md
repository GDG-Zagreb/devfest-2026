# DevFest Croatia 2026 Website

The official website for DevFest Croatia 2026 (organized by GDG Zagreb), built with [Next.js](https://nextjs.org/) (App Router), with a multi-year archive, an organizer admin and a public sessions API for the Builder stage.

Event day: 5 December 2026, Zagreb.

## 🚀 Getting Started

Requires **Node 22** (see `engines` in `package.json`).

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Without Firebase credentials the site still runs locally: it falls back to the seed files `json/speakers.json` and `json/timetable.json` (speaker photos of 2026 are stored in Firestore, so they show as broken images in that mode). On Vercel there is no fallback: a missing or failing Firestore shows nothing.

### Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | Vercel | The service-account key JSON (one line). Never commit it. |
| `GOOGLE_APPLICATION_CREDENTIALS` | `.env.local` | Path to the key file, for local development (the repo ignores `.secrets/`). |
| `ADMIN_EMAILS` | Vercel, `.env.local` | Comma-separated Google accounts allowed into `/admin`. Unset = nobody. |
| `SUBMIT_CODE` | Vercel, `.env.local` | The event code attendees type on `/submit`. Unset = the form stays closed. How to generate one: see the Builder projects section below. |

The Firebase web config in `lib/firebase-client.ts` only identifies the project (it is not a secret). Add the site's domains under Firebase Authentication → Authorized domains for sign-in to work.

### Scripts

```bash
npm run dev          # Development server
npm run build        # Production build
npm run start        # Serve the production build
npm run lint         # ESLint
npm run type-check   # TypeScript
npm test             # Unit tests (Vitest, no Firebase needed)
npm run check        # Lint + type-check + tests
```

## 📊 Data

**Firestore is the source of truth** for the 2026 edition. The JSON files in `json/` are only seed data, plus the archive years, which stay JSON.

| Data | Where | Edited in |
| --- | --- | --- |
| Speakers | Firestore `speakers` | `/admin/speakers` |
| Agenda (timetable) | Firestore `timetable`, stage names in `settings/timetable` | `/admin/agenda` |
| Speaker photos | Firestore `speakerPhotos` | `/admin/speakers` (uploads) |
| Builder projects | Firestore `projects`, contact emails in `projectContacts`, images in `projectScreenshots` | attendees at `/submit`, organizers in `/admin/projects` |
| Past editions 2023–2025 | `json/archive/<year>/` and `public/speaker-photos/<year>/` | the files |

Seed an empty project with `node --env-file=.env.local scripts/seed-firestore.js` (add `--collection=timetable` for the agenda). It creates missing documents and never overwrites.

### Embargo

Nothing about a speaker is public until the organizers allow it. A speaker is visible only while `isPublishable` is on and any scheduled `publishAt` / `unpublishAt` allows it, and every public output (pages, the agenda, the API, the photos) follows that one rule. An agenda slot whose speaker is not visible shows "To be announced". See [`CLAUDE.md`](./CLAUDE.md) for the details and the functions that implement it.

### Archive

`/archive` shows the 2023, 2024 and 2025 editions (speakers and stage schedules). The speaker/stage data model of the archive years is described in [`speakers-and-stages.md`](./speakers-and-stages.md).

## 🔐 Admin

Organizers manage speakers and the agenda at `/admin` (not linked from the navbar). They sign in with Google; every action is checked on the server (ID token, including revocation, and the `ADMIN_EMAILS` allowlist) before anything is written.

- **Speakers**: create and edit, photo upload (resized in the browser), and one Visibility dialog (hidden / visible now / reveal on a date, plus featured on the landing page).
- **Agenda**: publish switch, stage, times, title, description and presenter per item, and the names of the three columns. Overlaps are flagged, not rejected. Items can be added (they start hidden), filtered by stage and deleted after a confirmation.
- **Projects**: review and approve submissions, edit or delete them, open and close submissions, CSV export, and the purge of contact emails.

## 🛠️ Builder projects

Attendees of the Builder stage submit a project at `/submit` (name, title, short description, screenshot, GitHub repository, live demo link, email, plus the event code). Approved projects are listed at `/projects`, each with a QR code that opens its live demo.

- **Open it:** set `SUBMIT_CODE`, then switch *Accept submissions* on in `/admin/projects` (it starts closed). Announce the code at the venue; switch it off at the deadline.
- **Generate the code:** attendees type it, so it is random but easy to read out. This prints one like `k7m2p-x9qwa` (10 characters, no look-alikes such as `0`/`o` or `1`/`l`; the server ignores letter case and spaces):

  ```bash
  node -e "const a='abcdefghjkmnpqrstuvwxyz23456789',b=require('crypto').randomBytes(10);console.log([...b].map(x=>a[x%a.length]).join('').replace(/(.{5})/,'\$1-'))"
  ```

  Put it in `.env.local` and in the Vercel environment variables, then redeploy (a new value is only picked up by the next deployment). Never commit it.
- **Review:** a submission is hidden until an organizer approves it (open both links first). The attendee gets a private edit link; an edit sends a live project back to review.
- **Scoring:** judges are the organizers. In `/admin/scoring` each judge scores every approved project on five criteria (idea, technical quality, use of Google and AI, polish, demo), 1 to 5 each. A project's score is the average over the judges; judges see only their own scores while they score, and the Results section shows everyone's. The criteria and weights are in `lib/scoring-constants.ts`.
- **Leaderboard:** `/leaderboard` shows the ranking (rank, project, average) and never a judge or a single judge's score. Two switches in `/admin/scoring`, both off at first: *Scoring is open* (judges can score and change their scores; close it when judging is done) and *The leaderboard is public* (asks to confirm, then it is live; it moves while scoring is open).
- **Spreadsheet:** *Export CSV* in `/admin/projects` still gives title, builder, email and links.
- **Emails:** only organizers see them, they are not part of any public output, and the notice on the form promises deletion 30 days after the event (by **4 January 2027**): use *Delete all emails* in `/admin/projects`.
- **Abuse:** there is no rate limiter in the code. Add a Vercel Firewall rate-limit rule for `/submit`, and the submissions are capped at 200.

## 🔌 Public API

Read-only, unauthenticated, CORS open to any origin, JSON errors shaped `{ "error": "<message>" }`. Documentation for builders is on the `/builders` page.

| Endpoint | Returns |
| --- | --- |
| `GET /api/sessions` | All published sessions with the event info. `?type=talk\|workshop\|pitch` filters. |
| `GET /api/sessions/{id}` | One session. |
| `GET /api/speaker-photos/{id}` | A presenter photo (use the `photoUrl` of a presenter). |

Ids are opaque (`ses-…` for sessions, `img-…` for photos), so never build or guess one; take them from the list response. Sessions are the published `session` items of the agenda joined with the speakers, and an item appears only when it is published and its speaker is visible.

A [Postman](https://www.postman.com/) collection with an environment for production and local is in [`postman/`](./postman). With newman: `npx newman run postman/devfest-2026-api.postman_collection.json -e postman/local.postman_environment.json` while `npm run dev` is running.

## 🛡️ Security

- Firestore rules deny all client access (`firestore.rules`, deployed with `npx firebase-tools deploy --only firestore:rules --project devfesthr-2026`); the server uses the Admin SDK.
- Security headers are set in `next.config.js` (the admin additionally cannot be framed).
- Photo uploads are validated by their bytes (JPEG, PNG, WebP) and served with `nosniff`.
- Organizer texts are rendered as React elements, never as HTML.
- The public API has no rate limiter in the code. It relies on caching (sessions 60 s at the CDN, photos 1 h, Firestore reads 1 h), which does not help against requests with varying URLs or guessed ids (those are never cached). Add a rate-limit rule for `/api/*` in the Vercel dashboard (Firewall, for example 60 requests per minute per IP); it needs no code.

## 🧪 Tests

`npm test` runs Vitest on an in-memory Firestore, so it never touches Firebase. It covers the embargo rules, the sessions API, the admin auth and every admin action, the security headers and the seed files. A change to an embargo or auth rule should come with a test.

## 🚀 Deployment

Deployed on [Vercel](https://vercel.com/). Set the Node version to 22.x, and add `FIREBASE_SERVICE_ACCOUNT` and `ADMIN_EMAILS` in the project settings. Saving in `/admin` refreshes the cached data immediately; otherwise it refreshes within an hour.

## 📚 Documentation

- [`CLAUDE.md`](./CLAUDE.md): architecture and development guidelines (also used by Claude Code)
- [`speakers-and-stages.md`](./speakers-and-stages.md): the data model and the sessions API fields

## 🤝 Contributing

1. Run `npm run check` before committing.
2. Change speakers and the agenda in `/admin`, not in the JSON files.
3. Any change to an embargo or auth rule needs a test.
4. Update this file and `CLAUDE.md` when the architecture changes.

## 📧 Contact

For questions about DevFest Croatia 2026, contact: zagrebgdg@gmail.com

---

**GDG Zagreb** - Organizing DevFest Croatia 2026 🎉
