# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a **Next.js 16** website for the **DevFest Croatia 2026** conference organized by GDG Zagreb. The site showcases speakers, agenda, sponsors, and provides information about the annual DevFest Croatia conference.

## Development Commands

- **Development**: `npm run dev` - Start development server at http://localhost:3000
- **Build**: `npm run build` - Create production build
- **Production**: `npm start` - Start production server  
- **Lint**: `npm run lint` - Run ESLint checks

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
- **Site Layout**: Header (`site-header.tsx`) and Footer (`site-footer.tsx`)

### Data Management
- **JSON Data**: Static data stored in `/json/` directory
- **Archive Data**: Historical conference data in `/json/archive/[year]/` (`speakers.json`, `enter.json`, `shift.json`); the current year has no stage schedules yet
- **Speaker visibility**: In `json/speakers.json`, `isPublishable` gates visibility everywhere (embargo), optional `publishAt`/`unpublishAt` schedule it, and `isFeatured` adds a live speaker to the landing page (max 3, JSON order). All rules live in `isLive()` in `lib/speakers.ts`; use `getLiveSpeakers()`/`getFeaturedSpeakers()`, never read `speakers.json` directly for public output. Speakers load from the Firestore `speakers` collection when `FIREBASE_SERVICE_ACCOUNT` (Vercel) or `GOOGLE_APPLICATION_CREDENTIALS` (local `.env.local`) is set, cached 1 h under tag `speakers` (call `revalidateTag('speakers')` after any write), and fall back to `json/speakers.json` when unset or on failure; seed with `scripts/seed-firestore.js`. Organizers manage speakers at `/admin` (not linked from the navbar): Google sign-in via the Firebase web SDK, then server actions in `app/admin/actions.ts` verify the ID token and check the email against the `ADMIN_EMAILS` env var (comma separated; unset = nobody) before writing and calling `updateTag('speakers')`. Client components must not import `lib/speakers.ts` (it bundles all speaker data); shared constants live in `lib/speaker-constants.ts`
- **Timetable (`/agenda`)**: the 2026 grid (Talks / Workshops / Builders columns) lives in the Firestore `timetable` collection, with `json/timetable.json` as seed and fallback (seed: `node --env-file=.env.local scripts/seed-firestore.js --collection=timetable`). Items link to speakers by `speakerName`; `getPublicTimetable()` in `lib/timetable.ts` is the only safe public read: an item shows only if it is `isPublishable` and its speaker is live, otherwise a session slot renders as "To be announced" and other items are omitted. Cached 1 h under tag `timetable` (call `updateTag('timetable')` after any write). Rendered by `components/timetable.tsx`; the route is not linked from the navbar
- **Sessions API**: `json/sessions.json` (hand-written stable ids, `speakers` reference `speakerName`) is served by `app/api/sessions/` (`GET /api/sessions`, `?type=talk|workshop`, `/api/sessions/{id}`). All visibility rules (embargo via `isPublishable`, hidden until room and times are set) live in `lib/sessions.ts`; use its functions, never read `sessions.json` directly for public output. Never renumber or reuse an id. See `speakers-and-stages.md`
- **Photos**: `/public/speaker-photos/[year]/` for the original speakers. Photos uploaded in `/admin` live in the Firestore `speakerPhotos` collection (Firebase Storage needs a paid plan), are resized in the browser (`components/admin/resize-photo.ts`, max 900 px, under 280 KB) and are served by `app/api/speaker-photos/[id]`, which only serves photos of live speakers. Their `imgSrc` is `/api/speaker-photos/{id}?v={timestamp}`, so render them with `unoptimized` (use `isUploadedPhoto()` from `lib/speaker-constants.ts`)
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
- **Tailwind CSS 4**: Utility-first CSS framework (CSS-based config in `app/globals.css`, no `tailwind.config.js`)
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

- **No Test Framework**: No testing setup currently configured
- **Static Generation**: Designed for static site generation
- **Multi-year Data**: Always consider archive structure when adding new year data
- **Theme Consistency**: Follow existing color scheme and component patterns
- **Image Optimization**: Images stored in `/public/` with Next.js Image component