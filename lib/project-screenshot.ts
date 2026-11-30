import { sniffImageType } from '@/lib/image-bytes';
import { MAX_SCREENSHOT_BYTES } from '@/lib/project-constants';
import { ProjectInputError } from '@/lib/project-validation';

export type DecodedScreenshot = { data: Buffer; contentType: string };

/**
 * A screenshot arrives as base64 (already shrunk in the browser). The server does not trust that: it checks the size
 * and works out the real image type from the bytes, so only a JPEG, PNG or WebP is ever stored or served.
 */
export function decodeScreenshot(value: unknown): DecodedScreenshot {
    if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new ProjectInputError('The screenshot could not be read. Try another file.');
    // The cap is checked on the encoded text first, so an oversized upload is never decoded.
    if (value.length > Math.ceil((MAX_SCREENSHOT_BYTES * 4) / 3) + 4) throw new ProjectInputError('The screenshot is too large. Try a smaller image.');
    const data = Buffer.from(value, 'base64');
    if (data.length > MAX_SCREENSHOT_BYTES) throw new ProjectInputError('The screenshot is too large. Try a smaller image.');
    const contentType = sniffImageType(data);
    if (!contentType) throw new ProjectInputError('The screenshot must be a JPEG, PNG or WebP image.');
    return { data, contentType };
}
