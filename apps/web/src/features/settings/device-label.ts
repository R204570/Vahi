/**
 * A user agent string is unreadable and mostly untrue — every browser still
 * claims to be Mozilla, and Edge claims to be Chrome claiming to be Safari.
 *
 * This exists so someone scanning their signed-in devices can answer one
 * question: do I recognise this? That needs the browser and the platform and
 * nothing else. Order matters below, because the claims are nested: Edge must
 * be tested before Chrome, and Chrome before Safari, or everything reads as
 * Safari.
 */
export function shortUserAgent(agent: string | null): string {
  if (!agent) return 'Unknown device';

  const browser =
    /Edg\//.test(agent) ? 'Edge'
    : /Chrome\//.test(agent) ? 'Chrome'
    : /Safari\//.test(agent) && !/Chrome/.test(agent) ? 'Safari'
    : /Firefox\//.test(agent) ? 'Firefox'
    : 'Browser';

  // iPhone and iPad before Mac, and Android before Linux: an iPhone says
  // "like Mac OS X" and an Android says "Linux", so testing the desktop
  // platforms first labels every phone as the desktop it is imitating.
  const platform =
    /Windows/.test(agent) ? 'Windows'
    : /iPhone|iPad/.test(agent) ? 'iOS'
    : /Android/.test(agent) ? 'Android'
    : /Macintosh|Mac OS/.test(agent) ? 'macOS'
    : /Linux/.test(agent) ? 'Linux'
    : '';

  return platform ? `${browser} on ${platform}` : browser;
}
