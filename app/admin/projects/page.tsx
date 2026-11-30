import type { Metadata } from 'next';

import { ProjectsPanel } from '@/components/admin/projects-panel';

export const metadata: Metadata = { title: 'Projects admin' };

export default function AdminProjectsPage() {
    return <ProjectsPanel />;
}
