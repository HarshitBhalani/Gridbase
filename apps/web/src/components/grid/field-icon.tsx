import type { FieldType } from '@gridbase/shared';
import { Calendar, CircleChevronDown, Hash, Paperclip, SquareCheck, Type } from 'lucide-react';

const icons = {
  TEXT: Type,
  NUMBER: Hash,
  DATE: Calendar,
  CHECKBOX: SquareCheck,
  SELECT: CircleChevronDown,
  FILES: Paperclip,
};

export function FieldIcon({ type }: { type: FieldType }) {
  const Icon = icons[type];
  return <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
}
