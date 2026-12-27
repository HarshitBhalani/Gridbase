import {
  FILTER_OPERATORS,
  MAX_SORTS,
  needsValue,
  parseCell,
  type Field,
  type FieldType,
  type FilterCondition,
  type FilterOperator,
  type RecordView,
  type RowHeight,
  type SavedView,
  type ViewLayout,
} from '@gridbase/shared';
import { useEffect, useState } from 'react';

export type Filter = NonNullable<RecordView['filter']>;
export type Sort = NonNullable<RecordView['sort']>[number];

export interface DraftCondition {
  fieldId: string;
  operator: FilterOperator;
  /** As typed. A choice ID for SELECT, "true" or "false" for CHECKBOX. */
  text: string;
}

/** Conditions can still be incomplete. */
export interface FilterDraft {
  match: 'all' | 'any';
  conditions: DraftCondition[];
}

/** What the toolbar shows. */
export interface ViewDraft extends FilterDraft {
  search: string;
  sort: Sort[];
  layout: ViewLayout;
}

/** In pixels. */
export const ROW_PIXELS: Record<RowHeight, number> = { short: 36, medium: 60, tall: 96 };

export function newCondition(field: Field): DraftCondition {
  return {
    fieldId: field.id,
    operator: FILTER_OPERATORS[field.type][0],
    text: field.type === 'CHECKBOX' ? 'true' : '',
  };
}

/** Undefined when the text does not fit the field, null when there is none. */
export function conditionValue(field: Field, text: string): ReturnType<typeof parseCell> {
  if (field.type !== 'SELECT') return parseCell(field, text);
  return field.choices.some(({ id }) => id === text) ? text : null;
}

/** Leaves out what is incomplete, or refers to fields and choices that are gone. */
export function toFilter({ match, conditions }: FilterDraft, fields: Field[]): Filter | undefined {
  const known = new Map(fields.map((field) => [field.id, field]));
  const complete = conditions.flatMap(({ fieldId, operator, text }): FilterCondition[] => {
    const field = known.get(fieldId);
    const operators: readonly FilterOperator[] = field ? FILTER_OPERATORS[field.type] : [];
    if (!field || !operators.includes(operator)) return [];
    if (!needsValue(operator)) return [{ fieldId, operator }];
    const value = conditionValue(field, text);
    return value === undefined || value === null ? [] : [{ fieldId, operator, value }];
  });
  return complete.length > 0 ? { match, conditions: complete } : undefined;
}

export function toView(draft: ViewDraft, fields: Field[]): RecordView {
  const sort = draft.sort.filter(({ fieldId }) => fields.some(({ id }) => id === fieldId));
  return {
    search: draft.search.trim() || undefined,
    filter: toFilter(draft, fields),
    sort: sort.length > 0 ? sort : undefined,
  };
}

export const toFilterDraft = (filter: Filter | undefined): FilterDraft => ({
  match: filter?.match ?? 'all',
  conditions: (filter?.conditions ?? []).map(({ fieldId, operator, value }) => ({
    fieldId,
    operator,
    text: String(value ?? ''),
  })),
});

/** The parts of a filter can come back from the server in another order. */
export const sameFilter = (a: Filter | undefined, b: Filter | undefined) =>
  JSON.stringify(toFilterDraft(a)) === JSON.stringify(toFilterDraft(b));

/** Leaves out defaults, and fields that are gone. */
export function toLayout({ layout }: ViewDraft, fields: Field[]): ViewLayout {
  const known = (id: string | undefined, type?: FieldType) =>
    fields.find((field) => field.id === id && field.type === (type ?? field.type))?.id;
  const first = (type: FieldType) => fields.find((field) => field.type === type)?.id;
  const type = layout.type === 'grid' ? undefined : layout.type;
  const hidden = fields.flatMap(({ id }) => (layout.hidden?.includes(id) ? [id] : []));
  return {
    type,
    hidden: hidden.length > 0 ? hidden : undefined,
    rowHeight: layout.rowHeight === 'short' ? undefined : layout.rowHeight,
    groupBy: known(layout.groupBy),
    colorBy: known(layout.colorBy),
    stackBy: type === 'kanban' ? (known(layout.stackBy, 'SELECT') ?? first('SELECT')) : undefined,
    dateBy: type === 'calendar' ? (known(layout.dateBy, 'DATE') ?? first('DATE')) : undefined,
  };
}

/** What to ask the server for: groups are records that are sorted by a field first. */
export function toQuery(draft: ViewDraft, fields: Field[]): RecordView {
  const view = toView(draft, fields);
  const { type, groupBy } = toLayout(draft, fields);
  if (type || !groupBy) return view;
  const sort = view.sort ?? [];
  const group = sort.find(({ fieldId }) => fieldId === groupBy) ?? {
    fieldId: groupBy,
    direction: 'asc' as const,
  };
  return { ...view, sort: [group, ...sort.filter((entry) => entry !== group)].slice(0, MAX_SORTS) };
}

export function toDraft(saved?: SavedView): ViewDraft {
  const { search, filter, sort }: RecordView = saved?.view ?? {};
  return {
    search: search ?? '',
    ...toFilterDraft(filter),
    sort: sort ?? [],
    layout: saved?.layout ?? {},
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
