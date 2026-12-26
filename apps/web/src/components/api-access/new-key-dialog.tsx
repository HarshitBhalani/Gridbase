import {
  NAME_MAX_LENGTH,
  type ApiAccess,
  type CreateApiKeyInput,
  type CreatedApiKey,
} from '@gridbase/shared';
import { useMutation } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { CopyButton } from '@/components/copy-button';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';

interface NewKeyProps {
  onCreate: (key: CreateApiKeyInput) => Promise<CreatedApiKey>;
}

export function NewKeyButton({ onCreate }: NewKeyProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus />
        New API key
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {/* Closing the dialog removes this, and with it the only copy of the key. */}
          <NewKey onCreate={onCreate} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function NewKey({ onCreate, onDone }: NewKeyProps & { onDone: () => void }) {
  const id = useId();
  const create = useMutation({ mutationFn: onCreate, gcTime: 0 });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    create.mutate({
      name: String(form.get('name')),
      access: String(form.get('access')) as ApiAccess,
      expiresInDays: Number(form.get('expires')) || null,
    });
  }

  if (create.data) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <DialogHeader>
          <DialogTitle>Copy your API key</DialogTitle>
          <DialogDescription>
            It is shown only this once. Keep it on your server, and never put it in a website or app
            that others can open.
          </DialogDescription>
        </DialogHeader>
        <code className="rounded-lg border bg-muted p-2 text-xs break-all">{create.data.key}</code>
        <DialogFooter>
          <CopyButton text={create.data.key} label="Copy API key" />
          <Button size="sm" onClick={onDone}>
            Done
          </Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>New API key</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-name`}>Name</Label>
        <Input
          id={`${id}-name`}
          name="name"
          placeholder="Where it is used, such as Website"
          autoFocus
          required
          pattern=".*\S.*"
          title="Enter a name"
          maxLength={NAME_MAX_LENGTH}
          autoComplete="off"
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-access`}>Access</Label>
        <NativeSelect id={`${id}-access`} name="access" defaultValue="READ">
          <option value="READ">Read only</option>
          <option value="WRITE">Read and write</option>
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-expires`}>Expires</Label>
        <NativeSelect id={`${id}-expires`} name="expires" defaultValue="90">
          <option value="30">In 30 days</option>
          <option value="90">In 90 days</option>
          <option value="365">In 1 year</option>
          <option value="">Never</option>
        </NativeSelect>
      </div>
      {create.error && (
        <p role="alert" className="text-sm text-destructive">
          {create.error.message}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={create.isPending}>
          Create key
        </Button>
      </DialogFooter>
    </form>
  );
}
