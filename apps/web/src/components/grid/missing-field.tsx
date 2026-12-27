import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import type { FieldFormValue } from './field-dialog';
import type { OpenView } from './open-view';

interface MissingFieldProps {
  view: OpenView;
  text: string;
  field: FieldFormValue;
}

/** For views that cannot show a table before it has a certain field. */
export function MissingField({ view, text, field }: MissingFieldProps) {
  const add = useMutation({ mutationFn: () => view.fieldActions.create(field) });
  return (
    <div className="grid flex-1 place-items-center bg-muted/60 p-6">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <p className="text-muted-foreground">{text}</p>
        {view.can.build ? (
          <Button size="lg" disabled={add.isPending} onClick={() => add.mutate()}>
            Add the field “{field.name}”
          </Button>
        ) : (
          <p>Ask someone who can change this table to add one.</p>
        )}
        {add.error && (
          <p role="alert" className="text-sm text-destructive">
            {add.error.message}
          </p>
        )}
      </div>
    </div>
  );
}
