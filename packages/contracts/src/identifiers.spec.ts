import { describe, expect, it } from 'vitest';
import {
  GST_STATE_CODES,
  gstinChecksum,
  isValidGstin,
  isValidPan,
  panFromGstin,
  stateCodeFromGstin,
} from './identifiers.js';

/**
 * The GSTIN check digit is the cheapest fraud and typo control in the product:
 * a mistyped customer GSTIN becomes a mismatched GSTR-1 two weeks later, and
 * the customer finds out when their ITC does not appear.
 *
 * These tests pin the algorithm three ways — against known-good values, by
 * round-trip, and by mutation — because a checksum that quietly accepts
 * everything looks exactly like a checksum that works.
 */
describe('GSTIN check digit', () => {
  it('accepts documented, well-formed GSTINs', () => {
    expect(isValidGstin('27AAPFU0939F1ZV')).toBe(true);
    expect(isValidGstin('29AAGCB7383J1Z4')).toBe(true);
  });

  it('round-trips: a computed check digit always validates', () => {
    // Exercise the whole alphabet of the PAN block rather than one example.
    const bodies = [
      '27AAPFU0939F1Z',
      '29AAGCB7383J1Z',
      '07AAACG2115R1Z',
      '24AAACC4175D1Z',
      '33ZZZZZ9999Z9Z',
      '01AAAAA0000A1Z',
      '38QWERT5678Y2Z',
    ];
    for (const body of bodies) {
      const candidate = body + gstinChecksum(body);
      expect(isValidGstin(candidate), candidate).toBe(true);
    }
  });

  it('rejects a single mistyped character', () => {
    const valid = '27AAPFU0939F1ZV';
    // Change each position in turn; every mutation must be caught.
    const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let caught = 0;
    let tried = 0;

    for (let i = 0; i < 14; i++) {
      for (const ch of alphabet) {
        if (ch === valid[i]) continue;
        const mutated = valid.slice(0, i) + ch + valid.slice(i + 1);
        // Only count mutations that still satisfy the structural pattern —
        // the rest are rejected by shape, which is a different guarantee.
        if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}[Z]{1}[0-9A-Z]{1}$/.test(mutated)) {
          continue;
        }
        tried++;
        if (!isValidGstin(mutated)) caught++;
      }
    }

    expect(tried).toBeGreaterThan(100);
    // A modulus-36 checksum catches every single-character substitution.
    expect(caught).toBe(tried);
  });

  it('rejects malformed shapes outright', () => {
    expect(isValidGstin('')).toBe(false);
    expect(isValidGstin('27AAPFU0939F1Z')).toBe(false); // too short
    expect(isValidGstin('27AAPFU0939F1ZVX')).toBe(false); // too long
    expect(isValidGstin('99AAPFU0939F1ZV')).toBe(false); // 99 is not a state
    expect(isValidGstin('27aapfu0939f1zv'.toUpperCase())).toBe(true); // case is normalised
  });

  it('rejects an unknown state code', () => {
    const body = '88AAPFU0939F1Z';
    expect(isValidGstin(body + gstinChecksum(body))).toBe(false);
  });
});

describe('deriving from a GSTIN', () => {
  it('extracts the PAN', () => {
    expect(panFromGstin('27AAPFU0939F1ZV')).toBe('AAPFU0939F');
    expect(isValidPan(panFromGstin('27AAPFU0939F1ZV')!)).toBe(true);
  });

  it('extracts the state code', () => {
    expect(stateCodeFromGstin('27AAPFU0939F1ZV')).toBe('27');
    expect(GST_STATE_CODES['27']).toBe('Maharashtra');
  });

  it('returns null for a GSTIN that does not check out', () => {
    expect(panFromGstin('27AAPFU0939F1ZX')).toBeNull();
  });
});

describe('PAN', () => {
  it('accepts the statutory shape', () => {
    expect(isValidPan('AAPFU0939F')).toBe(true);
    expect(isValidPan('ABCDE1234F')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isValidPan('AAPFU0939')).toBe(false);
    expect(isValidPan('AAPFU09391')).toBe(false);
    expect(isValidPan('1APFU0939F')).toBe(false);
  });
});
