import { describe, expect, it } from 'vitest';
import { Money } from '@vahi/contracts';
import { gstr1, gstr3b, problemsIn, sectionOf, setOff, type ReturnDocument, type ReturnLine, type Tax } from './gst-return.js';

const money = (value: string | number) => Money.of(String(value));
const tax = (igst = 0, cgst = 0, sgst = 0, cess = 0): Tax => ({
  igst: money(igst),
  cgst: money(cgst),
  sgst: money(sgst),
  cess: money(cess),
});
const line = (over: Partial<ReturnLine> = {}): ReturnLine => ({
  hsn: '5208',
  uqc: 'MTR',
  quantity: money(10),
  rate: '5',
  taxable: money(1000),
  tax: tax(0, 25, 25),
  itcEligible: true,
  ...over,
});
const doc = (over: Partial<ReturnDocument> = {}): ReturnDocument => ({
  number: 'INV/26-27/0001',
  reference: null,
  kind: 'sales_invoice',
  cancelled: false,
  date: '2026-11-05',
  party: { name: 'Sharma', gstin: '27AAPFU0939F1ZV' },
  placeOfSupply: '27',
  reverseCharge: false,
  isExport: false,
  withPayment: false,
  total: money(1050),
  lines: [line()],
  ...over,
});
const consumer = { party: { name: 'Walk-in', gstin: null } };
const table = (tables: ReturnType<typeof gstr1>, id: string) => tables.find((t) => t.id === id)!.rows;

describe('which table a document goes in', () => {
  it('lists a consumer invoice on its own only above one lakh, and only between states', () => {
    const away = { ...consumer, placeOfSupply: '29' };
    expect(sectionOf(doc({ ...away, total: money('100000.01') }), '27')).toBe('b2cl');
    expect(sectionOf(doc({ ...away, total: money('100000') }), '27')).toBe('b2cs');
    expect(sectionOf(doc({ ...consumer, total: money('500000') }), '27')).toBe('b2cs');
  });

  it('separates businesses, exports and their credit notes', () => {
    expect(sectionOf(doc(), '27')).toBe('b2b');
    expect(sectionOf(doc({ kind: 'credit_note' }), '27')).toBe('cdnr');
    expect(sectionOf(doc({ isExport: true }), '27')).toBe('exp');
    expect(sectionOf(doc({ isExport: true, kind: 'credit_note' }), '27')).toBe('cdnur');
  });
});

describe('GSTR-1', () => {
  it('gives an invoice one row per rate', () => {
    const rows = table(
      gstr1([doc({ lines: [line(), line(), line({ rate: '18', tax: tax(0, 90, 90) })] })], '27'),
      'b2b',
    );
    expect(rows.map((r) => [r.rate, r.taxable])).toEqual([['5', '2000.0000'], ['18', '1000.0000']]);
  });

  it('nets a consumer credit note off, and leaves a business one on its own', () => {
    const tables = gstr1(
      [
        doc({ ...consumer, lines: [line({ taxable: money(3000), tax: tax(0, 75, 75) })] }),
        doc({ ...consumer, kind: 'credit_note', number: 'CN/26-27/0001' }),
        doc({ kind: 'credit_note', number: 'CN/26-27/0002' }),
      ],
      '27',
    );
    expect(table(tables, 'b2cs')).toMatchObject([{ place: '27-Maharashtra', taxable: '2000.0000', cgst: '50.0000' }]);
    expect(table(tables, 'cdnr')).toHaveLength(1);
  });

  it('puts nil-rated lines in their own table and nowhere else', () => {
    const tables = gstr1([doc({ lines: [line(), line({ rate: '0', tax: tax() })] })], '27');
    expect(table(tables, 'b2b')).toHaveLength(1);
    expect(table(tables, 'nil')).toEqual([{ name: 'Same state, registered customers', taxable: '1000.0000' }]);
  });

  it('splits HSN by kind of customer, and gives a service no unit', () => {
    const tables = gstr1([doc(), doc({ ...consumer, lines: [line({ hsn: '998311', uqc: null })] })], '27');
    expect(table(tables, 'hsn-b2b')).toMatchObject([{ hsn: '5208', unit: 'MTR', quantity: '10.0000' }]);
    expect(table(tables, 'hsn-b2c')).toMatchObject([{ hsn: '998311', unit: 'NA', quantity: '0' }]);
  });

  it('counts a cancelled number as issued, but not as a sale', () => {
    const tables = gstr1(
      [doc(), doc({ number: 'INV/26-27/0010', cancelled: true }), doc({ number: 'INV/26-27/0009' })],
      '27',
    );
    expect(table(tables, 'docs')).toEqual([
      { name: 'Invoices', from: 'INV/26-27/0001', to: 'INV/26-27/0010', count: '3', cancelled: '1', net: '2' },
    ]);
    expect(table(tables, 'b2b')).toHaveLength(2);
  });
});

