'use client';

import { NAME_MAX_LENGTH } from '@gridbase/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheet, Table2, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { createContext, use, useState, type FormEvent, type ReactNode } from 'react';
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
import { useWorkspaces } from '@/lib/bases';
import { BLANK, createFrom, TEMPLATES } from './templates';

/** "blank", "csv" or the name of a template. */
type Start = string;
interface Options {
  start?: Start;
  workspaceId?: string;
}

const NewBaseContext = createContext<(options?: Options) => void>(() => {});

/** Opens the dialog for a new base, from anywhere in the app. */
export const useNewBase = () => use(NewBaseContext);

export function NewBaseProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<Options>({});
  const [open, setOpen] = useState(false);
  return (
    <NewBaseContext
      value={(next = {}) => {
        setOptions(next);
        setOpen(true);
      }}
    >
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>New base</DialogTitle>
          </DialogHeader>
          <NewBaseForm {...options} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </NewBaseContext>
  );
}

const STARTS: { start: Start; name: string; text: string; icon: LucideIcon }[] = [
  { start: 'blank', name: 'Blank', text: 'An empty table', icon: Table2 },
  { start: 'csv', name: 'CSV file', text: 'Import your data', icon: FileSpreadsheet },
  ...TEMPLATES.map(({ name, text, icon }) => ({ start: name, name, text, icon })),
];

function NewBaseForm({
  start: first = 'blank',
  workspaceId,
  onDone,
}: Options & { onDone: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: workspaces = [] } = useWorkspaces();
  const [start, setStart] = useState(first);
  const [typed, setTyped] = useState<string>();
  const [chosen, setChosen] = useState(workspaceId);
  const template = TEMPLATES.find(({ name }) => name === start);
  const name = typed ?? template?.name ?? 'Untitled base';

  const create = useMutation({
    mutationFn: async () => {
      const workspace =
        workspaces.find(({ id }) => id === chosen) ??
        workspaces[0] ??
        (await api.createWorkspace('My workspace'));
      const base = await api.createBase(workspace.id, name);
      if (start === 'csv') {
        const table = await api.createTable(base.id, 'Table 1');
        return `/app/tables/${table.id}?import=1`;
      }
      return `/app/tables/${await createFrom(base.id, template?.table() ?? BLANK)}`;
    },
    onSuccess: (path) => {
      router.push(path);
      onDone();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      void queryClient.invalidateQueries({ queryKey: ['bases'] });
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="flex min-w-0 flex-col gap-5">
      <fieldset className="min-w-0">
        <legend className="mb-2 text-sm font-medium">Start with</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {STARTS.map(({ start: value, name: title, text, icon: Icon }) => (
            <label
              key={value}
              className="flex cursor-pointer flex-col gap-0.5 rounded-lg border p-3 has-checked:border-blue-600 has-checked:bg-blue-500/10 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
            >
              <input
                type="radio"
                name="start"
                className="sr-only"
                value={value}
                checked={value === start}
                onChange={() => setStart(value)}
              />
              <span className="flex items-center gap-2 text-sm font-medium">
                <Icon className="size-4 shrink-0" />
                {title}
              </span>
              <span className="text-xs text-muted-foreground">{text}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2 only:col-span-full">
          <Label htmlFor="base-name">Name</Label>
          <Input
            id="base-name"
            required
            maxLength={NAME_MAX_LENGTH}
            autoComplete="off"
            value={name}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        {workspaces.length > 1 && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="base-workspace">Workspace</Label>
            <NativeSelect
              id="base-workspace"
              value={chosen ?? workspaces[0]!.id}
              onChange={(event) => setChosen(event.target.value)}
            >
              {workspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>
      {create.error && (
        <p role="alert" className="text-sm text-destructive">
          {create.error.message}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Creating…' : 'Create base'}
        </Button>
      </DialogFooter>
    </form>
  );
}
