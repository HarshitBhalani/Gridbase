'use client';

import type { AiSettings } from '@gridbase/shared';
import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { QueryState } from '@/components/query-state';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { aiModels, useAi } from '@/lib/ai';
import { AiForm } from './ai-form';

/** How a workspace uses Claude. Owners can change it. */
export function AiDialog({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  const query = useAi(open ? workspaceId : undefined);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" />}>
        <Sparkles />
        AI
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>AI</DialogTitle>
          <DialogDescription>
            Claude, the AI of Anthropic, can make the tables of a new base from a description, and
            fill in a field for many records. Everyone who can change records here can use it. What
            they write for it and the fields they choose are sent to Anthropic.
          </DialogDescription>
        </DialogHeader>
        <QueryState query={query}>
          {(settings) => <Settings workspaceId={workspaceId} {...settings} />}
        </QueryState>
      </DialogContent>
    </Dialog>
  );
}

function Settings({ workspaceId, connection, canChange }: AiSettings & { workspaceId: string }) {
  if (canChange) {
    // Starts again when the key is removed.
    return <AiForm key={String(!connection)} workspaceId={workspaceId} connection={connection} />;
  }
  return (
    <p>
      {connection
        ? `This workspace uses ${aiModels[connection.model].split(':')[0]}.`
        : 'It is not set up yet. An owner of the workspace has to enter a key.'}
    </p>
  );
}
