'use client';

import {
  MAX_ELEMENTS,
  type ElementType,
  type InterfaceSummary,
  type PageContent,
  type PageDetail,
  type PageElement,
  type TableSummary,
} from '@gridbase/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChartColumn,
  ExternalLink,
  GripVertical,
  Hash,
  List,
  Menu,
  MoreHorizontal,
  Plus,
  Redo2,
  Table2,
  Type,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, useSyncExternalStore, type DragEvent } from 'react';
import { ShareDialog } from '@/components/share-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { tableQuery } from '@/lib/tables';
import { useSidebar } from '@/lib/use-sidebar';
import { cn } from '@/lib/utils';
import type { OpenedRecord } from './element-card';
import { ElementSettings } from './element-settings';
import { elementNames, newElement, newElementId, newText, widthClasses } from './elements';
import { InterfaceFrame } from './interface-frame';
import { OpenRecord } from './interface-viewer';
import { LiveElement } from './live-element';
import { editorPath } from './new-page-dialog';
import { PageEditor } from './page-editor';
import { PagesSidebar } from './pages-sidebar';

const icons: Record<ElementType, LucideIcon> = {
  number: Hash,
  chart: ChartColumn,
  grid: Table2,
  list: List,
  text: Type,
};

interface InterfaceEditorProps {
  baseId: string;
  tables: TableSummary[];
  interfaces: InterfaceSummary[];
  /** The interface that `page` belongs to. */
  item: InterfaceSummary;
  page: PageDetail;
}

