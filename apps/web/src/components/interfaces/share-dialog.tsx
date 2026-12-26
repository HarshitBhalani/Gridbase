import type { InterfaceSummary } from '@gridbase/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Share2 } from 'lucide-react';
import { CopyButton } from '@/components/copy-button';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';

/** Turns the public link of an interface on and off. */
export function ShareDialog({ baseId, item }: { baseId: string; item: InterfaceSummary }) {
  const queryClient = useQueryClient();
  const share = useMutation({
    mutationFn: (shared: boolean) => api.shareInterface(item.id, shared),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['interfaces', baseId] }),
  });
  const link = item.shareToken && `${window.location.origin}/share/${item.shareToken}`;
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <Share2 />
        Share
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share “{item.name}”</DialogTitle>
          <DialogDescription>
            Published pages only. Visitors can read what a page shows, without an account. They
            never see other fields, filters or the rest of the base.
          </DialogDescription>
        </DialogHeader>
        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border p-3 font-medium">
          Anyone with the link can view
          <Switch
            // Moves right away. It goes back if that fails.
            checked={share.isPending ? share.variables : link !== null}
            disabled={share.isPending}
            onChange={(shared) => share.mutate(shared)}
          />
        </label>
        {link && (
          <>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                aria-label="Public link"
                value={link}
                onFocus={(event) => event.target.select()}
              />
              <CopyButton text={link} label="Copy link" />
            </div>
            <p className="text-muted-foreground">
              Turning this off ends the link for good. You get a new one if you share again.
            </p>
          </>
        )}
        {share.error && (
          <p role="alert" className="text-destructive">
            {share.error.message}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
