/**
 * Generación de CSV pensada para Excel en español: separador «;», coma decimal y BOM UTF-8
 * (sin BOM, Excel abre el archivo en Windows-1252 y estropea las tildes).
 */

export type CsvValue = string | number | boolean | null | undefined;

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => CsvValue;
}

export const CSV_SEPARATOR = ';';
const BOM = '\uFEFF';

/** Una celda de texto que empieza así se interpreta como fórmula en Excel/LibreOffice (inyección CSV). */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '';
  // Sin separador de miles (Excel lo leería como texto) y con coma decimal
  return String(Math.round(n * 1e6) / 1e6).replace('.', ',');
}

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (typeof value === 'number') text = formatNumber(value);
  else if (typeof value === 'boolean') text = value ? 'Sí' : 'No';
  else {
    text = value;
    if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  }
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV completo (con BOM y saltos CRLF, RFC 4180) a partir de filas y columnas. */
export function toCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const lines = [
    columns.map((c) => csvCell(c.header)).join(CSV_SEPARATOR),
    ...rows.map((row) => columns.map((c) => csvCell(c.value(row))).join(CSV_SEPARATOR)),
  ];
  return BOM + lines.join('\r\n') + '\r\n';
}

/** prefijo-2026-12-08.csv (fecha local); con datos de ejemplo, prefijo-ejemplo-2026-12-08.csv */
export function csvFilename(prefix: string, now: Date = new Date(), sample = false): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `${prefix}-${sample ? 'ejemplo-' : ''}${date}.csv`;
}

/** Descarga un texto como archivo .csv desde el navegador. */
export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revocar después del clic: algunos navegadores leen el blob de forma asíncrona
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
