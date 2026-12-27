import { NAME_MAX_LENGTH, type TableSummary } from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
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

interface NewInTableProps {
  /** What is made, such as "form". */
  kind: string;
  /** Says what the table is for. */
  tableLabel: string;
  /** At least one. */
  tables: TableSummary[];
  onCreate: (input: { name: string; tableId: string }) => Promise<unknown>;
}

interface NewInTableDialogProps extends NewInTableProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Asks for the table and the name of something that belongs to a table. */
export function NewInTableDialog({ open, onOpenChange, ...props }: NewInTableDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New {props.kind}</DialogTitle>
        </DialogHeader>
        <NewInTable {...props} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function NewInTable(props: NewInTableProps & { onDone: () => void }) {
  const { kind, tableLabel, tables, onCreate, onDone } = props;
  const id = useId();
  const [tableId, setTableId] = useState(tables[0]!.id);
  const [typed, setTyped] = useState<string>();
  const name = typed ?? tables.find((table) => table.id === tableId)?.name ?? '';
  const create = useMutation({ mutationFn: onCreate, onSuccess: onDone });
  return (
    <form
      className="flex min-w-0 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate({ name, tableId });
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-table`}>{tableLabel}</Label>
        <NativeSelect
          id={`${id}-table`}
          value={tableId}
          onChange={(event) => setTableId(event.target.value)}
        >
          {tables.map((table) => (
            <option key={table.id} value={table.id}>
              {table.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-name`}>Name of the {kind}</Label>
        <Input
          id={`${id}-name`}
          required
          maxLength={NAME_MAX_LENGTH}
          autoComplete="off"
          value={name}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setTyped(event.target.value)}
        />
      </div>
      {create.error && (
        <p role="alert" className="text-sm text-destructive">
          {create.error.message}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Creating…' : `Create ${kind}`}
        </Button>
      </DialogFooter>
    </form>
  );
}
