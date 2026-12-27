import { MAX_PROMPT_LENGTH, type Field, type FieldType, type RecordQuery } from '@gridbase/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { WithAi } from '@/components/ai/with-ai';
import { QueryState } from '@/components/query-state';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { useCancel } from '@/lib/ai';
import { api } from '@/lib/api';
import { FieldChecks } from './field-checks';
import { fillField, type FillProgress } from './fill';
import type { OpenView } from './open-view';

const LIMITS = [10, 100, 500];

const examples: Partial<Record<FieldType, string>> = {
  TEXT: 'One sentence that sums up the notes',
  NUMBER: 'How many people the company has',
  DATE: 'The day by which they want an answer',
  CHECKBOX: 'Ticked, if the message is a complaint',
  SELECT: 'How urgent the message sounds',
  DATETIME: 'When the meeting starts',
  MULTISELECT: 'All topics that the message is about',
};

interface FillDialogProps {
  view: OpenView;
  field: Field;
  onClose: () => void;
}

/** Lets AI fill in a field of the records on screen. */
export function FillDialog({ view, field, onClose }: FillDialogProps) {
  const { baseId } = view.table;
  const base = useQuery({ queryKey: ['base', baseId], queryFn: () => api.getBase(baseId) });
  const { cancel, newSignal } = useCancel();
  const [isRunning, setIsRunning] = useState(false);
  return (
    <Dialog
      open
      // It is too easy to click next to the dialog while waiting.
      disablePointerDismissal={isRunning}
      onOpenChange={(open) => {
        if (open) return;
        if (isRunning) cancel();
        else onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="pr-8 leading-snug">Fill in “{field.name}” with AI</DialogTitle>
        </DialogHeader>
        <QueryState query={base}>
          {({ workspaceId }) => (
            <WithAi workspaceId={workspaceId}>
              <FillForm
                view={view}
                field={field}
                newSignal={newSignal}
                onRunning={setIsRunning}
                onStop={cancel}
              />
            </WithAi>
          )}
        </QueryState>
      </DialogContent>
    </Dialog>
  );
}

interface FillFormProps extends Omit<FillDialogProps, 'onClose'> {
  newSignal: () => AbortSignal;
  onRunning: (isRunning: boolean) => void;
  onStop: () => void;
}

function FillForm({ view, field, newSignal, onRunning, onStop }: FillFormProps) {
  const id = useId();
  const { table, editor, layout, shown } = view;
  const { name, type } = field;
  const [progress, setProgress] = useState<FillProgress>();
  // Hidden fields may be hidden for a reason, and of files only the names can be read.
  const [readFieldIds, setReadFieldIds] = useState(() =>
    table.fields
      .filter((other) => other.id !== field.id && other.type !== 'FILES')
      .flatMap((other) => (layout.hidden?.includes(other.id) ? [] : [other.id])),
  );

  /** Resolves with whether it was stopped. */
  const run = useMutation({
    mutationFn: async (form: FormData) => {
      const signal = newSignal();
      setProgress(undefined);
      onRunning(true);
      try {
        await fillField({
          tableId: table.id,
          field,
          editor,
          query: JSON.parse(shown) as RecordQuery,
          instruction: String(form.get('instruction')),
          limit: Number(form.get('limit')),
          onlyEmpty: form.has('onlyEmpty'),
          readFieldIds,
          signal,
          onProgress: setProgress,
        });
        return false;
      } catch (error) {
        if (signal.aborted) return true;
        throw error;
      } finally {
        onRunning(false);
      }
    },
  });
  const isRunning = run.isPending;

  return (
    <form
      className="flex min-w-0 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        run.mutate(new FormData(event.currentTarget));
      }}
    >
      <fieldset disabled={isRunning} className="contents">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-instruction`}>What belongs in “{name}”?</Label>
          <Textarea
            id={`${id}-instruction`}
            name="instruction"
            required
            autoFocus
            maxLength={MAX_PROMPT_LENGTH}
            placeholder={examples[type]}
            className="min-h-16"
          />
        </div>
        <FieldChecks
          legend="Claude reads these fields of each record. They are sent to Anthropic."
          fields={table.fields}
          value={readFieldIds}
          onChange={setReadFieldIds}
        />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <NativeSelect name="limit" aria-label="How many records" className="w-auto">
            {LIMITS.map((limit) => (
              <option key={limit} value={limit}>
                Up to {limit} records
              </option>
            ))}
          </NativeSelect>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              name="onlyEmpty"
              defaultChecked
              className="size-4 accent-blue-600"
            />
            {type === 'CHECKBOX' ? 'Only where it is not ticked' : 'Only empty cells'}
          </label>
        </div>
      </fieldset>

      <div role="status" className="flex flex-col gap-2 empty:hidden">
        {isRunning && (
          <div className="h-1.5 overflow-hidden rounded-full bg-border motion-safe:animate-pulse">
            <div
              className="h-full rounded-full bg-blue-500 transition-[width] duration-500"
              style={{ width: progress ? `${(100 * progress.done) / progress.total}%` : 0 }}
            />
          </div>
        )}
        {isRunning && !progress && 'Looking for records…'}
        {isRunning && progress && `${progress.done} of ${progress.total} records`}
        {!isRunning && progress && summary(progress, run.data)}
      </div>
      {run.error && (
        <p role="alert" className="text-destructive">
          {run.error.message}
        </p>
      )}

      <DialogFooter>
        {isRunning && (
          <Button type="button" variant="outline" onClick={onStop}>
            Stop
          </Button>
        )}
        <Button type="submit" disabled={isRunning}>
          {isRunning ? 'Filling in…' : 'Fill in'}
        </Button>
      </DialogFooter>
    </form>
  );
}

function summary({ total, done, filled }: FillProgress, stopped = false) {
  if (total === 0) return 'There is no such cell in this view.';
  if (done === 0) return stopped ? 'Stopped before anything was filled in.' : '';
  const others = filled < done ? ' The others do not say enough.' : '';
  return `${stopped ? 'Stopped. ' : ''}Filled in ${filled} of ${done} records.${others}`;
}
