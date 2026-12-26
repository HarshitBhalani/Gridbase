import {
  API_RECORDS_PER_PAGE,
  API_RECORDS_PER_WRITE,
  apiCreateRecordsInput,
  apiUpdateRecordsInput,
  FIELD_TYPES,
  idParam,
  listRecordsQuery,
  recordViewInput,
} from '@gridbase/shared';
import { z } from 'zod';

const id = (prefix: string) => idParam.meta({ example: `${prefix}_4k9x0c7m2q8z1w5t` });
const fieldRef = z.string().min(1).max(100).describe('Name or ID of a field');
const time = z.string().meta({ format: 'date-time' });

export const keysQuery = z.strictObject({
  keys: z
    .enum(['name', 'id'])
    .default('name')
    .describe('How answers refer to fields and select choices. IDs survive renaming.'),
});
export type KeysQuery = z.infer<typeof keysQuery>;

const paging = {
  limit: z.coerce.number().int().min(1).max(API_RECORDS_PER_PAGE).default(API_RECORDS_PER_PAGE),
  cursor: listRecordsQuery.shape.cursor.describe('`nextCursor` of the previous page'),
};
const { search, filter, sort } = recordViewInput.shape;

export const listQuery = keysQuery.extend({ ...paging, search });
export type ListQuery = z.infer<typeof listQuery>;

const condition = filter.unwrap().shape.conditions.element;
const sortEntry = sort.unwrap().element;
export const queryBody = z
  .strictObject({
    ...paging,
    search,
    filter: filter
      .unwrap()
      .extend({
        conditions: z.array(condition.omit({ fieldId: true }).extend({ field: fieldRef })).max(20),
      })
      .optional(),
    sort: z
      .array(sortEntry.omit({ fieldId: true }).extend({ field: fieldRef }))
      .max(5)
      .optional(),
  })
  .meta({
    example: {
      search: 'website',
      filter: {
        match: 'all',
        conditions: [
          { field: 'Price', operator: 'gte', value: 1000 },
          { field: 'Status', operator: 'is', value: 'Active' },
        ],
      },
      sort: [{ field: 'Due', direction: 'desc' }],
      limit: 50,
    },
  });
export type QueryBody = z.infer<typeof queryBody>;

export const createBody = apiCreateRecordsInput.meta({
  example: { records: [{ values: { Name: 'Website', Price: 1250.5, Status: 'Active' } }] },
});
export const updateBody = apiUpdateRecordsInput.meta({
  example: { records: [{ id: 'rec_4k9x0c7m2q8z1w5t', values: { Status: 'Closed' } }] },
});
export const deleteBody = z.strictObject({
  ids: z.array(id('rec')).min(1).max(API_RECORDS_PER_WRITE),
});
export type DeleteBody = z.infer<typeof deleteBody>;

// Answers, for the documentation.
const table = z.object({
  id: id('tbl'),
  name: z.string(),
  fields: z.array(
    z.object({
      id: id('fld'),
      name: z.string(),
      type: z.enum(FIELD_TYPES),
      choices: z
        .array(z.object({ id: id('opt'), name: z.string() }))
        .describe('Empty unless the type is SELECT'),
    }),
  ),
});
export type PublicTable = z.infer<typeof table>;
const base = z.object({ id: id('base'), name: z.string(), tables: z.array(table) });
export type PublicBase = z.infer<typeof base>;
const attachment = z.object({
  id: id('file'),
  name: z.string(),
  type: z.string(),
  size: z.number().int().describe('In bytes'),
  url: z.string().describe('Opens the file without a key, for at least an hour'),
});
const record = z.object({
  id: id('rec'),
  createdAt: time,
  updatedAt: time,
  values: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.array(attachment)]).nullable(),
    )
    .describe('Cell values by field. Empty cells are null.')
    .meta({ example: { Name: 'Website', Price: 1250.5, Due: '2026-12-31', Paid: false } }),
});
export const answers = {
  base,
  table,
  record,
  records: z.array(record),
  attachment,
  page: z.object({
    records: z.array(record),
    nextCursor: z.string().nullable().describe('Null on the last page').meta({ example: null }),
    total: z
      .number()
      .int()
      .nullable()
      .describe('All matching records. Null after the first page')
      .meta({ example: 1 }),
  }),
  error: z
    .object({
      statusCode: z.number().int(),
      message: z.union([z.string(), z.array(z.string())]),
      error: z.string(),
    })
    .meta({
      example: { statusCode: 400, message: 'Unknown field: Colour', error: 'Bad Request' },
    }),
};
