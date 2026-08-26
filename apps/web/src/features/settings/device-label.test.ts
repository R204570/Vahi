import { describe, expect, it } from 'vitest';
import { shortUserAgent } from './device-label.ts';

/**
 * The device list is the one screen where a user is asked to spot an intruder.
 * If Edge on Windows reads as "Safari on macOS", their own session looks
 * foreign and a real one looks familiar — the mistake runs in both directions.
 */
describe('shortUserAgent', () => {
  it('reads Chrome on Windows, past the Mozilla and Safari claims', () => {
    expect(
      shortUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ),
    ).toBe('Chrome on Windows');
  });

  it('picks Edge out, which also claims to be Chrome and Safari', () => {
    expect(
      shortUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      ),
    ).toBe('Edge on Windows');
  });

  it('calls real Safari Safari — it is the only one without a Chrome token', () => {
    expect(
      shortUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
      ),
    ).toBe('Safari on macOS');
  });

  it('reads Firefox on Linux', () => {
    expect(shortUserAgent('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe(
      'Firefox on Linux',
    );
  });

  it('reads an iPhone as iOS, not macOS', () => {
    expect(
      shortUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari on iOS');
  });

  it('reads Android', () => {
    expect(
      shortUserAgent(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome on Android');
  });

  it('says something honest when the agent is missing or unrecognised', () => {
    expect(shortUserAgent(null)).toBe('Unknown device');
    expect(shortUserAgent('')).toBe('Unknown device');
    expect(shortUserAgent('curl/8.4.0')).toBe('Browser');
  });
});
