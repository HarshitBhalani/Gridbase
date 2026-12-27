import type { ReactNode } from 'react';
import { QueryState } from '@/components/query-state';
import { useAi } from '@/lib/ai';
import { AiForm } from './ai-form';

interface WithAiProps {
  /** Undefined for people who have no workspace yet. */
  workspaceId: string | undefined;
  children: ReactNode;
}

/** Shows its content once the workspace has a key for Claude, and asks for one before. */
export function WithAi({ workspaceId, children }: WithAiProps) {
  const query = useAi(workspaceId);
  if (!workspaceId) return <Connect workspaceId={workspaceId} />;
  return (
    <QueryState query={query}>
      {({ connection, canChange }) => {
        if (connection) return children;
        if (canChange) return <Connect workspaceId={workspaceId} />;
        return <p>This needs a key for Claude. An owner of the workspace has to enter it first.</p>;
      }}
    </QueryState>
  );
}

function Connect({ workspaceId }: Pick<WithAiProps, 'workspaceId'>) {
  return (
    <div className="flex flex-col gap-4 rounded-lg border p-4 text-sm">
      <p>
        This is done by Claude, the AI of Anthropic. Connect it once with a key of your own.
        Everyone who can change records in the workspace can use it then.
      </p>
      <AiForm workspaceId={workspaceId} connection={null} />
    </div>
  );
}
