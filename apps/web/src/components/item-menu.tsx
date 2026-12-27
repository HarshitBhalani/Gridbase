'use client';

import { TRASH_DAYS } from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { ChevronDown, MoreHorizontal } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { NameDialog } from '@/components/name-dialog';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface ItemMenuProps {
  kind:
    | 'workspace'
    | 'base'
    | 'table'
    | 'field'
    | 'view'
    | 'interface'
    | 'page'
    | 'form'
    | 'automation';
  name: string;
  /** Whether the role of the person allows to rename and delete this. `actions` stay without it. */
  canChange?: boolean;
  /** What else is lost when this is deleted. */
  deleteWarning: string;
  /** Either a plain rename, or a dialog of its own for things with more to edit. */
  onRename?: (name: string) => Promise<unknown>;
  editDialog?: (open: boolean, onOpenChange: (open: boolean) => void) => ReactNode;
  /** More menu entries, shown between edit and delete. */
  actions?: { label: string; disabled?: boolean; onSelect: () => void }[];
  onDelete: () => Promise<unknown>;
  /** For places where the menu belongs to the name next to it. */
  chevron?: boolean;
}

const inTrash: ItemMenuProps['kind'][] = ['base', 'table', 'field'];

/** Edit and delete actions for a workspace, base, table or field. */
export function ItemMenu({
  kind,
  name,
  canChange = true,
  deleteWarning,
  onRename,
  editDialog,
  actions = [],
  onDelete,
  chevron,
}: ItemMenuProps) {
  const [dialog, setDialog] = useState<'edit' | 'delete'>();
  const toggleEdit = (open: boolean) => setDialog(open ? 'edit' : undefined);
  const remove = useMutation({ mutationFn: onDelete, onSuccess: () => setDialog(undefined) });
  if (!canChange && actions.length === 0) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={`Options for ${name}`} />}
        >
          {chevron ? <ChevronDown /> : <MoreHorizontal />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align={chevron ? 'start' : 'end'} className="w-auto min-w-40">
          {canChange && (
            <DropdownMenuItem onClick={() => setDialog('edit')}>
              {editDialog ? 'Edit' : 'Rename'}
            </DropdownMenuItem>
          )}
          {actions.map(({ label, disabled, onSelect }) => (
            <DropdownMenuItem key={label} disabled={disabled} onClick={onSelect}>
              {label}
            </DropdownMenuItem>
          ))}
          {canChange && (
            <DropdownMenuItem variant="destructive" onClick={() => setDialog('delete')}>
              Delete
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {editDialog?.(dialog === 'edit', toggleEdit)}
      {onRename && (
        <NameDialog
          open={dialog === 'edit'}
          onOpenChange={toggleEdit}
          title={`Rename ${kind}`}
          submitLabel="Rename"
          initialName={name}
          onSubmit={onRename}
        />
      )}
      <AlertDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => setDialog(open ? 'delete' : undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteWarning}{' '}
              {inTrash.includes(kind)
                ? `You can bring it back from the trash for ${TRASH_DAYS} days.`
                : 'This cannot be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {remove.error && (
            <p role="alert" className="text-sm text-destructive">
              {remove.error.message}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Delete {kind}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
