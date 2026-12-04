import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { CodeBlock } from '@/components/builders/code-block';
import { siteConfig } from '@/config/site';

export const metadata: Metadata = {
    title: 'Builders | DevFest Croatia 2026',
    description:
        'Documentation for the DevFest Croatia 2026 Sessions API: all talks, workshops and pitches as JSON, for the Builder stage.',
};

const BASE_URL = siteConfig.url;

// Sample data for the docs only, not the real programme.
const talk = `{
  "id": "ses-3fa9c27b01de",
  "type": "talk",
  "title": "Gemini in production: what nobody told us",
  "description": "Lessons from our first year running Gemini in production.",
  "room": "Talks",
  "startTime": "2026-12-05T10:00:00+01:00",
  "endTime": "2026-12-05T10:40:00+01:00",
  "guidedStarts": [],
  "presenters": [
    {
      "name": "Ana Anić",
      "company": "Firma d.o.o.",
      "photoUrl": "${BASE_URL}/api/speaker-photos/img-9b1e44d0a7c2?v=1795873451827"
    }
  ]
}`;

const workshop = `{
  "id": "ses-b7d04e19a6c2",
  "type": "workshop",
  "title": "From zero to Cloud Run",
  "description": "Hands-on workshop: deploy a Node app to Cloud Run.",
  "room": "Workshops",
  "startTime": "2026-12-05T10:00:00+01:00",
  "endTime": "2026-12-05T12:00:00+01:00",
  "guidedStarts": ["2026-12-05T10:00:00+01:00", "2026-12-05T11:00:00+01:00"],
  "presenters": [
    { "name": "Ivana Horvat", "company": "Cloud Studio", "photoUrl": null },
    { "name": "Petar Kovač", "company": "Cloud Studio", "photoUrl": null }
  ]
}`;

const indent = (json: string) =>
    json
        .split('\n')
        .map((line) => `    ${line}`)
        .join('\n');

const event = `  "event": {
    "name": "GDG DevFest Zagreb 2026",
    "date": "2026-12-05",
    "timezone": "Europe/Zagreb"
  },`;

const listResponse = `{
${event}
  "sessions": [
${indent(talk)},
${indent(workshop)}
  ]
}`;

const talksResponse = `{
${event}
  "sessions": [
${indent(talk)}
  ]
}`;

const quickFacts: Array<[string, string]> = [
    ['Base URL', BASE_URL],
    ['Format', 'JSON'],
    ['Authentication', 'None'],
    ['Pagination', 'None, all sessions come back in one response'],
    ['CORS', 'Open to any origin, so you can call it straight from the browser'],
    ['Caching', 'Responses may be cached for up to 60 seconds'],
];

const fields: Array<[string, string, string]> = [
    ['id', 'string', 'Stable unique identifier. Use it to link ratings and comments. It never changes.'],
    ['type', 'string', 'talk, workshop or pitch'],
    ['title', 'string', 'Session title'],
    ['description', 'string', 'Session description'],
    ['room', 'string', 'Stage the session is on (for example Talks or Workshops)'],
    ['startTime', 'string', 'Start time, ISO 8601 with offset'],
    ['endTime', 'string', 'End time, ISO 8601 with offset'],
    ['guidedStarts', 'string[]', 'Times people can start at (ISO 8601 with offset), for sessions you can join at several points and stay in until endTime. Empty when there is a single start'],
    ['presenters', 'array', 'Always a list, even with a single presenter'],
    ['presenters[].name', 'string', "Presenter's full name"],
    ['presenters[].company', 'string | null', 'Company, or null'],
    ['presenters[].photoUrl', 'string | null', 'Photo URL, or null if no photo is available'],
];

const inlineCode = 'rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em]';

type Idea = { title: string; effort: 'Small' | 'Medium' | 'Large'; summary: ReactNode; google: string[] };

