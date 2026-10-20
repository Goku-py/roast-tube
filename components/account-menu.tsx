/**
 * The header's account slot.
 *
 * Signed out, it is a plain Sign in link (direct to Google when the deployment is configured).
 * Signed in, it is the visitor's Google picture, which opens a native popover — light dismiss, no
 * client JavaScript — holding the account card and the POST sign-out.
 */

type AccountMenuProps = {
  signedIn: boolean;
  name: string | null;
  picture: string | null;
  /** Without Google credentials the link explains itself on /scan instead of answering 503. */
  configured: boolean;
};

const LINK_CLASS = 'text-sm font-semibold text-muted transition-colors hover:text-ink';
const ITEM_CLASS =
  'block w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm font-semibold text-muted transition-colors hover:bg-tint hover:text-ink';

function Avatar({
  name,
  picture,
  className,
}: {
  name: string | null;
  picture: string | null;
  className: string;
}): React.ReactElement {
  if (picture !== null) {
    return (
      // Google serves the picture from lh3.googleusercontent.com; referrerPolicy is what its docs ask for.
      <img
        src={picture}
        alt=""
        width={32}
        height={32}
        referrerPolicy="no-referrer"
        className={`${className} rounded-full border border-rule object-cover`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${className} flex items-center justify-center rounded-full bg-tint text-sm font-semibold text-ink`}
    >
      {name?.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

export function AccountMenu({
  signedIn,
  name,
  picture,
  configured,
}: AccountMenuProps): React.ReactElement {
  if (!signedIn) {
    return (
      <a href={configured ? '/api/auth/google' : '/scan'} className={LINK_CLASS}>
        Sign in
      </a>
    );
  }

  return (
    <>
      <button
        type="button"
        popoverTarget="account-popover"
        aria-label="Account menu"
        className="flex rounded-full transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vermilion"
      >
        <Avatar name={name} picture={picture} className="h-8 w-8" />
      </button>

      <div
        id="account-popover"
        popover="auto"
        className="fixed inset-auto right-4 top-20 bottom-auto left-auto m-0 w-64 rounded-xl border border-rule bg-paper p-2 shadow-lg"
      >
        <details>
          <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:bg-tint hover:text-ink [&::-webkit-details-marker]:hidden">
            Account
            <span aria-hidden="true" className="text-xs">
              ▾
            </span>
          </summary>
          {/* Translucent stack over the drawer so the Google identity reads as a card, not a form. */}
          <div className="mt-1 flex items-center gap-3 rounded-lg border border-rule bg-white/60 p-3 backdrop-blur-sm">
            <Avatar name={name} picture={picture} className="h-10 w-10 shrink-0" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{name ?? 'Google account'}</p>
              <p className="text-xs text-muted">Signed in with Google</p>
            </div>
          </div>
        </details>

        <form action="/api/auth/signout" method="post">
          <button type="submit" className={ITEM_CLASS}>
            Log out
          </button>
        </form>
      </div>
    </>
  );
}
