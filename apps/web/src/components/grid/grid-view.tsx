import {
  formatCell,
  MAX_TEXT_LENGTH,
  parseCell,
  parseDelimited,
  toDelimited,
  type CellValue,
  type Field,
  type TableRecord,
} from '@gridbase/shared';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Plus, Trash2 } from 'lucide-react';
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { Button } from '@/components/ui/button';
import { type RecordValues } from '@/lib/api';
import { barAt } from '@/lib/tints';
import { cn } from '@/lib/utils';
import { FillDialog } from './fill-dialog';
import { ADD_FIELD_WIDTH, GridHeader } from './grid-header';
import { CellContent, GridRow, GROUP_HEIGHT, GUTTER_WIDTH, ROW_HEIGHT } from './grid-row';
import {
  LoadingFailed,
  OpenedRecord,
  useMoreRecords,
  ViewFooter,
  type OpenView,
} from './open-view';
import { PickerEditor } from './picker-editor';
import { clamp, moveBy, single, toRange, type Position, type Selection } from './selection';
import type { Change } from './table-editor';
import { ROW_PIXELS } from './view';

const MAX_PASTE_ROWS = 5_000;
/** Load the next page when this many rows are left below. */
const LOAD_AHEAD = 200;

const expected = {
  TEXT: 'text',
  NUMBER: 'a number, such as 1250.50',
  DATE: 'a date like 2026-12-31',
  CHECKBOX: 'yes or no',
  SELECT: 'one of the choices',
  FILES: 'files',
};

/** The record is remembered, because it can move while it is being edited. */
export interface Editing {
  kind: 'text' | 'picker';
  recordId: string;
}

interface GridViewProps {
  view: OpenView;
  editing: Editing | undefined;
  setEditing: (editing: Editing | undefined) => void;
  runHistory: (direction: 'undo' | 'redo') => void;
}

