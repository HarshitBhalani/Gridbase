'use client';

import type { FieldType } from '@gridbase/shared';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { FieldIcon } from '@/components/grid/field-icon';
import { tintAt } from '@/lib/tints';
import { cn } from '@/lib/utils';

const STATUSES = ['Planned', 'Active', 'Done'];

const SAMPLE = [
  {
    id: 'rec_4k9x0c7m',
    Name: 'Bakery website',
    Status: 'Active',
    Due: '2026-11-02',
    Price: 1250,
    Paid: false,
  },
  {
    id: 'rec_8q2w5t1n',
    Name: 'Clinic bookings',
    Status: 'Done',
    Due: '2026-09-18',
    Price: 3400,
    Paid: true,
  },
  {
    id: 'rec_2h7v3z6p',
    Name: 'Inventory app',
    Status: 'Planned',
    Due: '2027-02-01',
    Price: 5200,
    Paid: false,
  },
  {
    id: 'rec_6d1r9b4y',
    Name: 'Delivery tracker',
    Status: 'Active',
    Due: '2026-12-11',
    Price: 2750,
    Paid: true,
  },
  {
    id: 'rec_0s5f8j3g',
    Name: 'School portal',
    Status: 'Planned',
    Due: '2027-03-20',
    Price: 4100,
    Paid: false,
  },
];

type Row = Omit<(typeof SAMPLE)[number], 'Price'> & { Price: number | null };
const FIELDS = {
  Name: 'TEXT',
  Status: 'SELECT',
  Due: 'DATE',
  Price: 'NUMBER',
  Paid: 'CHECKBOX',
} as const;
type FieldName = keyof typeof FIELDS;
const FIELD_ENTRIES = Object.entries(FIELDS) as [FieldName, FieldType][];

const windowStyle =
  'min-w-0 overflow-hidden rounded-xl border bg-background shadow-xl shadow-black/5';

const cellInput =
  'h-full w-full bg-transparent px-3 text-base outline-none focus:outline-2 focus:-outline-offset-2 focus:outline-blue-600 sm:text-sm';

/** A small table next to what the API answers for the chosen record. */
export function LiveDemo() {
  const [rows, setRows] = useState<Row[]>(SAMPLE);
  const [active, setActive] = useState({ row: 0, field: 'Name' as FieldName });
  const record = rows[active.row]!;

  const edit = (row: number, change: Partial<Row>) =>
    setRows((all) => all.map((old, index) => (index === row ? { ...old, ...change } : old)));

  return (
    <div className="grid gap-4 text-left lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
      <div className={windowStyle}>
        <div className="flex h-11 items-end justify-between gap-3 border-b bg-muted px-3 text-sm">
          <span className="-mb-px flex h-9 items-center rounded-t-lg border border-b-0 bg-background px-3.5 font-medium">
            Projects
          </span>
          <span className="pb-2.5 text-muted-foreground">Sample data. Change any cell.</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-168 table-fixed border-collapse text-sm">
            <colgroup>
              <col className="w-10" />
              <col />
              <col className="w-30" />
              <col className="w-36" />
              <col className="w-24" />
              <col className="w-20" />
            </colgroup>
            <thead>
              <tr className="h-10 border-b bg-muted text-left">
                <th scope="col" className="border-r">
                  <span className="sr-only">Row number</span>
                </th>
                {FIELD_ENTRIES.map(([field, type]) => (
                  <th key={field} scope="col" className="border-r px-3 font-medium last:border-r-0">
                    <span className="flex items-center gap-2">
                      <FieldIcon type={type} />
                      {field}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const label = (field: FieldName) => `${field}, row ${index + 1}`;
                const focus = (field: FieldName) => () => setActive({ row: index, field });
                return (
                  <tr
                    key={row.id}
                    className={cn(
                      'h-11 border-b last:border-b-0 [&>*]:h-11 [&>*]:border-r [&>*]:p-0 [&>*:last-child]:border-r-0',
                      index === active.row && 'bg-blue-500/10',
                    )}
                  >
                    <td className="text-center text-xs text-muted-foreground tabular-nums">
                      {index + 1}
                    </td>
                    <td>
                      <input
                        aria-label={label('Name')}
                        className={cellInput}
                        value={row.Name}
                        maxLength={60}
                        autoComplete="off"
                        onFocus={focus('Name')}
                        onChange={(event) => edit(index, { Name: event.target.value })}
                      />
                    </td>
                    <td className="px-2!">
                      <select
                        aria-label={label('Status')}
                        className={cn(
                          'cursor-pointer appearance-none rounded-full px-2.5 py-0.5 text-base outline-none *:bg-background *:text-foreground focus-visible:ring-2 focus-visible:ring-blue-600 sm:text-[0.8rem]',
                          tintAt(STATUSES.indexOf(row.Status)),
                        )}
                        value={row.Status}
                        onFocus={focus('Status')}
                        onChange={(event) => edit(index, { Status: event.target.value })}
                      >
                        {STATUSES.map((status) => (
                          <option key={status}>{status}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label={label('Due')}
                        type="date"
                        className={cn(cellInput, 'pr-2')}
                        value={row.Due}
                        onFocus={focus('Due')}
                        onChange={(event) => edit(index, { Due: event.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        aria-label={label('Price')}
                        type="number"
                        className={cn(
                          cellInput,
                          '[appearance:textfield] text-right tabular-nums [&::-webkit-inner-spin-button]:appearance-none',
                        )}
                        value={row.Price ?? ''}
                        onFocus={focus('Price')}
                        onChange={(event) =>
                          edit(index, {
                            Price: event.target.value === '' ? null : event.target.valueAsNumber,
                          })
                        }
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={row.Paid}
                        aria-label={label('Paid')}
                        className={cn(cellInput, 'grid cursor-pointer place-items-center')}
                        onFocus={focus('Paid')}
                        onClick={() => {
                          // Safari does not focus a button that is clicked.
                          setActive({ row: index, field: 'Paid' });
                          edit(index, { Paid: !row.Paid });
                        }}
                      >
                        <span
                          className={cn(
                            'grid size-4 place-items-center rounded border border-foreground/40',
                            row.Paid && 'border-blue-600 bg-blue-600 text-white',
                          )}
                        >
                          {row.Paid && <Check className="size-3" strokeWidth={3} />}
                        </span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className={windowStyle}>
        <div className="flex h-11 items-center gap-2 border-b px-4 font-mono text-[0.8rem]">
          <span className="font-semibold text-blue-700 dark:text-blue-400">GET</span>
          <span className="truncate">…/records/{record.id}</span>
        </div>
        <pre
          data-testid="demo-answer"
          className="overflow-x-auto py-3.5 font-mono text-[0.8rem] leading-6"
        >
          <Line>{'{'}</Line>
          <Line>{`  "id": "${record.id}",`}</Line>
          <Line>{'  "values": {'}</Line>
          {FIELD_ENTRIES.map(([field], index) => (
            <Line key={field} marked={field === active.field}>
              {`    "${field}": ${JSON.stringify(record[field] === '' ? null : record[field])}${index < FIELD_ENTRIES.length - 1 ? ',' : ''}`}
            </Line>
          ))}
          <Line>{'  }'}</Line>
          <Line>{'}'}</Line>
        </pre>
      </div>
    </div>
  );
}

function Line({ children, marked }: { children: string; marked?: boolean }) {
  return (
    <span className={cn('block w-fit min-w-full px-4', marked && 'bg-blue-500/15')}>
      {children}
    </span>
  );
}
