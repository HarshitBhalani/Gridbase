import {
  hasChoices,
  type CellValue,
  type Field,
  type RecordView,
  type TableRecord,
} from '@gridbase/shared';
import { BadRequestException } from '@nestjs/common';
import type { KeysQuery, QueryBody } from './schemas.js';

/**
 * Lets API users write field and choice names, which are easier to read than IDs. Requests can
 * always use either. Answers use names, or IDs if asked for.
 */
export class FieldNames {
  private readonly byRef: Map<string, Field>;

  constructor(
    private readonly fields: Field[],
    private readonly answerWith: KeysQuery['keys'] = 'name',
    /** Adds links to the files of a cell. */
    private readonly withLinks: (files: CellValue) => CellValue = (files) => files,
  ) {
    // An ID wins over a field that happens to be named like it.
    this.byRef = new Map([
      ...fields.map((field) => [field.name, field] as const),
      ...fields.map((field) => [field.id, field] as const),
    ]);
  }

  toValues(values: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [ref, value] of Object.entries(values)) {
      const field = this.find(ref);
      if (field.id in result) throw new BadRequestException(`${field.name} is given twice`);
      result[field.id] = toStored(field, value);
    }
    return result;
  }

  toView({ search, filter, sort }: Pick<QueryBody, 'search' | 'filter' | 'sort'>): RecordView {
    return {
      search,
      filter: filter && {
        ...filter,
        conditions: filter.conditions.map(({ field: ref, value, ...rest }) => {
          const field = this.find(ref);
          return { ...rest, fieldId: field.id, value: choiceId(field, value) };
        }),
      },
      sort: sort?.map(({ field, direction }) => ({ fieldId: this.find(field).id, direction })),
    };
  }

  toRecord(record: TableRecord): TableRecord {
    const values = this.fields.map((field): [string, CellValue] => {
      const value = record.values[field.id] ?? null;
      if (field.type === 'FILES') return [this.keyOf(field), this.withLinks(value)];
      return [this.keyOf(field), this.answerWith === 'id' ? value : withNames(field, value)];
    });
    return { ...record, values: Object.fromEntries(values) };
  }

  private keyOf({ id, name }: Field): string {
    return this.answerWith === 'id' ? id : name;
  }

  private find(ref: string): Field {
    const field = this.byRef.get(ref);
    if (!field) throw new BadRequestException(`Unknown field: ${ref.slice(0, 100)}`);
    return field;
  }
}

/** Choices by name instead of by ID. */
function withNames({ type, choices }: Field, value: CellValue): CellValue {
  const nameOf = (id: unknown) => choices.find((choice) => choice.id === id)?.name;
  if (type === 'SELECT') return nameOf(value) ?? null;
  if (type !== 'MULTISELECT' || !Array.isArray(value)) return value;
  const names = value.flatMap((id) => nameOf(id) ?? []);
  return names.length > 0 ? names : null;
}

/** Turns names and plain IDs into what a cell holds. What does not fit is refused later. */
function toStored(field: Field, value: unknown): unknown {
  switch (field.type) {
    case 'MULTISELECT':
      return Array.isArray(value) ? value.map((item: unknown) => choiceId(field, item)) : value;
    case 'LINK':
      return Array.isArray(value) ? value.map(toReference) : value;
    case 'USER':
      return toReference(value);
    default:
      return choiceId(field, value);
  }
}

const toReference = (value: unknown) => (typeof value === 'string' ? { id: value } : value);

/** Anything that is not the name of a choice is returned as it is, and checked later. */
function choiceId<T>(field: Field, value: T): T | string {
  if (!hasChoices(field.type) || typeof value !== 'string') return value;
  if (field.choices.some(({ id }) => id === value)) return value;
  const name = value.toLowerCase();
  return field.choices.find((choice) => choice.name.toLowerCase() === name)?.id ?? value;
}
