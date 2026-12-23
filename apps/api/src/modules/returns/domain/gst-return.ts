import { GST_STATE_CODES, Money } from '@vahi/contracts';

/**
 * GSTR-1 and GSTR-3B, worked out from posted documents.
 *
 * Pure: documents in, tables out. Nothing here files anything; it answers "what
 * goes in each box", so that filing is copying rather than calculating.
 *
 * Sources, read on 2026-12-23:
 *
 * - CGST Rules, rule 59(4) as amended from 1 August 2024: an inter-State invoice
 *   to an unregistered person is listed on its own above one lakh rupees.
 * - GSTN advisory 593 (11 April 2025): Table 12 is split into B2B and B2C.
 * - CBIC Circular 170/02/2022-GST, para 4.3: all credit is shown in 4(A), and
 *   credit blocked by s.17(5) is reversed in 4(B)(1), not shown in 4(D).
 */

export const B2C_LARGE_ABOVE = Money.of('100000');

export interface Tax {
  readonly igst: Money;
  readonly cgst: Money;
  readonly sgst: Money;
  readonly cess: Money;
}

export interface ReturnLine {
  readonly hsn: string | null;
  readonly uqc: string | null;
  readonly quantity: Money;
  /** The rate that was charged. Zero for nil-rated, exempt and LUT exports. */
  readonly rate: string;
  readonly taxable: Money;
  readonly tax: Tax;
  readonly itcEligible: boolean;
}

export interface ReturnDocument {
  readonly number: string;
  /** The supplier's own number, on a bill. */
  readonly reference: string | null;
  readonly kind: string;
  readonly cancelled: boolean;
  readonly date: string;
  readonly party: { readonly name: string; readonly gstin: string | null } | null;
  readonly placeOfSupply: string | null;
  readonly reverseCharge: boolean;
  readonly isExport: boolean;
  readonly withPayment: boolean;
  readonly total: Money;
  readonly lines: readonly ReturnLine[];
}

export interface ReturnTable {
  readonly id: string;
  /** The box on the form, which is how a CA refers to it. */
  readonly box: string;
  readonly title: string;
  readonly columns: ReadonlyArray<{ key: string; header: string; numeric?: boolean }>;
  readonly rows: ReadonlyArray<Record<string, string>>;
}

const zero = Money.zero();
const NO_TAX: Tax = { igst: zero, cgst: zero, sgst: zero, cess: zero };
const HEADS = ['igst', 'cgst', 'sgst', 'cess'] as const;

const addTax = (a: Tax, b: Tax, sign: 1 | -1 = 1): Tax => {
  const join = (key: keyof Tax) => (sign === 1 ? a[key].plus(b[key]) : a[key].minus(b[key]));
  return { igst: join('igst'), cgst: join('cgst'), sgst: join('sgst'), cess: join('cess') };
};
const taxTotal = (tax: Tax) => Money.sum(HEADS.map((head) => tax[head]));
const taxCells = (tax: Tax) =>
  Object.fromEntries(HEADS.map((head) => [head, tax[head].toString()]));

const TAX_COLUMNS = [
  { key: 'igst', header: 'IGST', numeric: true },
  { key: 'cgst', header: 'CGST', numeric: true },
  { key: 'sgst', header: 'SGST', numeric: true },
  { key: 'cess', header: 'Cess', numeric: true },
] as const;
const TAXABLE = { key: 'taxable', header: 'Taxable value', numeric: true } as const;

/** Reduces what was sold or bought, rather than adding to it. */
const REDUCES: ReadonlySet<string> = new Set(['credit_note', 'purchase_return', 'debit_note']);
const signOf = (doc: ReturnDocument): 1 | -1 => (REDUCES.has(doc.kind) ? -1 : 1);

export const placeName = (code: string | null): string =>
  code ? `${code}-${(GST_STATE_CODES as Record<string, string>)[code] ?? ''}` : '';

/** Which part of GSTR-1 a document belongs to. */
export type Section = 'b2b' | 'b2cl' | 'exp' | 'b2cs' | 'cdnr' | 'cdnur';

export function sectionOf(doc: ReturnDocument, homeState: string): Section {
  const note = doc.kind === 'credit_note';
  if (doc.isExport) return note ? 'cdnur' : 'exp';
  if (doc.party?.gstin) return note ? 'cdnr' : 'b2b';
  const large = isInterState(doc, homeState) && doc.total.greaterThan(B2C_LARGE_ABOVE);
  if (large) return note ? 'cdnur' : 'b2cl';
  // A small consumer's credit note has no table of its own: it nets off 7.
  return 'b2cs';
}

