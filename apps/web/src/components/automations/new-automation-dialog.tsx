import type { TableSummary } from '@gridbase/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { NewInTableDialog } from '@/components/new-in-table-dialog';
import { api } from '@/lib/api';

export const automationPath = (baseId: string, automationId: string) =>
  `/app/bases/${baseId}/automations/${automationId}`;

interface NewAutomationDialogProps {
  baseId: string;
  /** At least one. */
  tables: TableSummary[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function NewAutomationDialog({ baseId, ...props }: NewAutomationDialogProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  return (
    <NewInTableDialog
      kind="automation"
      tableLabel="Watch the table"
      onCreate={async (input) => {
        const { id } = await api.createAutomation(input);
        await queryClient.invalidateQueries({ queryKey: ['automations', baseId] });
        router.push(automationPath(baseId, id));
      }}
      {...props}
    />
  );
}
