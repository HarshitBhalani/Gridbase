'use client';

import { can, NAME_MAX_LENGTH, type TablePlan } from '@gridbase/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, FileSpreadsheet, Sparkles, Table2, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { createContext, use, useState, type FormEvent, type ReactNode } from 'react';
import { WithAi } from '@/components/ai/with-ai';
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
import { firstWorkspace, useWorkspaces } from '@/lib/bases';
import { DescribeBase } from './describe-base';
import { FromBackup } from './from-backup';
import { BLANK, createFrom, TEMPLATES } from './templates';

/** "blank", "csv", "backup", "ai" or the name of a template. */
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
  const [busy, setBusy] = useState(false);
  return (
    <NewBaseContext
      value={(next = {}) => {
        setOptions(next);
        setOpen(true);
      }}
    >
      {children}
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>New base</DialogTitle>
          </DialogHeader>
          <NewBase {...options} busy={busy} onBusy={setBusy} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </NewBaseContext>
  );
}

const STARTS: { start: Start; name: string; text: string; icon: LucideIcon }[] = [
  { start: 'blank', name: 'Blank', text: 'An empty table', icon: Table2 },
  { start: 'csv', name: 'CSV file', text: 'Import your data', icon: FileSpreadsheet },
  { start: 'backup', name: 'Backup file', text: 'Bring back a base', icon: ArchiveRestore },
  { start: 'ai', name: 'Describe it', text: 'AI makes the tables', icon: Sparkles },
  ...TEMPLATES.map(({ name, text, icon }) => ({ start: name, name, text, icon })),
];

interface NewBaseProps extends Options {
  /** While a base is being made that must not be left alone. */
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}

function NewBase({ start: first = 'blank', workspaceId, busy, onBusy, onDone }: NewBaseProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: all = [] } = useWorkspaces();
  const workspaces = all.filter(({ role }) => can(role, 'build'));
  const [start, setStart] = useState(first);
  const [typed, setTyped] = useState<string>();
  const [chosen, setChosen] = useState(workspaceId);
  const workspace = workspaces.find(({ id }) => id === chosen) ?? workspaces[0];
  const template = TEMPLATES.find(({ name }) => name === start);
  const name = typed ?? template?.name ?? 'Untitled base';

  function openPage(path: string) {
    router.push(path);
    onDone();
  }
  function reload() {
    void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
    void queryClient.invalidateQueries({ queryKey: ['bases'] });
  }

  const create = useMutation({
    /** Without tables, there is one for the CSV file. */
    mutationFn: async (input: { name: string; tables?: TablePlan[] }) => {
      const { id } = workspace ?? (await firstWorkspace());
      const base = await api.createBase(id, input.name);
      if (input.tables) return `/app/tables/${await createFrom(base.id, ...input.tables)}`;
      const table = await api.createTable(base.id, 'Table 1');
      return `/app/tables/${table.id}?import=1`;
    },
    onSuccess: openPage,
    onSettled: reload,
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create.mutate({ name, tables: start === 'csv' ? undefined : (template?.tables() ?? [BLANK]) });
  }

  const workspaceSelect = workspaces.length > 1 && (
    <div className="flex flex-col gap-2">
      <Label htmlFor="base-workspace">Workspace</Label>
      <NativeSelect
        id="base-workspace"
        value={workspace!.id}
        onChange={(event) => setChosen(event.target.value)}
      >
        {workspaces.map((other) => (
          <option key={other.id} value={other.id}>
            {other.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
  const problem = create.error && (
    <p role="alert" className="text-sm text-destructive">
      {create.error.message}
    </p>
  );

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <fieldset className="min-w-0" disabled={busy}>
        <legend className="mb-2 text-sm font-medium">Start with</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {STARTS.map(({ start: value, name: title, text, icon: Icon }) => (
            <label
              key={value}
              className="relative flex cursor-pointer flex-col gap-0.5 rounded-lg border p-3 has-checked:border-blue-600 has-checked:bg-blue-500/10 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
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
      {start === 'backup' && (
        <FromBackup
          workspaceId={workspace?.id}
          workspaceSelect={workspaceSelect}
          busy={busy}
          onBusy={onBusy}
          onChanged={reload}
          onOpen={openPage}
        />
      )}
      {start === 'ai' && (
        <>
          {workspaceSelect}
          <WithAi workspaceId={workspace?.id}>
            <DescribeBase
              workspaceId={workspace?.id ?? ''}
              creating={create.isPending}
              onCreate={create.mutate}
            />
          </WithAi>
          {problem}
        </>
      )}
      {start !== 'ai' && start !== 'backup' && (
        <form onSubmit={onSubmit} className="flex min-w-0 flex-col gap-5">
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
            {workspaceSelect}
          </div>
          {problem}
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create base'}
            </Button>
          </DialogFooter>
        </form>
      )}
    </div>
  );
}
