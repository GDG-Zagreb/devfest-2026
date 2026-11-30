import QRCode from 'qrcode';

/**
 * A QR code drawn as plain SVG shapes (no HTML, no image file, no client script). It is always black on white with
 * the full quiet border, also in dark mode, because scanners need dark modules on a light background. The text is
 * only turned into numbers (module positions), never put into the markup.
 */
const QUIET = 4;

export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
    // "L" keeps the code as coarse as possible, so a long link still scans from a phone at card size. A clean screen
    // does not need the extra error correction a printed code would.
    const { modules } = QRCode.create(value, { errorCorrectionLevel: 'L' });
    const size = modules.size;

    // One rectangle per horizontal run of dark modules.
    let path = '';
    for (let row = 0; row < size; row++) {
        let col = 0;
        while (col < size) {
            if (!modules.get(row, col)) {
                col++;
                continue;
            }
            const start = col;
            while (col < size && modules.get(row, col)) col++;
            path += `M${start + QUIET} ${row + QUIET}h${col - start}v1h-${col - start}z`;
        }
    }

    const full = size + QUIET * 2;
    return (
        <svg role='img' aria-label={label} viewBox={`0 0 ${full} ${full}`} shapeRendering='crispEdges' className={className}>
            <rect width={full} height={full} fill='#ffffff' />
            <path d={path} fill='#000000' />
        </svg>
    );
}
