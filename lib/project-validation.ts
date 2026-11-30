import { PROJECT_LIMITS } from '@/lib/project-constants';

/**
 * Validation of what an attendee (or an organizer) types for a project. Pure and client-safe, so the form and
 * the server use the same rules. The server always re-checks: nothing from the browser is trusted.
 *
 * Links get the most care: each project's QR code sends a phone to its deploy URL, so a project can only point at a
 * public https address. Organizers still open the links before approving a project.
 */

/** A problem with what was typed; the message is written for the person who typed it. */
export class ProjectInputError extends Error {}

export type ProjectInput = {
    builderName: string;
    title: string;
    description: string;
    email: string;
    githubUrl: string;
    deployUrl: string;
};

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function text(value: unknown, label: string, max: number, options: { required?: boolean; multiline?: boolean } = {}): string {
    if (value !== undefined && value !== null && typeof value !== 'string') throw new ProjectInputError(`${label} must be text.`);
    let clean = (value ?? '').trim();
    if (CONTROL_CHARS.test(clean)) throw new ProjectInputError(`${label} contains characters that are not allowed.`);
    clean = options.multiline ? clean.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n') : clean.replace(/\s+/g, ' ');
    if (options.required !== false && !clean) throw new ProjectInputError(`${label} is required.`);
    if (clean.length > max) throw new ProjectInputError(`${label} is too long (max ${max} characters).`);
    return clean;
}

export function cleanEmail(value: unknown): string {
    const email = text(value, 'Email', PROJECT_LIMITS.email).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.split('@').length !== 2) throw new ProjectInputError('Enter a valid email address.');
    return email;
}

/** A host that is not a public name: localhost, an IP address, or an internal-looking name. */
function isPrivateHost(host: string): boolean {
    if (host.includes(':') || host.startsWith('[')) return true; // IPv6 literal
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\d+$/.test(host) || /^0x/i.test(host)) return true; // IPv4 literal in any form
    if (!host.includes('.')) return true; // localhost, intranet names
    return /\.(local|localhost|internal|lan|home|corp|test|invalid|example)$/.test(host);
}

/**
 * People type "ah-studio.net", not "https://ah-studio.net". Anything that does not already start with a scheme gets
 * https:// in front. Anything that does (http:, javascript:, data:, localhost:3000, user:pw@host) is left alone, so it
 * is still judged as typed and refused unless it is https.
 */
export function withScheme(value: string): string {
    const trimmed = value.trim();
    return /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function httpsUrl(value: unknown, label: string): URL {
    const raw = withScheme(text(value, label, PROJECT_LIMITS.url));
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw new ProjectInputError(`${label} must be a full web address starting with https://.`);
    }
    if (url.protocol !== 'https:') throw new ProjectInputError(`${label} must start with https://.`);
    if (url.username || url.password) throw new ProjectInputError(`${label} must not contain a username or password.`);
    if (url.port) throw new ProjectInputError(`${label} must not use a custom port.`);
    if (isPrivateHost(url.hostname)) throw new ProjectInputError(`${label} must be a public website, not localhost or an IP address.`);
    return url;
}

/** A GitHub repository: https://github.com/owner/repo (the www host is accepted and normalised). */
export function cleanGithubUrl(value: unknown): string {
    const url = httpsUrl(value, 'GitHub link');
    if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') throw new ProjectInputError('GitHub link must be on github.com.');
    const [owner, repo] = url.pathname.split('/').filter(Boolean);
    const part = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
    if (!owner || !repo || !part.test(owner) || !part.test(repo)) throw new ProjectInputError('GitHub link must point to a repository, like https://github.com/you/project.');
    return `https://github.com/${owner}/${repo.replace(/\.git$/, '')}`;
}

export function cleanDeployUrl(value: unknown): string {
    const url = httpsUrl(value, 'Live demo link');
    url.hash = '';
    return url.toString();
}

/** What two deploy links must differ in to count as different projects (case and a trailing slash do not). */
export function deployKey(url: string): string {
    const parsed = new URL(url);
    return `${parsed.hostname.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}`;
}

export type ProjectField = 'builderName' | 'title' | 'description' | 'email' | 'githubUrl' | 'deployUrl';

/** One check per field, each returning the cleaned value or throwing a ProjectInputError. The single source of the rules. */
const FIELD_CHECKS: Record<ProjectField, (value: unknown) => string> = {
    builderName: (value) => text(value, 'Your name', PROJECT_LIMITS.builderName),
    title: (value) => text(value, 'Project title', PROJECT_LIMITS.title),
    description: (value) => text(value, 'Description', PROJECT_LIMITS.description, { multiline: true }),
    email: cleanEmail,
    githubUrl: cleanGithubUrl,
    deployUrl: cleanDeployUrl,
};

/** The first problem of each field (a missing key means that field is fine). For showing every error at once, next to its field. */
export function projectFieldErrors(input: Partial<Record<ProjectField, unknown>>): Partial<Record<ProjectField, string>> {
    const errors: Partial<Record<ProjectField, string>> = {};
    for (const field of Object.keys(FIELD_CHECKS) as ProjectField[]) {
        try {
            FIELD_CHECKS[field](input[field]);
        } catch (error) {
            if (!(error instanceof ProjectInputError)) throw error;
            errors[field] = error.message;
        }
    }
    return errors;
}

function asObject(input: unknown): Record<string, unknown> {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new ProjectInputError('Invalid project.');
    return input as Record<string, unknown>;
}

/** Everything except the email, which is private and never part of what the site shows. */
export function cleanProjectFields(input: unknown): Omit<ProjectInput, 'email'> {
    const raw = asObject(input);
    return {
        builderName: FIELD_CHECKS.builderName(raw.builderName),
        title: FIELD_CHECKS.title(raw.title),
        description: FIELD_CHECKS.description(raw.description),
        githubUrl: FIELD_CHECKS.githubUrl(raw.githubUrl),
        deployUrl: FIELD_CHECKS.deployUrl(raw.deployUrl),
    };
}

export function cleanProjectInput(input: unknown): ProjectInput {
    const fields = cleanProjectFields(input);
    return { ...fields, email: FIELD_CHECKS.email(asObject(input).email) };
}
