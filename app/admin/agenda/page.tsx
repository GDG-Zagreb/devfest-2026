import type { Metadata } from 'next';

import { AgendaPanel } from '@/components/admin/agenda-panel';

export const metadata: Metadata = { title: 'Agenda admin' };

export default function AdminAgendaPage() {
    return <AgendaPanel />;
}
