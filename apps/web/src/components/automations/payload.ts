import type { AutomationEvent, CellValue, Field, TableDetail } from '@gridbase/shared';

const TIME = '2027-01-31T09:30:00.000Z';

function sample({ type, choices }: Field): CellValue {
  switch (type) {
    case 'TEXT':
      return 'Text';
    case 'NUMBER':
      return 12.5;
    case 'DATE':
      return '2027-01-31';
    case 'CHECKBOX':
      return true;
    case 'SELECT':
      return choices[0]?.name ?? null;
    case 'FILES':
      return [
        { id: 'file_…', name: 'photo.png', type: 'image/png', size: 48200, url: 'https://…' },
      ];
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