describe('GSTR-3B', () => {
  const bill = (over: Partial<ReturnDocument> = {}) =>
    doc({ kind: 'purchase_bill', number: 'PB/1', reference: 'S-1', ...over });
  const cells = (result: ReturnType<typeof gstr3b>, id: string, row: number) =>
    result.tables.find((t) => t.id === id)!.rows[row]!;

  it('claims all credit and then takes back what the law blocks', () => {
    const result = gstr3b([], [bill(), bill({ lines: [line({ itcEligible: false, tax: tax(0, 100, 100) })] })], '27');
    expect(cells(result, '4', 1).cgst).toBe('125.0000');
    expect(cells(result, '4', 2).cgst).toBe('100.0000');
    expect(cells(result, '4', 3).cgst).toBe('25.0000');
    expect(result.creditLeft).toBe('50.0000');
  });

  it('gives no credit for a bill from a supplier with no GSTIN, and says so', () => {
    const stray = bill({ ...consumer });
    expect(cells(gstr3b([], [stray], '27'), '4', 3).cgst).toBe('0.0000');
    expect(problemsIn([], [stray])[0]).toMatch(/Bill S-1 has GST/);
  });

  it('takes reverse charge as owed in cash, and as credit', () => {
    const result = gstr3b([doc()], [bill({ ...consumer, reverseCharge: true, lines: [line({ tax: tax(0, 900, 900) })] })], '27');
    expect(cells(result, '3.1', 3).cgst).toBe('900.0000');
    // 25 + 25 owed on sales is covered by the credit; the 1,800 is not.
    expect(result.toPay).toBe('1800.0000');
    expect(result.creditLeft).toBe('1750.0000');
  });

  it('takes sales to consumers in other states out as 3.2', () => {
    const away = doc({ ...consumer, placeOfSupply: '29', lines: [line({ tax: tax(50) })] });
    const result = gstr3b([doc(), away], [], '27');
    expect(cells(result, '3.2', 0)).toEqual({ name: '29-Karnataka', taxable: '1000.0000', igst: '50.0000' });
    expect(cells(result, '3.1', 0).taxable).toBe('2000.0000');
  });
});

describe('paying with credit', () => {
  const nothing = tax();
  const figures = (t: Tax) => [t.igst, t.cgst, t.sgst].map((m) => Number(m.toString()));

  it('spends IGST credit where the other heads fall short', () => {
    // CGST has its own credit and SGST has none, so the spare 100 goes to SGST.
    const result = setOff(tax(100, 100, 100), tax(200, 100, 0), nothing);
    expect(figures(result.cash)).toEqual([0, 0, 0]);
  });

  it('never pays SGST with CGST credit', () => {
    const result = setOff(tax(0, 0, 100), tax(0, 100, 0), nothing);
    expect(figures(result.cash)).toEqual([0, 0, 100]);
    expect(figures(result.creditLeft)).toEqual([0, 100, 0]);
  });

  it('uses up IGST credit before touching the others', () => {
    const result = setOff(tax(0, 100, 100), tax(150, 100, 100), nothing);
    expect(result.creditLeft.igst.toString()).toBe('0.0000');
    expect(figures(result.cash)).toEqual([0, 0, 0]);
  });
});

describe('what would be sent back', () => {
  it('names the documents', () => {
    const problems = problemsIn(
      [doc({ lines: [line({ hsn: null })] }), doc({ number: 'INV/2', lines: [line({ uqc: null })] })],
      [],
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/No HSN code on INV\/26-27\/0001/);
    expect(problems[1]).toMatch(/No unit .* on INV\/2/);
  });
});
