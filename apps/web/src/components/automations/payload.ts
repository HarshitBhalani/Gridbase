import type { AutomationEvent, CellValue, Field, ResultType, TableDetail } from '@gridbase/shared';

const TIME = '2027-01-31T09:30:00.000Z';
const PERSON = { id: '…', name: 'Asha' };

const texts = {
  email: 'asha@example.com',
  url: 'https://example.com',
  phone: '+1 555 0100',
  barcode: '4006381333931',
};
const numbers = { currency: 49.9, percent: 0.25, duration: 5400, rating: 4 };

const isTextFormat = (format: string): format is keyof typeof texts => format in texts;

function plainSample(type: ResultType, { format }: Field['options'] = {}) {
  switch (type) {
    case 'TEXT':
      return format && isTextFormat(format) ? texts[format] : 'Text';
    case 'NUMBER':
      return format && !isTextFormat(format) ? numbers[format] : 12.5;
    case 'DATE':
      return '2027-01-31';
    case 'DATETIME':
      return TIME;
    case 'CHECKBOX':
      return true;
  }
}

function sample({ type, choices, options, result }: Field): CellValue {
  switch (type) {
    case 'SELECT':
      return choices[0]?.name ?? null;
    case 'MULTISELECT':
      return choices.length > 0 ? choices.slice(0, 2).map(({ name }) => name) : null;
    case 'USER':
    case 'CREATED_BY':
    case 'UPDATED_BY':
      return PERSON;
    case 'FILES':
      return [
        { id: 'file_…', name: 'photo.png', type: 'image/png', size: 48200, url: 'https://…' },
      ];
    case 'LINK':
      return [{ id: 'rec_…', name: 'Name of the record' }];
    case 'LOOKUP':
      return [plainSample(result?.type ?? 'TEXT', result?.options)];
    case 'FORMULA':
    case 'ROLLUP':
      return plainSample(result?.type ?? 'TEXT', result?.options);
    case 'BUTTON':
      return texts.url;
    case 'AUTONUMBER':
      return 1;
    case 'CREATED_AT':
    case 'UPDATED_AT':
      return TIME;
    default:
      return plainSample(type, options);
  }
}

/** What an automation sends, with the names of the table. */
export function examplePayload(
  event: AutomationEvent,
  { id, name, baseId, fields }: TableDetail,
): string {
  const values = Object.fromEntries(fields.map((field) => [field.name, sample(field)]));
  const record = { id: 'rec_…', createdAt: TIME, updatedAt: TIME, values };
  return JSON.stringify(
    {
      type: `record.${event}`,
      timestamp: TIME,
      test: false,
      data: {
        baseId,
        table: { id, name },
        records: [event === 'deleted' ? { id: record.id } : record],
      },
    },
    null,
    2,
  );
}