const isInterState = (doc: ReturnDocument, homeState: string) =>
  doc.isExport || (doc.placeOfSupply !== null && doc.placeOfSupply !== homeState);

/** Nil-rated and exempt lines have their own table, whatever else is on the bill. */
const isNil = (doc: ReturnDocument, line: ReturnLine) =>
  !doc.isExport && (doc.kind === 'bill_of_supply' || Money.of(line.rate).isZero());

interface Bucket {
  taxable: Money;
  tax: Tax;
  quantity: Money;
}

/** Sums lines under a key, keeping the order in which keys first appear. */
class Totals<K> {
  private readonly buckets = new Map<string, { key: K; sum: Bucket }>();

  add(id: string, key: K, line: ReturnLine, sign: 1 | -1): void {
    const { sum } = this.buckets.get(id) ?? {
      sum: { taxable: zero, tax: NO_TAX, quantity: zero },
    };
    const join = (a: Money, b: Money) => (sign === 1 ? a.plus(b) : a.minus(b));
    this.buckets.set(id, {
      key,
      sum: {
        taxable: join(sum.taxable, line.taxable),
        tax: addTax(sum.tax, line.tax, sign),
        quantity: join(sum.quantity, line.quantity),
      },
    });
  }

  sorted(): Array<{ key: K; sum: Bucket }> {
    return [...this.buckets].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value);
  }
}

export function gstr1(documents: readonly ReturnDocument[], homeState: string): ReturnTable[] {
  const live = documents.filter((doc) => !doc.cancelled);

  /** One row per document and rate, which is how the portal takes them. */
  const listed = (section: Section) =>
    live
      .filter((doc) => sectionOf(doc, homeState) === section)
      .flatMap((doc) => {
        const byRate = new Totals<string>();
        for (const line of doc.lines) {
          if (!isNil(doc, line)) byRate.add(line.rate.padStart(8, '0'), line.rate, line, 1);
        }
        return byRate.sorted().map(({ key, sum }) => ({
          gstin: doc.party?.gstin ?? '',
          name: doc.party?.name ?? '',
          number: doc.number,
          date: doc.date,
          value: doc.total.toString(),
          place: placeName(doc.placeOfSupply),
          reverse: doc.reverseCharge ? 'Y' : 'N',
          payment: doc.withPayment ? 'With payment' : 'Without payment',
          rate: key,
          taxable: sum.taxable.toString(),
          ...taxCells(sum.tax),
        }));
      });

  const number = { key: 'number', header: 'Number' };
  const date = { key: 'date', header: 'Date' };
  const value = { key: 'value', header: 'Total', numeric: true };
  const place = { key: 'place', header: 'Place of supply' };
  const rate = { key: 'rate', header: 'Rate %', numeric: true };
  const party = [{ key: 'name', header: 'Customer' }, { key: 'gstin', header: 'GSTIN' }];
  const figures = [rate, TAXABLE, ...TAX_COLUMNS];

  const small = new Totals<{ place: string; rate: string }>();
  const nil = new Totals<string>();
  const hsn = { b2b: new Totals<HsnKey>(), b2c: new Totals<HsnKey>() };

  for (const doc of live) {
    const sign = signOf(doc);
    const registered = Boolean(doc.party?.gstin);
    for (const line of doc.lines) {
      if (isNil(doc, line)) {
        const label =
          `${isInterState(doc, homeState) ? 'Other states' : 'Same state'}, ` +
          `${registered ? 'registered' : 'unregistered'} customers`;
        nil.add(label, label, line, sign);
      } else if (sectionOf(doc, homeState) === 'b2cs') {
        const key = { place: placeName(doc.placeOfSupply), rate: line.rate };
        small.add(`${key.place}|${line.rate.padStart(8, '0')}`, key, line, sign);
      }
      const code = line.hsn ?? '';
      // Services have no unit; the portal wants NA and no quantity.
      const unit = code.startsWith('99') ? 'NA' : (line.uqc ?? '');
      hsn[registered ? 'b2b' : 'b2c'].add(
        `${code}|${unit}|${line.rate.padStart(8, '0')}`,
        { hsn: code, unit, rate: line.rate },
        line,
        sign,
      );
    }
  }

  const hsnTable = (id: 'b2b' | 'b2c', title: string): ReturnTable => ({
    id: `hsn-${id}`,
    box: '12',
    title,
    columns: [
      { key: 'hsn', header: 'HSN or SAC' },
      { key: 'unit', header: 'Unit' },
      { key: 'quantity', header: 'Quantity', numeric: true },
      ...figures,
    ],
    rows: hsn[id].sorted().map(({ key, sum }) => ({
      ...key,
      hsn: key.hsn || 'Missing',
      quantity: key.unit === 'NA' ? '0' : sum.quantity.toString(),
      taxable: sum.taxable.toString(),
      ...taxCells(sum.tax),
    })),
  });

  return [
    { id: 'b2b', box: '4', title: 'Invoices to businesses with a GSTIN', columns: [number, ...party, date, value, place, { key: 'reverse', header: 'Reverse charge' }, ...figures], rows: listed('b2b') },
    { id: 'b2cl', box: '5', title: 'Large invoices to consumers in other states', columns: [number, date, value, place, ...figures], rows: listed('b2cl') },
    { id: 'exp', box: '6A', title: 'Exports', columns: [number, date, { key: 'payment', header: 'GST' }, value, ...figures], rows: listed('exp') },
    {
      id: 'b2cs',
      box: '7',
      title: 'All other sales to consumers, less their credit notes',
      columns: [place, ...figures],
      rows: small.sorted().map(({ key, sum }) => ({ ...key, taxable: sum.taxable.toString(), ...taxCells(sum.tax) })),
    },
    {
      id: 'nil',
      box: '8',
      title: 'Nil-rated and exempt sales',
      columns: [{ key: 'name', header: 'Sold to' }, { key: 'taxable', header: 'Value', numeric: true }],
      rows: nil.sorted().map(({ key, sum }) => ({ name: key, taxable: sum.taxable.toString() })),
    },
    { id: 'cdnr', box: '9B', title: 'Credit notes to businesses with a GSTIN', columns: [number, ...party, date, value, place, ...figures], rows: listed('cdnr') },
    { id: 'cdnur', box: '9B', title: 'Credit notes on exports and large consumer invoices', columns: [number, date, value, place, ...figures], rows: listed('cdnur') },
    hsnTable('b2b', 'By HSN, sold to businesses'),
    hsnTable('b2c', 'By HSN, sold to consumers'),
    {
      id: 'docs',
      box: '13',
      title: 'Documents issued',
      columns: [
        { key: 'name', header: 'Kind' },
        { key: 'from', header: 'From' },
        { key: 'to', header: 'To' },
        { key: 'count', header: 'Total', numeric: true },
        { key: 'cancelled', header: 'Cancelled', numeric: true },
        { key: 'net', header: 'Issued', numeric: true },
      ],
      rows: documentSeries(documents),
    },
  ];
}

