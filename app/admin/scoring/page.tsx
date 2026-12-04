import type { Metadata } from 'next';

import { ScoringPanel } from '@/components/admin/scoring-panel';

export const metadata: Metadata = { title: 'Scoring admin' };

export default function AdminScoringPage() {
    return <ScoringPanel />;
}
