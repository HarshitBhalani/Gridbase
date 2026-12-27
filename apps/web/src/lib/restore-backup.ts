import {
  DEFAULT_FIELD_WIDTH,
  findFormulaField,
  formulaReferences,
  isComputed,
  LINKS_PER_CELL,
  type FieldType,
  type Reference,
} from '@gridbase/shared';
import type { Backup, BackupCell, BackupField, BackupTable } from '@gridbase/shared/backup';
import { batches } from '@/components/grid/table-editor';
import { api, ApiError, type RecordValues } from './api';

const ID = /\b[a-z]+_[0-9a-z]{16}\b/g;
/** These are worked out from other fields, which have to be there first. */
const BUILDS_ON_OTHERS = new Set<FieldType>(['FORMULA', 'BUTTON', 'LOOKUP', 'ROLLUP']);

const amount = (count: number, one: string, many: string) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;
export const recordCount = (tables: BackupTable[]) =>
  amount(
    tables.reduce((sum, { records }) => sum + records.length, 0),
    'record',
    'records',
  );

/**
 * Makes a new base of a backup. If that fails half-way, nothing of it stays. Returns the ID of the
 * base, and what could not be taken over.
 */
export async function restoreBackup(
  workspaceId: string,
  name: string,
  backup: Backup,
  onProgress: (text: string) => void,
): Promise<{ baseId: string; leftOut: string[] }> {
  const { members } = await api.getTeam(workspaceId);
  const { id } = await api.createBase(workspaceId, name);
  try {
    const people = new Set(members.map((member) => member.id));
    return { baseId: id, leftOut: await new Restorer(id, backup, people, onProgress).run() };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Something went wrong. Try again.';
    try {
      await api.remove('bases', id);
      await api.removeForGood({ kind: 'base', id });
    } catch {
      throw new Error(`Stopped half-way. ${reason} Delete the unfinished base “${name}” yourself.`);
    }
    throw new Error(`The base was not created. ${reason}`);
  }
}

class Restorer {
  /** The new ID of everything in the backup that has been created. */
  private readonly ids = new Map<string, string>();
  private readonly leftOut: string[] = [];
  private files = 0;
  private people = 0;
  private links = 0;

  constructor(
    private readonly baseId: string,
    private readonly backup: Backup,
    private readonly members: Set<string>,
    private readonly onProgress: (text: string) => void,
  ) {}

  async run(): Promise<string[]> {
    const { tables } = this.backup;
    this.onProgress('Creating the tables…');
    for (const table of tables) await this.addTable(table);
    await this.addRecords();
    this.onProgress('Linking the records…');
    await this.addLinks();
    this.onProgress('Adding what is calculated…');
    await this.addComputedFields();
    for (const table of tables) await this.arrangeFields(table);
    this.onProgress('Adding views, forms, interfaces and automations…');
    for (const table of tables) await this.addViews(table);
    await this.addParts();
    return [
      ...(this.files ? [amount(this.files, 'file', 'files')] : []),
      ...(this.people
        ? [
            amount(this.people, 'cell', 'cells') +
              ' with someone who is not a member of this workspace',
          ]
        : []),
      ...(this.links ? [amount(this.links, 'link', 'links') + ' between records'] : []),
      ...this.leftOut,
    ];
  }

  private async addTable({ id, name, fields }: BackupTable) {
    const table = await api.createTable(this.baseId, name);
    this.ids.set(id, table.id);
    // Every new table starts with a field of its own.
    for (const field of (await api.getTable(table.id)).fields) {
      await api.remove('fields', field.id);
      await api.removeForGood({ kind: 'field', id: field.id });
    }
    for (const field of fields) {
      if (field.type === 'LINK' || BUILDS_ON_OTHERS.has(field.type)) continue;
      const created = await api.createField(table.id, {
        name: field.name,
        type: field.type,
        choices: field.choices.map((choice) => ({ name: choice.name })),
        // Older numbers may not fit a rating, so it becomes one when they are in.
        options: field.options.format === 'rating' ? {} : field.options,
      });
      this.ids.set(field.id, created.id);
      for (const [index, choice] of field.choices.entries()) {
        this.ids.set(choice.id, created.choices[index]!.id);
      }
    }
  }

