'use client';

import { useAdmin } from '@/components/admin/admin-shell';
import { SpeakersTable } from '@/components/admin/speakers-table';

/** The /admin/speakers page body. */
export function SpeakersPanel() {
    const { speakers, updateSpeakerFlags, saveSpeakerDetails, loadPhoto, refresh } = useAdmin();
    return <SpeakersTable speakers={speakers} onUpdate={updateSpeakerFlags} onSave={saveSpeakerDetails} onLoadPhoto={loadPhoto} onRefresh={refresh} />;
}
