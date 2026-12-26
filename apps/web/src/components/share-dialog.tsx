import { useMutation } from '@tanstack/react-query';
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

interface ShareDialogProps {
  name: string;
  /** What people with the link can do. */
  description: string;
  /** Next to the switch. */
  label: string;
  /** Where the link leads. Null while nothing is shared. */
  path: string | null;
  onShare: (shared: boolean) => Promise<unknown>;
}

/** Turns a public link on and off. */
export function ShareDialog({ name, description, label, path, onShare }: ShareDialogProps) {
  const share = useMutation({ mutationFn: onShare });
  const link = path && window.location.origin + path;
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <Share2 />
        Share
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share “{name}”</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border p-3 font-medium">
          {label}
          <Switch
            // Moves right away. It goes back if that fails.
            checked={share.isPending ? share.variables : link !== null}
            disabled={share.isPending}
            onChange={(shared) => share.mutate(shared)}
          />
        </label>
        {link && (
          <>
            <LinkField label="Public link" link={link} />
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

export function LinkField({ label, link }: { label: string; link: string }) {
  return (
    <div className="flex items-center gap-2">
      <Input readOnly aria-label={label} value={link} onFocus={(event) => event.target.select()} />
      <CopyButton text={link} label="Copy link" />
    </div>
  );
}