interface HsnKey {
  hsn: string;
  unit: string;
  rate: string;
}

const KINDS: Readonly<Record<string, string>> = {
  sales_invoice: 'Invoices',
  export_invoice: 'Export invoices',
  bill_of_supply: 'Bills of supply',
  credit_note: 'Credit notes',
};

/** Numbered in one unbroken run per kind and prefix, so first and last say it all. */
function documentSeries(documents: readonly ReturnDocument[]) {
  const series = new Map<string, ReturnDocument[]>();
  for (const doc of documents) {
    const key = `${doc.kind}|${doc.number.replace(/\d+$/, '')}`;
    series.set(key, [...(series.get(key) ?? []), doc]);
  }
  return [...series.values()].map((docs) => {
    const numbers = docs
      .map((doc) => doc.number)
      .sort((a, b) => a.length - b.length || a.localeCompare(b));
    const cancelled = docs.filter((doc) => doc.cancelled).length;
    return {
      name: KINDS[docs[0]!.kind] ?? docs[0]!.kind,
      from: numbers[0]!,
      to: numbers.at(-1)!,
      count: String(docs.length),
      cancelled: String(cancelled),
      net: String(docs.length - cancelled),
    };
  });
}

export interface Gstr3b {
  readonly tables: ReturnTable[];
  readonly toPay: string;
  readonly creditLeft: string;
}