export function InterfaceEditor({ baseId, tables, interfaces, item, page }: InterfaceEditorProps) {
  const queryClient = useQueryClient();
  const [editor] = useState(
    () =>
      new PageEditor(page, (saved) => {
        queryClient.setQueryData(['page', saved.id], saved);
        void queryClient.invalidateQueries({ queryKey: ['view'] });
      }),
  );
  const state = useSyncExternalStore(editor.subscribe, editor.getState, editor.getState);
  const { elements } = state.content;
  const [selectedId, setSelectedId] = useState<string>();
  const [preview, setPreview] = useState(false);
  const [opened, setOpened] = useState<OpenedRecord>();
  const [adding, setAdding] = useState<string>();
  const sidebar = useSidebar();
  const index = preview ? -1 : elements.findIndex(({ id }) => id === selectedId);
  const selected = elements[index];

  useEffect(
    () => () => {
      const { content, page: saved, saving } = editor.getState();
      if (!saving) return;
      // Coming back must show the latest version, even while it is still being saved.
      const latest: PageDetail = { ...saved, draft: content, changed: true };
      queryClient.setQueryData(['page', saved.id], latest);
      void editor.flush();
    },
    [editor, queryClient],
  );
  useEffect(() => {
    if (!state.saving) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state.saving]);

  const change = (next: PageContent['elements'], group?: string) =>
    editor.change({ elements: next }, group);
  function move(from: number, to: number) {
    change(elements.toSpliced(from, 1).toSpliced(to, 0, elements[from]!));
  }
  function insert(at: number, element: PageElement) {
    // Not `elements`: a table may have been loaded in the meantime.
    change(editor.getState().content.elements.toSpliced(at, 0, element));
    setSelectedId(element.id);
  }

  async function add(type: ElementType) {
    setAdding(undefined);
    if (type === 'text') return insert(elements.length, newText());
    // Most pages are about one table.
    const last = elements.findLast((element) => 'tableId' in element);
    const known = tables.find(({ id }) => last && 'tableId' in last && id === last.tableId);
    const { id } = known ?? tables[0]!;
    try {
      insert(elements.length, newElement(type, await queryClient.fetchQuery(tableQuery(id))));
    } catch (error) {
      setAdding((error as Error).message);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Toolbar
        baseId={baseId}
        item={item}
        editor={editor}
        preview={preview}
        onPreview={setPreview}
        onSidebar={sidebar.toggle}
      />
      <div className="relative flex min-h-0 flex-1">
        <div {...sidebar.props}>
          <PagesSidebar baseId={baseId} tables={tables} interfaces={interfaces} pageId={page.id} />
        </div>
        <div className="min-w-0 flex-1 bg-muted/60 p-2 sm:p-3">
          <div className="h-full overflow-hidden rounded-xl border shadow-sm">
            <InterfaceFrame
              id={item.id}
              name={item.name}
              pages={item.pages}
              pageId={page.id}
              href={(id) => editorPath(baseId, id)}
            >
              <h1 className="mb-4 text-2xl font-semibold tracking-tight">
                {item.pages.find(({ id }) => id === page.id)?.name}
              </h1>
              <Elements
                baseId={baseId}
                elements={elements}
                preview={preview}
                selectedId={selected?.id}
                onSelect={setSelectedId}
                onMove={move}
                onRemove={(at) => change(elements.toSpliced(at, 1))}
                onOpen={setOpened}
              />
              {!preview && (
                <div className="mt-6 flex items-center gap-3">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<Button size="lg" disabled={elements.length >= MAX_ELEMENTS} />}
                    >
                      <Plus />
                      Add element
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="w-auto min-w-40">
                      {(Object.keys(icons) as ElementType[]).map((type) => {
                        const Icon = icons[type];
                        return (
                          <DropdownMenuItem
                            key={type}
                            disabled={type !== 'text' && tables.length === 0}
                            onClick={() => void add(type)}
                          >
                            <Icon />
                            {elementNames[type]}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  {adding && (
                    <p role="alert" className="text-sm text-destructive">
                      {adding}
                    </p>
                  )}
                </div>
              )}
            </InterfaceFrame>
          </div>
        </div>
        {!preview && (
          <aside
            aria-label="Settings"
            className={cn(
              'w-72 shrink-0 overflow-y-auto border-l bg-background',
              selected
                ? 'absolute inset-y-0 right-0 z-30 shadow-lg lg:static lg:shadow-none'
                : 'hidden lg:block',
            )}
          >
            {selected ? (
              <ElementSettings
                key={selected.id}
                element={selected}
                tables={tables}
                onChange={(element, group) => change(elements.with(index, element), group)}
                onMoveBack={index > 0 ? () => move(index, index - 1) : undefined}
                onMoveOn={index < elements.length - 1 ? () => move(index, index + 1) : undefined}
                onDuplicate={() => {
                  if (elements.length >= MAX_ELEMENTS) return;
                  insert(index + 1, { ...selected, id: newElementId() });
                }}
                onRemove={() => change(elements.toSpliced(index, 1))}
                onClose={() => setSelectedId(undefined)}
              />
            ) : (
              <p className="p-4 text-sm text-muted-foreground">
                Select an element on the page to change it.
              </p>
            )}
          </aside>
        )}
      </div>
      <OpenRecord opened={opened} onOpen={setOpened} />
    </div>
  );
}

interface ToolbarProps {
  baseId: string;
  item: InterfaceSummary;
  editor: PageEditor;
  preview: boolean;
  onPreview: (preview: boolean) => void;
  onSidebar: () => void;
}

function Toolbar({ baseId, item, editor, preview, onPreview, onSidebar }: ToolbarProps) {
  const queryClient = useQueryClient();
  const { page, saving, error, canUndo, canRedo } = useSyncExternalStore(
    editor.subscribe,
    editor.getState,
    editor.getState,
  );
  const [busy, setBusy] = useState(false);
  const run = (action: Promise<unknown>) => {
    setBusy(true);
    void action.finally(() => setBusy(false));
  };
  const changed = saving || page.changed;
  const published = page.publishedAt && new Date(page.publishedAt).toLocaleDateString();
  const status = saving
    ? 'Saving…'
    : !published
      ? 'Not published yet'
      : changed
        ? 'Unpublished changes'
        : `Published ${published}`;

  return (
    <div className="flex flex-wrap items-center gap-1 border-b px-2 py-1.5">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Show or hide the interfaces"
        onClick={onSidebar}
      >
        <Menu />
      </Button>
      <label className="mx-1 flex cursor-pointer items-center gap-2 text-sm">
        <Switch checked={preview} onChange={onPreview} />
        Preview
      </label>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Undo"
        title="Undo"
        disabled={!canUndo}
        onClick={() => editor.undo()}
      >
        <Undo2 />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Redo"
        title="Redo"
        disabled={!canRedo}
        onClick={() => editor.redo()}
      >
        <Redo2 />
      </Button>
      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        {error ? (
          <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
            Not saved. {error}
            <Button variant="outline" size="sm" onClick={() => run(editor.flush())}>
              Try again
            </Button>
          </p>
        ) : (
          <p role="status" className="px-1 text-sm text-muted-foreground">
            {status}
          </p>
        )}
        {published && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label="More for this page" />}
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-52">
              <DropdownMenuItem disabled={!changed} onClick={() => run(editor.discard())}>
                Go back to the published page
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => run(editor.unpublish())}>Unpublish</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button size="sm" disabled={!changed || busy} onClick={() => run(editor.publish())}>
          Publish
        </Button>
        {published && (
          <a
            href={`/app/interfaces/${item.id}?page=${page.id}`}
            target="_blank"
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            <ExternalLink />
            Launch
          </a>
        )}
        <ShareDialog
          name={item.name}
          label="Anyone with the link can view"
          description="Published pages only. Visitors can read what a page shows, without an account. They never see other fields, filters or the rest of the base."
          path={item.shareToken && `/share/${item.shareToken}`}
          onShare={async (shared) => {
            await api.shareInterface(item.id, shared);
            await queryClient.invalidateQueries({ queryKey: ['interfaces', baseId] });
          }}
        />
      </div>
    </div>
  );
}

interface ElementsProps {
  baseId: string;
  elements: PageElement[];
  preview: boolean;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  onOpen: (opened: OpenedRecord) => void;
}

function Elements({ elements, preview, selectedId, onSelect, onMove, ...props }: ElementsProps) {
  const { baseId, onRemove, onOpen } = props;
  const [dragged, setDragged] = useState<number>();
  /** Where the dragged element would go: in front of or after this one. */
  const [target, setTarget] = useState<{ index: number; after: boolean }>();

  function onDragOver(event: DragEvent<HTMLElement>, index: number) {
    if (dragged === undefined) return;
    event.preventDefault();
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const after =
      elements[index]!.width === 12
        ? event.clientY > top + height / 2
        : event.clientX > left + width / 2;
    if (target?.index !== index || target.after !== after) setTarget({ index, after });
  }
  function onDrop(event: DragEvent) {
    event.preventDefault();
    if (dragged !== undefined && target) {
      const to = target.index + (target.after ? 1 : 0);
      onMove(dragged, to > dragged ? to - 1 : to);
    }
    endDrag();
  }
  function endDrag() {
    setDragged(undefined);
    setTarget(undefined);
  }

  if (elements.length === 0) {
    return (
      <p className="rounded-xl border border-dashed px-6 py-14 text-center text-muted-foreground">
        This page is empty.{!preview && ' Add the first element below.'}
      </p>
    );
  }
  return (
    <div className={cn('grid grid-cols-12', preview ? 'gap-4' : 'gap-5')}>
      {elements.map((element, index) => {
        const { id, title, type, width } = element;
        if (preview) {
          return (
            <div key={id} className={cn('min-w-0', widthClasses[width])}>
              <LiveElement baseId={baseId} element={element} onOpen={onOpen} />
            </div>
          );
        }
        const select = () => onSelect(id);
        return (
          <div
            key={id}
            className={cn(
              'group/element relative min-w-0 rounded-xl outline-offset-3',
              widthClasses[width],
              id === selectedId
                ? 'outline-2 outline-blue-600'
                : 'outline-1 outline-border outline-dashed hover:outline-foreground/30',
              index === dragged && 'opacity-50',
            )}
            onClick={select}
            onDragOver={(event) => onDragOver(event, index)}
            onDrop={onDrop}
          >
            {/* Not a button, which some browsers do not let people drag. */}
            <div
              role="button"
              tabIndex={0}
              draggable
              aria-label={`Edit ${title || elementNames[type]}`}
              title="Drag to move"
              className={cn(
                'absolute -top-3.5 left-3 z-20 flex h-6 cursor-grab items-center gap-0.5 rounded-md bg-blue-600 pr-2 pl-1 text-xs font-medium text-white outline-none focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50',
                id !== selectedId && 'opacity-0 group-hover/element:opacity-100',
              )}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') select();
                else if (event.key === 'Delete') onRemove(index);
                else return;
                event.preventDefault();
              }}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', title);
                event.dataTransfer.setDragImage(event.currentTarget.parentElement!, 24, 0);
                setDragged(index);
              }}
              onDragEnd={endDrag}
            >
              <GripVertical className="size-3.5" />
              {elementNames[type]}
            </div>
            <LiveElement baseId={baseId} element={element} />
            {target?.index === index && index !== dragged && (
              <span
                className={cn(
                  'pointer-events-none absolute z-20 rounded-full bg-blue-600',
                  width === 12 ? 'inset-x-0 h-1' : 'inset-y-0 w-1',
                  width === 12
                    ? target.after
                      ? '-bottom-3'
                      : '-top-3'
                    : target.after
                      ? '-right-3'
                      : '-left-3',
                )}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
