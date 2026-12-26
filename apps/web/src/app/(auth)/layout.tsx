export default function AuthLayout({ children }: LayoutProps<'/'>) {
  return <main className="grid min-h-dvh place-items-center px-6 py-12">{children}</main>;
}