export function gstr3b(
  sales: readonly ReturnDocument[],
  bills: readonly ReturnDocument[],
  homeState: string,
): Gstr3b {
  const taxed = row();
  const zeroRated = row();
  const nil = row();
  const reverse = row();
  const unregistered = new Totals<string>();

  for (const doc of sales.filter((d) => !d.cancelled)) {
    const sign = signOf(doc);
    for (const line of doc.lines) {
      if (doc.isExport) zeroRated.add(line, sign);
      else if (isNil(doc, line)) nil.add(line, sign);
      // Under reverse charge the buyer pays the tax, so it is not in this return.
      else if (!doc.reverseCharge) {
        taxed.add(line, sign);
        if (!doc.party?.gstin && isInterState(doc, homeState)) {
          const place = placeName(doc.placeOfSupply);
          unregistered.add(place, place, line, sign);
        }
      }
    }
  }

  const other = row();
  const blocked = row();
  const exemptIn = { same: zero, other: zero };
  for (const doc of bills.filter((d) => !d.cancelled)) {
    const sign = signOf(doc);
    for (const line of doc.lines) {
      if (doc.reverseCharge) reverse.add(line, sign);
      else if (taxTotal(line.tax).isZero()) {
        const side = isInterState(doc, homeState) ? 'other' : 'same';
        exemptIn[side] = sign === 1 ? exemptIn[side].plus(line.taxable) : exemptIn[side].minus(line.taxable);
        continue;
      } else if (doc.party?.gstin) other.add(line, sign);
      // GST on a bill from someone with no GSTIN is not credit at all.
      else continue;
      if (!line.itcEligible) blocked.add(line, sign);
    }
  }

  const credit = addTax(addTax(reverse.tax, other.tax), blocked.tax, -1);
  const settled = setOff(addTax(taxed.tax, zeroRated.tax), credit, reverse.tax);

  const named = { key: 'name', header: '' };
  const supply = (name: string, sum: Running) => ({
    name,
    taxable: sum.taxable.toString(),
    ...taxCells(sum.tax),
  });

  return {
    toPay: taxTotal(settled.cash).toString(),
    creditLeft: taxTotal(settled.creditLeft).toString(),
    tables: [
      {
        id: '3.1',
        box: '3.1',
        title: 'Sales, and purchases where you pay the GST',
        columns: [named, TAXABLE, ...TAX_COLUMNS],
        rows: [
          supply('(a) Taxable sales', taxed),
          supply('(b) Zero-rated sales (exports)', zeroRated),
          { name: '(c) Nil-rated and exempt sales', taxable: nil.taxable.toString() },
          supply('(d) Purchases under reverse charge', reverse),
        ],
      },
      {
        id: '3.2',
        box: '3.2',
        title: 'Of 3.1(a), sales to consumers in other states',
        columns: [{ key: 'name', header: 'Place of supply' }, TAXABLE, { key: 'igst', header: 'IGST', numeric: true }],
        rows: unregistered.sorted().map(({ key, sum }) => ({
          name: key,
          taxable: sum.taxable.toString(),
          igst: sum.tax.igst.toString(),
        })),
      },
      {
        id: '4',
        box: '4',
        title: 'Input credit',
        columns: [named, ...TAX_COLUMNS],
        rows: [
          { name: '(A)(3) On reverse-charge purchases', ...taxCells(reverse.tax) },
          { name: '(A)(5) On all other purchases', ...taxCells(other.tax) },
          { name: '(B)(1) Less: credit the law blocks', ...taxCells(blocked.tax) },
          { name: '(C) Credit you can use', ...taxCells(credit) },
        ],
      },
      {
        id: '5',
        box: '5',
        title: 'Purchases with no GST',
        columns: [named, { key: 'other', header: 'Other states', numeric: true }, { key: 'same', header: 'Same state', numeric: true }],
        rows: [{ name: 'Exempt, nil-rated or from a composition dealer', other: exemptIn.other.toString(), same: exemptIn.same.toString() }],
      },
      {
        id: '6.1',
        box: '6.1',
        title: 'Payment',
        columns: [named, ...TAX_COLUMNS],
        rows: [
          { name: 'GST on sales', ...taxCells(settled.output) },
          { name: 'Paid with input credit', ...taxCells(settled.byCredit) },
          { name: 'Reverse charge, always paid in cash', ...taxCells(reverse.tax) },
          { name: 'To pay in cash', ...taxCells(settled.cash) },
          { name: 'Credit left for next time', ...taxCells(settled.creditLeft) },
        ],
      },
    ],
  };
}

interface Running {
  taxable: Money;
  tax: Tax;
  add(line: ReturnLine, sign: 1 | -1): void;
}

function row(): Running {
  return {
    taxable: zero,
    tax: NO_TAX,
    add(line, sign) {
      this.taxable = sign === 1 ? this.taxable.plus(line.taxable) : this.taxable.minus(line.taxable);
      this.tax = addTax(this.tax, line.tax, sign);
    },
  };
}

