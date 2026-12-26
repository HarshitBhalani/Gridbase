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
import { tableQuery } from './element-settings';
import { newPage, PAGE_STARTS, type PageStart } from './elements';

export const editorPath = (baseId: string, pageId: string) =>
  `/app/bases/${baseId}/interfaces/${pageId}`;

interface NewPageDialogProps extends NewPageProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Asks for a page, and for a new interface around it unless there is one already. */
export function NewPageDialog({ open, onOpenChange, ...props }: NewPageDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{props.interfaceId ? 'New page' : 'New interface'}</DialogTitle>
        </DialogHeader>
        <NewPageForm {...props} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

interface NewPageProps {
  baseId: string;
  tables: TableSummary[];
  /** Where the page goes. Undefined for a new interface. */
  interfaceId: string | undefined;
}

const about: Record<PageStart, string> = {
  dashboard: 'Numbers, charts and records',
  list: 'All records of a table',
  blank: 'Add everything yourself',
};

function NewPageForm({
  baseId,
  tables,
  interfaceId,
  onDone,
}: NewPageProps & { onDone: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [start, setStart] = useState<PageStart>(tables.length > 0 ? 'dashboard' : 'blank');
  const [tableId, setTableId] = useState(tables[0]?.id);
  const [typed, setTyped] = useState<string>();
  const [interfaceName, setInterfaceName] = useState('My interface');
  const tableName = tables.find(({ id }) => id === tableId)?.name;
  const suggested = { dashboard: 'Overview', list: tableName ?? 'List', blank: 'New page' }[start];
  const name = typed ?? suggested;

  const create = useMutation({
    mutationFn: async () => {
      const table = tableId ? await queryClient.fetchQuery(tableQuery(tableId)) : undefined;
      const content = newPage(start, table);
      if (interfaceId) return (await api.createPage(interfaceId, { name, content })).id;
      const { pages } = await api.createInterface(baseId, interfaceName);
      const { id } = pages[0]!;
      await api.updatePage(id, { name, draft: content });
      return id;
    },
    onSuccess: async (id) => {
      await queryClient.invalidateQueries({ queryKey: ['interfaces', baseId] });
      router.push(editorPath(baseId, id));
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
      {!interfaceId && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="interface-name">Interface name</Label>
          <Input
            id="interface-name"
            required
            maxLength={NAME_MAX_LENGTH}
            autoComplete="off"
            value={interfaceName}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setInterfaceName(event.target.value)}
          />
        </div>
      )}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">
          {interfaceId ? 'Start with' : 'First page'}
        </legend>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(PAGE_STARTS) as PageStart[]).map((value) => (
            <label
              key={value}
              className="flex cursor-pointer flex-col gap-0.5 rounded-lg border p-3 has-checked:border-blue-600 has-checked:bg-blue-500/10 has-disabled:cursor-default has-disabled:opacity-50 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
            >
              <input
                type="radio"
                name="start"
                className="sr-only"
                disabled={value !== 'blank' && tables.length === 0}
                checked={value === start}
                onChange={() => setStart(value)}
              />
              <span className="font-medium">{PAGE_STARTS[value]}</span>
              <span className="text-xs text-muted-foreground">{about[value]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {start !== 'blank' && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="page-table">Table</Label>
          <NativeSelect
            id="page-table"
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
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor="page-name">Page name</Label>
        <Input
          id="page-name"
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
          {create.isPending ? 'Creating…' : interfaceId ? 'Create page' : 'Create interface'}
        </Button>
      </DialogFooter>
    </form>
  );
}
