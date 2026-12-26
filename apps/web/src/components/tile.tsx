import { Table2 } from 'lucide-react';
import { tintOf } from '@/lib/tints';
import { cn } from '@/lib/utils';

const sizes = {
  sm: 'size-6 rounded-md text-[0.65rem] [&_svg]:size-3.5',
  lg: 'size-11 rounded-lg text-sm [&_svg]:size-5',
};

/** A coloured square with the first letters of a name, or a table icon. */
export function Tile({
  id,
  name,
  table = false,
  size = 'lg',
}: {
  id: string;
  name: string;
  table?: boolean;
  size?: keyof typeof sizes;
}) {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...name];
  return (
    <span
      aria-hidden
      className={cn('grid shrink-0 place-items-center font-semibold', sizes[size], tintOf(id))}
    >
      {table ? <Table2 /> : letters.slice(0, 2).join('')}
    </span>
  );
}
