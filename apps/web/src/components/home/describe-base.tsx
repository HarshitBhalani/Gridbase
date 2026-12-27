import {
  MAX_PROMPT_LENGTH,
  NAME_MAX_LENGTH,
  type PlannedField,
  type TablePlan,
} from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import type { FormEvent } from 'react';
import { FieldIcon } from '@/components/grid/field-icon';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useCancel } from '@/lib/ai';
import { api } from '@/lib/api';

interface DescribeBaseProps {
  workspaceId: string;
  creating: boolean;
  onCreate: (base: { name: string; tables: TablePlan[] }) => void;
}

const valueOf = (event: FormEvent<HTMLFormElement>, name: string) =>
  String(new FormData(event.currentTarget).get(name));

/** On small screens, the tables would come up out of sight. */
const show = (plan: HTMLElement | null) => {
  plan?.scrollIntoView({ block: 'nearest' });
};

/** AI turns a description into tables, which can be looked at before they are created. */
export function DescribeBase({ workspaceId, creating, onCreate }: DescribeBaseProps) {
  const { newSignal } = useCancel();
  const plan = useMutation({
    mutationFn: (description: string) => api.planBase(workspaceId, description, newSignal()),
  });
  return (
    <>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          plan.mutate(valueOf(event, 'description'));
        }}
      >
        <Label htmlFor="base-description">What do you want to keep track of?</Label>
        <Textarea
          id="base-description"
          name="description"
          required
          maxLength={MAX_PROMPT_LENGTH}
          placeholder="The clients of my studio, their projects, and what they still have to pay"
          className="min-h-16"
        />
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant={plan.data ? 'outline' : 'default'}
            disabled={plan.isPending || creating}
          >
            {plan.isPending ? 'Making tables…' : plan.data ? 'Make other tables' : 'Make tables'}
          </Button>
          <p role="status" className="text-muted-foreground">
            {plan.isPending && 'This can take a minute.'}
          </p>
        </div>
        {plan.error && (
          <p role="alert" className="text-destructive">
            {plan.error.message}
          </p>
        )}
      </form>
      {plan.data && (
        <form
          ref={show}
          className="flex min-w-0 scroll-my-4 flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            onCreate({ name: valueOf(event, 'name'), tables: plan.data.tables });
          }}
        >
          <ul aria-label="Tables to create" className="flex flex-col gap-2">
            {plan.data.tables.map((table, index) => (
              <Preview key={index} table={table} />
            ))}
          </ul>
          <div className="flex flex-col gap-2">
            <Label htmlFor="base-name">Name</Label>
            <Input
              id="base-name"
              name="name"
              required
              maxLength={NAME_MAX_LENGTH}
              autoComplete="off"
              defaultValue={plan.data.name}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={creating}>
              {creating ? 'Creating…' : 'Create base'}
            </Button>
          </DialogFooter>
        </form>
      )}
    </>
  );
}

const NAME: PlannedField = { name: 'Name', type: 'TEXT' };

function Preview({ table: { name, fields, rows } }: { table: TablePlan }) {
  return (
    <li className="rounded-lg border p-3">
      <p className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-medium">{name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {rows.length} sample {rows.length === 1 ? 'record' : 'records'}
        </span>
      </p>
      <ul aria-label={`Fields of ${name}`} className="mt-2 flex flex-wrap gap-1.5">
        {[NAME, ...fields].map((field) => (
          <li
            key={field.name}
            title={field.linksTo ? `Linked to ${field.linksTo}` : field.choices?.join(', ')}
            className="flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
          >
            <FieldIcon field={field} />
            <span className="truncate">{field.name}</span>
            {field.linksTo && (
              <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
                <ArrowRight aria-label="linked to" className="size-3 shrink-0" />
                <span className="truncate">{field.linksTo}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}
