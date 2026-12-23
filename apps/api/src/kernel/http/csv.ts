/**
 * One cell, quoted to RFC 4180.
 *
 * The leading-character guard is not decoration: a cell beginning `=`, `+`, `-`
 * or `@` is executed as a formula when the file is opened in Excel, which turns
 * a party name someone else controls into code running on an accountant's
 * machine. Prefixing a tab neutralises it while leaving the value readable.
 *
 * A plain negative number is exempt: it is not a formula, and a tab before it
 * turns the figure into text that no longer adds up.
 */
export function csvCell(value: string): string {
  const number = /^-?\d+(\.\d+)?$/.test(value);
  const dangerous = !number && /^[=+\-@\t\r]/.test(value);
  const escaped = (dangerous ? `\t${value}` : value).replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

export function toCsv(
  columns: ReadonlyArray<{ readonly key: string; readonly header: string }>,
  rows: ReadonlyArray<Record<string, unknown>>,
): string {
  const line = (cells: readonly string[]) => cells.map(csvCell).join(',');
  return [
    line(columns.map((c) => c.header)),
    ...rows.map((row) => line(columns.map((c) => String(row[c.key] ?? '')))),
    '',
  ].join('\n');
}
