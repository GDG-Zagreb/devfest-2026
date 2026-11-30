'use client';

import { useId, useState, type ReactNode } from 'react';
import { CircleAlert, ImagePlus, Loader2 } from 'lucide-react';

import { preparePhoto } from '@/components/admin/resize-photo';
import { Button } from '@/components/ui/button';
import { CONTACT_RETENTION_DAYS, PROJECT_LIMITS, SCREENSHOT_MAX_SIDE, SCREENSHOT_TARGET_BYTES } from '@/lib/project-constants';
import { projectFieldErrors, withScheme, type ProjectField, type ProjectInput } from '@/lib/project-validation';
import { cn } from '@/lib/utils';

export type ProjectFormValues = ProjectInput & {
    /** A new screenshot as base64, when one was chosen. */
    screenshot?: string;
    /** Only when creating. */
    code?: string;
    /** Honeypot: stays empty for people. */
    website?: string;
};

type Props = {
    mode: 'create' | 'edit';
    initial?: ProjectInput;
    /** The current screenshot (a data URL), when editing. */
    currentScreenshot?: string | null;
    submitLabel: string;
    /** Resolves to an error message, or null when it worked. */
    onSubmit: (values: ProjectFormValues) => Promise<string | null>;
    /** Extra buttons next to the submit button (for example "Withdraw"). */
    extraActions?: ReactNode;
};

type FieldKey = 'code' | 'screenshot' | ProjectField;
type Errors = Partial<Record<FieldKey, string>>;

// The order the fields appear in, which is also the order the first problem is looked for.
const ORDER: FieldKey[] = ['code', 'builderName', 'email', 'title', 'description', 'githubUrl', 'deployUrl', 'screenshot'];

const controlClass =
    'block w-full rounded-lg border border-input bg-background px-3 text-sm shadow-xs transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30';
const inputClass = cn(controlClass, 'h-11');
const textareaClass = cn(controlClass, 'resize-y py-2.5 leading-relaxed');
const invalidClass = 'border-destructive bg-destructive/5 ring-1 ring-destructive/40 focus-visible:border-destructive focus-visible:ring-destructive/40';

/** Which field a message from the server is about, so it can be shown next to that field. */
function fieldForServerError(message: string): FieldKey | null {
    if (/^That event code/.test(message)) return 'code';
    if (/^Your name/.test(message)) return 'builderName';
    if (/^Project title/.test(message)) return 'title';
    if (/^Description/.test(message)) return 'description';
    if (/^(Email|Enter a valid email)/.test(message)) return 'email';
    if (/^GitHub link/.test(message)) return 'githubUrl';
    if (/^(Live demo link|A project with this live demo link)/.test(message)) return 'deployUrl';
    if (/^The screenshot/.test(message)) return 'screenshot';
    return null;
}

function ErrorLine({ id, children }: { id: string; children: ReactNode }) {
    return (
        <p id={id} className='mt-1.5 flex items-start gap-1.5 text-sm font-medium text-destructive'>
            <CircleAlert className='mt-0.5 h-4 w-4 shrink-0' aria-hidden />
            <span>{children}</span>
        </p>
    );
}

function Field({ id, label, required = true, error, hint, children }: { id: string; label: string; required?: boolean; error?: string; hint?: string; children: ReactNode }) {
    return (
        <div className='text-sm'>
            <label htmlFor={id} className='mb-1.5 block font-medium'>
                {label}
                {required && (
                    <span aria-hidden className='ml-0.5 text-destructive'>
                        *
                    </span>
                )}
            </label>
            {children}
            {hint && !error && <p className='mt-1.5 text-xs text-muted-foreground'>{hint}</p>}
            {error && <ErrorLine id={`${id}-error`}>{error}</ErrorLine>}
        </div>
    );
}

