import { hasChoices, isComputed, type Field, type TableWithViews } from '@gridbase/shared';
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
  /** Other tables can have fields that read this one, or are the other side of a link. */
  const reloadAll = () => queryClient.invalidateQueries({ queryKey: ['table'] });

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
    table,
    reload,
    create: async ({ choices, ...field }: FieldFormValue) => {
      const { type } = await api.createField(table.id, {
        ...field,
        choices: choices.map(({ name }) => ({ name })),
      });
      // The records on screen do not have the new values yet.
      if (isComputed(type)) editor.reload();
      await reloadAll();
    },
    update: async (field: Field, { name, choices, options }: FieldFormValue) => {
      const withChoices = hasChoices(field.type);
      await api.updateField(field.id, {
        name,
        choices: withChoices ? choices : undefined,
        options,
      });
      if (field.choices.some(({ id }) => !choices.some((choice) => choice.id === id))) {
        // Cells that used the removed choice are empty now.
        editor.clearHistory();
      }
      // Other fields can be worked out from the names of choices, and from what the options say.
      if (withChoices || options) editor.reload();
      await reloadAll();
    },
    remove: async (field: Field) => {
      await api.remove('fields', field.id);
      editor.clearHistory();
      // What was worked out from it is empty now.
      editor.reload();
      await reloadAll();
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
