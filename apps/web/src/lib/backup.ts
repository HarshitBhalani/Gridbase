import {
  emptyValue,
  formulaFields,
  isComputed,
  MAX_TABLES,
  sameValue,
  showFormula,
  type Attachment,
  type BaseSummary,
  type CellValue,
  type Field,
  type Reference,
  type TableRecord,
  type TableWithViews,
} from '@gridbase/shared';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  MAX_BACKUP_MB,
  MAX_BACKUP_RECORDS,
  type Backup,
  type BackupCell,
  type BackupField,
  type BackupRecord,
} from '@gridbase/shared/backup';
import { toDraft, toLayout, toView } from '@/components/grid/view';
import { api } from './api';
import { today } from './dates';

const TOO_LARGE = 'This base is too large for a backup in one file.';

/**
 * Reads everything through the API, the records page by page, and saves it as one file. Returns the
 * name of the file and how many records are in it.
 */
export async function downloadBackup(
  { id, name }: BaseSummary,
  signal: AbortSignal,
  onProgress: (text: string) => void,
) {
  onProgress('Reading the tables…');
  const base = await api.getBase(id);
  if (base.tables.length > MAX_TABLES) throw new Error(TOO_LARGE);
  const tables: TableWithViews[] = [];
  for (const table of base.tables) {
    signal.throwIfAborted();
    tables.push(await api.getTable(table.id));
  }
  const start: Omit<Backup, 'tables'> = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    name: base.name,
    createdAt: new Date().toISOString(),
    ...(await readParts(id, signal)),
  };

  // Blobs can be kept outside of the memory of the page.
  const parts: Blob[] = [];
  let bytes = 0;
  const add = (text: string) => {
    const part = new Blob([text]);
    bytes += part.size;
    if (bytes > MAX_BACKUP_MB * 1024 * 1024) throw new Error(TOO_LARGE);
    parts.push(part);
  };
  let count = 0;
  add(`${open(start)},"tables":[`);
  for (const [index, table] of tables.entries()) {
    const { fields, views } = table;
    const head = {
      id: table.id,
      name: table.name,
      fields: fields.map((field) => toBackupField(field, fields)),
      // Without what refers to fields and choices that are gone.
      views: views.map((view) => {
        const draft = toDraft(view);
        return { name: view.name, view: toView(draft, fields), layout: toLayout(draft, fields) };
      }),
    };
    add(`${index > 0 ? ',' : ''}\n${open(head)},"records":[`);
    let cursor: string | null = null;
    let done = 0;
    let total = 0;
    do {
      signal.throwIfAborted();
      const page = await api.queryRecords(table.id, {}, cursor);
      // One record per line, so that people can look into the file.
      const lines = page.records.map((record) => JSON.stringify(toBackupRecord(record, fields)));
      if (lines.length > 0) add(`${done > 0 ? ',' : ''}\n${lines.join(',\n')}`);
      done += page.records.length;
      count += page.records.length;
      if (count > MAX_BACKUP_RECORDS) throw new Error(TOO_LARGE);
      total = page.total ?? total;
      cursor = page.nextCursor;
      onProgress(`${done.toLocaleString()} of ${total.toLocaleString()} records of ${table.name}…`);
    } while (cursor);
    add(']}');
  }
  add(']}\n');
  signal.throwIfAborted();

  const file = `${name.replaceAll(/[\\/:*?"<>|]/g, '_')} ${today()}.gridbase.json`;
  const url = URL.createObjectURL(new Blob(parts, { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file;
  link.click();
  // The browser needs the address until the download has started.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { file, count };
}

/** An object as JSON to which more can be added. */
const open = (value: object) => JSON.stringify(value).slice(0, -1);

async function readParts(
  baseId: string,
  signal: AbortSignal,
): Promise<Pick<Backup, 'forms' | 'interfaces' | 'automations'>> {
  const forms = await api.listForms(baseId);
  const automations = await api.listAutomations(baseId);
  const interfaces: Backup['interfaces'] = [];
  for (const { name, pages } of await api.listInterfaces(baseId)) {
    const contents: Backup['interfaces'][number]['pages'] = [];
    for (const { id } of pages) {
      signal.throwIfAborted();
      const page = await api.getPage(id);
      const published = page.publishedAt !== null && !page.changed;
      contents.push({ name: page.name, content: page.draft, published });
    }
    interfaces.push({ name, pages: contents });
  }
  return {
    forms: forms.map(({ name, tableId, content }) => ({ name, tableId, content })),
    interfaces,
    // Their secrets stay here.
    automations: automations.map(({ name, tableId, settings }) => ({ name, tableId, settings })),
  };
}

function toBackupField(
  { id, name, type, width, choices, options }: Field,
  fields: Field[],
): BackupField {
  const { formula } = options;
  return {
    id,
    name,
    type,
    width,
    choices,
    options: formula
      ? { ...options, formula: showFormula(formula, formulaFields(fields)) }
      : options,
  };
}

function toBackupRecord({ id, values }: TableRecord, fields: Field[]): BackupRecord {
  const cells = fields.flatMap((field) => {
    const cell = toBackupCell(field, values[field.id] ?? null);
    return cell === undefined ? [] : [[field.id, cell] as const];
  });
  return { id, values: Object.fromEntries(cells) };
}

/** Undefined for cells that are empty, or that are worked out by the server. */
function toBackupCell({ type, choices }: Field, value: CellValue): BackupCell | undefined {
  if (value === null || isComputed(type) || sameValue(value, emptyValue(type))) return undefined;
  // A choice can be new or gone since the fields were read.
  const isKnown = (id: unknown) => choices.some((choice) => choice.id === id);
  switch (type) {
    case 'LINK':
      return (value as Reference[]).map(({ id }) => id);
    case 'FILES':
      return (value as Attachment[]).map(({ id, name, type: kind, size }) => ({
        id,
        name,
        type: kind,
        size,
      }));
    case 'SELECT':
      return isKnown(value) ? (value as string) : undefined;
    case 'MULTISELECT':
      return (value as string[]).filter(isKnown);
    default:
      return value as BackupCell;
  }
}
