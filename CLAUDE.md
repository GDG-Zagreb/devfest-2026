# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a **Next.js 16** website for the **DevFest Croatia 2026** conference organized by GDG Zagreb. The site showcases speakers, agenda, sponsors, and provides information about the annual DevFest Croatia conference.

## Development Commands

- **Development**: `npm run dev` - Start development server at http://localhost:3000
- **Build**: `npm run build` - Create production build
- **Production**: `npm start` - Start production server  
- **Lint**: `npm run lint` - Run ESLint checks
- **Test**: `npm test` - Run the Vitest suite once (`npm run test:watch` while working); `npm run check` runs lint, type-check and tests

## Architecture & Structure

### Next.js App Router Architecture
- **App Directory Structure**: Uses Next.js App Router (`/app` directory)
- **Layout**: Root layout in `app/layout.tsx` with global theme provider
- **Pages**: Route-based pages (e.g., `app/speakers/page.tsx`, `app/agenda/page.tsx`)
- **Archive System**: Historical data organized in `/app/archive/[year]/` directories
- **Disabled routes**: Folders prefixed with `_` (e.g. `app/_agenda/`) are not routed

### Component Organization
- **UI Components**: Shadcn/UI components in `/components/ui/`
- **Custom Components**: Application-specific components in `/components/`
- **Speakers**: `SpeakerTile`, `SpeakerDetails` (bio dialog) and `SpeakerPlaceholder` in `/components/speakers/`; `FeaturedSpeakers` (`featured-speakers.tsx`) renders the landing page spotlight
- **Site Layout**: Header (`site-header.tsx`) and Footer (`site-footer.tsx`). The header bar shows Speakers and Agenda as buttons; the Menu (desktop dropdown and the mobile menu) lists every page: Speakers, Agenda, Builders, Submit, Projects (`menuLinks`), then the external "Get Involved" links. `/admin` is never linked
- **Sponsors**: `components/sponsors.tsx` renders the landing page sponsor cards (logos in `public/sponsors/<year>/`, white cards in both themes so dark logos stay readable). The list is sorted alphabetically with `last: true` entries at the end (Ah-studio); a sponsor without `website` is shown but not clickable

