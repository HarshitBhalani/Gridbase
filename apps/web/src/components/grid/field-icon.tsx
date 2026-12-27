import type { FieldType } from '@gridbase/shared';
import { kindOf, type OfSomeKind } from './field-kinds';

/** Give it the field where there is one: an email address has another icon than other texts. */
export function FieldIcon(props: { field: OfSomeKind } | { type: FieldType }) {
  const Icon = kindOf('field' in props ? props.field : props).icon;
  return <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
}