  private async addRecords() {
    const total = recordCount(this.backup.tables);
    let done = 0;
    this.onProgress(`0 of ${total}…`);
    for (const { id, fields, records } of this.backup.tables) {
      const tableId = this.newId(id);
      const plain = fields.filter(({ type }) => type !== 'LINK' && !isComputed(type));
      // A record can be too large for one request. The rest of its cells follow.
      const split = records.map((record) => {
        const cells = plain.flatMap((field) => {
          const cell = this.toCell(field, record.values[field.id]);
          return cell === undefined ? [] : [[this.newId(field.id), cell] as const];
        });
        return batches(cells).map((some): RecordValues => Object.fromEntries(some));
      });
      let start = 0;
      for (const some of batches(split.map(([values = {}]) => ({ values })))) {
        const created = await api.createRecords(tableId, some);
        const rest = created.flatMap((record, index) => {
          this.ids.set(records[start + index]!.id, record.id);
          return split[start + index]!.slice(1).map((values) => ({ id: record.id, values }));
        });
        for (const record of rest) await api.updateRecords(tableId, [record]);
        start += some.length;
        done += some.length;
        this.onProgress(`${done.toLocaleString()} of ${total}…`);
      }
    }
  }

  private toCell({ type }: BackupField, cell: BackupCell | undefined) {
    if (cell === undefined) return undefined;
    switch (type) {
      case 'SELECT':
        return this.newId(cell as string);
      case 'MULTISELECT':
        return (cell as string[]).map((choice) => this.newId(choice));
      case 'USER':
        if (this.members.has((cell as Reference).id)) return cell as Reference;
        this.people++;
        return undefined;
      case 'FILES':
        this.files += (cell as Reference[]).length;
        return undefined;
      default:
        return cell as string | number | boolean;
    }
  }

  /** Both sides of a link are in the backup, but they are created together. */
  private async addLinks() {
    const { tables } = this.backup;
    for (const table of tables) {
      for (const field of table.fields) {
        if (field.type !== 'LINK' || this.ids.has(field.id)) continue;
        const target = tables.find(({ id }) => id === field.options.tableId);
        const inverse = target?.fields.find(({ id }) => id === field.options.inverseId);
        if (
          inverse?.id === field.id ||
          inverse?.options.inverseId !== field.id ||
          inverse.options.tableId !== table.id
        ) {
          this.missField(table, field);
          continue;
        }
        const created = await api.createField(this.newId(table.id), {
          name: field.name,
          type: 'LINK',
          options: { tableId: this.newId(target!.id) },
          inverseName: inverse.name,
        });
        this.ids.set(field.id, created.id);
        this.ids.set(inverse.id, created.options.inverseId!);
        await this.linkRecords({ table, field }, { table: target!, field: inverse });
      }
    }
  }

  private async linkRecords(one: Side, other: Side) {
    // A side does not show all links of a record that has very many, but the other one does.
    const lists = [new Map<string, Set<string>>(), new Map<string, Set<string>>()] as const;
    const known = [one, other].map(({ table }) => new Set(table.records.map(({ id }) => id)));
    const lost = new Set<string>();
    const add = (a: string, b: string) => {
      if (!known[0]!.has(a) || !known[1]!.has(b)) return lost.add(`${a} ${b}`);
      lists[0].set(a, (lists[0].get(a) ?? new Set()).add(b));
      return lists[1].set(b, (lists[1].get(b) ?? new Set()).add(a));
    };
    for (const { id, values } of one.table.records) {
      for (const linked of (values[one.field.id] ?? []) as string[]) add(id, linked);
    }
    for (const { id, values } of other.table.records) {
      for (const linked of (values[other.field.id] ?? []) as string[]) add(linked, id);
    }
    this.links += lost.size;

    // The side with more links per record is written, which keeps their order.
    const longest = lists.map((list) => maxOf([...list.values()].map(({ size }) => size)));
    const [first, second] = longest as [number, number];
    const useOther =
      second <= LINKS_PER_CELL ? second > first || first > LINKS_PER_CELL : second < first;
    const { table, field } = useOther ? other : one;
    const fieldId = this.newId(field.id);
    const changes = [...lists[useOther ? 1 : 0]].map(([id, linked]) => {
      this.links += Math.max(0, linked.size - LINKS_PER_CELL);
      const cell = [...linked].slice(0, LINKS_PER_CELL);
      const values = { [fieldId]: cell.map((record) => ({ id: this.newId(record), name: '' })) };
      return { id: this.newId(id), values };
    });
    for (const some of batches(changes)) await api.updateRecords(this.newId(table.id), some);
  }

