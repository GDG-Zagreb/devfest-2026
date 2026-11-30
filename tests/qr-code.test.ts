import { renderToStaticMarkup } from 'react-dom/server';
import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';

import { QrCode } from '@/components/projects/qr-code';

const render = (value: string) => renderToStaticMarkup(QrCode({ value, label: 'QR code for demo' }));

describe('QrCode', () => {
    it('draws the code as plain shapes on a white square with the full quiet zone', () => {
        const markup = render('https://notes.example.dev/app');
        const size = QRCode.create('https://notes.example.dev/app', { errorCorrectionLevel: 'L' }).modules.size;
        expect(markup).toContain(`viewBox="0 0 ${size + 8} ${size + 8}"`);
        expect(markup).toContain('role="img"');
        expect(markup).toContain('aria-label="QR code for demo"');
        expect(markup).toMatch(/<rect[^>]*fill="#ffffff"/);
        expect(markup).toMatch(/<path d="[^"]+" fill="#000000"/);
    });

    it('paints exactly the dark modules of the code (so it scans as the same data)', () => {
        const value = 'https://notes.example.dev/app?x=1';
        const { modules } = QRCode.create(value, { errorCorrectionLevel: 'L' });
        let dark = 0;
        for (let r = 0; r < modules.size; r++) for (let c = 0; c < modules.size; c++) if (modules.get(r, c)) dark++;

        const d = /<path d="([^"]+)"/.exec(render(value))![1];
        const painted = Array.from(d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)).reduce((sum, m) => sum + Number(m[3]), 0);
        expect(painted).toBe(dark);
        // The finder squares sit in three corners: the top-left module is dark.
        expect(d.startsWith('M4 4h7')).toBe(true);
    });

    it('never puts the text of the link into the markup, only module positions', () => {
        const markup = render('https://evil.dev/"><script>alert(1)</script>');
        expect(markup).not.toMatch(/script|evil|alert/);
    });

    it('is a different picture for a different link', () => {
        expect(render('https://a.example.dev')).not.toBe(render('https://b.example.dev'));
    });
});
