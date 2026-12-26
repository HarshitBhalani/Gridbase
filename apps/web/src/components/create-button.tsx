'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';
import { NameDialog } from '@/components/name-dialog';
import { Button } from '@/components/ui/button';

interface CreateButtonProps {
  kind: 'workspace' | 'base' | 'table';
  onCreate: (name: string) => Promise<unknown>;
}

export function CreateButton({ kind, onCreate }: CreateButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus />
        New {kind}
      </Button>
      <NameDialog
        open={open}
        onOpenChange={setOpen}
        title={`New ${kind}`}
        submitLabel={`Create ${kind}`}
        onSubmit={onCreate}
      />
    </>
  );
}