  /** Each one after those that it is worked out from, which can be in other tables. */
  private async addComputedFields() {
    let waiting = this.backup.tables.flatMap((table) =>
      table.fields
        .filter(({ type }) => BUILDS_ON_OTHERS.has(type))
        .map((field) => ({ table, field })),
    );
    for (;;) {
      const ready = waiting.filter((side) => neededBy(side).every((id) => this.ids.has(id)));
      if (ready.length === 0) break;
      waiting = waiting.filter((side) => !ready.includes(side));
      for (const { table, field } of ready) {
        const { name, type, options } = field;
        const input = { name, type, options: this.translate(options) };
        await this.attempt(describe(table, field), async () => {
          this.ids.set(field.id, (await api.createField(this.newId(table.id), input)).id);
        });
      }
    }
    for (const { table, field } of waiting) this.missField(table, field);
  }

  private async arrangeFields({ id, fields }: BackupTable) {
    const created = fields.filter((field) => this.ids.has(field.id));
    await api.reorderFields(
      this.newId(id),
      created.map((field) => this.newId(field.id)),
    );
    for (const { id: fieldId, type, width, options } of created) {
      const { single, tableId } = options;
      const late =
        type === 'LINK' && single
          ? { tableId: this.newId(tableId!), single }
          : type === 'NUMBER' && options.format === 'rating'
            ? options
            : undefined;
      if (width === DEFAULT_FIELD_WIDTH && !late) continue;
      await api.updateField(this.newId(fieldId), { width, options: late });
    }
  }

  private async addViews({ id, name, views }: BackupTable) {
    for (const view of views) {
      await this.attempt(`The view “${view.name}” of “${name}”`, () =>
        api.createView(this.newId(id), this.translate(view)),
      );
    }
  }

  private async addParts() {
    const { forms, interfaces, automations } = this.backup;
    for (const { name, tableId, content } of forms) {
      await this.attempt(`The form “${name}”`, async () => {
        const form = await api.createForm({ name, tableId: this.tableOf(tableId) });
        await api.updateForm(form.id, { content: this.translate(content) });
      });
    }
    for (const { name, pages } of interfaces) {
      const created = await api.createInterface(this.baseId, name);
      for (const page of created.pages) await api.remove('pages', page.id);
      for (const { published, ...page } of pages) {
        const { id } = await api.createPage(created.id, this.translate(page));
        if (published) await api.publishPage(id);
      }
    }
    for (const { name, tableId, settings } of automations) {
      // They stay turned off.
      await this.attempt(`The automation “${name}”`, async () => {
        const automation = await api.createAutomation({ name, tableId: this.tableOf(tableId) });
        await api.updateAutomation(automation.id, { settings: this.translate(settings) });
      });
    }
  }

  /** What cannot work, often because it did not work before, does not stop the rest. */
  private async attempt(what: string, run: () => Promise<unknown>) {
    try {
      await run();
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 400) throw error;
      this.leftOut.push(what);
    }
  }

  private missField(table: BackupTable, field: BackupField) {
    this.leftOut.push(describe(table, field));
  }

  /** For IDs of what has been created. */
  private newId = (id: string) => this.ids.get(id)!;

  private tableOf(id: string) {
    const tableId = this.ids.get(id);
    if (!tableId) throw new ApiError(400, 'Its table is not in the backup');
    return tableId;
  }

  /** Puts in the new IDs, wherever they are. */
  private translate<T>(value: T): T {
    return JSON.parse(JSON.stringify(value).replaceAll(ID, (id) => this.ids.get(id) ?? id)) as T;
  }
}

interface Side {
  table: BackupTable;
  field: BackupField;
}

function neededBy({ table, field: { options } }: Side): string[] {
  const used = formulaReferences(options.formula ?? '').map(
    (reference) => findFormulaField(table.fields, reference)?.id,
  );
  return [options.linkId, options.sourceId, ...used].filter((id) => id !== undefined);
}

const describe = (table: BackupTable, field: BackupField) =>
  `The field “${field.name}” of “${table.name}”`;

/** `Math.max` cannot take very many. */
const maxOf = (numbers: number[]) => numbers.reduce((max, number) => Math.max(max, number), 0);
