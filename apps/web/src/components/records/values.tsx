import type { FieldOptions, Reference } from '@gridbase/shared';
import { ExternalLink, Mail, Phone } from 'lucide-react';
import type { ReactNode } from 'react';
import { addressOf } from '@/lib/addresses';
import { tintOf } from '@/lib/tints';
import { cn } from '@/lib/utils';

/** More than this many chips never fit on one line. */
const PER_LINE = 25;

interface ChipsProps<T> {
  items: T[];
  /** How many lines of text fit. */
  lines: number;
  draw: (item: T) => ReactNode;
}

/** Several small things next to each other. Those without room are cut off. */
export function Chips<T>({ items, lines, draw }: ChipsProps<T>) {
  // Four lines of text are as high as three of chips.
  const rows = Math.ceil(lines * 0.75);
  return (
    <span
      className={cn(
        'flex max-w-full min-w-0 gap-x-1 gap-y-0.5 overflow-hidden *:shrink-0',
        lines > 1 && 'flex-wrap',
      )}
      style={lines > 1 ? { maxHeight: `${rows * 1.5 - 0.125}rem` } : undefined}
    >
      {items.slice(0, rows * PER_LINE).map(draw)}
    </span>
  );
}

export function ChoiceChip({ name, tint }: { name: string; tint: string }) {
  return (
    <span
      className={cn(
        'inline-block h-5.5 max-w-full truncate rounded-full px-2.5 align-middle text-[0.8rem] leading-5.5',
        tint,
      )}
    >
      {name}
    </span>
  );
}

/** The name of a linked record. */
export function RecordName({ name }: { name: string }) {
  return (
    <span className="inline-block h-5.5 max-w-full truncate rounded-md border bg-background px-1.5 align-middle text-[0.8rem] leading-5">
      {name || 'Unnamed record'}
    </span>
  );
}

export function Person({ person: { id, name } }: { person: Reference }) {
  return (
    <span className="flex max-w-full min-w-0 items-center gap-1.5">
      <span
        aria-hidden
        className={cn(
          'grid size-5 shrink-0 place-items-center rounded-full text-[0.65rem] font-semibold uppercase',
          tintOf(id),
        )}
      >
        {[...name.trim()][0]}
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
}

const STAR = 'l3.1 6.3 6.9 1-5 4.9 1.2 6.9-6.2-3.3-6.2 3.3 1.2-6.9-5-4.9 6.9-1z';
const STAR_SIZE = 24;
const starsFrom = (first: number, count: number) =>
  Array.from({ length: count }, (_, index) => `M${(first + index) * STAR_SIZE + 12} 2${STAR}`);

/** One small drawing for all of them, because a grid shows many. */
export function Stars({ value, max }: { value: number; max: number }) {
  return (
    <svg
      role="img"
      aria-label={`${value} of ${max}`}
      viewBox={`0 0 ${max * STAR_SIZE} ${STAR_SIZE}`}
      width={max * 16}
      height={16}
      strokeWidth={2}
      strokeLinejoin="round"
      className="shrink-0 stroke-current text-amber-500 dark:text-amber-400"
    >
      <path d={starsFrom(0, value).join('')} className="fill-current" />
      <path d={starsFrom(value, max - value).join('')} fill="none" className="opacity-40" />
    </svg>
  );
}

const icons = { url: ExternalLink, email: Mail, phone: Phone };

interface OpenAddressProps {
  format: FieldOptions['format'];
  text: string;
  className?: string;
  /** Leaves it out of the order of the Tab key, where something else has the focus. */
  tabIndex?: number;
}

/** A small link next to a text: opens the page, or starts an email or a call. */
export function OpenAddress({ format, text, className, tabIndex }: OpenAddressProps) {
  const address = addressOf(format, text);
  if (!address) return null;
  const Icon = icons[format as keyof typeof icons];
  return (
    <a
      {...outside}
      href={address.href}
      aria-label={address.label}
      title={address.label}
      tabIndex={tabIndex}
      className={cn(
        // Above whatever makes the whole row or card clickable.
        'relative grid size-5 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5" />
    </a>
  );
}

/** For links to addresses that people have entered. */
export const outside = {
  target: '_blank',
  rel: 'noopener noreferrer',
  draggable: false,
  // Not a click on the cell, row or card around it.
  onClick: (event: { stopPropagation: () => void }) => event.stopPropagation(),
};
