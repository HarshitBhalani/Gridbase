/** Same drawing as icon.svg, in the colours of the page. */
export function Logo({ className = 'size-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={`shrink-0 ${className}`}>
      <rect width="32" height="32" rx="7" className="fill-primary" />
      <path d="M8 8h7v7H8zM17 8h7v7h-7zM8 17h7v7H8z" className="fill-primary-foreground" />
      <path d="M17 17h7v7h-7z" className="fill-primary-foreground" opacity=".45" />
    </svg>
  );
}
