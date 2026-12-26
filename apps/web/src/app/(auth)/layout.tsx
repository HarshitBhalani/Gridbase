import Link from 'next/link';

export default function AuthLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center px-[max(1rem,5vw)]">
        <Link href="/" className="font-semibold tracking-tight">
          Gridbase
        </Link>
      </header>
      <main className="grid grow place-items-center px-6 pt-6 pb-20">{children}</main>
    </div>
  );
}
