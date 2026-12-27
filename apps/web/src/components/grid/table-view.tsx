'use client';

import { can, type TableWithViews, type ViewLayout } from '@gridbase/shared';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Menu, Redo2, Undo2 } from 'lucide-react';
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { QueryState } from '@/components/query-state';
import { Button } from '@/components/ui/button';
import { daysAround, firstDayOfWeek, today } from '@/lib/dates';
import { useSidebar } from '@/lib/use-sidebar';
import { CalendarView } from './calendar-view';
import { CsvMenu } from './csv-menu';
import { GridView, type Editing } from './grid-view';
import { KanbanView } from './kanban-view';
import type { OpenView } from './open-view';
import { recordsQuery, TableEditor } from './table-editor';
import { useFields } from './use-fields';
import { toDraft, toLayout, toQuery, useSettled } from './view';
import { ViewControls } from './view-controls';
import { useViews, ViewChanges, ViewIcon, ViewSidebar } from './views';

/** How long to wait for more typing before searching, in milliseconds. */
const TYPING_PAUSE = 250;

interface TableViewProps {
  table: TableWithViews;
  viewId: string | undefined;
  importNow: boolean;
}

/** The records of a table, as a grid or in the way that the open view shows them. */
export function TableView({ table, viewId, importNow }: TableViewProps) {
  const queryClient = useQueryClient();
  const saved = table.views.find(({ id }) => id === viewId);
  const [draft, setDraft] = useState(() => toDraft(saved));
  const [savedId, setSavedId] = useState(saved?.id);
  if (savedId !== saved?.id) {
    setSavedId(saved?.id);
    setDraft(toDraft(saved));
  }
  const layout = toLayout(draft, table.fields);
  const asked = toQuery(draft, table.fields);

  const [month, setMonth] = useState(() => today().slice(0, 7));
  const days = useMemo(() => daysAround(month, firstDayOfWeek()), [month]);
  const within = layout.dateBy && { fieldId: layout.dateBy, from: days[0], to: days.at(-1) };

  const [editing, setEditing] = useState<Editing>();
  const wanted = useSettled(JSON.stringify({ ...asked, within }), TYPING_PAUSE);
  const [shown, setShown] = useState(wanted);
  const query = useInfiniteQuery(recordsQuery(table.id, shown));
  // The records on screen stay, and can be edited, until the new ones are there.
  const next = useInfiniteQuery(recordsQuery(table.id, wanted));
  if (wanted !== shown && next.data && !editing) setShown(wanted);

  const [editor] = useState(() => new TableEditor(queryClient, table.id, shown));
  const status = useSyncExternalStore(editor.subscribe, editor.getState, editor.getState);
  useEffect(() => editor.startSwitch(), [editor, wanted]);
  useEffect(() => editor.show(shown), [editor, shown]);
  useEffect(() => {
    if (!status.saving) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status.saving]);

  const [notice, setNotice] = useState<string>();
  const [openedId, setOpenedId] = useState<string>();
  const searchRef = useRef<HTMLInputElement>(null);
  const fieldActions = useFields(table, editor, setNotice);
  const views = useViews({ table, active: saved, draft, onReset: setDraft });
  const sidebar = useSidebar();
  const pages = query.data?.pages;
  const records = useMemo(() => pages?.flatMap((page) => page.records) ?? [], [pages]);

  const view: OpenView = {
    table,
    records,
    total: pages?.[0]?.total ?? records.length,
    query,
    shown,
    switching: wanted === shown ? undefined : next,
    draft,
    setDraft,
    layout,
    setLayout: (change: ViewLayout) => setDraft({ ...draft, layout: { ...layout, ...change } }),
    editor,
    status,
    notice,
    setNotice,
    fieldActions,
    can: {
      edit: can(table.role, 'edit'),
      build: can(table.role, 'build'),
      comment: can(table.role, 'comment'),
    },
    openedId,
    setOpenedId,
    searchRef,
  };

  function runHistory(direction: 'undo' | 'redo') {
    setNotice(undefined);
    void editor[direction]();
  }
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || (key !== 'z' && key !== 'y')) return;
    // Fields and dialogs have a history of their own.
    if ((event.target as Element).closest('input, textarea, select, [role=dialog]')) return;
    if (!view.can.edit) return;
    event.preventDefault();
    runHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo');
  });
  // A grid always has the focus in a field, and does this itself.
  const isGrid = layout.type === undefined;
  useEffect(() => {
    if (isGrid) return;
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [isGrid]);

  return (
    <QueryState query={query}>
      {() => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b px-2 py-1.5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Show or hide the views"
              onClick={sidebar.toggle}
            >
              <Menu />
            </Button>
            <span className="mr-1 flex min-w-0 items-center gap-2 px-1 text-sm font-medium">
              <ViewIcon type={layout.type} />
              <span className="max-w-48 truncate">{saved?.name ?? 'All records'}</span>
            </span>
            {view.can.edit && (
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Undo"
                  title="Undo (Ctrl+Z)"
                  disabled={!status.canUndo}
                  onClick={() => runHistory('undo')}
                >
                  <Undo2 />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Redo"
                  title="Redo (Ctrl+Shift+Z)"
                  disabled={!status.canRedo}
                  onClick={() => runHistory('redo')}
                >
                  <Redo2 />
                </Button>
              </>
            )}
            <ViewChanges views={views} />
            <div className="flex flex-wrap items-center gap-1 lg:ml-auto">
              <ViewControls
                tableId={table.id}
                fields={table.fields}
                draft={draft}
                onChange={setDraft}
                searchRef={searchRef}
              />
              <CsvMenu
                table={table}
                can={view.can}
                view={asked}
                editor={editor}
                reloadTable={fieldActions.reload}
                onNotice={setNotice}
                importNow={importNow}
              />
            </div>
          </div>
          <div className="relative flex min-h-0 flex-1">
            <div {...sidebar.props}>
              <ViewSidebar views={views} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              {layout.type === 'kanban' ? (
                <KanbanView view={view} />
              ) : layout.type === 'calendar' ? (
                <CalendarView view={view} month={month} days={days} onMonth={setMonth} />
              ) : (
                <GridView
                  view={view}
                  editing={editing}
                  setEditing={setEditing}
                  runHistory={runHistory}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </QueryState>
  );
}
