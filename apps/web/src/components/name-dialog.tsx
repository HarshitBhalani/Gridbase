'use client';

import { NAME_MAX_LENGTH } from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface NameDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  submitLabel: string;
  initialName?: string;
  onSubmit: (name: string) => Promise<unknown>;
}

/** Asks for a name, for creating or renaming. */
export function NameDialog({ open, onOpenChange, title, ...form }: NameDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <NameForm {...form} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function NameForm({
  submitLabel,
  initialName = '',
  onSubmit,
  onDone,
}: Pick<NameDialogProps, 'submitLabel' | 'initialName' | 'onSubmit'> & { onDone: () => void }) {
  const inputId = useId();
  const save = useMutation({ mutationFn: onSubmit, onSuccess: onDone });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(String(new FormData(event.currentTarget).get('name')));
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={inputId}>Name</Label>
        <Input
          id={inputId}
          name="name"
          defaultValue={initialName}
          autoFocus
          required
          pattern=".*\S.*"
          title="Enter a name"
          maxLength={NAME_MAX_LENGTH}
          autoComplete="off"
        />
      </div>
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          {save.error.message}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={save.isPending}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
