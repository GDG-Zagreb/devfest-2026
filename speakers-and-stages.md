# DevFest Speakers and Stages Data Architecture

## Overview

This document explains how the DevFest conference manages speaker data and stage scheduling using a referential data architecture that eliminates duplication and provides flexibility across multiple stages.

> **2026 edition:** there are no Enter/Shift stage files any more (the venue changed). The current schedule lives in the Firestore agenda and is served by the Sessions API, see [Sessions (2026) and the Sessions API](#sessions-2026-and-the-sessions-api) below. The stage files described in section 2 are archive-only (`json/archive/<year>/`).

## Data Structure

### 1. Central Speaker Database (`speakers.json`)

The single source of truth for all speaker information:

```json
{
  "speakers": [
    {
      "type": "Talk",
      "speakerName": "Jane Doe",
      "speakerInfo": "Senior Software Engineer at TechCorp",
      "name": "Building Scalable Web Applications with Modern Frameworks",
      "info": "In this session, we'll explore how to build scalable web applications using modern JavaScript frameworks. We'll cover best practices for architecture, state management, and performance optimization...",
      "imgSrc": "/speaker-photos/2024/jane-doe.jpg",
      "bio": "Jane builds web platforms at TechCorp and speaks about frontend architecture.",
      "isFeatured": false
    },
    {
      "type": "Panel",
      "speakerName": "John Smith",
      "speakerInfo": "Tech Lead at InnovateLabs",
      "name": "The Future of AI in Software Development",
      "info": "Join our panel discussion about how artificial intelligence is transforming software development practices and what developers need to know...",
      "imgSrc": "/speaker-photos/2024/john-smith.jpg",
      "isFeatured": true
    }
  ]
}
```

`isPublishable` controls whether a speaker is visible anywhere on the site (keep it `false` while a speaker is under embargo). Two optional fields schedule the reveal: `publishAt` keeps a publishable speaker hidden until that moment and `unpublishAt` hides them again from then on (ISO 8601 with an offset, e.g. `2026-12-01T09:00:00+01:00`; an invalid value hides the speaker). To schedule a reveal, set `isPublishable: true` plus a future `publishAt`. `/` and `/speakers` re-render at most once a minute, and the API CDN cache is 60 s, so a reveal shows up within about a minute. All of this lives in `isLive()` in `lib/speakers.ts`; pages and the API go through `getLiveSpeakers()`, `getFeaturedSpeakers()` and `getPublishedSessions()`, never `json/speakers.json` directly. `isFeatured` additionally puts a published speaker in the "Featured speakers" section of the landing page: at most `MAX_FEATURED` are shown (the constant in `lib/speaker-constants.ts`, currently 6; 3 works too), in order, and the section is hidden when there are none. The grid has 1 column on mobile, 2 on tablet and 3 on desktop. "To be announced" placeholders only complete the last row of the layout in use (none on mobile): 1 featured speaker gets 2 placeholders on desktop and 1 on tablet, 2 get 1 on desktop, 4 get 2 on desktop, 5 get 1 on desktop. With 3 or 5 speakers the lone last card on tablet is centred instead. Featured speakers are changed in `/admin`; the limit counts every speaker marked featured, even hidden or scheduled ones.

`company` is optional and only used by the Sessions API (`null` when missing); `speakerInfo` is still the free-text "Role, Company" line shown on the site.

`bio` is optional (keep it to roughly 280 characters). The `/speakers` page shows it in the speaker detail dialog and hides it when missing. Use square photos where possible; other aspect ratios are cropped with `object-cover`.

### 2. Stage Schedule Files

#### Enter Stage (`archive/<year>/enter.json`)
```json
{
  "talks": [
    {
      "time": "09:00",
      "name": "Registration and networking",
      "id": 1
    },
    {
      "time": "10:00",
      "speakerRef": "Jane Doe",
      "id": 2
    },
    {
      "time": "10:30",
      "name": "Coffee break",
      "id": 3
    },
    {
      "time": "11:00",
      "speakerRef": "John Smith",
      "id": 4
    }
  ]
}
```

#### Shift Stage (`archive/<year>/shift.json`)
```json
{
  "talks": [
    {
      "time": "10:00",
      "speakerRef": "Alice Johnson",
      "id": 1
    },
    {
      "time": "10:30",
      "name": "Short break",
      "id": 2
    },
    {
      "time": "11:00",
      "speakerRef": "Bob Wilson",
      "id": 3
    }
  ]
}
```

## Sessions (2026) and the Sessions API

The 2026 schedule is the Firestore agenda (the `timetable` collection, edited in `/admin/agenda`). There is no separate sessions file: the published `session` items of the agenda, joined with the speakers, feed a public, read-only JSON API (the builder track builds apps on it):

| Endpoint | Returns |
| --- | --- |
| `GET /api/sessions` | `{ event, sessions }`, all sessions, chronological |
| `GET /api/sessions?type=talk`, `workshop` or `pitch` | same shape, one type (case-insensitive); anything else is `400` `{ "error": "Invalid type. Use 'talk', 'workshop' or 'pitch'." }` |
| `GET /api/sessions/{id}` | the session object itself (no `event` wrapper); unknown id is `404` `{ "error": "Session not found" }` |

Base URL `siteConfig.url` (`https://www.devfesthr.com`; also used for photo URLs), documented for participants at `/builders`. No auth, no pagination, CORS open to any origin, CDN-cached for 60 s (Vercel purges the cache on every deploy). Times are ISO 8601 with an offset in `Europe/Zagreb`, e.g. `2026-12-05T10:00:00+01:00`.

### Where each field comes from

| Field | Source |
| --- | --- |
| `id` | the agenda item's document id: opaque and random, e.g. `ses-3fa9c27b01de` (`newSessionId()` in `lib/ids.ts`). It carries no time or name, and editing times, stage or text never changes it. **Never delete and re-create an item** that participants may have rated; participants' ratings and comments are linked to the id |
| `type` | the linked speaker's type (Talk, Workshop, Pitch). Without a speaker record: the Workshops column is `workshop`, anything else `talk` |
| `title`, `description` | the item's own text, else the linked speaker's talk title and description (`''` when there is none) |
| `room` | the item's stage (column) name from `/admin/agenda` |
| `startTime`, `endTime` | the item's times |
| `guidedStarts` | the item's guided start times in order (ISO 8601 with offset), for a session people can join at several points and stay in until `endTime` (a workshop with a guided start at each talk slot). Always a list, empty when there is a single start. Set in `/admin/agenda` |
| `presenters` | the item's presenter: a speaker record gives name, company and photo, a free-text name gives only the name (`company` and `photoUrl` are `null`) |

### Visibility rules

- Only published items of kind `session` that sit in a stage column appear (breaks, general items and full-width items do not).
- The rule is `itemOutcome()` in `lib/timetable.ts`, the same one the `/agenda` page uses, so the API can never show what the page hides. A session whose speaker is not live (hidden, not yet revealed) is left out; there are no "to be announced" placeholders in the API.
- Fail closed: if the speakers could not be read (Firestore down) or a speaker document was dropped as malformed, every session naming that presenter is hidden. Free-text presenters are fine while the speaker data is healthy.
- Hidden sessions return the same `404` as unknown ids.
- The API never answers with a server error for bad data: malformed documents are dropped and a Firestore outage gives an empty list (never an old snapshot).

### Code

`lib/sessions.ts` is the only place that builds the public sessions (`getPublishedSessions()`, `getPublishedSession()`, pure core `buildPublishedSessions()`); the route handlers in `app/api/sessions/` and `lib/api-response.ts` (CORS and cache headers) are thin wrappers around it. Any page that shows the schedule should use the same functions.

## Data Enhancement Process

### The `enhanceScheduleWithSpeakers()` Function

This utility function merges stage schedules with speaker data:

```typescript
export function enhanceScheduleWithSpeakers(
  schedule: ScheduleItem[]
): EnhancedScheduleItem[] {
  return schedule.map((item: ScheduleItem) => {
    if (item.speakerRef) {
      const speaker = getSpeakerByName(item.speakerRef);
      if (speaker) {
        return {
          ...item,
          speaker,
          name: item.name || speaker.name,
          type: item.type || speaker.type
        };
      }
    }
    return item;
  });
}
```

### Example Transformation

#### Input (Stage Schedule Item):
```json
{
  "time": "10:00",
  "speakerRef": "Jane Doe",
  "id": 2
}
```

#### Lookup Result (From speakers.json):
```json
{
  "speakerName": "Jane Doe",
  "speakerInfo": "Senior Software Engineer at TechCorp",
  "name": "Building Scalable Web Applications with Modern Frameworks",
  "info": "In this session, we'll explore how to build scalable web applications...",
  "imgSrc": "/speaker-photos/2024/jane-doe.jpg",
  "type": "Talk"
}
```

#### Output (Enhanced Schedule Item):
```json
{
  "time": "10:00",
  "id": 2,
  "speakerRef": "Jane Doe",
  "speaker": {
    "speakerName": "Jane Doe",
    "speakerInfo": "Senior Software Engineer at TechCorp",
    "name": "Building Scalable Web Applications with Modern Frameworks",
    "info": "In this session, we'll explore how to build scalable web applications...",
    "imgSrc": "/speaker-photos/2024/jane-doe.jpg",
    "type": "Talk"
  },
  "name": "Building Scalable Web Applications with Modern Frameworks",
  "type": "Talk"
}
```

## Implementation Usage

### In Agenda Components

```typescript
// agenda/page.tsx
import enter from '@/json/archive/2025/enter.json';
import shift from '@/json/archive/2025/shift.json';
import { enhanceScheduleWithSpeakers } from '@/lib/speaker-utils';

export default function Agenda() {
    const enhancedEnterTalks = enhanceScheduleWithSpeakers(enter.talks);
    const enhancedShiftTalks = enhanceScheduleWithSpeakers(shift.talks);

    return (
        <Tabs defaultValue='enter'>
            <TabsContent value='enter'>
                {enhancedEnterTalks.map((talk) => (
                    <AgendaItem talk={talk} key={talk.id} />
                ))}
            </TabsContent>
            <TabsContent value='shift'>
                {enhancedShiftTalks.map((talk) => (
                    <AgendaItem talk={talk} key={talk.id} />
                ))}
            </TabsContent>
        </Tabs>
    );
}
```

## Type Definitions

```typescript
// Base speaker type (compatible with all archive years)
export type BaseSpeaker = {
    type: string;
    speakerName: string;
    speakerInfo: string;
    name: string;
    info: string;
    imgSrc: string;
};

// Current year speaker type (with featured flag)
export type Speaker = BaseSpeaker & {
    isFeatured: boolean;
};

// Schedule item from stage files
export type ScheduleItem = {
    time: string;
    id: number;
    speakerRef?: string;  // Reference to speaker by name
    name?: string;        // For non-speaker items like breaks
    type?: string;
};

// Enhanced schedule item with merged speaker data
export type EnhancedScheduleItem = ScheduleItem & {
    speaker?: BaseSpeaker;
};
```

## Benefits of This Architecture

### ✅ **No Data Duplication**
- Speaker information is stored once in `speakers.json`
- Referenced by name across multiple stage schedules
- Changes to speaker info automatically reflect everywhere

### ✅ **Stage Flexibility**
- Different speakers can present simultaneously on different stages
- Easy to reschedule talks between stages
- Independent timing management per stage

### ✅ **Maintainability**
- Single source of truth for speaker data
- Clear separation between speaker info and scheduling
- Easy to add new stages or modify existing ones

### ✅ **Type Safety**
- TypeScript ensures data integrity
- Compile-time checks for missing speaker references
- Proper handling of optional fields

### ✅ **Archive Compatibility**
- System works with historical data (2023, 2024)
- Backward compatible with different data structures
- Future-proof for new conference years

## Example Conference Flow

1. **Conference Planning**: Add speakers to `speakers.json`
2. **Schedule Creation**: Reference speakers by name in stage files
3. **Data Enhancement**: System automatically merges data at runtime
4. **Component Rendering**: UI displays complete speaker information
5. **Easy Updates**: Modify speaker info once, reflects everywhere

This architecture makes managing a multi-stage conference with dozens of speakers much more efficient and error-free.