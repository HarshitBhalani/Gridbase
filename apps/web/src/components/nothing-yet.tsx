import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface NothingYetProps {
  icon: LucideIcon;
  title: string;
  text: string;
  createLabel: string;
  onCreate: () => void;
  /** Without a table there is nothing to work with. */
  hasTable: boolean;
}

/** Says what a part of a base is for, while it is empty. */
export function NothingYet({ icon: Icon, title, text, ...props }: NothingYetProps) {
  return (
    <div className="grid flex-1 place-items-center overflow-y-auto bg-muted/60 p-6">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <Icon className="size-8 text-muted-foreground" />
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        <p className="text-muted-foreground">{text}</p>
        <Button className="mt-2" size="lg" disabled={!props.hasTable} onClick={props.onCreate}>
          {props.createLabel}
        </Button>
        {!props.hasTable && (
          <p className="text-sm text-muted-foreground">This needs a table first.</p>
        )}
      </div>
    </div>
  );
}
