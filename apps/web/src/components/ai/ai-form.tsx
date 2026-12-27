import { AI_MODELS, type AiModel, type AiSettings } from '@gridbase/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { aiModels } from '@/lib/ai';
import { api } from '@/lib/api';
import { firstWorkspace } from '@/lib/bases';

interface AiFormProps {
  /** Without one, the first workspace is created. */
  workspaceId: string | undefined;
  connection: AiSettings['connection'];
}

/** Where owners enter the key with which their workspace uses Claude. */
export function AiForm({ workspaceId, connection }: AiFormProps) {
  const id = useId();
  const queryClient = useQueryClient();
  const [key, setKey] = useState('');
  const [model, setModel] = useState<AiModel>(connection?.model ?? AI_MODELS[0]);
  const change = useMutation({
    mutationFn: async (action: (workspaceId: string) => Promise<unknown>) =>
      action(workspaceId ?? (await firstWorkspace()).id),
    onSuccess: async () => {
      setKey('');
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      await queryClient.invalidateQueries({ queryKey: ['ai'] });
    },
  });

  return (
    <form
      aria-label="Connect Claude"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate((target) => api.connectAi(target, { key: key.trim() || undefined, model }));
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-key`}>Key for the Claude API</Label>
        <Input
          id={`${id}-key`}
          type="password"
          autoComplete="off"
          required={!connection}
          placeholder={connection ? `Ends in ${connection.hint}` : ''}
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
        <p className="text-muted-foreground">
          Create one at{' '}
          <a
            href="https://platform.claude.com/keys/api-keys"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4"
          >
            platform.claude.com
          </a>
          . Anthropic charges you for what the workspace uses, so set a limit there, too.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-model`}>Model</Label>
        <NativeSelect
          id={`${id}-model`}
          value={model}
          onChange={(event) => setModel(event.target.value as AiModel)}
        >
          {AI_MODELS.map((value) => (
            <option key={value} value={value}>
              {aiModels[value]}
            </option>
          ))}
        </NativeSelect>
      </div>
      {change.error && (
        <p role="alert" className="text-destructive">
          {change.error.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={change.isPending || (connection?.model === model && !key.trim())}
        >
          {change.isPending ? 'Checking…' : connection ? 'Save' : 'Connect'}
        </Button>
        {connection && (
          <Button
            type="button"
            variant="ghost"
            disabled={change.isPending}
            onClick={() => change.mutate(api.disconnectAi)}
          >
            Remove the key
          </Button>
        )}
      </div>
    </form>
  );
}