/** The form attendees fill in, for a new project and for the edit link. The server checks everything again. */
export function ProjectForm({ mode, initial, currentScreenshot, submitLabel, onSubmit, extraActions }: Props) {
    const base = useId();
    const idOf = (key: FieldKey) => `${base}-${key}`;
    const [builderName, setBuilderName] = useState(initial?.builderName ?? '');
    const [title, setTitle] = useState(initial?.title ?? '');
    const [description, setDescription] = useState(initial?.description ?? '');
    const [email, setEmail] = useState(initial?.email ?? '');
    const [githubUrl, setGithubUrl] = useState(initial?.githubUrl ?? '');
    const [deployUrl, setDeployUrl] = useState(initial?.deployUrl ?? '');
    const [code, setCode] = useState('');
    const [website, setWebsite] = useState('');
    const [screenshot, setScreenshot] = useState<{ base64: string; dataUrl: string } | null>(null);
    const [preparing, setPreparing] = useState(false);
    const [errors, setErrors] = useState<Errors>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const values: Record<ProjectField, string> = { builderName, title, description, email, githubUrl, deployUrl };
    const preview = screenshot?.dataUrl ?? currentScreenshot ?? null;
    const needsScreenshot = mode === 'create';

    const check = (): Errors => {
        const found: Errors = projectFieldErrors(values);
        if (mode === 'create' && !code.trim()) found.code = 'Enter the event code.';
        if (needsScreenshot && !screenshot) found.screenshot = 'Add a screenshot of your project.';
        return found;
    };

    const focusFirst = (found: Errors) => {
        const first = ORDER.find((key) => found[key]);
        if (first) document.getElementById(idOf(first))?.focus();
    };

    // A field's problem appears when the person leaves it, and goes away as soon as what they typed is fine.
    const setField = (key: ProjectField, value: string, setter: (value: string) => void) => {
        setter(value);
        if (errors[key]) {
            const now = projectFieldErrors({ ...values, [key]: value })[key];
            setErrors((current) => ({ ...current, [key]: now }));
        }
    };
    const leaveField = (key: ProjectField, value: string, setter?: (value: string) => void) => {
        // A link typed without https:// is completed for them, visibly, before it is checked.
        const next = setter && value.trim() ? withScheme(value) : value;
        if (setter && next !== value) setter(next);
        setErrors((current) => ({ ...current, [key]: projectFieldErrors({ ...values, [key]: next })[key] }));
    };

    const choose = async (file: File | undefined) => {
        if (!file) return;
        setFormError(null);
        setErrors((current) => ({ ...current, screenshot: undefined }));
        setPreparing(true);
        try {
            const prepared = await preparePhoto(file, { maxSide: SCREENSHOT_MAX_SIDE, maxBytes: SCREENSHOT_TARGET_BYTES });
            setScreenshot({ base64: prepared.base64, dataUrl: prepared.dataUrl });
        } catch (cause) {
            setErrors((current) => ({ ...current, screenshot: cause instanceof Error ? cause.message : 'That image could not be used.' }));
        } finally {
            setPreparing(false);
        }
    };

    const submit = async () => {
        const found = check();
        const problems = ORDER.filter((key) => found[key]).length;
        setErrors(found);
        if (problems > 0) {
            setFormError(`Fix the ${problems === 1 ? 'field' : `${problems} fields`} marked in red below.`);
            focusFirst(found);
            return;
        }

        setFormError(null);
        setSaving(true);
        const message = await onSubmit({
            builderName,
            title,
            description,
            email,
            githubUrl: withScheme(githubUrl),
            deployUrl: withScheme(deployUrl),
            ...(screenshot && { screenshot: screenshot.base64 }),
            ...(mode === 'create' && { code, website }),
        });
        setSaving(false);
        if (!message) return;

        // Show the server's answer next to the field it is about; anything else goes above the button.
        const key = fieldForServerError(message);
        if (key) {
            setErrors({ [key]: message });
            setFormError('Check the field marked in red below.');
            focusFirst({ [key]: message });
        } else {
            setFormError(message);
        }
    };

    const describedBy = (key: FieldKey) => (errors[key] ? `${idOf(key)}-error` : undefined);
    const control = (key: FieldKey, extra?: string) => cn(extra ?? inputClass, errors[key] && invalidClass);
    const busy = saving || preparing;

    return (
        <form
            className='space-y-5'
            // The browser's own validation bubble is replaced by the messages below, which stay on the page.
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <p className='text-sm text-muted-foreground'>
                <span aria-hidden className='font-medium text-destructive'>
                    *
                </span>{' '}
                All fields are required{mode === 'edit' ? ', except the screenshot: leave it to keep the current one' : ''}.
            </p>

            {mode === 'create' && (
                <Field id={idOf('code')} label='Event code' error={errors.code} hint='The code announced at the venue.'>
                    <input
                        id={idOf('code')}
                        className={control('code')}
                        value={code}
                        onChange={(event) => {
                            setCode(event.target.value);
                            if (errors.code && event.target.value.trim()) setErrors((current) => ({ ...current, code: undefined }));
                        }}
                        aria-invalid={Boolean(errors.code)}
                        aria-describedby={describedBy('code')}
                        autoComplete='off'
                        autoCapitalize='none'
                        spellCheck={false}
                    />
                </Field>
            )}

            <div className='grid gap-5 sm:grid-cols-2'>
                <Field id={idOf('builderName')} label='Your name' error={errors.builderName}>
                    <input
                        id={idOf('builderName')}
                        className={control('builderName')}
                        value={builderName}
                        maxLength={PROJECT_LIMITS.builderName}
                        onChange={(event) => setField('builderName', event.target.value, setBuilderName)}
                        onBlur={() => leaveField('builderName', builderName)}
                        aria-invalid={Boolean(errors.builderName)}
                        aria-describedby={describedBy('builderName')}
                        autoComplete='name'
                    />
                </Field>
                <Field id={idOf('email')} label='Email' error={errors.email}>
                    <input
                        id={idOf('email')}
                        className={control('email')}
                        type='email'
                        inputMode='email'
                        value={email}
                        maxLength={PROJECT_LIMITS.email}
                        onChange={(event) => setField('email', event.target.value, setEmail)}
                        onBlur={() => leaveField('email', email)}
                        aria-invalid={Boolean(errors.email)}
                        aria-describedby={describedBy('email')}
                        autoComplete='email'
                    />
                </Field>
            </div>
            <p className='-mt-2 text-xs text-muted-foreground'>
                Only organizers see your email. We use it to score your project and contact your team, and delete it within {CONTACT_RETENTION_DAYS} days after the event.
            </p>

            <Field id={idOf('title')} label='Project title' error={errors.title}>
                <input
                    id={idOf('title')}
                    className={control('title')}
                    value={title}
                    maxLength={PROJECT_LIMITS.title}
                    onChange={(event) => setField('title', event.target.value, setTitle)}
                    onBlur={() => leaveField('title', title)}
                    aria-invalid={Boolean(errors.title)}
                    aria-describedby={describedBy('title')}
                />
            </Field>

            <Field id={idOf('description')} label='Short description' error={errors.description} hint={`${description.length}/${PROJECT_LIMITS.description}. What it does and who it is for.`}>
                <textarea
                    id={idOf('description')}
                    className={control('description', textareaClass)}
                    rows={4}
                    value={description}
                    maxLength={PROJECT_LIMITS.description}
                    onChange={(event) => setField('description', event.target.value, setDescription)}
                    onBlur={() => leaveField('description', description)}
                    aria-invalid={Boolean(errors.description)}
                    aria-describedby={describedBy('description')}
                />
            </Field>

            <div className='grid gap-5 sm:grid-cols-2'>
                <Field id={idOf('githubUrl')} label='GitHub repository' error={errors.githubUrl} hint='For example github.com/you/project'>
                    <input
                        id={idOf('githubUrl')}
                        className={control('githubUrl')}
                        inputMode='url'
                        autoCapitalize='none'
                        spellCheck={false}
                        value={githubUrl}
                        maxLength={PROJECT_LIMITS.url}
                        onChange={(event) => setField('githubUrl', event.target.value, setGithubUrl)}
                        onBlur={() => leaveField('githubUrl', githubUrl, setGithubUrl)}
                        aria-invalid={Boolean(errors.githubUrl)}
                        aria-describedby={describedBy('githubUrl')}
                        placeholder='github.com/you/project'
                    />
                </Field>
                <Field id={idOf('deployUrl')} label='Live demo link' error={errors.deployUrl} hint='Where your project runs. The QR code opens this address.'>
                    <input
                        id={idOf('deployUrl')}
                        className={control('deployUrl')}
                        inputMode='url'
                        autoCapitalize='none'
                        spellCheck={false}
                        value={deployUrl}
                        maxLength={PROJECT_LIMITS.url}
                        onChange={(event) => setField('deployUrl', event.target.value, setDeployUrl)}
                        onBlur={() => leaveField('deployUrl', deployUrl, setDeployUrl)}
                        aria-invalid={Boolean(errors.deployUrl)}
                        aria-describedby={describedBy('deployUrl')}
                        placeholder='your-project.vercel.app'
                    />
                </Field>
            </div>

            <Field id={idOf('screenshot')} label='Screenshot' required={needsScreenshot} error={errors.screenshot}>
                <div className='flex flex-wrap items-start gap-4'>
                    <div
                        className={cn(
                            'relative flex h-28 w-44 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed bg-muted/40 text-muted-foreground',
                            errors.screenshot && 'border-destructive bg-destructive/5'
                        )}
                    >
                        {preview ? (
                            // eslint-disable-next-line @next/next/no-img-element -- a local data URL preview
                            <img src={preview} alt='Screenshot preview' className='h-full w-full object-cover object-top' />
                        ) : (
                            <ImagePlus className='h-6 w-6' aria-hidden />
                        )}
                    </div>
                    <div className='space-y-1.5'>
                        <label
                            htmlFor={idOf('screenshot')}
                            className='inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors hover:bg-muted focus-within:ring-2 focus-within:ring-ring'
                        >
                            {preparing && <Loader2 className='h-4 w-4 animate-spin' aria-hidden />}
                            {preparing ? 'Preparing…' : preview ? 'Choose another image' : 'Choose an image'}
                        </label>
                        <input
                            id={idOf('screenshot')}
                            type='file'
                            accept='image/png,image/jpeg,image/webp'
                            className='sr-only'
                            aria-invalid={Boolean(errors.screenshot)}
                            aria-describedby={describedBy('screenshot')}
                            onChange={(event) => {
                                void choose(event.target.files?.[0]);
                                event.target.value = '';
                            }}
                        />
                        <p className='max-w-xs text-xs text-muted-foreground'>JPEG, PNG or WebP.</p>
                    </div>
                </div>
            </Field>

            {mode === 'create' && (
                // Honeypot: out of sight and out of the tab order. A person never fills it; a bot that does is ignored.
                <div aria-hidden className='absolute -left-[9999px] h-0 w-0 overflow-hidden'>
                    {/* A label and name that browsers and password managers do not recognise as a field to autofill. */}
                    <label>
                        Leave this field empty
                        <input tabIndex={-1} autoComplete='off' name='hp-leave-empty' value={website} onChange={(event) => setWebsite(event.target.value)} />
                    </label>
                </div>
            )}

            {formError && (
                <div role='alert' className='flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive'>
                    <CircleAlert className='mt-0.5 h-4 w-4 shrink-0' aria-hidden />
                    <span>{formError}</span>
                </div>
            )}

            <div className='flex flex-wrap items-center gap-3'>
                <Button type='submit' size='lg' className='min-w-44' disabled={busy} aria-busy={busy}>
                    {busy && <Loader2 className='mr-2 h-4 w-4 animate-spin' aria-hidden />}
                    {preparing ? 'Preparing screenshot…' : saving ? (mode === 'create' ? 'Sending…' : 'Saving…') : submitLabel}
                </Button>
                {extraActions}
            </div>
        </form>
    );
}
