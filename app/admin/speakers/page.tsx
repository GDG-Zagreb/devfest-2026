import type { Metadata } from 'next';

import { SpeakersPanel } from '@/components/admin/speakers-panel';

export const metadata: Metadata = { title: 'Speakers admin' };

export default function AdminSpeakersPage() {
    return <SpeakersPanel />;
}
