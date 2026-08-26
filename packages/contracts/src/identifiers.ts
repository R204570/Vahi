import { z } from 'zod';

/**
 * Statutory identifiers, validated once, here, and reused by the API boundary,
 * the domain layer and the browser form. One definition (TR-5.2, §8.3).
 */

/** 36 GST state codes + 97 (other territory) + 99 (centre). */
export const GST_STATE_CODES: Readonly<Record<string, string>> = Object.freeze({
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '25': 'Daman and Diu',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '28': 'Andhra Pradesh (before division)',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
  '99': 'Centre Jurisdiction',
});

const GSTIN_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * GSTIN check digit: weighted (alternating 1,2) modulus-36 over the first 14
 * characters. Rejecting a mistyped GSTIN here saves a rejected return later.
 */
export function gstinChecksum(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const value = GSTIN_ALPHABET.indexOf(first14[i]!);
    if (value < 0) return '';
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_ALPHABET[(36 - (sum % 36)) % 36]!;
}

export function isValidGstin(value: string): boolean {
  const v = value.trim().toUpperCase();
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}[Z]{1}[0-9A-Z]{1}$/.test(v)) return false;
  if (!(v.slice(0, 2) in GST_STATE_CODES)) return false;
  return gstinChecksum(v.slice(0, 14)) === v[14];
}

export const gstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(15, 'A GSTIN is 15 characters')
  .refine(isValidGstin, 'That GSTIN fails its check digit — please re-read it from the certificate');

/** PAN: AAAAA9999A, where the 4th character encodes holder type. */
export const PAN_HOLDER_TYPES: Readonly<Record<string, string>> = Object.freeze({
  P: 'Individual',
  C: 'Company',
  H: 'HUF',
  F: 'Firm / LLP',
  A: 'Association of Persons',
  T: 'Trust',
  B: 'Body of Individuals',
  L: 'Local Authority',
  J: 'Artificial Juridical Person',
  G: 'Government',
});

export function isValidPan(value: string): boolean {
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(value.trim().toUpperCase());
}

export const panSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'A PAN looks like ABCDE1234F');

/** A GSTIN embeds the holder's PAN at positions 3–12. */
export function panFromGstin(gstin: string): string | null {
  const v = gstin.trim().toUpperCase();
  return isValidGstin(v) ? v.slice(2, 12) : null;
}

export function stateCodeFromGstin(gstin: string): string | null {
  const code = gstin.trim().slice(0, 2);
  return code in GST_STATE_CODES ? code : null;
}

export const tanSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{4}[0-9]{5}[A-Z]$/, 'A TAN looks like ABCD12345E');

/** HSN for goods (4/6/8 digits), SAC for services (6 digits). */
export const hsnSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{4}([0-9]{2}([0-9]{2})?)?$/, 'HSN is 4, 6 or 8 digits');

export const ifscSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'An IFSC looks like HDFC0001234');

export const uuidSchema = z.string().uuid();

export const indianPhoneSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^(\+91)?[6-9][0-9]{9}$/, 'Enter a 10-digit Indian mobile number'));

export const emailSchema = z.string().trim().toLowerCase().email();
