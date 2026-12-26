import { NAME_MAX_LENGTH, type TableSummary } from '@gridbase/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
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
import { api } from '@/lib/api';

export const formPath = (baseId: string, formId: string) => `/app/bases/${baseId}/forms/${formId}`;

interface NewFormProps {
  baseId: string;
  /** At least one. */
  tables: TableSummary[];
}

interface NewFormDialogProps extends NewFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function NewFormDialog({ open, onOpenChange, ...props }: NewFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New form</DialogTitle>
        </DialogHeader>
        <NewForm {...props} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function NewForm({ baseId, tables, onDone }: NewFormProps & { onDone: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tableId, setTableId] = useState(tables[0]!.id);
  const [typed, setTyped] = useState<string>();
  const name = typed ?? tables.find(({ id }) => id === tableId)?.name ?? '';
  const create = useMutation({
    mutationFn: () => api.createForm({ name, tableId }),
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: ['forms', baseId] });
      router.push(formPath(baseId, id));
      onDone();
    },
  });
  return (
    <form
      className="flex min-w-0 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate();
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="form-table">Answers go to the table</Label>
        <NativeSelect
          id="form-table"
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
        <Label htmlFor="form-name">Form name</Label>
        <Input
          id="form-name"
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
          {create.isPending ? 'Creating…' : 'Create form'}
        </Button>
      </DialogFooter>
    </form>
  );
}
