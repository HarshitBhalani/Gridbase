import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  /** Stands right after the title. */
  menu?: ReactNode;
  children?: ReactNode;
}

export function PageHeader({ title, menu, children }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 items-center gap-1.5">
        <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
        {menu}
      </div>
      {children && <div className="flex gap-2">{children}</div>}
    </div>
  );
}
