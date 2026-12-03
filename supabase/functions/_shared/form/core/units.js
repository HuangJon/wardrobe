// Copied from js/core/units.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Lengths are stored as whole millimetres and money as whole cents, never as decimals. The value
 * as first entered (and its unit) is kept too, so 23.5″ never turns into 23.4″ by converting twice.
 */
export const UNITS = { in: 'in', cm: 'cm', mm: 'mm' };

export function toMm(value, unit) {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.').trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  const mm = unit === 'in' ? n * 25.4 : unit === 'cm' ? n * 10 : unit === 'mm' ? n : NaN;
  return Number.isFinite(mm) ? Math.round(mm) : null;
}

const trim = n => String(Number(n.toFixed(1)));
/** "23.5″" or "59.7 cm". Uses the original number when it was entered in the unit being shown. */
export function fmtLength(mm, unit, original = null) {
  if (mm == null) return '–';
  if (original && original.unit === unit && Number.isFinite(Number(original.value))) {
    return unit === 'in' ? `${trim(Number(original.value))}″` : `${trim(Number(original.value))} cm`;
  }
  return unit === 'in' ? `${trim(mm / 25.4)}″` : `${trim(mm / 10)} cm`;
}
/** "+0.8″", "−2 cm", or "same". */
export function fmtDelta(mm, unit) {
  if (mm == null) return '';
  if (Math.abs(mm) < (unit === 'in' ? 2.54 : 1)) return 'same';
  const sign = mm > 0 ? '+' : '−';
  return `${sign}${fmtLength(Math.abs(mm), unit)}`;
}

/** "$1,234.50" → 123450. Null when it isn't a price. */
export function parseMoney(text) {
  const s = String(text ?? '').replace(/[$,\s]|USD/gi, '');
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}
export function fmtMoney(cents) {
  if (cents == null) return '–';
  const s = (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return `${cents < 0 ? '−' : ''}$${s}`;
}

/** The extra costs on a piece, beyond its price. */
export const EXTRA_COSTS = { shipping_cents: 'Shipping', duties_cents: 'Duties', other_costs_cents: 'Other costs' };
/** What a piece cost in all: its price plus shipping, duties and other costs. Null when nothing is known. */
export function totalCost(g) {
  const parts = [g.price_cents, ...Object.keys(EXTRA_COSTS).map(k => g[k])].filter(Number.isInteger);
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
}
/** True when a piece has any cost beyond its price. */
export const hasExtras = g => Object.keys(EXTRA_COSTS).some(k => Number.isInteger(g[k]) && g[k] > 0);
