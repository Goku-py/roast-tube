/**
 * A sign-in attempt that did not land says so with reader-facing copy.
 *
 * Shared by the landing page and the scan page, because both can arrive with an `?auth=`
 * marker — the callback borrows them, and so does the scan endpoint when it finds a dead
 * session. The map owns the copy; the routes only carry the codes.
 */

const AUTH_NOTICES: Record<string, string> = {
  'reconnect-required':
    'Your Google connection expired or was revoked. Connect again to carry on.',
  denied: 'You closed the Google permission screen, so nothing was connected.',
  'scope-rejected':
    'Google did not grant the YouTube read-only access this report needs, so nothing was connected. Try connecting again and keep every permission checked.',
  'missing-code':
    'Google did not return an authorization after the permission screen, so nothing was connected. Try again in a moment.',
  'temporarily-unavailable':
    'Google could not be reached, so nothing was connected. Try again in a moment.',
};

export function AuthNotice({ auth }: { auth: string | string[] | undefined | null }): React.ReactElement | null {
  const raw = Array.isArray(auth) ? auth[0] : auth;
  const notice = typeof raw === 'string' ? (AUTH_NOTICES[raw] ?? null) : null;
  if (notice === null) return null;

  return (
    <div role="status" className="border-b border-rule bg-tint">
      <p className="mx-auto max-w-7xl px-5 py-3 text-sm font-medium text-ink sm:px-6 lg:px-8">
        {notice}
      </p>
    </div>
  );
}
