import Link from 'next/link';
import { Logo } from '@/components/logo';

export default function AuthLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-dvh flex-col bg-muted">
      <header className="flex h-16 items-center px-[max(1rem,5vw)]">
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <Logo className="size-7" />
          Gridbase
        </Link>
      </header>
      <main className="grid grow place-items-center px-4 pt-4 pb-24">
        <div className="w-full max-w-md rounded-2xl border bg-card p-7 shadow-sm sm:p-9">
          {children}
        </div>
      </main>
    </div>
  );
}
