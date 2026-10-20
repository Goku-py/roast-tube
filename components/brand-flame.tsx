/**
 * The brand flame, inlined so the header and footer wordmark match the browser-tab icon
 * (`app/icon.svg`) exactly — same gradient, same shape, no emoji substitution. The two
 * instances share the gradient id; both defs are identical, so the first wins harmlessly.
 */
export function BrandFlame({ className }: { className?: string }): React.ReactElement {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="flame" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#c2410c" />
          <stop offset="0.55" stopColor="#ea580c" />
          <stop offset="1" stopColor="#fb923c" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="#fff7ed" />
      <path
        fill="url(#flame)"
        d="M32 7c2 6.6-1.5 10.2-5.6 14.2C22.3 25.4 18.5 30.3 18.5 37c0 9.6 6.1 16.5 13.5 16.5S45.5 46.6 45.5 37c0-6.7-3.8-11.6-7.9-15.8C33.5 17.2 30 13.6 32 7z"
      />
      <path
        fill="#fcd34d"
        d="M32 25.5c1 3.3-.8 5.1-2.8 7.1-2 2-3.7 4.4-3.7 7.7 0 4.3 2.8 7.5 6.5 7.5s6.5-3.2 6.5-7.5c0-3.3-1.7-5.7-3.7-7.7-2-2-3.8-3.8-2.8-7.1z"
      />
    </svg>
  );
}
