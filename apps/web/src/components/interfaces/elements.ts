import {
  canSort,
  numberOptionsOf,
  valueTypeOf,
  type Calculation,
  type ChartShape,
  type DateInterval,
  type ElementData,
  type ElementHeight,
  type ElementType,
  type ElementWidth,
  type Field,
  type PageContent,
  type PageElement,
  type TableDetail,
  type ViewElement,
} from '@gridbase/shared';

export const elementNames: Record<ElementType, string> = {
  number: 'Number',
  chart: 'Chart',
  grid: 'Grid',
  list: 'List',
  text: 'Text',
};
export const shapeNames: Record<ChartShape, string> = {
  column: 'Columns',
  bar: 'Bars',
  line: 'Line',
  donut: 'Donut',
};
export const calculationNames: Record<Calculation, string> = {
  count: 'Number of records',
  sum: 'Sum',
  average: 'Average',
  min: 'Smallest value',
  max: 'Largest value',
};
export const intervalNames: Record<DateInterval, string> = {
  day: 'Day',
  month: 'Month',
  year: 'Year',
};
export const widthNames: Record<ElementWidth, string> = {
  3: '1/4',
  4: '1/3',
  6: '1/2',
  8: '2/3',
  9: '3/4',
  12: 'Full',
};

/** By the width of the page, which is not always that of the window. */
export const widthClasses: Record<ElementWidth, string> = {
  3: 'col-span-6 @2xl:col-span-3',
  4: 'col-span-6 @2xl:col-span-4',
  6: 'col-span-12 @2xl:col-span-6',
  8: 'col-span-12 @2xl:col-span-8',
  9: 'col-span-12 @2xl:col-span-9',
  12: 'col-span-12',
};
export const heightClasses: Record<ElementHeight, string> = {
  short: 'h-64',
  medium: 'h-96',
  tall: 'h-150',
};

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** All other IDs come from the server. Elements only exist in the browser at first. */
export function newElementId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `elm_${Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('')}`;
}

/** A donut shows parts of a whole, which averages do not add up to. */
export const calculationsFor = (shape: ChartShape | undefined): Calculation[] =>
  shape === 'donut' ? ['count', 'sum'] : ['count', 'sum', 'average', 'min', 'max'];

export const isNumber = (field: Field) => valueTypeOf(field) === 'NUMBER';
export const isDate = (field: Field) => ['DATE', 'DATETIME'].includes(valueTypeOf(field));

/** Some numbers say nothing when they are added up. */
const canAddUp = (field: Field) =>
  isNumber(field) &&
  field.type !== 'AUTONUMBER' &&
  !['percent', 'rating'].includes(numberOptionsOf(field).format ?? '');

/** The field that charts are made of first. A date that people fill in says more than others. */
const dateOf = (fields: Field[]) =>
  fields.find((field) => isDate(field) && field.type.startsWith('DATE')) ?? fields.find(isDate);

/** New grids start with a few fields, so nothing is shown by accident. */
const FIRST_FIELDS = 6;

export const newText = (): PageElement => ({
  type: 'text',
  id: newElementId(),
  title: 'Heading',
  width: 12,
  text: '',
});

export function newElement(type: Exclude<ElementType, 'text'>, table: TableDetail): PageElement {
  const { fields } = table;
  const source = { id: newElementId(), tableId: table.id };
  switch (type) {
    case 'number':
      return { type, ...source, title: `Total ${table.name}`, width: 3, calculation: 'count' };
    case 'chart': {
      const by =
        fields.find((field) => field.type === 'SELECT') ?? dateOf(fields) ?? fields.find(canSort);
      return {
        type,
        ...source,
        title: by ? `${table.name} by ${by.name}` : table.name,
        width: 6,
        height: 'medium',
        calculation: 'count',
        shape: by && isDate(by) ? 'line' : 'column',
        // Not a field, so the settings ask for one.
        groupBy: by?.id ?? table.id,
        interval: 'month',
      };
    }
    default:
      return {
        type,
        ...source,
        title: table.name,
        width: 12,
        height: 'medium',
        fields: fields.slice(0, FIRST_FIELDS).map(({ id }) => id),
        editable: false,
      };
  }
}

export const PAGE_STARTS = {
  dashboard: 'Dashboard',
  list: 'List of records',
  blank: 'Blank',
} as const;
export type PageStart = keyof typeof PAGE_STARTS;

const MAX_SUMS = 2;

/** A first version of a page, made to fit the fields of the table. */
export function newPage(start: PageStart, table: TableDetail | undefined): PageContent {
  if (!table || start === 'blank') return { elements: [] };
  const grid = { ...newElement('grid', table), height: 'tall' } as PageElement;
  if (start === 'list') return { elements: [grid] };

  const select = table.fields.find(({ type }) => type === 'SELECT');
  const date = dateOf(table.fields);
  const count = newElement('number', table);
  const numbers: PageElement[] = [count];
  const first = select?.choices[0];
  if (select && first) {
    const conditions = [{ fieldId: select.id, operator: 'is' as const, value: first.id }];
    numbers.push({
      ...newElement('number', table),
      title: first.name,
      filter: { match: 'all', conditions },
    } as PageElement);
  }
  for (const field of table.fields.filter(canAddUp).slice(0, MAX_SUMS)) {
    numbers.push({
      ...newElement('number', table),
      title: `Total ${field.name}`,
      calculation: 'sum',
      fieldId: field.id,
    } as PageElement);
  }
  const charts = [select, date].flatMap((field): PageElement[] =>
    field
      ? [
          {
            ...newElement('chart', table),
            title: `${table.name} by ${field.name}`,
            shape: isDate(field) ? 'line' : 'column',
            groupBy: field.id,
          } as PageElement,
        ]
      : [],
  );
  return {
    elements: [...evenly(numbers), ...evenly(charts), { ...grid, height: 'medium' } as PageElement],
  };
}

/** Gives up to four elements a row of their own. */
const evenly = (elements: PageElement[]) =>
  elements.map((element) => ({ ...element, width: (12 / elements.length) as ElementWidth }));

/** What visitors would get. The server does the same for published pages. */
export function toViewElement(
  element: Exclude<PageElement, { type: 'text' }>,
  data: ElementData,
): ViewElement {
  const { id, title, width } = element;
  switch (element.type) {
    case 'number':
      return { type: 'number', id, title, width, data };
    case 'chart': {
      const { height, shape } = element;
      return { type: 'chart', id, title, width, height, shape, data };
    }
    default: {
      const { type, height, editable, tableId } = element;
      return { type, id, title, width, height, editIn: editable ? tableId : null, data };
    }
  }
}
