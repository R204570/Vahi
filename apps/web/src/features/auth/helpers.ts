/**
 * Zod issues in the shape the fields expect. The same schemas run on the server
 * (TR-5.2), so a rule cannot be stricter in one place than the other — but
 * validating here too means the user is told before a round trip.
 */
export function fieldErrors(
  issues: readonly { path: PropertyKey[]; message: string }[],
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.join('.') || '_';
    (result[key] ??= []).push(issue.message);
  }
  return result;
}

/**
 * Where the user was headed before being asked to sign in. Read once and
 * cleared, so a later visit to the sign-in page does not bounce them somewhere
 * they no longer meant to go.
 */
export function consumeIntendedPath(): string {
  try {
    const path = sessionStorage.getItem('vahi.after-sign-in');
    sessionStorage.removeItem('vahi.after-sign-in');
    // Same-origin paths only. An open redirect here would let a phishing link
    // send someone off-site the instant after they typed their password.
    return path && path.startsWith('/') && !path.startsWith('//') ? path : '/app';
  } catch {
    return '/app';
  }
}