const ideas: Idea[] = [
    {
        title: 'My DevFest planner',
        effort: 'Medium',
        summary: (
            <>
                Let people star sessions and see their own timeline. Warn when two starred sessions overlap, using{' '}
                <code className={inlineCode}>startTime</code>, <code className={inlineCode}>endTime</code> and{' '}
                <code className={inlineCode}>room</code>, and offer the <code className={inlineCode}>guidedStarts</code> of
                sessions you can join at several points. Make it work offline as a PWA.
            </>
        ),
        google: ['Firebase Auth (Google sign-in)', 'Firestore', 'Push reminders (FCM)', 'Add to Google Calendar links', 'Google Wallet pass'],
    },
    {
        title: 'Ratings and feedback',
        effort: 'Medium',
        summary: (
            <>
                Let attendees rate and comment on sessions, keyed on the session <code className={inlineCode}>id</code>, with
                one rating per signed-in person. Show each speaker a live summary of what people said.
            </>
        ),
        google: ['Firebase Auth', 'Firestore', 'Gemini to summarise comments', 'Looker Studio dashboard'],
    },
    {
        title: 'Ask DevFest, an AI concierge',
        effort: 'Medium',
        summary: (
            <>
                Chat or voice: &ldquo;I like Flutter and AI and have 45 minutes before lunch, what next?&rdquo; Give the model
                the session list as context and let it build a schedule with function calling.
            </>
        ),
        google: ['Gemini API or Vertex AI', 'Cloud Run', 'Speech-to-Text'],
    },
    {
        title: 'Now and next screens',
        effort: 'Small',
        summary: (
            <>
                A page per stage for a venue screen: the current and next session, a countdown, the speaker photo from{' '}
                <code className={inlineCode}>photoUrl</code> and a QR code to your rating page. Fetch the API about once a
                minute.
            </>
        ),
        google: ['Firebase Hosting', 'Chromecast or any TV browser'],
    },
    {
        title: 'Seat tracker and check-in',
        effort: 'Large',
        summary: 'Scan a QR code on a room door to get live occupancy per stage, and per guided start. It answers the question every attendee has: is there still space?',
        google: ['Firestore live counts', 'Chrome BarcodeDetector', 'BigQuery and Looker Studio'],
    },
    {
        title: 'Share-card generator',
        effort: 'Small',
        summary: 'Turn a session title and the presenter photo into an "I\'m attending…" image with a link people can share.',
        google: ['Imagen or Gemini for the artwork', 'Cloud Functions'],
    },
    {
        title: 'Small helpers',
        effort: 'Small',
        summary: (
            <>
                Mirror the sessions into a Google Sheet and into Calendar events, or build a chat bot that answers{' '}
                <code className={inlineCode}>/next</code>. Both fit in under an hour.
            </>
        ),
        google: ['Apps Script', 'Google Chat'],
    },
];

