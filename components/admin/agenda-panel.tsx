'use client';

import { useAdmin } from '@/components/admin/admin-shell';
import { TimetableTable } from '@/components/admin/timetable-table';

/** The /admin/agenda page body. */
export function AgendaPanel() {
    const { timetable, speakers, updateItem, updateStages, createItem, deleteItem, refresh } = useAdmin();
    return (
        <TimetableTable
            data={timetable}
            speakers={speakers.map((speaker) => ({ name: speaker.speakerName, status: speaker.status }))}
            onUpdate={updateItem}
            onUpdateStages={updateStages}
            onCreate={createItem}
            onDelete={deleteItem}
            onRefresh={refresh}
        />
    );
}
