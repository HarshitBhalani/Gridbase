import type { TableSummary } from '@gridbase/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { NewInTableDialog } from '@/components/new-in-table-dialog';
import { api } from '@/lib/api';

export const formPath = (baseId: string, formId: string) => `/app/bases/${baseId}/forms/${formId}`;

interface NewFormDialogProps {
  baseId: string;
  /** At least one. */
  tables: TableSummary[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function NewFormDialog({ baseId, ...props }: NewFormDialogProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  return (
    <NewInTableDialog
      kind="form"
      tableLabel="Answers go to the table"
      onCreate={async (input) => {
        const { id } = await api.createForm(input);
        await queryClient.invalidateQueries({ queryKey: ['forms', baseId] });
        router.push(formPath(baseId, id));
      }}
      {...props}
    />
  );
}
