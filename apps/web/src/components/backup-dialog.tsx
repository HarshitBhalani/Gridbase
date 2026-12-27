import type { BaseSummary } from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { downloadBackup } from '@/lib/backup';

interface BackupDialogProps {
  base: BaseSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Closing it stops the backup. */
export function BackupDialog({ base, open, onOpenChange }: BackupDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Download a backup</DialogTitle>
          <DialogDescription>
            One file with the tables, records, views, forms, interfaces and automations of this
            base. The contents of files, comments, history, members and API keys are not part of it.
          </DialogDescription>
        </DialogHeader>
        <p>To use it, choose “Backup file” when you create a new base.</p>
        <Download base={base} />
      </DialogContent>
    </Dialog>
  );
}

function Download({ base }: { base: BaseSummary }) {
  const [progress, setProgress] = useState('');
  const running = useRef<AbortController>(undefined);
  useEffect(() => () => running.current?.abort(), []);
  const download = useMutation({
    mutationFn: () => {
      running.current = new AbortController();
      return downloadBackup(base, running.current.signal, setProgress);
    },
  });
  const { data, error, isPending } = download;
  return (
    <>
      <p role="status" className="break-words text-muted-foreground empty:hidden">
        {isPending && progress}
        {data &&
          `Saved ${data.count.toLocaleString()} ${data.count === 1 ? 'record' : 'records'} as ${data.file}.`}
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          No file was saved. {error.message}
        </p>
      )}
      <DialogFooter>
        <Button disabled={isPending} onClick={() => download.mutate()}>
          {isPending ? 'Downloading…' : data ? 'Download again' : 'Download'}
        </Button>
      </DialogFooter>
    </>
  );
}
