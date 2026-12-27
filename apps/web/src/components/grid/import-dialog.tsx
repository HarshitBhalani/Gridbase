import {
  blankField,
  guessColumn,
  hasChoices,
  MAX_CHOICES,
  MAX_FIELDS,
  missingChoices,
  parseCsv,
  parseCsvCell,
  uniqueName,
  type CsvFile,
  type Field,
  type FieldType,
  type TableDetail,
} from '@gridbase/shared';
import { useMemo, useState, type ChangeEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { api, type RecordValues } from '@/lib/api';
import { typeLabels } from './field-kinds';
import type { TableEditor } from './table-editor';

const MAX_FILE_MB = 50;
const MAX_ROWS = 100_000;
/** Those that a text is enough for. */
const TYPES: FieldType[] = [
  'TEXT',
  'NUMBER',
  'DATE',
  'DATETIME',
  'CHECKBOX',
  'SELECT',
  'MULTISELECT',
];

interface Column {
  name: string;
  cells: string[];
  /** Where the cells go: a field ID, `new:<type>`, or empty to leave them out. */
  target: string;
  /** How to read dates such as 05/06/2026. Null when the column has none. */
  dayFirst: boolean | null;
}

const newType = ({ target }: Column) =>
  target.startsWith('new:') ? (target.slice(4) as FieldType) : undefined;

interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: TableDetail;
  /** Whether new fields and choices can be added. */
  canBuild: boolean;
  editor: TableEditor;
  reloadTable: () => Promise<unknown>;
  onDone: (count: number) => void;
}

