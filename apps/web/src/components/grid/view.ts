import {
  canSort,
  hasChoices,
  isComputed,
  MAX_SORTS,
  needsValue,
  operatorsOf,
  valueTypeOf,
  type Field,
  type FieldType,
  type FilterCondition,
  type FilterOperator,
  type RecordQuery,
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
  /** Undefined while there is none that fits. */
  value?: FilterCondition['value'];
  /** As it was typed, which can look different from the value. */
  text?: string;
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
    operator: operatorsOf(field)[0]!,
    value: valueTypeOf(field) === 'CHECKBOX' ? true : undefined,
  };
}

/**
 * Whether records can be compared with the value. Choices can be deleted, and a formula can give
 * something else than it did.
 */
function isUsable(field: Field, value: DraftCondition['value']): boolean {
  if (hasChoices(field.type)) return field.choices.some(({ id }) => id === value);
  switch (valueTypeOf(field)) {
    case 'NUMBER':
      return typeof value === 'number';
    case 'CHECKBOX':
      return typeof value === 'boolean';
    case 'DATE':
      return typeof value === 'string' && DAY.test(value);
    case 'DATETIME':
      return typeof value === 'string' && !Number.isNaN(Date.parse(value)) && !DAY.test(value);
    default:
      return typeof value === 'string';
  }
}
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Leaves out what is incomplete, or refers to fields and choices that are gone. */
export function toFilter({ match, conditions }: FilterDraft, fields: Field[]): Filter | undefined {
  const known = new Map(fields.map((field) => [field.id, field]));
  const complete = conditions.flatMap(({ fieldId, operator, value }): FilterCondition[] => {
    const field = known.get(fieldId);
    if (!field || !operatorsOf(field).includes(operator)) return [];
    if (!needsValue(operator)) return [{ fieldId, operator }];
    return isUsable(field, value) ? [{ fieldId, operator, value }] : [];
  });
  return complete.length > 0 ? { match, conditions: complete } : undefined;
}

export function toView(draft: ViewDraft, fields: Field[]): RecordView {
  const sort = draft.sort.filter(({ fieldId }) =>
    fields.some((field) => field.id === fieldId && canSort(field)),
  );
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
    value,
  })),
});

/** The parts of a filter can come back from the server in another order. */
export const sameFilter = (a: Filter | undefined, b: Filter | undefined) =>
  JSON.stringify(toFilterDraft(a)) === JSON.stringify(toFilterDraft(b));

/** Whether records can be placed in a calendar by this field. */
export const hasDates = (field: Field) => ['DATE', 'DATETIME'].includes(valueTypeOf(field));
const isFilled = ({ type }: Field) => !isComputed(type);

/** Leaves out defaults, and fields that are gone. */
export function toLayout({ layout }: ViewDraft, fields: Field[]): ViewLayout {
  const known = (id: string | undefined, type?: FieldType) =>
    fields.find((field) => field.id === id && field.type === (type ?? field.type))?.id;
  const dates = fields.filter(hasDates);
  const first = (type: FieldType) => fields.find((field) => field.type === type)?.id;
  const type = layout.type === 'grid' ? undefined : layout.type;
  const hidden = fields.flatMap(({ id }) => (layout.hidden?.includes(id) ? [id] : []));
  return {
    type,
    hidden: hidden.length > 0 ? hidden : undefined,
    rowHeight: layout.rowHeight === 'short' ? undefined : layout.rowHeight,
    groupBy: fields.find((field) => field.id === layout.groupBy && canSort(field))?.id,
    colorBy: known(layout.colorBy),
    stackBy: type === 'kanban' ? (known(layout.stackBy, 'SELECT') ?? first('SELECT')) : undefined,
    dateBy:
      type === 'calendar'
        ? (dates.find(({ id }) => id === layout.dateBy) ?? dates.find(isFilled) ?? dates[0])?.id
        : undefined,
  };
}

/** What to ask the server for: groups are records that are sorted by a field first. */
export function toQuery(draft: ViewDraft, fields: Field[]): RecordQuery {
  const view: RecordQuery = toView(draft, fields);
  if (view.search) view.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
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
