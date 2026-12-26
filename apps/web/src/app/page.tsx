import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-4 px-6">
      <h1 className="text-4xl font-semibold tracking-tight">Gridbase</h1>
      <p className="text-lg text-muted-foreground">
        Open-source data workspace for developers, built on PostgreSQL.
      </p>
      <div className="mt-2 flex gap-3">
        <Link href="/signup" className={buttonVariants({ size: 'lg' })}>
          Create account
        </Link>
        <Link href="/login" className={buttonVariants({ size: 'lg', variant: 'outline' })}>
          Log in
        </Link>
      </div>
    </main>
  );
}
