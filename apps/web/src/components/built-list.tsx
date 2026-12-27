import type { FormDetail, InterfaceSummary, TableSummary } from '@gridbase/shared';
import { ExternalLink } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { buttonVariants } from '@/components/ui/button';

interface FormListProps {
  forms: FormDetail[];
  tables: TableSummary[];
}

/** The forms of a base, for people who can only use them. */
export function FormList({ forms, tables }: FormListProps) {
  return (
    <BuiltList
      title="Forms"
      text={
        forms.length === 0
          ? 'No forms yet. Owners and creators can make one.'
          : 'Answers to these forms become records. Only owners and creators can change them.'
      }
      items={forms.map(({ id, name, tableId, token }) => ({
        id,
        name,
        note: `Answers go to ${tables.find((table) => table.id === tableId)?.name ?? 'a table'}`,
        href: token && `/form/${token}`,
      }))}
    />
  );
}

/** The interfaces of a base, for people who can only use them. */
export function InterfaceList({ interfaces }: { interfaces: InterfaceSummary[] }) {
  return (
    <BuiltList
      title="Interfaces"
      text={
        interfaces.length === 0
          ? 'No interfaces yet. Owners and creators can make one.'
          : 'Pages with numbers, charts and lists. Only owners and creators can change them.'
      }
      items={interfaces.map(({ id, name, pages }) => ({
        id,
        name,
        note: pages.length === 1 ? '1 page' : `${pages.length} pages`,
        href: `/app/interfaces/${id}`,
      }))}
    />
  );
}

interface BuiltListProps {
  title: string;
  text: string;
  /** Without an address, it is closed. */
  items?: { id: string; name: string; note: string; href: string | null }[];
}

export function BuiltList({ title, text, items = [] }: BuiltListProps) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-5 py-8 sm:px-8 sm:py-10">
        <PageHeader title={title} />
        <p className="text-muted-foreground">{text}</p>
        {items.length > 0 && (
          <ul aria-label={title} className="divide-y rounded-xl border bg-card">
            {items.map(({ id, name, note, href }) => (
              <li key={id} className="flex items-center gap-4 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{name}</p>
                  <p className="truncate text-sm text-muted-foreground">{note}</p>
                </div>
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    aria-label={`Open ${name}`}
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  >
                    <ExternalLink />
                    Open
                  </a>
                ) : (
                  <span className="text-sm text-muted-foreground">Closed</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