const Builders = () => (
    <section className='container mx-auto px-4 py-16'>
        <div className='mx-auto mb-12 max-w-3xl text-center'>
            <span className='inline-flex items-center rounded-full border border-accent-blue/20 bg-accent-blue/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-accent-blue'>
                Builders
            </span>
            <h1 className='mt-4 text-4xl font-bold md:text-5xl'>
                Build on the DevFest API
            </h1>
            <p className='mt-4 text-muted-foreground'>
                Every session at DevFest Croatia 2026 (talks, workshops and pitches) as JSON: titles,
                descriptions, rooms, times and presenters. Use it to build your
                Builder stage app and let attendees rate the sessions.{' '}
                <a href='#ideas' className='font-semibold text-foreground underline underline-offset-4 hover:no-underline'>
                    Need an idea?
                </a>
            </p>
        </div>

        <div className='mx-auto max-w-3xl space-y-14'>
            <div>
                <h2 className='text-2xl font-bold'>Quick facts</h2>
                <dl className='mt-4 divide-y rounded-xl border'>
                    {quickFacts.map(([term, value]) => (
                        <div
                            key={term}
                            className='grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4'
                        >
                            <dt className='text-sm font-semibold'>{term}</dt>
                            <dd className='break-words text-sm text-muted-foreground'>
                                {term === 'Base URL' ? (
                                    <code className={inlineCode}>{value}</code>
                                ) : (
                                    value
                                )}
                            </dd>
                        </div>
                    ))}
                </dl>
            </div>

            <div className='space-y-4'>
                <h2 className='text-2xl font-bold'>Endpoints</h2>
                <p className='text-muted-foreground'>
                    Three read-only <code className={inlineCode}>GET</code> requests.
                    The examples below use curl. The responses use sample data, not
                    the real programme.
                </p>
            </div>

            <div className='space-y-4'>
                <h3 className='text-xl font-semibold'>All sessions</h3>
                <p className='text-muted-foreground'>
                    Returns every session in chronological order, wrapped
                    in an <code className={inlineCode}>event</code> object.
                </p>
                <CodeBlock label='Request' code={`curl -s ${BASE_URL}/api/sessions`} />
                <CodeBlock label='Response · 200 OK' code={listResponse} />
            </div>

            <div className='space-y-4'>
                <h3 className='text-xl font-semibold'>Filter by type</h3>
                <p className='text-muted-foreground'>
                    Add <code className={inlineCode}>?type=talk</code>,{' '}
                    <code className={inlineCode}>?type=workshop</code> or{' '}
                    <code className={inlineCode}>?type=pitch</code>. The response
                    has the same shape as the full list.
                </p>
                <CodeBlock label='Talks only' code={`curl -s "${BASE_URL}/api/sessions?type=talk"`} />
                <CodeBlock label='Workshops only' code={`curl -s "${BASE_URL}/api/sessions?type=workshop"`} />
                <CodeBlock label='Response · 200 OK (talks)' code={talksResponse} />
            </div>

            <div className='space-y-4'>
                <h3 className='text-xl font-semibold'>A single session</h3>
                <p className='text-muted-foreground'>
                    Returns the session object itself, without the{' '}
                    <code className={inlineCode}>event</code> wrapper.
                </p>
                <CodeBlock label='Request' code={`curl -s ${BASE_URL}/api/sessions/ses-3fa9c27b01de`} />
                <CodeBlock label='Response · 200 OK' code={talk} />
            </div>

            <div className='space-y-4'>
                <h2 className='text-2xl font-bold'>Errors</h2>
                <p className='text-muted-foreground'>
                    Errors are JSON with a single{' '}
                    <code className={inlineCode}>error</code> message.
                </p>
                <CodeBlock
                    label='404 Not Found · unknown session id'
                    code={`curl -s ${BASE_URL}/api/sessions/ses-000000000000

{
  "error": "Session not found"
}`}
                />
                <CodeBlock
                    label='400 Bad Request · invalid type'
                    code={`curl -s "${BASE_URL}/api/sessions?type=keynote"

{
  "error": "Invalid type. Use 'talk', 'workshop' or 'pitch'."
}`}
                />
            </div>

            <div className='space-y-4'>
                <h2 className='text-2xl font-bold'>Fields</h2>
                <div className='overflow-x-auto rounded-xl border'>
                    <table className='w-full min-w-[32rem] text-left text-sm'>
                        <thead className='border-b bg-muted/60 text-xs uppercase tracking-widest text-muted-foreground'>
                            <tr>
                                <th className='px-4 py-2 font-semibold'>Field</th>
                                <th className='px-4 py-2 font-semibold'>Type</th>
                                <th className='px-4 py-2 font-semibold'>Description</th>
                            </tr>
                        </thead>
                        <tbody className='divide-y'>
                            {fields.map(([field, type, description]) => (
                                <tr key={field}>
                                    <td className='px-4 py-2 align-top'>
                                        <code className={inlineCode}>{field}</code>
                                    </td>
                                    <td className='px-4 py-2 align-top text-muted-foreground'>
                                        {type}
                                    </td>
                                    <td className='px-4 py-2 align-top text-muted-foreground'>
                                        {description}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className='space-y-4'>
                <h2 className='text-2xl font-bold'>Times</h2>
                <p className='text-muted-foreground'>
                    All times are ISO 8601 with a timezone offset, in conference
                    local time (<code className={inlineCode}>Europe/Zagreb</code>):
                </p>
                <CodeBlock label='Example' code='2026-12-05T10:00:00+01:00' />
                <p className='rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm'>
                    Always parse the offset. Do not treat times as UTC.
                </p>
            </div>

            <div className='space-y-4'>
                <h2 className='text-2xl font-bold'>Good to know</h2>
                <ul className='list-disc space-y-2 pl-5 text-muted-foreground'>
                    <li>
                        Sessions are added to the API as they are confirmed, so the list
                        can be shorter than the final programme. Fetch it again instead
                        of hardcoding it.
                    </li>
                    <li>
                        Key your ratings and comments on{' '}
                        <code className={inlineCode}>id</code>. Ids are stable and are
                        never reused. They look like <code className={inlineCode}>ses-3fa9c27b01de</code>: random, with no meaning, so never build or guess one. Take ids from the list response.
                    </li>
                    <li>
                        <code className={inlineCode}>company</code> and{' '}
                        <code className={inlineCode}>photoUrl</code> can be{' '}
                        <code className={inlineCode}>null</code>. Handle both.
                    </li>
                    <li>
                        The API is read-only. Store ratings and comments in your own
                        backend.
                    </li>
                </ul>
            </div>

            <div id='ideas' className='scroll-mt-20 space-y-4'>
                <h2 className='text-2xl font-bold'>Ideas to build</h2>
                <p className='text-muted-foreground'>
                    Starting points for the Builder stage. The API only has the programme, so anything per person (stars,
                    ratings, check-ins) needs your own backend; Firebase is the quickest. Small ideas fit in a short
                    session, large ones are for a team.
                </p>
                <ul className='grid gap-4 sm:grid-cols-2'>
                    {ideas.map((idea) => (
                        <li key={idea.title} className='flex flex-col gap-3 rounded-xl border p-4'>
                            <div className='flex items-start justify-between gap-3'>
                                <h3 className='text-lg font-semibold leading-snug'>{idea.title}</h3>
                                <span className='shrink-0 rounded-full border bg-muted px-2.5 py-0.5 text-xs font-medium'>
                                    {idea.effort}
                                </span>
                            </div>
                            <p className='text-sm text-muted-foreground'>{idea.summary}</p>
                            <div className='mt-auto'>
                                <p className='text-xs font-semibold uppercase tracking-widest text-muted-foreground'>
                                    Google
                                </p>
                                <ul className='mt-1.5 flex flex-wrap gap-1.5'>
                                    {idea.google.map((item) => (
                                        <li key={item} className='rounded-md bg-muted px-2 py-0.5 text-xs'>
                                            {item}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    </section>
);

export default Builders;
