'use client';

import type { HomeBase } from '@gridbase/shared';
import { FileSpreadsheet, LayoutTemplate, Sparkles, Table2 } from 'lucide-react';
import { useState } from 'react';
import { BaseList } from '@/components/home/base-list';
import { useNewBase } from '@/components/home/new-base';
import { TEMPLATES } from '@/components/home/templates';
import { PageHeader } from '@/components/page-header';
import { QueryState } from '@/components/query-state';
import { NativeSelect } from '@/components/ui/native-select';
import { useBases } from '@/lib/bases';
import { tintAt } from '@/lib/tints';
import { cn } from '@/lib/utils';

const STARTS = [
  {
    start: 'ai',
    title: 'Describe what you need',
    text: 'AI makes the tables for it',
    icon: Sparkles,
  },
  {
    start: TEMPLATES[0]!.name,
    title: 'Start with a template',
    text: 'Projects, contacts, inventory and more',
    icon: LayoutTemplate,
  },
  {
    start: 'csv',
    title: 'Import a CSV file',
    text: 'Bring data from Excel or Google Sheets',
    icon: FileSpreadsheet,
  },
  { start: 'blank', title: 'Start from scratch', text: 'An empty table to fill', icon: Table2 },
];

const DAY = 86_400_000;
const PERIODS = [
  { name: 'Opened anytime', days: Infinity },
  { name: 'Opened today', days: 1 },
  { name: 'Opened in the last 7 days', days: 7 },
  { name: 'Opened in the last 30 days', days: 30 },
];

function openedWithin({ openedAt }: HomeBase, days: number, now: number) {
  if (days === Infinity) return true;
  if (!openedAt) return false;
  if (days === 1) return new Date(openedAt).toDateString() === new Date(now).toDateString();
  return now - Date.parse(openedAt) < days * DAY;
}

export default function HomePage() {
  const { query } = useBases();
  const openNewBase = useNewBase();
  const [days, setDays] = useState(Infinity);
  const now = query.dataUpdatedAt;

  return (
    <>
      <PageHeader title="Home" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STARTS.map(({ start, title, text, icon: Icon }, index) => (
          <button
            key={start}
            type="button"
            onClick={() => openNewBase({ start })}
            className="flex cursor-pointer items-start gap-3 rounded-xl border bg-card p-4 text-left transition-shadow outline-none hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50 dark:hover:bg-accent"
          >
            <span
              className={cn('grid size-8 shrink-0 place-items-center rounded-lg', tintAt(index))}
            >
              <Icon className="size-4" />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium">{title}</span>
              <span className="text-sm text-muted-foreground">{text}</span>
            </span>
          </button>
        ))}
      </div>
      <QueryState query={query}>
        {(bases) => (
          <BaseList
            bases={bases.filter((base) => openedWithin(base, days, now))}
            now={now}
            empty={
              bases.length === 0
                ? 'No bases yet. Create the first one above.'
                : 'No bases were opened in this time.'
            }
          >
            <NativeSelect
              aria-label="When opened"
              className="w-auto"
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
            >
              {PERIODS.map((period) => (
                <option key={period.name} value={period.days}>
                  {period.name}
                </option>
              ))}
            </NativeSelect>
          </BaseList>
        )}
      </QueryState>
    </>
  );
}
