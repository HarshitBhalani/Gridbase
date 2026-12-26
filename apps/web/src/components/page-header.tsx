import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  /** The pages above this one, outermost first. */
  path?: { href: string; name: string }[];
  children?: ReactNode;
}

export function PageHeader({ title, path = [], children }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        {path.length > 0 && (
          <nav
            aria-label="Path"
            className="mb-1.5 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground"
          >
            {path.map(({ href, name }, index) => (
              <Fragment key={href}>
                {index > 0 && <span aria-hidden>/</span>}
                <Link href={href} className="truncate underline-offset-4 hover:underline">
                  {name}
                </Link>
              </Fragment>
            ))}
          </nav>
        )}
        <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
      </div>
      <div className="flex gap-2">{children}</div>
    </div>
  );
}
