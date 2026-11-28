import type { SpeakerStatus } from '@/app/admin/actions';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const STATUS: Record<SpeakerStatus, { label: string; className: string }> = {
    live: { label: 'Live', className: 'border-green-600/30 bg-green-600/10 text-green-700 dark:text-green-400' },
    scheduled: { label: 'Scheduled', className: 'border-blue-600/30 bg-blue-600/10 text-blue-700 dark:text-blue-400' },
    expired: { label: 'Expired', className: 'border-orange-600/30 bg-orange-600/10 text-orange-700 dark:text-orange-400' },
    hidden: { label: 'Hidden', className: 'border-border bg-muted text-muted-foreground' },
    invalid: { label: 'Check dates', className: 'border-destructive/40 bg-destructive/10 text-destructive' },
};

export function PublishStatusBadge({ status }: { status: SpeakerStatus }) {
    const { label, className } = STATUS[status];
    return <Badge className={cn('whitespace-nowrap', className)}>{label}</Badge>;
}
