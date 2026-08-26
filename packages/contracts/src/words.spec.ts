import { describe, expect, it } from 'vitest';
import { Money } from './money.js';
import { amountInWords, numberToIndianWords } from './words.js';

/**
 * The amount in words is the one figure on an invoice that cannot be checked by
 * adding a column up — and if the words disagree with the numerals, the words
 * are what a court reads. Worth pinning precisely.
 */
describe('Indian numbering', () => {
  it('handles the small cases', () => {
    expect(numberToIndianWords(0)).toBe('Zero');
    expect(numberToIndianWords(7)).toBe('Seven');
    expect(numberToIndianWords(15)).toBe('Fifteen');
    expect(numberToIndianWords(42)).toBe('Forty-Two');
    expect(numberToIndianWords(100)).toBe('One Hundred');
    expect(numberToIndianWords(205)).toBe('Two Hundred and Five');
    expect(numberToIndianWords(999)).toBe('Nine Hundred and Ninety-Nine');
  });

  it('groups in lakh and crore, not million and billion', () => {
    // The distinction that matters. 100,000 is One Lakh, never One Hundred
    // Thousand — writing the latter on an Indian invoice is simply wrong.
    expect(numberToIndianWords(1_000)).toBe('One Thousand');
    expect(numberToIndianWords(100_000)).toBe('One Lakh');
    expect(numberToIndianWords(1_000_000)).toBe('Ten Lakh');
    expect(numberToIndianWords(10_000_000)).toBe('One Crore');
    expect(numberToIndianWords(100_000_000)).toBe('Ten Crore');
  });

  it('reads a full mixed number', () => {
    // 12,34,56,789
    expect(numberToIndianWords(123_456_789)).toBe(
      'Twelve Crore Thirty-Four Lakh Fifty-Six Thousand Seven Hundred and Eighty-Nine',
    );
  });

  it('keeps grouping above ninety-nine crore', () => {
    // 1,00,00,00,00,000 — the crore count itself needs grouping.
    expect(numberToIndianWords(1_000_000_000_000)).toBe('One Lakh Crore');
  });

  it('handles a negative', () => {
    expect(numberToIndianWords(-500)).toBe('Minus Five Hundred');
  });
});

describe('an amount on an invoice', () => {
  it('closes with Only, so nothing can be appended', () => {
    expect(amountInWords('1000')).toBe('Rupees One Thousand Only');
  });

  it('states paise as their own clause', () => {
    expect(amountInWords('40.50')).toBe('Rupees Forty and Fifty Paise Only');
    expect(amountInWords('1234.05')).toBe(
      'Rupees One Thousand Two Hundred and Thirty-Four and Five Paise Only',
    );
  });

  it('says the rupees even when they are zero', () => {
    expect(amountInWords('0')).toBe('Rupees Zero Only');
    // Under a rupee: no "Rupees Zero and", just the paise.
    expect(amountInWords('0.75')).toBe('Seventy-Five Paise Only');
  });

  it('rounds the ledger scale down to the two decimals an invoice states', () => {
    // The ledger holds NUMERIC(18,4); an invoice shows two.
    expect(amountInWords('99.9950')).toBe('Rupees One Hundred Only');
    expect(amountInWords('12.3449')).toBe('Rupees Twelve and Thirty-Four Paise Only');
  });

  it('accepts a Money as readily as a string', () => {
    expect(amountInWords(Money.of('43610'))).toBe(
      'Rupees Forty-Three Thousand Six Hundred and Ten Only',
    );
  });

  it('matches a realistic invoice total', () => {
    expect(amountInWords('1234567.89')).toBe(
      'Rupees Twelve Lakh Thirty-Four Thousand Five Hundred and Sixty-Seven ' +
        'and Eighty-Nine Paise Only',
    );
  });

  it('marks a negative, for a credit note', () => {
    expect(amountInWords('-500')).toBe('Minus Rupees Five Hundred Only');
  });

  it('does not impose lakh and crore on another currency', () => {
    // The grouping is wrong for USD, so it is not applied.
    expect(amountInWords('100000', 'USD')).toContain('USD');
    expect(amountInWords('100000', 'USD')).not.toContain('Lakh');
  });
});
