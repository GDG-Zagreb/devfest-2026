import type { AdminSpeaker } from '@/app/admin/actions';
import type { AdminProject } from '@/app/admin/project-actions';
import type { AdminTimetableItem } from '@/app/admin/timetable-actions';
import type { ScoringSettings } from '@/lib/scoring';
import { formatZagreb } from '@/lib/zagreb-time';

/**
 * The confirmation an organizer sees after a change is saved. Pure functions of "what it was" and "what the server
 * says it is now", so what is announced is what really happened (for example, a speaker switched on with a future
 * reveal date is announced as scheduled, not as live) and the wording can be tested.
 */

export type Notice = {
    /** `warning` is for a save that worked but may not do what the organizer expects (it is still saved). */
    tone: 'success' | 'warning';
    text: string;
};

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** A speaker's visibility or featured switch changed (the table switches and the Visibility dialog). */
export function speakerChangeNotice(before: AdminSpeaker | undefined, after: AdminSpeaker): Notice {
    const name = after.speakerName;
    const parts: string[] = [];
    let tone: Notice['tone'] = 'success';

    const visibilityChanged =
        !before || before.status !== after.status || before.isPublishable !== after.isPublishable || before.publishAt !== after.publishAt;
    if (visibilityChanged) {
        switch (after.status) {
            case 'live':
                parts.push(`${name} is now live on the site.`);
                break;
            case 'scheduled':
                parts.push(`${name} stays hidden until ${formatZagreb(after.publishAt)}, then goes live.`);
                break;
            case 'hidden':
                parts.push(`${name} is hidden from the site.`);
                break;
            case 'expired':
                parts.push(`${name} is no longer shown: the unpublish time has passed.`);
                break;
            case 'invalid':
                parts.push(`${name} is switched on, but the dates do not allow showing them. Check the dates.`);
                tone = 'warning';
                break;
        }
    }

    if (!before || before.isFeatured !== after.isFeatured) {
        if (after.isFeatured) {
            parts.push(
                after.status === 'live'
                    ? `${name} is featured on the landing page.`
                    : `${name} is marked featured and appears on the landing page once live.`
            );
        } else {
            parts.push(`${name} is no longer featured.`);
        }
    }

    return { tone, text: parts.length > 0 ? parts.join(' ') : `Saved ${name}. Nothing changed.` };
}

/** A speaker was created (`before` undefined) or their details were edited. */
export function speakerSavedNotice(before: AdminSpeaker | undefined, after: AdminSpeaker): Notice {
    if (!before) {
        return { tone: 'success', text: `${after.speakerName} was added. They are hidden until you switch Published on.` };
    }
    const photo = before.imgSrc !== after.imgSrc ? ' The photo was replaced.' : '';
    return { tone: 'success', text: `Saved the details of ${after.speakerName}.${photo}` };
}

/** An agenda item changed (publish switch, stage, times, text, presenter). */
export function itemChangeNotice(before: AdminTimetableItem | undefined, after: AdminTimetableItem): Notice {
    const label = after.title || after.speakerName || 'The item';
    const parts: string[] = [];
    let tone: Notice['tone'] = 'success';

    if (before && before.isPublishable !== after.isPublishable) {
        if (after.isPublishable) {
            if (after.outcome === 'shown') {
                parts.push(`${label} is now on /agenda.`);
            } else {
                parts.push(`${label} is switched on, but /agenda shows "To be announced" because the presenter is not live.`);
                tone = 'warning';
            }
        } else {
            parts.push(
                after.outcome === 'tba'
                    ? `${label} is switched off. /agenda shows "To be announced" in its place.`
                    : `${label} is no longer on /agenda.`
            );
        }
    }

    const moved = !!before && (before.track !== after.track || before.startTime !== after.startTime || before.endTime !== after.endTime);
    if (parts.length === 0) parts.push(moved ? `${label} was moved.` : `Saved ${label}.`);

    if (moved && after.overlaps.length > 0) {
        parts.push(
            `It overlaps ${after.overlaps.length} other ${plural(after.overlaps.length, 'item', 'items')} in the same column.`
        );
        tone = 'warning';
    }

    return { tone, text: parts.join(' ') };
}

