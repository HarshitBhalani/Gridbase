import {
  FILTER_OPERATORS,
  needsValue,
  parseCell,
  type CellValue,
  type Field,
  type FilterCondition,
  type FilterOperator,
  type RecordView,
} from '@gridbase/shared';
import { useEffect, useState } from 'react';

export type Sort = NonNullable<RecordView['sort']>[number];

export interface DraftCondition {
  fieldId: string;
  operator: FilterOperator;
  /** As typed. A choice ID for SELECT, "true" or "false" for CHECKBOX. */
  text: string;
}

/** What the toolbar shows. Conditions can still be incomplete. */
export interface ViewDraft {
  search: string;
  match: 'all' | 'any';
  conditions: DraftCondition[];
  sort: Sort[];
}

export function newCondition(field: Field): DraftCondition {
  return {
    fieldId: field.id,
    operator: FILTER_OPERATORS[field.type][0],
    text: field.type === 'CHECKBOX' ? 'true' : '',
  };
}

/** Undefined when the text does not fit the field, null when there is none. */
export function conditionValue(field: Field, text: string): CellValue | undefined {
  if (field.type !== 'SELECT') return parseCell(field, text);
  return field.choices.some(({ id }) => id === text) ? text : null;
}

/** Leaves out what is incomplete, or refers to fields and choices that are gone. */
export function toView(draft: ViewDraft, fields: Field[]): RecordView {
  const known = new Map(fields.map((field) => [field.id, field]));
  const conditions = draft.conditions.flatMap(({ fieldId, operator, text }): FilterCondition[] => {
    const field = known.get(fieldId);
    const operators: readonly FilterOperator[] = field ? FILTER_OPERATORS[field.type] : [];
    if (!field || !operators.includes(operator)) return [];
    if (!needsValue(operator)) return [{ fieldId, operator }];
    const value = conditionValue(field, text);
    return value === undefined || value === null ? [] : [{ fieldId, operator, value }];
  });
  const sort = draft.sort.filter(({ fieldId }) => known.has(fieldId));
  return {
    search: draft.search.trim() || undefined,
    filter: conditions.length > 0 ? { match: draft.match, conditions } : undefined,
    sort: sort.length > 0 ? sort : undefined,
  };
}

export function toDraft({ search, filter, sort }: RecordView = {}): ViewDraft {
  return {
    search: search ?? '',
    match: filter?.match ?? 'all',
    conditions: (filter?.conditions ?? []).map(({ fieldId, operator, value }) => ({
      fieldId,
      operator,
      text: String(value ?? ''),
    })),
    sort: sort ?? [],
  };
}

/** The value once it has stopped changing for a moment. */
export function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