export function GridView({ view, editing, setEditing, runHistory }: GridViewProps) {
  const { table, records, total, query, shown, layout, setLayout, editor, setNotice } = view;
  const { fieldActions, setOpenedId, searchRef } = view;
  const [preview, setPreview] = useState<{ id: string; width: number }>();
  /** The field that AI is asked to fill in. */
  const [filling, setFilling] = useState<Field>();
  const fields = table.fields
    .filter(({ id }) => !layout.hidden?.includes(id))
    .map((field) => (field.id === preview?.id ? { ...field, width: preview.width } : field));

  const rowHeight = ROW_PIXELS[layout.rowHeight ?? 'short'];
  const groupField = table.fields.find(({ id }) => id === layout.groupBy);
  const colorField = table.fields.find(({ id }) => id === layout.colorBy);
  const groups = useMemo(() => countGroups(records, groupField), [records, groupField]);
  /** Whether a group heading stands above this record. */
  const startsGroup = (row: number) => groups !== undefined && groups[row] !== groups[row - 1];
  const topOf = (row: number) => row * rowHeight + (groups?.[row] ?? 0) * GROUP_HEIGHT;
  const rowsHeight = records.length * rowHeight + (groups?.at(-1) ?? 0) * GROUP_HEIGHT;

  const [selection, setSelection] = useState<Selection>(single({ row: 0, col: 0 }));
  const [focused, setFocused] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const [selectedIn, setSelectedIn] = useState(shown);
  if (selectedIn !== shown) {
    setSelectedIn(shown);
    setSelection(single({ row: 0, col: 0 }));
  }
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [shown]);

  // Rows and columns can disappear, so the stored selection is kept inside the table.
  const last = { row: records.length - 1, col: fields.length - 1 };
  const inside = ({ row, col }: Position) => ({
    row: clamp(row, last.row),
    col: clamp(col, last.col),
  });
  const active = inside(selection.active);
  let editedIsGone = false;
  if (editing && records[active.row]?.id !== editing.recordId) {
    const row = records.findIndex(({ id }) => id === editing.recordId);
    if (row >= 0) active.row = row;
    else editedIsGone = true;
  }
  const end = inside(selection.end);
  const range = toRange({ active, end });
  const hasCells = records.length > 0 && fields.length > 0;
  const field = hasCells ? fields[active.col] : undefined;
  const record = hasCells ? records[active.row] : undefined;

  // eslint-disable-next-line react-hooks/incompatible-library -- used only in this component
  const virtualizer = useVirtualizer({
    count: records.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (row) => rowHeight + (startsGroup(row) ? GROUP_HEIGHT : 0),
    overscan: 10,
  });
  useLayoutEffect(() => virtualizer.measure(), [virtualizer, rowHeight, groups]);
  const visibleRows = virtualizer.getVirtualItems();

  useMoreRecords(view, (visibleRows.at(-1)?.index ?? 0) >= records.length - LOAD_AHEAD);

  const leftOf = (col: number) =>
    fields.slice(0, col).reduce((sum, { width }) => sum + width, GUTTER_WIDTH);
  const totalWidth = leftOf(fields.length) + ADD_FIELD_WIDTH;

  function focusGrid() {
    inputRef.current?.focus({ preventScroll: true });
  }

  function select(next: Selection) {
    setSelection(next);
    const element = scrollRef.current;
    if (!element) return;
    const top = topOf(next.end.row);
    const viewHeight = element.clientHeight - ROW_HEIGHT - rowHeight;
    if (top < element.scrollTop) {
      element.scrollTop = top - (startsGroup(next.end.row) ? GROUP_HEIGHT : 0);
    } else if (top > element.scrollTop + viewHeight) element.scrollTop = top - viewHeight;
    const left = leftOf(next.end.col);
    const right = left + (fields[next.end.col]?.width ?? 0);
    if (left - GUTTER_WIDTH < element.scrollLeft) element.scrollLeft = left - GUTTER_WIDTH;
    else if (right > element.scrollLeft + element.clientWidth) {
      element.scrollLeft = right - element.clientWidth;
    }
  }

  function move(direction: 'down' | 'right') {
    select(
      single(
        inside({
          row: active.row + (direction === 'down' ? 1 : 0),
          col: active.col + (direction === 'right' ? 1 : 0),
        }),
      ),
    );
  }

  /** Sets cells to new values, leaving out those that already have them. */
  function changesFor(cells: { row: number; field: Field; value: CellValue }[]): Change[] {
    const current = editor.records();
    return cells.flatMap(({ row, field: { id: fieldId, type }, value }) => {
      const target = current[row];
      if (!target) return [];
      const before = target.values[fieldId] ?? (type === 'CHECKBOX' ? false : null);
      return before === value ? [] : [{ id: target.id, fieldId, before, after: value }];
    });
  }

  function setActiveCell(value: CellValue) {
    if (!field) return;
    if (editedIsGone) {
      setNotice('Not changed. This record is no longer here.');
      return;
    }
    setNotice(undefined);
    void editor.apply({ changes: changesFor([{ row: active.row, field, value }]) });
  }

  function startEditing() {
    const input = inputRef.current;
    if (!field || !record || !input) return;
    const value = record.values[field.id] ?? null;
    if (field.type === 'CHECKBOX') {
      setActiveCell(value !== true);
    } else if (field.type === 'FILES') {
      setOpenedId(record.id);
    } else if (field.type === 'TEXT' || field.type === 'NUMBER') {
      input.value = formatCell(field, value);
      input.setSelectionRange(input.value.length, input.value.length);
      setEditing({ kind: 'text', recordId: record.id });
    } else {
      setEditing({ kind: 'picker', recordId: record.id });
    }
  }

  function stopTextEditing(save: boolean) {
    const input = inputRef.current;
    if (editing?.kind !== 'text' || !input || !field) return;
    const value = parseCell(field, input.value);
    input.value = '';
    setEditing(undefined);
    if (!save) return;
    if (value === undefined) setNotice(`Not changed. ${field.name} needs ${expected[field.type]}.`);
    else setActiveCell(value);
  }

  function onInput() {
    if (editing || !field || !record || !inputRef.current) return;
    if (field.type === 'SELECT' || field.type === 'CHECKBOX' || field.type === 'FILES') {
      inputRef.current.value = '';
      if (field.type === 'SELECT') setEditing({ kind: 'picker', recordId: record.id });
    } else {
      setEditing({ kind: 'text', recordId: record.id });
    }
  }

  function clearCells() {
    const cells = [];
    for (let row = range.top; row <= range.bottom; row++) {
      for (const target of fields.slice(range.left, range.right + 1)) {
        cells.push({ row, field: target, value: target.type === 'CHECKBOX' ? false : null });
      }
    }
    void editor.apply({ changes: changesFor(cells) });
  }

  function onKeyDown(event: KeyboardEvent) {
    // While composing text (Hindi, Japanese, ...), keys belong to the input method.
    if (event.nativeEvent.isComposing || event.target !== inputRef.current) return;

    if (editing?.kind === 'text') {
      if (event.key === 'Escape') stopTextEditing(false);
      else if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
        stopTextEditing(true);
        move('down');
      } else if (event.key === 'Tab') {
        stopTextEditing(true);
        move('right');
      } else return;
      event.preventDefault();
      return;
    }

    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (command && key === 'z') runHistory(event.shiftKey ? 'redo' : 'undo');
    else if (command && key === 'y') runHistory('redo');
    // The browser's own search only sees the rows that are drawn.
    else if (command && key === 'f') searchRef.current?.select();
    else if (!hasCells) return;
    else if (command && key === 'a') setSelection({ active: { row: 0, col: 0 }, end: last });
    else if (key === 'enter' || key === 'f2') startEditing();
    else if (key === ' ' && field?.type === 'CHECKBOX') startEditing();
    else if (key === ' ') setOpenedId(record?.id);
    else if (key === 'delete' || key === 'backspace') clearCells();
    else if (key === 'escape') select(single(active));
    // At the last column, Tab leaves the grid.
    else if (key === 'tab' && !event.shiftKey && active.col < last.col) move('right');
    else if (key === 'tab' && event.shiftKey && active.col > 0) {
      select(single({ row: active.row, col: active.col - 1 }));
    } else {
      const page = Math.floor((scrollRef.current?.clientHeight ?? 0) / rowHeight) - 2;
      const target = moveBy(event, event.shiftKey ? end : active, {
        rows: records.length,
        cols: fields.length,
        page: Math.max(1, page),
      });
      if (!target) return;
      select(event.shiftKey ? { active, end: target } : single(target));
    }
    event.preventDefault();
  }

  function onCopy(event: ClipboardEvent) {
    if (editing || !hasCells) return;
    event.preventDefault();
    const rows = records
      .slice(range.top, range.bottom + 1)
      .map((item) =>
        fields
          .slice(range.left, range.right + 1)
          .map((column) => formatCell(column, item.values[column.id] ?? null)),
      );
    event.clipboardData.setData('text/plain', toDelimited(rows, '\t'));
    if (event.type === 'cut') clearCells();
  }

  function onPaste(event: ClipboardEvent) {
    if (editing || fields.length === 0) return;
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain');
    if (text) void paste(parseDelimited(text, '\t'));
  }

  async function paste(rows: string[][]) {
    if (rows.length > MAX_PASTE_ROWS) {
      setNotice(`Paste up to ${MAX_PASTE_ROWS.toLocaleString('en')} rows at a time.`);
      return;
    }
    setNotice(undefined);
    const height = range.bottom - range.top + 1;
    const width = range.right - range.left + 1;
    // A single value fills the whole selection.
    if (hasCells && rows.length === 1 && rows[0]!.length === 1) {
      rows = Array.from({ length: height }, () => Array<string>(width).fill(rows[0]![0]!));
    }
    const top = hasCells ? range.top : 0;
    // Rows below the table become new records, so its real end has to be known.
    while (top + rows.length > editor.records().length && editor.hasMore()) {
      const before = editor.records().length;
      await query.fetchNextPage();
      if (editor.records().length === before) {
        setNotice('Nothing was pasted, because the records below could not be loaded.');
        return;
      }
    }

    const existing = editor.records().length;
    const cells: Parameters<typeof changesFor>[0] = [];
    const newRecords: RecordValues[] = [];
    let skipped = 0;
    for (const [index, texts] of rows.entries()) {
      const values: RecordValues = {};
      for (const [offset, text] of texts.entries()) {
        const target = fields[range.left + offset];
        const value = target && parseCell(target, text);
        if (!target || value === undefined) skipped++;
        else if (top + index < existing) cells.push({ row: top + index, field: target, value });
        else values[target.id] = value;
      }
      if (top + index >= existing) newRecords.push(values);
    }
    if (skipped > 0) {
      setNotice(`${skipped} pasted ${skipped === 1 ? 'value does' : 'values do'} not fit here.`);
    }
    const saved = editor.apply({ changes: changesFor(cells) }, newRecords);
    if (newRecords.length > 0) await saved;
    setSelection({
      active: { row: top, col: range.left },
      end: {
        row: top + rows.length - 1,
        col: range.left + Math.max(...rows.map((row) => row.length)) - 1,
      },
    });
  }

  function selectAt(event: MouseEvent, extend: boolean) {
    const cell = (event.target as Element).closest<HTMLElement>('[data-row]');
    if (!cell) return;
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    // The row number stands for the whole row.
    const target = { row, col: col < 0 ? last.col : col };
    if (extend) setSelection({ active, end: target });
    else setSelection({ active: { row, col: Math.max(col, 0) }, end: target });
  }

  function onMouseDown(event: MouseEvent) {
    if (event.button !== 0 || !(event.target as Element).closest('[data-row]')) return;
    event.preventDefault();
    stopTextEditing(true);
    // Also closes an open picker, which saves its value.
    focusGrid();
    selectAt(event, event.shiftKey);
  }

  function onClick(event: MouseEvent) {
    if ((event.target as Element).closest('[data-open-record]')) setOpenedId(record?.id);
    else if ((event.target as Element).closest('[data-toggle]') && field?.type === 'CHECKBOX') {
      startEditing();
    }
  }

  async function addRecord() {
    setNotice(undefined);
    await editor.apply({}, [{}]);
    if (editor.getState().error) return;
    if (editor.hasMore()) {
      setNotice(
        shown === '{}'
          ? 'The new record is at the end of the table.'
          : 'The new record was added. Where it shows depends on the search, filter and sort.',
      );
      return;
    }
    select(single({ row: editor.records().length - 1, col: 0 }));
    focusGrid();
  }

  function deleteRecords() {
    setNotice(undefined);
    const ids = records.slice(range.top, range.bottom + 1).map(({ id }) => id);
    void editor.apply({ deleted: ids });
    setSelection(single({ row: range.top, col: active.col }));
    focusGrid();
  }

  const selectedRows = hasCells ? range.bottom - range.top + 1 : 0;
  const cellLabel = field ? `${field.name}, row ${active.row + 1}` : 'Table';
  const cellStyle = {
    top: ROW_HEIGHT + topOf(active.row),
    left: leftOf(active.col),
    width: field?.width,
    height: rowHeight,
  };

  return (
    <>
      <div
        ref={scrollRef}
        role="grid"
        aria-label={table.name}
        aria-rowcount={total + 1}
        aria-colcount={fields.length + 1}
        aria-multiselectable
        className="relative min-h-0 flex-1 overflow-auto bg-muted/60 select-none"
        onKeyDown={onKeyDown}
        onMouseDown={onMouseDown}
        onMouseOver={(event) => {
          if (event.buttons === 1 && focused && !editing) selectAt(event, true);
        }}
        onClick={onClick}
        onDoubleClick={(event) => {
          const target = event.target as Element;
          if (target.closest('[role=gridcell]') && field?.type !== 'CHECKBOX') startEditing();
        }}
      >
        <div className="relative" style={{ width: totalWidth }}>
          <GridHeader
            fields={fields}
            actions={{
              ...fieldActions,
              // Hidden fields keep their place between the others.
              move: (moved, index) =>
                fieldActions.move(
                  moved,
                  table.fields.findIndex(({ id }) => id === fields[index]?.id),
                ),
            }}
            sort={view.draft.sort}
            onSort={(sort) => view.setDraft({ ...view.draft, sort: [sort] })}
            onGroup={({ id }) => setLayout({ groupBy: id })}
            onHide={({ id }) => setLayout({ hidden: [...(layout.hidden ?? []), id] })}
            onFill={setFilling}
            onSelectAll={() => {
              setSelection({ active: { row: 0, col: 0 }, end: last });
              focusGrid();
            }}
            onResizePreview={setPreview}
          />
          <div role="rowgroup" className="relative" style={{ height: rowsHeight }}>
            {visibleRows.map(({ index }) => {
              const selected = index >= range.top && index <= range.bottom;
              const item = records[index]!;
              const color = colorField?.choices.findIndex(
                ({ id }) => id === item.values[colorField.id],
              );
              const row = (
                <GridRow
                  key={item.id}
                  record={item}
                  index={index}
                  fields={fields}
                  selectedFrom={selected ? range.left : -1}
                  selectedTo={selected ? range.right : -1}
                  activeCol={focused && index === active.row ? active.col : -1}
                  top={topOf(index)}
                  height={rowHeight}
                  bar={color === undefined || color < 0 ? undefined : barAt(color)}
                />
              );
              if (!groupField || !startsGroup(index)) return row;
              return (
                <Fragment key={item.id}>
                  <GroupHeading
                    field={groupField}
                    value={item.values[groupField.id] ?? null}
                    top={topOf(index) - GROUP_HEIGHT}
                    width={totalWidth}
                  />
                  {row}
                </Fragment>
              );
            })}
          </div>
          {/* Below the last loaded record there may be more to come. */}
          {!query.hasNextPage && fields.length > 0 && (
            <button
              type="button"
              aria-label="Add a record below"
              className="flex h-9 cursor-pointer items-center border-r border-b bg-background text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
              style={{ width: totalWidth - ADD_FIELD_WIDTH }}
              onClick={addRecord}
            >
              <span
                className="sticky left-0 grid place-items-center"
                style={{ width: GUTTER_WIDTH }}
              >
                <Plus className="size-4" />
              </span>
            </button>
          )}
          {/* Holds the keyboard focus: hidden over the active cell, visible while typing. */}
          <textarea
            ref={inputRef}
            aria-label={
              field && record && !editing
                ? `${cellLabel}: ${formatCell(field, record.values[field.id] ?? null) || 'empty'}`
                : cellLabel
            }
            rows={1}
            maxLength={MAX_TEXT_LENGTH}
            autoComplete="off"
            spellCheck={false}
            className={cn(
              'absolute z-20 resize-none overflow-hidden bg-background px-3 py-2 text-sm outline-2 -outline-offset-2 outline-blue-600',
              editing?.kind !== 'text' && 'pointer-events-none opacity-0',
              field?.type === 'NUMBER' && 'text-right',
            )}
            style={cellStyle}
            onInput={onInput}
            onCopy={onCopy}
            onCut={onCopy}
            onPaste={onPaste}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              stopTextEditing(true);
            }}
          />
          {editing?.kind === 'picker' && field && record && (
            <PickerEditor
              key={`${record.id} ${field.id}`}
              field={field}
              value={record.values[field.id] ?? null}
              label={cellLabel}
              style={cellStyle}
              onClose={(value, next) => {
                setEditing(undefined);
                if (value !== undefined) setActiveCell(value);
                if (next) move(next);
                focusGrid();
              }}
            />
          )}
        </div>
        {records.length === 0 && (
          <p className="sticky left-0 p-6 text-sm text-muted-foreground">
            {shown === '{}'
              ? 'No records yet. Add the first one, paste rows from a spreadsheet, or import a CSV file.'
              : 'No records match the search and filter.'}
          </p>
        )}
        {query.isFetchNextPageError && <LoadingFailed query={query} />}
      </div>
      <ViewFooter view={view}>
        <Button size="sm" onClick={addRecord}>
          <Plus />
          New record
        </Button>
        <Button variant="ghost" size="sm" disabled={selectedRows === 0} onClick={deleteRecords}>
          <Trash2 />
          {selectedRows > 1 ? `Delete ${selectedRows} records` : 'Delete record'}
        </Button>
      </ViewFooter>
      <OpenedRecord
        view={view}
        records={records}
        onMove={(row) => select(single({ row, col: active.col }))}
        onClose={focusGrid}
      />
      {filling && <FillDialog view={view} field={filling} onClose={() => setFilling(undefined)} />}
    </>
  );
}

/** For each record, how many groups have started up to there. */
function countGroups(records: TableRecord[], field: Field | undefined): number[] | undefined {
  if (!field) return undefined;
  let count = 0;
  let previous: CellValue | undefined;
  return records.map(({ values }) => {
    const value = values[field.id] ?? (field.type === 'CHECKBOX' ? false : null);
    // Upper and lower case are sorted as one.
    const key = typeof value === 'string' ? value.toLowerCase() : value;
    if (key !== previous) count++;
    previous = key;
    return count;
  });
}

function GroupHeading(props: { field: Field; value: CellValue; top: number; width: number }) {
  const { field, value, top, width } = props;
  const empty = field.type !== 'CHECKBOX' && (value === null || value === '');
  return (
    <div
      role="row"
      className="absolute left-0 flex items-end border-b bg-muted"
      style={{ height: GROUP_HEIGHT, width, transform: `translateY(${top}px)` }}
    >
      <div
        role="rowheader"
        className="sticky left-0 flex h-9 max-w-80 items-center gap-2.5 px-3 text-sm font-medium"
      >
        <span className="text-xs font-normal text-muted-foreground">{field.name}</span>
        {empty ? '(Empty)' : <CellContent field={field} value={value} />}
      </div>
    </div>
  );
}
