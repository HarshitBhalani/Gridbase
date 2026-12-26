import type { CellValue, Field, RecordView, TableRecord } from '@gridbase/shared';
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
    /** Adds links to files, and leaves other values as they are. */
    private readonly withLinks: (value: CellValue) => CellValue = (value) => value,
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
      result[field.id] = choiceId(field, value);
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
    const values = this.fields.map(({ id, name, type, choices }): [string, CellValue] => {
      const value = record.values[id] ?? null;
      if (type === 'FILES') return [this.answerWith === 'id' ? id : name, this.withLinks(value)];
      if (this.answerWith === 'id') return [id, value];
      if (type !== 'SELECT') return [name, value];
      return [name, choices.find((choice) => choice.id === value)?.name ?? null];
    });
    return { ...record, values: Object.fromEntries(values) };
  }

  private find(ref: string): Field {
    const field = this.byRef.get(ref);
    if (!field) throw new BadRequestException(`Unknown field: ${ref.slice(0, 100)}`);
    return field;
  }
}

/** Anything that is not the name of a choice is returned as it is, and checked later. */
function choiceId<T>(field: Field, value: T): T | string {
  if (field.type !== 'SELECT' || typeof value !== 'string') return value;
  if (field.choices.some(({ id }) => id === value)) return value;
  const name = value.toLowerCase();
  return field.choices.find((choice) => choice.name.toLowerCase() === name)?.id ?? value;
}