export function ImportDialog({ open, onOpenChange, ...props }: ImportDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="flex max-h-[calc(100dvh-4rem)] flex-col sm:max-w-2xl">
        <Import {...props} busy={busy} setBusy={setBusy} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

interface ImportProps extends Omit<ImportDialogProps, 'open' | 'onOpenChange'> {
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onClose: () => void;
}

function Import(props: ImportProps) {
  const { table, canBuild, editor, reloadTable, onDone, busy, setBusy, onClose } = props;
  const [columns, setColumns] = useState<Column[]>([]);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const rowCount = columns[0]?.cells.length ?? 0;

  async function open(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setColumns([]);
    setError('');
    if (!file) return;
    try {
      if (file.size > MAX_FILE_MB * 1024 * 1024) {
        throw new Error(`Choose a file of up to ${MAX_FILE_MB} MB.`);
      }
      const csv = parseCsv(decode(await file.arrayBuffer()));
      if (csv.rows.length === 0) throw new Error('This file has no rows below the column names.');
      if (csv.rows.length > MAX_ROWS) {
        throw new Error(`Import up to ${MAX_ROWS.toLocaleString()} rows at a time.`);
      }
      setColumns(toColumns(csv, targetsIn(table.fields), canBuild));
    } catch (reason) {
      setError(messageOf(reason));
    }
  }

  const change = (index: number, changes: Partial<Column>) =>
    setColumns((current) => current.with(index, { ...current[index]!, ...changes }));

  const used = columns.filter(({ target }) => target);
  const targets = used.map(({ target }) => target).filter((target) => !target.startsWith('new:'));
  const twice = table.fields.find(({ id }) => targets.indexOf(id) !== targets.lastIndexOf(id));
  const added = used.filter(newType).length;
  const problem = twice
    ? `Two columns go to “${twice.name}”. Choose another field for one of them.`
    : table.fields.length + added > MAX_FIELDS
      ? `A table can have up to ${MAX_FIELDS} fields. Leave out some columns.`
      : '';

  async function run() {
    setBusy(true);
    setError('');
    let created = 0;
    try {
      setProgress('Preparing the fields…');
      const fields = await prepareFields();
      const records = Array.from({ length: rowCount }, (_, row): RecordValues => {
        const values: RecordValues = {};
        for (const { field, column } of fields) {
          const value = parseCsvCell(field, column.cells[row]!, column.dayFirst ?? true);
          if (value !== undefined && value !== null && value !== false) values[field.id] = value;
        }
        return values;
      });
      const show = (count: number) => {
        created = count;
        setProgress(`${count.toLocaleString()} of ${rowCount.toLocaleString()} records imported…`);
      };
      show(0);
      await editor.apply({}, records, show);
      if (created < rowCount) throw new Error(editor.getState().error ?? 'Try again.');
      onDone(created);
      onClose();
    } catch (reason) {
      const partly =
        created > 0
          ? `Stopped after ${created.toLocaleString()} of ${rowCount.toLocaleString()} records. Undo in the table removes them again. `
          : 'Nothing was imported. ';
      setError(partly + messageOf(reason));
      // Importing the same rows again would add them twice.
      if (created > 0) setColumns([]);
    } finally {
      setProgress('');
      setBusy(false);
    }
  }

  /** Creates the new fields and missing choices. */
  async function prepareFields() {
    const names = table.fields.map(({ name }) => name);
    const result: { field: Field; column: Column }[] = [];
    try {
      for (const [index, column] of columns.entries()) {
        if (!column.target) continue;
        const type = newType(column);
        let field = table.fields.find(({ id }) => id === column.target);
        const several = (type ?? field?.type) === 'MULTISELECT';
        const choices = missingChoices(column.cells, field?.choices ?? [], several).map((name) => ({
          name,
        }));
        if (type) {
          const name = uniqueName(column.name, names);
          names.push(name);
          field = await api.createField(table.id, {
            name,
            type,
            choices: hasChoices(type) ? choices : [],
          });
          // If something fails later, a second try uses this field instead of adding another.
          change(index, { target: field.id });
        } else if (canBuild && field && hasChoices(field.type) && choices.length > 0) {
          field = await api.updateField(field.id, { choices: [...field.choices, ...choices] });
        }
        if (!field) throw new Error('A field was deleted meanwhile. Choose the file again.');
        result.push({ field, column });
      }
    } finally {
      await reloadTable();
    }
    return result;
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Import a CSV file</DialogTitle>
        <DialogDescription>
          The first row must hold the column names. Rows are added below the existing records.
        </DialogDescription>
      </DialogHeader>
      <Input
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        aria-label="CSV file"
        className="shrink-0"
        disabled={busy}
        onChange={(event) => void open(event)}
      />
      {columns.length > 0 && (
        <div className="-mx-4 min-h-0 overflow-auto border-y px-4">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {['Column', 'First values', 'Import as'].map((heading) => (
                  <th key={heading} scope="col" className="py-2 pr-3 font-medium">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {columns.map((column, index) => (
                <ColumnRow
                  key={index}
                  column={column}
                  fields={targetsIn(table.fields)}
                  canBuild={canBuild}
                  disabled={busy}
                  onChange={(changes) => change(index, changes)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(error || problem) && (
        <p role="alert" className="text-sm text-destructive">
          {error || problem}
        </p>
      )}
      {progress && <p role="status">{progress}</p>}
      {columns.length > 0 && (
        <DialogFooter>
          <Button
            disabled={busy || Boolean(problem) || used.length === 0}
            onClick={() => void run()}
          >
            Import {rowCount.toLocaleString()} {rowCount === 1 ? 'record' : 'records'}
          </Button>
        </DialogFooter>
      )}
    </>
  );
}

interface ColumnRowProps {
  column: Column;
  fields: Field[];
  canBuild: boolean;
  disabled: boolean;
  onChange: (changes: Partial<Column>) => void;
}

function ColumnRow({ column, fields, canBuild, disabled, onChange }: ColumnRowProps) {
  const { name, cells, target, dayFirst } = column;
  const field = fields.find(({ id }) => id === target);
  const type = field?.type ?? newType(column);

  const sample = useMemo(() => {
    const values: string[] = [];
    for (const cell of cells) {
      if (cell.trim()) values.push(cell.slice(0, 40));
      if (values.length === 3) break;
    }
    return values.join(', ');
  }, [cells]);

  const note = useMemo(() => {
    if (!type) return '';
    if (hasChoices(type) && canBuild) {
      const existing = field?.choices;
      const missing = missingChoices(cells, existing ?? [], type === 'MULTISELECT').length;
      if (missing + (existing?.length ?? 0) > MAX_CHOICES) {
        return `More than ${MAX_CHOICES} choices. Use a text field instead.`;
      }
      return existing && missing > 0
        ? `Adds ${missing} new ${missing === 1 ? 'choice' : 'choices'}.`
        : '';
    }
    const like = field ?? blankField(type);
    const wrong = cells.filter(
      (cell) => parseCsvCell(like, cell, dayFirst ?? true) === undefined,
    ).length;
    if (wrong === 0) return '';
    return `${wrong.toLocaleString()} ${wrong === 1 ? 'value does' : 'values do'} not fit and will be empty.`;
  }, [cells, type, field, canBuild, dayFirst]);

  return (
    <tr className="border-t align-top">
      <th scope="row" className="max-w-40 truncate py-3 pr-3 font-normal" title={name}>
        {name}
      </th>
      <td className="max-w-48 truncate py-3 pr-3 text-muted-foreground">{sample}</td>
      <td className="flex flex-col gap-1 py-1.5">
        <NativeSelect
          aria-label={`Import ${name} as`}
          value={target}
          disabled={disabled}
          onChange={(event) => onChange({ target: event.target.value })}
        >
          <option value="">Leave out</option>
          {canBuild && (
            <optgroup label="New field">
              {TYPES.map((item) => (
                <option key={item} value={`new:${item}`}>
                  New {typeLabels[item].toLowerCase()} field
                </option>
              ))}
            </optgroup>
          )}
          {fields.length > 0 && (
            <optgroup label="Existing field">
              {fields.map(({ id, name: label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </optgroup>
          )}
        </NativeSelect>
        {type === 'DATE' && dayFirst !== null && (
          <NativeSelect
            aria-label={`Date order of ${name}`}
            value={String(dayFirst)}
            disabled={disabled}
            onChange={(event) => onChange({ dayFirst: event.target.value === 'true' })}
          >
            <option value="true">Day first: 31/12/2026</option>
            <option value="false">Month first: 12/31/2026</option>
          </NativeSelect>
        )}
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </td>
    </tr>
  );
}

const targetsIn = (fields: Field[]) => fields.filter(({ type }) => TYPES.includes(type));

function toColumns({ columns, rows }: CsvFile, fields: Field[], canBuild: boolean): Column[] {
  const preferDayFirst = navigator.language !== 'en-US';
  return columns.map((name, index) => {
    const cells = rows.map((row) => row[index] ?? '');
    const { type, dayFirst } = guessColumn(cells, preferDayFirst);
    const field = fields.find((other) => other.name.toLowerCase() === name.toLowerCase());
    return { name, cells, target: field?.id ?? (canBuild ? `new:${type}` : ''), dayFirst };
  });
}

/** CSV files do not say how they are encoded. Excel saves several kinds. */
function decode(buffer: ArrayBuffer): string {
  const [first, second] = new Uint8Array(buffer);
  if (first === 0xff && second === 0xfe) return new TextDecoder('utf-16le').decode(buffer);
  if (first === 0xfe && second === 0xff) return new TextDecoder('utf-16be').decode(buffer);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

const messageOf = (reason: unknown) =>
  reason instanceof Error ? reason.message : 'Something went wrong. Try again.';
