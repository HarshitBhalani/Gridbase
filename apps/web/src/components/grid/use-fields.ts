import type { Field, TableWithViews } from '@gridbase/shared';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { FieldFormValue } from './field-dialog';
import type { TableEditor } from './table-editor';

/** Changes to the columns of a table. Order and width show at once. */
export function useFields(
  table: TableWithViews,
  editor: TableEditor,
  onError: (message: string) => void,
) {
  const queryClient = useQueryClient();
  const queryKey = ['table', table.id];

  const reload = () => queryClient.invalidateQueries({ queryKey });

  async function change(fields: Field[], save: () => Promise<unknown>) {
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<TableWithViews>(queryKey, (data) => data && { ...data, fields });
    try {
      await save();
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Something went wrong. Try again.');
      await reload();
    }
  }

  return {
    reload,
    create: async ({ choices, ...field }: FieldFormValue) => {
      await api.createField(table.id, {
        ...field,
        choices: choices.map(({ name }) => ({ name })),
      });
      await reload();
    },
    update: async (field: Field, { name, choices }: FieldFormValue) => {
      await api.updateField(field.id, {
        name,
        choices: field.type === 'SELECT' ? choices : undefined,
      });
      if (field.choices.some(({ id }) => !choices.some((choice) => choice.id === id))) {
        // Cells that used the removed choice are empty now.
        editor.clearHistory();
        editor.reload();
      }
      await reload();
    },
    remove: async (field: Field) => {
      await api.remove('fields', field.id);
      editor.clearHistory();
      await reload();
    },
    resize: (field: Field, width: number) =>
      change(
        table.fields.map((other) => (other.id === field.id ? { ...other, width } : other)),
        () => api.updateField(field.id, { width }),
      ),
    /** Moves a field so that it ends up at `index`. */
    move: (field: Field, index: number) => {
      const fields = table.fields.filter((other) => other.id !== field.id);
      fields.splice(index, 0, field);
      return change(fields, () =>
        api.reorderFields(
          table.id,
          fields.map(({ id }) => id),
        ),
      );
    },
  };
}