const least = (a: Money, b: Money) => (a.lessThan(b) ? a : b);
const atLeastNil = (a: Money) => (a.isNegative() ? zero : a);

/**
 * Paying the tax with credit, in the order the law sets (s.49 and rule 88A).
 *
 * IGST credit goes first and must be used up: against IGST, then against CGST
 * and SGST in any proportion. CGST credit then pays CGST and after it IGST, SGST
 * likewise, and neither ever pays the other. The free choice is spent where a
 * head's own credit falls short, which is what keeps the cash lowest.
 *
 * Reverse-charge tax cannot be paid with credit at all.
 */
export function setOff(owed: Tax, credit: Tax, reverseCharge: Tax) {
  const output: Tax = {
    igst: atLeastNil(owed.igst),
    cgst: atLeastNil(owed.cgst),
    sgst: atLeastNil(owed.sgst),
    cess: atLeastNil(owed.cess),
  };
  const due = { ...output };
  const left = {
    igst: atLeastNil(credit.igst),
    cgst: atLeastNil(credit.cgst),
    sgst: atLeastNil(credit.sgst),
    cess: atLeastNil(credit.cess),
  };
  const pay = (from: keyof Tax, head: keyof Tax, limit?: Money) => {
    const most = least(due[head], left[from]);
    const amount = limit ? least(most, limit) : most;
    due[head] = due[head].minus(amount);
    left[from] = left[from].minus(amount);
  };

  pay('igst', 'igst');
  pay('igst', 'cgst', atLeastNil(due.cgst.minus(left.cgst)));
  pay('igst', 'sgst', atLeastNil(due.sgst.minus(left.sgst)));
  pay('igst', 'cgst');
  pay('igst', 'sgst');
  pay('cgst', 'cgst');
  pay('cgst', 'igst');
  pay('sgst', 'sgst');
  pay('sgst', 'igst');
  pay('cess', 'cess');

  return {
    output,
    byCredit: addTax(output, due, -1),
    cash: addTax(due, {
      igst: atLeastNil(reverseCharge.igst),
      cgst: atLeastNil(reverseCharge.cgst),
      sgst: atLeastNil(reverseCharge.sgst),
      cess: atLeastNil(reverseCharge.cess),
    }),
    creditLeft: left as Tax,
  };
}

/** What the portal would refuse, or a CA would send back. */
export function problemsIn(
  sales: readonly ReturnDocument[],
  bills: readonly ReturnDocument[],
): string[] {
  const live = sales.filter((doc) => !doc.cancelled);
  const problems: string[] = [];
  const list = (docs: readonly ReturnDocument[], name = (d: ReturnDocument) => d.number) => {
    const names = [...new Set(docs.map(name))];
    return names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : '');
  };
  const having = (docs: readonly ReturnDocument[], test: (line: ReturnLine, doc: ReturnDocument) => boolean) =>
    docs.filter((doc) => doc.lines.some((line) => test(line, doc)));

  const noHsn = having(live, (line, doc) => !line.hsn && Boolean(doc.party?.gstin));
  if (noHsn.length) {
    problems.push(`No HSN code on ${list(noHsn)}. The portal needs one for sales to businesses.`);
  }
  const shortHsn = having(live, (line) => line.hsn !== null && line.hsn.length < 4);
  if (shortHsn.length) problems.push(`The HSN code is shorter than 4 digits on ${list(shortHsn)}.`);

  const noUnit = having(live, (line) => line.hsn !== null && !line.hsn.startsWith('99') && !line.uqc);
  if (noUnit.length) {
    problems.push(`No unit (such as NOS or KGS) on ${list(noUnit)}. The HSN table needs one for goods.`);
  }

  const buyerPays = live.filter((doc) => doc.reverseCharge);
  if (buyerPays.length) {
    problems.push(
      `The customer pays the GST on ${list(buyerPays)}, so it is in GSTR-1 but not in your GSTR-3B.`,
    );
  }

  const noGstin = having(
    bills.filter((d) => !d.cancelled && !d.reverseCharge && !d.party?.gstin),
    (line) => !taxTotal(line.tax).isZero(),
  );
  if (noGstin.length) {
    problems.push(
      `Bill ${list(noGstin, (d) => d.reference ?? d.number)} has GST, but the supplier has no GSTIN here. ` +
        'It is left out of your credit until you add one.',
    );
  }
  return problems;
}