/** An agenda item was created. It always starts hidden. */
export function itemCreatedNotice(item: AdminTimetableItem): Notice {
    const label = item.title || item.speakerName || 'The item';
    const text = `${label} was added. It is hidden until you switch Published on.`;
    return item.overlaps.length > 0
        ? { tone: 'warning', text: `${text} It overlaps ${item.overlaps.length} other ${plural(item.overlaps.length, 'item', 'items')} in the same column.` }
        : { tone: 'success', text };
}

/** An agenda item was deleted (`item` is how it looked before). */
export function itemDeletedNotice(item: Pick<AdminTimetableItem, 'title' | 'speakerName' | 'outcome'> | undefined): Notice {
    const label = item?.title || item?.speakerName || 'The item';
    return {
        tone: 'success',
        text: item && item.outcome !== 'omitted' ? `${label} was deleted. It is gone from /agenda and the sessions API.` : `${label} was deleted.`,
    };
}

export const STAGE_NAMES_NOTICE: Notice = { tone: 'success', text: 'Stage names saved. /agenda uses them straight away.' };

/** A project was approved, hidden or had its details saved. `before` is how it looked a moment ago. */
export function projectChangeNotice(before: AdminProject | undefined, after: AdminProject): Notice {
    const name = `"${after.title}"`;
    if (before && !before.isPublishable && after.isPublishable) return { tone: 'success', text: `${name} is now on /projects, with its QR code.` };
    if (before && before.isPublishable && !after.isPublishable) return { tone: 'success', text: `${name} is hidden from /projects.` };
    if (after.isPublishable) return { tone: 'success', text: `Saved ${name}. It is live, so the change is already on /projects.` };
    return { tone: 'success', text: `Saved ${name}.` };
}

export const projectDeletedNotice = (title: string | undefined): Notice => ({
    tone: 'success',
    text: `${title ? `"${title}"` : 'The project'} was deleted, with its email and screenshot.`,
});

export function submissionsNotice(open: boolean, codeConfigured: boolean): Notice {
    if (!open) return { tone: 'success', text: 'Submissions are closed. Attendees can no longer send, edit or withdraw projects.' };
    return codeConfigured
        ? { tone: 'success', text: 'Submissions are open. Attendees need the event code.' }
        : { tone: 'warning', text: 'Submissions are switched on, but SUBMIT_CODE is not set on the server, so the form stays closed.' };
}

export const emailsPurgedNotice = (deleted: number): Notice => ({
    tone: 'success',
    text: deleted === 0 ? 'There were no contact emails to delete.' : `Deleted ${deleted} contact ${plural(deleted, 'email', 'emails')}. The projects are untouched.`,
});

/** A judge saved scores for a project (`total` is their weighted total, 1 to 5). */
export const scoreSavedNotice = (title: string, total: number): Notice => ({
    tone: 'success',
    text: `Saved your scores for "${title}": ${total.toFixed(2)} out of 5.`,
});

export const scoreClearedNotice = (title: string): Notice => ({ tone: 'success', text: `Took back your scores for "${title}".` });

/** Scoring was opened or closed, or the public leaderboard was shown or hidden. */
export function scoringSettingsNotice(before: ScoringSettings | undefined, after: ScoringSettings): Notice {
    const parts: string[] = [];
    let tone: Notice['tone'] = 'success';
    if (before?.open !== after.open) parts.push(after.open ? 'Scoring is open: judges can score and change their scores.' : 'Scoring is closed: scores can no longer be changed.');
    if (before?.leaderboardVisible !== after.leaderboardVisible) {
        if (after.leaderboardVisible) {
            parts.push(after.open ? 'The leaderboard is public now. Scoring is still open, so it will move as judges score.' : 'The leaderboard is public now.');
            if (after.open) tone = 'warning';
        } else {
            parts.push('The leaderboard is hidden from the public again.');
        }
    }
    return { tone, text: parts.join(' ') || 'Nothing changed.' };
}
