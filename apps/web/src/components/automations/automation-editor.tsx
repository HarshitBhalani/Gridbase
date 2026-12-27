'use client';

import type { AutomationDetail, TableSummary, UpdateAutomationInput } from '@gridbase/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Menu } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ItemMenu } from '@/components/item-menu';
import { QueryState } from '@/components/query-state';
import { SideList } from '@/components/side-list';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { tableQuery } from '@/lib/tables';
import { useSidebar } from '@/lib/use-sidebar';
import { AutomationForm } from './automation-form';
import { automationPath, NewAutomationDialog } from './new-automation-dialog';
import { Runs } from './runs';

interface AutomationEditorProps {
  baseId: string;
  tables: TableSummary[];
  automations: AutomationDetail[];
  automation: AutomationDetail;
  /** Whether the role of the person allows more than looking at it. */
  canChange: boolean;
}

export function AutomationEditor(props: AutomationEditorProps) {
  const { baseId, tables, automations, automation, canChange } = props;
  const router = useRouter();
  const queryClient = useQueryClient();
  const table = useQuery(tableQuery(automation.tableId));
  const [creating, setCreating] = useState(false);
  const sidebar = useSidebar();

  const setAll = (change: (all: AutomationDetail[]) => AutomationDetail[]) =>
    queryClient.setQueryData<AutomationDetail[]>(
      ['automations', baseId],
      (data) => data && change(data),
    );
  async function update(changes: UpdateAutomationInput) {
    const saved = await api.updateAutomation(automation.id, changes);
    setAll((all) => all.map((other) => (other.id === saved.id ? saved : other)));
  }
  async function remove() {
    await api.remove('automations', automation.id);
    // The page of all automations goes on to the first one, so this one must be gone before.
    setAll((all) => all.filter(({ id }) => id !== automation.id));
    router.replace(`/app/bases/${baseId}/automations`);
    void queryClient.invalidateQueries({ queryKey: ['automations', baseId] });
  }

  return (
    <div className="relative flex min-h-0 flex-1">
      <SideList
        sidebar={sidebar}
        label="Automations"
        items={automations.map(({ id, name, enabled }) => ({
          id,
          name,
          href: automationPath(baseId, id),
          note: enabled ? undefined : 'Off',
        }))}
        currentId={automation.id}
        createLabel="Create an automation"
        onCreate={canChange ? () => setCreating(true) : undefined}
      />
      <div className="min-w-0 flex-1 overflow-y-auto bg-muted/60 p-3 sm:p-8">
        <div className="mx-auto flex max-w-2xl flex-col gap-6">
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon-sm"
              className="md:hidden"
              aria-label="Show or hide the automations"
              onClick={sidebar.toggle}
            >
              <Menu />
            </Button>
            <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">
              {automation.name}
            </h1>
            <ItemMenu
              chevron
              kind="automation"
              name={automation.name}
              canChange={canChange}
              deleteWarning="It stops at once. The records stay."
              onRename={(name) => update({ name })}
              onDelete={remove}
            />
          </div>
          {!canChange && (
            <p className="text-muted-foreground">
              Only owners and creators can change automations.
            </p>
          )}
          <QueryState query={table}>
            {(detail) => (
              <fieldset disabled={!canChange} className="min-w-0">
                <AutomationForm
                  automation={automation}
                  table={detail}
                  canChange={canChange}
                  onUpdate={update}
                />
              </fieldset>
            )}
          </QueryState>
          <Runs automationId={automation.id} canRepeat={canChange} />
        </div>
      </div>
      <NewAutomationDialog
        open={creating}
        onOpenChange={setCreating}
        baseId={baseId}
        tables={tables}
      />
    </div>
  );
}
