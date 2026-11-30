/**
 * Browser-side photo preparation for the speaker form. Phone photos are several MB, but the site only shows
 * them at a few hundred pixels, so they are scaled down and re-encoded here before upload. That keeps the
 * stored image small (Firestore documents are capped at 1 MiB) and the upload fast.
 */

const DEFAULT_MAX_SIDE = 900;
const DEFAULT_MAX_BYTES = 280_000;
const MAX_INPUT_BYTES = 25 * 1024 * 1024;

export type PreparedPhoto = {
    /** Base64 of the resized image, without a data: prefix. */
    base64: string;
    /** For the preview <img>. */
    dataUrl: string;
    bytes: number;
};

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function toDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

/** Throws an Error with a message for the organizer when the file is not a usable image. */
export async function preparePhoto(
    file: File,
    { maxSide = DEFAULT_MAX_SIDE, maxBytes = DEFAULT_MAX_BYTES }: { maxSide?: number; maxBytes?: number } = {}
): Promise<PreparedPhoto> {
    if (!file.type.startsWith('image/')) throw new Error('Choose an image file (JPEG, PNG or WebP).');
    if (file.size > MAX_INPUT_BYTES) throw new Error('That file is too large. Choose an image under 25 MB.');

    let bitmap: ImageBitmap;
    try {
        // "from-image" applies the EXIF rotation, so portrait phone photos are not sideways.
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
        throw new Error('That image could not be read. Try a JPEG, PNG or WebP file.');
    }

    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    // WebP is smallest; browsers that cannot encode it return PNG, so fall back to JPEG there.
    let blob: Blob | null = null;
    for (const quality of [0.86, 0.78, 0.68, 0.58, 0.48]) {
        blob = await encode(canvas, 'image/webp', quality);
        if (blob && blob.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg', quality);
        if (blob && blob.size <= maxBytes) break;
    }
    if (!blob || blob.size > maxBytes) throw new Error('That image is too detailed to shrink enough. Try a different one.');

    const dataUrl = await toDataUrl(blob);
    return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), dataUrl, bytes: blob.size };
}
