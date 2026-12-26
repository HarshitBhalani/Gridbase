'use client';

import {
  FIELD_TYPES,
  MAX_CHOICES,
  NAME_MAX_LENGTH,
  type Field,
  type FieldType,
} from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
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
import { NativeSelect } from '@/components/ui/native-select';
import { useSettings } from '@/lib/settings';

export const typeLabels: Record<FieldType, string> = {
  TEXT: 'Text',
  NUMBER: 'Number',
  DATE: 'Date',
  CHECKBOX: 'Checkbox',
  SELECT: 'Select',
  FILES: 'Files',
};

export interface FieldFormValue {
  name: string;
  type: FieldType;
  choices: { id?: string; name: string }[];
}

interface FieldDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The field to edit. Leave out to create one. */
  field?: Field;
  onSubmit: (value: FieldFormValue) => Promise<unknown>;
}

export function FieldDialog({ open, onOpenChange, field, onSubmit }: FieldDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{field ? 'Edit field' : 'New field'}</DialogTitle>
        </DialogHeader>
        <FieldForm field={field} onSubmit={onSubmit} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

type ChoiceRow = { key: string | number; id?: string; name: string };

function FieldForm({
  field,
  onSubmit,
  onDone,
}: Pick<FieldDialogProps, 'field' | 'onSubmit'> & { onDone: () => void }) {
  const id = useId();
  const hasStorage = Boolean(useSettings()?.maxFileBytes);
  const [type, setType] = useState<FieldType>(field?.type ?? 'TEXT');
  const [choices, setChoices] = useState<ChoiceRow[]>(
    () => field?.choices.map((choice) => ({ ...choice, key: choice.id })) ?? [],
  );
  const added = useRef(0);
  const save = useMutation({ mutationFn: onSubmit, onSuccess: onDone });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate({
      name: String(new FormData(event.currentTarget).get('name')),
      type,
      choices: type === 'SELECT' ? choices.map(({ id, name }) => ({ id, name })) : [],
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-name`}>Name</Label>
        <Input
          id={`${id}-name`}
          name="name"
          defaultValue={field?.name}
          autoFocus
          required
          pattern=".*\S.*"
          title="Enter a name"
          maxLength={NAME_MAX_LENGTH}
          autoComplete="off"
        />
      </div>
      {!field && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-type`}>Type</Label>
          <NativeSelect
            id={`${id}-type`}
            value={type}
            onChange={(event) => setType(event.target.value as FieldType)}
          >
            {FIELD_TYPES.filter((value) => value !== 'FILES' || hasStorage).map((value) => (
              <option key={value} value={value}>
                {typeLabels[value]}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {type === 'SELECT' && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Choices</legend>
          <div className="flex max-h-60 flex-col gap-2 overflow-y-auto p-0.5">
            {choices.map((choice, index) => (
              <div key={choice.key} className="flex gap-1">
                <Input
                  aria-label={`Choice ${index + 1}`}
                  value={choice.name}
                  required
                  maxLength={NAME_MAX_LENGTH}
                  autoFocus={!choice.id}
                  onChange={(event) =>
                    setChoices(
                      choices.map((other) =>
                        other === choice ? { ...choice, name: event.target.value } : other,
                      ),
                    )
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove choice ${index + 1}`}
                  onClick={() => setChoices(choices.filter((other) => other !== choice))}
                >
                  <X />
                </Button>
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            disabled={choices.length >= MAX_CHOICES}
            onClick={() => setChoices([...choices, { key: added.current++, name: '' }])}
          >
            <Plus />
            Add choice
          </Button>
          {field && (
            <p className="text-sm text-muted-foreground">
              Removing a choice also clears it from every record that uses it.
            </p>
          )}
        </fieldset>
      )}
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          {save.error.message}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={save.isPending}>
          {field ? 'Save field' : 'Create field'}
        </Button>
      </DialogFooter>
    </form>
  );
}
