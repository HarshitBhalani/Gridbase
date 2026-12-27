import { NAME_MAX_LENGTH } from '@gridbase/shared';
import { MAX_BACKUP_MB, readBackup, type Backup } from '@gridbase/shared/backup';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { firstWorkspace } from '@/lib/bases';
import { recordCount, restoreBackup } from '@/lib/restore-backup';

interface FromBackupProps {
  workspaceId: string | undefined;
  workspaceSelect: ReactNode;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  /** When a base was created, or was tried and is gone again. */
  onChanged: () => void;
  onOpen: (path: string) => void;
}

/** Reads a backup, and makes a new base of it once that is confirmed. */
export function FromBackup({
  workspaceId,
  workspaceSelect,
  busy,
  onBusy,
  onChanged,
  onOpen,
}: FromBackupProps) {
  const [progress, setProgress] = useState('');
  const read = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > MAX_BACKUP_MB * 1024 * 1024) {
        throw new Error(`Choose a file of up to ${MAX_BACKUP_MB} MB.`);
      }
      return readBackup(await file.text());
    },
  });
  const restore = useMutation({
    mutationFn: async ({ name, backup }: { name: string; backup: Backup }) => {
      const id = workspaceId ?? (await firstWorkspace()).id;
      return restoreBackup(id, name, backup, setProgress);
    },
    onMutate: () => onBusy(true),
    onSuccess: ({ baseId, leftOut }) => {
      if (leftOut.length === 0) onOpen(`/app/bases/${baseId}`);
    },
    onSettled: () => {
      onBusy(false);
      onChanged();
    },
  });

  useEffect(() => {
    if (!busy) return;
    // An unfinished base would stay behind.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  const backup = read.data;
  const error = read.error ?? restore.error;
  const done = restore.data;
  if (done && done.leftOut.length > 0) {
    return (
      <div className="flex min-w-0 flex-col gap-3">
        <p role="status">The new base is ready, but this could not be taken over:</p>
        <ul
          aria-label="Left out"
          className="max-h-60 list-disc overflow-y-auto rounded-lg border py-2 pr-3 pl-7 text-sm break-words"
        >
          {done.leftOut.map((text, index) => (
            <li key={index}>{text}</li>
          ))}
        </ul>
        <DialogFooter>
          <Button onClick={() => onOpen(`/app/bases/${done.baseId}`)}>Open base</Button>
        </DialogFooter>
      </div>
    );
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name'));
    if (backup) restore.mutate({ name, backup });
  }

  return (
    <form onSubmit={onSubmit} className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="backup-file">Backup file</Label>
        <Input
          id="backup-file"
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            restore.reset();
            read.reset();
            if (file) read.mutate(file);
          }}
        />
        <p role="status" className="text-sm text-muted-foreground">
          {read.isPending
            ? 'Reading the file…'
            : backup
              ? `${backup.tables.length} ${backup.tables.length === 1 ? 'table' : 'tables'} with ${recordCount(backup.tables)}, saved on ${new Date(backup.createdAt).toLocaleDateString()}.`
              : 'It ends with .gridbase.json. You get it from the menu of a base.'}
        </p>
      </div>
      {backup && (
        <>
          <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 only:col-span-full">
              <Label htmlFor="base-name">Name</Label>
              <Input
                key={backup.createdAt + backup.name}
                id="base-name"
                name="name"
                required
                pattern=".*\S.*"
                title="Enter a name"
                maxLength={NAME_MAX_LENGTH}
                autoComplete="off"
                defaultValue={backup.name}
              />
            </div>
            {workspaceSelect}
          </fieldset>
          <p className="text-sm text-muted-foreground">
            Forms are closed and automations are off until you turn them on. Automatic numbers and
            dates start again, and linked records can be in another order.
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm break-words text-destructive">
          {error.message}
        </p>
      )}
      {busy && (
        <p role="status" className="text-sm">
          {progress || 'Creating the base…'}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={!backup || busy}>
          {busy ? 'Creating…' : 'Create base'}
        </Button>
      </DialogFooter>
    </form>
  );
}