### Data Management
- **JSON Data**: Static data stored in `/json/` directory
- **Archive Data**: Historical conference data in `/json/archive/[year]/` (`speakers.json`, `enter.json`, `shift.json`); the current year has no stage schedules yet
- **Firestore is the source of truth** for speakers and the timetable. `json/speakers.json` and `json/timetable.json` are seed data only (`scripts/seed-firestore.js` creates missing docs, never overwrites). At runtime they are read only on a developer machine with no Firebase credentials (`seedFallbackAllowed()` in `lib/firebase-admin.ts`); on Vercel a missing or failing Firestore shows nothing (fail closed), because a stale snapshot could reveal an unpublished speaker. Edit data in `/admin`, not in the JSON. Archive years stay JSON.
- **Speaker visibility**: In the Firestore `speakers` collection (seeded from `json/speakers.json`), `isPublishable` gates visibility everywhere (embargo), optional `publishAt`/`unpublishAt` schedule it, and `isFeatured` adds a live speaker to the landing page (up to `MAX_FEATURED` in `lib/speaker-constants.ts`, currently 6, in order). All rules live in `isLive()` in `lib/speakers.ts`; use `getLiveSpeakers()`/`getFeaturedSpeakers()`, never read `speakers.json` directly for public output (`lib/speaker-utils.ts` only reads archive years). Speakers load from the Firestore `speakers` collection when `FIREBASE_SERVICE_ACCOUNT` (Vercel) or `GOOGLE_APPLICATION_CREDENTIALS` (local `.env.local`) is set, cached 1 h under tag `speakers` (call `revalidateTag('speakers')` after any write), and show no speakers when unset on Vercel or on failure (local dev without credentials uses the seed JSON); seed with `scripts/seed-firestore.js`. In `/admin` the Visibility dialog sets Hidden / Visible now / Reveal on a date (`publishAt`) plus Featured in one save; the admin never sets `unpublishAt`, so a revealed speaker stays visible (`isLive()` still honors a hand-written `unpublishAt`). Organizers manage speakers at `/admin/speakers` and the agenda at `/admin/agenda` (`/admin` redirects to the first; not linked from the navbar; `app/admin/layout.tsx` wraps both in `AdminShell`, which holds the sign-in and the loaded data, so switching sections keeps both): Google sign-in via the Firebase web SDK, then server actions in `app/admin/actions.ts` verify the ID token (with the revocation check, so revoking or disabling an organizer in Firebase Auth locks them out at once) and check the email against the `ADMIN_EMAILS` env var (comma separated; unset = nobody) before writing and calling `updateTag('speakers')`. Speaker bios and talk descriptions are displayed through `components/rich-text.tsx` (blank line = paragraph, `- ` bullets, `**bold**`, `*italic*`, `[label](https://…)`, rendered as React elements never HTML; a long unstructured text is split into paragraphs automatically). Speaker `type` is `Talk`, `Workshop` or `Pitch` (`SPEAKER_TYPES` in `lib/speaker-constants.ts`; the public Sessions API has its own `talk|workshop` types). Client components must not import `lib/speakers.ts` (it bundles all speaker data); shared constants live in `lib/speaker-constants.ts`
- **Timetable (`/agenda`)**: the 2026 grid (Talks / Workshops / Builders columns) lives in the Firestore `timetable` collection, with `json/timetable.json` as seed data only (seed: `node --env-file=.env.local scripts/seed-firestore.js --collection=timetable`). Items link to speakers by `speakerName`; `getPublicTimetable()` in `lib/timetable.ts` is the only safe public read: an item shows only if it is `isPublishable` and its speaker is live, otherwise a session slot renders as "To be announced" and other items are omitted. Cached 1 h under tag `timetable` (call `updateTag('timetable')` after any write). `itemOutcome()` in `lib/timetable.ts` is the one embargo rule, shared by the public grid and the admin list. Organizers edit it in the `/admin` Timetable tab (`app/admin/timetable-actions.ts`: publish switch, stage, times, title, description, presenter picked from a speakers dropdown (or free text for people without a record); overlaps are flagged, not rejected; `createTimetableItem` adds an item under a new opaque `ses-…` id (always unpublished, `isPublishable`/`id` are refused; the day is `CONFERENCE_DATE` in `lib/timetable-constants.ts`), the table filters by stage, and `deleteTimetableItem` removes an item for good, valid or malformed, after a confirm in the UI, and the Sessions API stops returning its id; the three column names, stored in `settings/timetable`, are editable there too, defaults in `lib/timetable-constants.ts`). Breaks sit in the column(s) they belong to (track `talks`/`builders`), not `all`. Admin auth (ID token + `ADMIN_EMAILS`) lives in `lib/admin-auth.ts`, a plain server module on purpose: never put it in a `'use server'` file. Speaker writes also `revalidatePath('/agenda')`. Rendered by `components/timetable.tsx` (a client component: an item linked to a live speaker opens that speaker's bio and talk in a modal, reusing `SpeakerDetails`; the profile is attached to the public item only in the `shown` case, so embargoed speakers never reach the page). `guidedStarts` (optional list of ISO times inside the item, max `MAX_GUIDED_STARTS`) marks a session people can join at several points ("start at any slot, stay until the end"): `validateTimetableRecord` checks it, the admin dialog edits it (a start before the item starts, or at/after its end, is refused live with a message under its row and by the server: `guidedStartProblems` in `lib/timetable-grid.ts`), the public item carries it only when `shown`, `components/timetable.tsx` draws a marker per start on the grid's own rows via a CSS subgrid when every start is a row boundary (`alignGuidedStarts` in `lib/timetable-grid.ts`) and a plain list of times otherwise or on mobile, and the Sessions API exposes it as `guidedStarts` (always an array); it stays one item, so there is one session to rate. User-facing name is "Agenda" (route `/agenda`, page heading, admin tab); `timetable` stays the internal name (Firestore collection, `lib/timetable.ts`). The route is linked from the navbar (`site-header.tsx`) and the landing page (`components/agenda-callout.tsx` plus a "See the agenda" hero button)
- **Sessions API**: there is no sessions file. The sessions are the published `session` items of the Firestore agenda (`timetable` collection) joined with the `speakers` collection, served by `app/api/sessions/` (`GET /api/sessions`, `?type=talk|workshop|pitch`, `/api/sessions/{id}`). `id` is the agenda item's document id, an opaque random id like `ses-3fa9c27b01de` (`lib/ids.ts`; carries no time or name, fixed at creation, never changes when times or text are edited, so never delete and re-create an item people may have rated), `room` is the stage name from `/admin`, `type` comes from the linked speaker's type (else the column). Visibility is `itemOutcome()` in `lib/timetable.ts`, the same rule as `/agenda`, applied in `lib/sessions.ts`; use its functions for public output. Presenters whose speaker data could not be read (Firestore down, or the document was dropped as malformed) are hidden, via `speakerLookup()`/`SpeakerData.withheld` in `lib/speakers.ts`/`lib/timetable.ts`. The API never errors on bad data: it returns an empty list. Every API error is `{ "error": "<message>" }` (`lib/api-response.ts`, also used by the photo route, which adds CORS headers too). The Postman collection for the three public endpoints is in `postman/` (one request per endpoint with saved examples; run it with newman against a running server). See `speakers-and-stages.md`
- **Builder projects (`/submit`, `/projects`)**: the Builder stage submissions live in the Firestore `projects` collection (id `prj-<12 hex>`), the private contact email in `projectContacts/{id}` (never on the project document, so the public read cannot include it) and the screenshot in `projectScreenshots/{scr-<12 hex>}` (browser-resized, identified by its bytes, served by `app/api/project-screenshots/[id]`, only for approved projects). `getPublicProjects()` in `lib/projects.ts` is the only safe public read: approved (`isPublishable`) projects only, every stored field re-validated (a hand-edited bad link is dropped), fields copied one by one, cached 1 h under tag `projects` (call `updateTag(PROJECTS_CACHE_TAG)` and `revalidatePath('/projects')` after any write that changes what is public); Firestore failing or unset shows nothing. Attendees use the public actions in `app/submit/actions.ts`, the site's only unauthenticated writes: the form is closed unless an organizer opened it in `/admin/projects` (`settings/submissions.open`, closed by default; read through a 60 s cache tagged `submissions`, which the admin switch expires) AND `SUBMIT_CODE` is set; the event code is compared in constant time; a filled honeypot field gets a fake success and writes nothing; total capped at `MAX_PROJECTS` (200); one project per deploy link (`deployKey`); GitHub link must be `https://github.com/owner/repo`, deploy link a public `https` address (no credentials, port, IP or localhost; `lib/project-validation.ts`); new projects start hidden (`isPublishable: false`, `needsReview: true`). The edit link `/submit/edit/<token>` carries a 256-bit token whose SHA-256 hash only is stored (`lib/project-tokens.ts`); an edit (or any change through it) sends a live project back to review and hides it at once, and edits/withdrawals only work while submissions are open. The edit page is `noindex`, `no-store` and `Referrer-Policy: no-referrer` (`next.config.js`). Organizers use `/admin/projects` (`app/admin/project-actions.ts`): approve/hide (approving needs valid stored data, clears `needsReview`, and must name the `updatedAt` the organizer reviewed (`expectedUpdatedAt`): a project the attendee changed after the list loaded is refused, so a link cannot be swapped between review and click), edit details, delete (also removes the email and screenshot), open/close submissions, CSV export for scoring (formula-safe), and a purge of all contact emails (promised 30 days after the event, so by 2027-01-04). Each project card on `/projects` has a QR code (`components/projects/qr-code.tsx`, plain SVG, always black on white) that opens its deploy URL. There is no site-wide rate limiter: guard `/submit` with a Vercel Firewall rule and keep `SUBMIT_CODE` long. Judges score the approved projects in `/admin/scoring` (judges are the organizers: the same `ADMIN_EMAILS` check, and a judge is identified by their verified email via `guardAs` in `lib/admin-auth.ts`). The rubric is `CRITERIA` in `lib/scoring-constants.ts` (five criteria, equal weights, each scored 1 to 5; change criteria and weights there only); `lib/scoring-calc.ts` is the pure arithmetic (a judge's total is the weighted average, a project's score the average over the judges who scored it to two decimals, equal scores share a rank). Scores are private documents in `projectScores/{projectId}__{hash of the judge's email}` (one per judge and project, a second save replaces the first; a deleted project takes its scores with it); `app/admin/scoring-actions.ts` saves and clears only the signed-in judge's own scores, and only while scoring is open, and only for approved projects. Two switches in `settings/scoring`, both off by default: `open` (judges can score) and `leaderboardVisible`. The public `/leaderboard` reads through `getLeaderboard()` in `lib/scoring.ts`, the only safe public read: hidden (the scores are not even read) until the switch is on, ranks only projects that are public right now, and copies only `id, title, builderName, deployUrl, screenshotUrl, rank, score` (never a judge or one judge's score); cached 60 s under tag `leaderboard`, so every score write, switch and change of which projects are public calls `updateTag(LEADERBOARD_CACHE_TAG)`. Showing the leaderboard asks for a confirmation in the admin. Not linked from the navbar or the landing page unless the user asks
- **Photos**: all 2026 speaker photos live in the Firestore `speakerPhotos` collection, each under its own opaque id like `img-9b1e44d0a7c2` (`lib/ids.ts`, never the speaker's name; it stays the same when the photo is replaced, and `uploadedPhotoId()` reads it from the speaker's `imgSrc`). `json/speakers.json` points at `/api/speaker-photos/{photoId}`, so local development without credentials shows broken photos. `/public/speaker-photos/[year]/` holds archive years only (2023-2025). Uploads in `/admin` go to Firestore too (Firebase Storage needs a paid plan) and are resized in the browser (`components/admin/resize-photo.ts`, max 900 px, under 280 KB) and are served by `app/api/speaker-photos/[id]`, which only serves photos of live speakers. Their `imgSrc` is `/api/speaker-photos/{photoId}?v={timestamp}`, so render them with `unoptimized` (use `isUploadedPhoto()` from `lib/speaker-constants.ts`)
- **Firestore rules**: `firestore.rules` is deny-all on purpose (the server uses the Admin SDK, which bypasses rules; the web SDK is only for sign-in, and the web API key is public). It matches what is deployed. Changing or redeploying it: `npx firebase-tools deploy --only firestore:rules --project devfesthr-2026` (`firebase.json` and `.firebaserc` point at it)
- **Security headers**: set in `next.config.js` (`headers()`, covered by `tests/security-headers.test.ts`): nosniff, referrer and permissions policy on every response; `/admin/*` also gets `X-Frame-Options: DENY`, `frame-ancestors 'none'` and `Cross-Origin-Opener-Policy: same-origin-allow-popups` (needed for the Google sign-in popup). There is deliberately no site-wide Content-Security-Policy yet: it needs nonces and a browser test of the Firebase sign-in
- **Configuration**: Site config in `/config/site.ts`

### Styling Architecture
- **Tailwind CSS**: Primary styling framework with custom configuration
- **Theme System**: Dark/light mode support via `next-themes`
- **Design System**: Shadcn/UI components with custom color schemes
- **CSS Variables**: Theme-aware color system using HSL variables

### Key Features
1. **Multi-year Archive**: Conference data organized by year (2023, 2024, 2025); current edition is 2026
2. **Speaker Management**: Speaker profiles with photos and bio data
3. **Agenda System**: Event scheduling and session management  
4. **Sponsorship**: Sponsor showcase and partnership information
5. **Responsive Design**: Mobile-first approach with Tailwind breakpoints

## Key Dependencies

### Core Framework
- **Next.js 16**: React framework with App Router
- **React 19**: React with client/server components
- **TypeScript**: Full type safety

### UI & Styling  
- **Tailwind CSS 4**: Utility-first CSS framework (CSS-based config in `app/globals.css`, no `tailwind.config.js`). Yellow is too light for text on the light theme: use `text-accent-yellow-text`, not `text-accent-yellow`, for small text
- **Shadcn/UI**: Pre-built accessible components
- **Radix UI**: Headless component primitives
- **Lucide React**: Icon system

### Development Tools
- **ESLint**: Code linting with Next.js config
- **PostCSS**: CSS processing
- **Sharp**: Image optimization

## Component Patterns

### Data Loading Pattern
```typescript
// Components import JSON data directly
import speakers from '@/json/speakers.json';
import { siteConfig } from '@/config/site';
```

### Dialogs and forms
```typescript
// Never window.confirm / alert / prompt: use the dialog component.
const { confirm, confirmDialog } = useConfirm(); // components/ui/confirm-dialog.tsx
if (!(await confirm({ title: 'Delete it?', description: '…', confirmLabel: 'Delete', destructive: true }))) return;
// …and render {confirmDialog} once in the component.
```
- Public forms (`components/submit/project-form.tsx`) validate in the app, not with the browser's tooltips (`noValidate`): every problem is shown next to its field with `projectFieldErrors()` from `lib/project-validation.ts`, the first one is focused, and the server's answer is mapped back to its field. Required fields are marked `*`.

### Theme Integration
```typescript
// Use theme-aware components
import { ThemeProvider } from '@/components/theme-provider';
import { ThemeToggle } from '@/components/theme-toggle';
```

### Path Aliases
- `@/components` → `/components`
- `@/lib` → `/lib`  
- `@/config` → `/config`
- `@/json` → `/json`

## File Conventions

- **Component Files**: PascalCase `.tsx` files
- **Page Files**: `page.tsx` in app directory routes
- **Data Files**: JSON files in `/json/` with structured data
- **Config Files**: TypeScript files in `/config/` directory

## Important Notes

- **Tests**: Vitest, in `/tests` (config in `vitest.config.ts`, same `@` alias as tsconfig). They never touch Firebase: `tests/helpers/fake-firestore.ts` is an in-memory Firestore, `tests/helpers/admin-mocks.ts` stubs `getDb()`/`verifyIdToken` and `tests/setup.ts` replaces `next/cache` (pass-through cache, `updateTag`/`revalidatePath` as spies). They cover the embargo rules (`isLive`, `itemOutcome`, public timetable, Sessions API), the admin auth allowlist and every admin server action, plus pure helpers (rich text, Zagreb time, featured layout) and the seed JSON. A change to any embargo or auth rule should come with a test; actions read the clock, so admin tests pin it with `vi.useFakeTimers({ toFake: ['Date'] })`
- **Static Generation**: Designed for static site generation
- **Multi-year Data**: Always consider archive structure when adding new year data
- **Theme Consistency**: Follow existing color scheme and component patterns
- **Image Optimization**: Images stored in `/public/` with Next.js Image component