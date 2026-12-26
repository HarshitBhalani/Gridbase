import type { ApiKeySummary } from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const date = (time: string) =>
  new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** `now` is when the keys were loaded. */
function statusOf({ revokedAt, expiresAt }: ApiKeySummary, now: number) {
  if (revokedAt) return `Revoked ${date(revokedAt)}`;
  if (!expiresAt) return 'Does not expire';
  return `${Date.parse(expiresAt) <= now ? 'Expired' : 'Expires'} ${date(expiresAt)}`;
}

interface KeyListProps {
  keys: ApiKeySummary[];
  now: number;
  onRevoke: (id: string) => Promise<unknown>;
}

export function KeyList({ keys, now, onRevoke }: KeyListProps) {
  if (keys.length === 0) {
    return (
      <p className="rounded-xl border border-dashed px-6 py-10 text-center text-muted-foreground">
        No keys yet. Create one to use the API.
      </p>
    );
  }
  return (
    <ul className="divide-y rounded-xl border">
      {keys.map((key) => (
        <li key={key.id} className="flex items-center gap-4 px-4 py-3">
          <div className={cn('min-w-0 flex-1', key.revokedAt && 'text-muted-foreground')}>
            <p className="truncate font-medium">{key.name}</p>
            <p className="text-sm text-muted-foreground">
              <code>{key.hint}…</code> · {key.access === 'WRITE' ? 'Read and write' : 'Read only'} ·{' '}
              {statusOf(key, now)} ·{' '}
              {key.lastUsedAt ? `Last used ${date(key.lastUsedAt)}` : 'Not used yet'}
            </p>
          </div>
          {!key.revokedAt && <RevokeButton name={key.name} onRevoke={() => onRevoke(key.id)} />}
        </li>
      ))}
    </ul>
  );
}

function RevokeButton({ name, onRevoke }: { name: string; onRevoke: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const revoke = useMutation({ mutationFn: onRevoke, onSuccess: () => setOpen(false) });
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-label={`Revoke ${name}`}
        onClick={() => setOpen(true)}
      >
        Revoke
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke “{name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Apps that use this key stop working at once. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {revoke.error && (
            <p role="alert" className="text-sm text-destructive">
              {revoke.error.message}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={revoke.isPending}
              onClick={() => revoke.mutate()}
            >
              Revoke key
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
