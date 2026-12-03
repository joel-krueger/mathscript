// Input normalization and number parsing for answer checking. Students type on phones, tablets,
// and keyboards, so accept the common variants: spaces, thousands commas, typographic minus signs.

/** Rational number as an exact fraction (denominator > 0, not necessarily reduced). */
export interface Frac {
  n: number;
  d: number;
}

export function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

export const reduce = ({ n, d }: Frac): Frac => {
  const g = gcd(n, d);
  const sign = d < 0 ? -1 : 1;
  return { n: (sign * n) / g, d: (sign * d) / g };
};

export const fracValue = ({ n, d }: Frac) => n / d;
export const fracEquals = (a: Frac, b: Frac) => a.n * b.d === b.n * a.d;

/**
 * Trims, collapses whitespace, and maps look-alike characters to ASCII: typographic minus and
 * dashes to "-", × and · to "*", ÷ to "/", ≤ ≥ to <= >=, full-width digits to ASCII.
 */
export function normalizeInput(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[−‒–—‐‑﹣－]/g, '-')
    .replace(/[×✕✖·•]/g, '*')
    .replace(/÷/g, '/')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Removes thousands separators: a comma between a digit and exactly three digits ("1,000,000"). */
export const stripThousands = (s: string) => s.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/** "1,000" -> 1000, "-3.5" -> -3.5, ".5" -> 0.5. null if it isn't a plain number. */
export function parseNumber(raw: string): number | null {
  const s = stripThousands(normalizeInput(raw)).replace(/ /g, '');
  if (!NUMBER.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

export function parseInteger(raw: string): number | null {
  const v = parseNumber(raw);
  return v !== null && Number.isInteger(v) ? v : null;
}

/** An exact fraction for a decimal string: "2.25" -> 225/100. null for non-numbers. */
export function decimalToFrac(raw: string): Frac | null {
  const s = stripThousands(normalizeInput(raw)).replace(/ /g, '');
  if (!NUMBER.test(s)) return null;
  const neg = s.startsWith('-');
  const body = s.replace(/^[+-]/, '');
  const [whole = '', frac = ''] = body.split('.');
  const d = 10 ** frac.length;
  const n = Number(whole || '0') * d + Number(frac || '0');
  return { n: neg ? -n : n, d };
}

/**
 * "3/4", "-3/4", "3 / 4", or a whole number "2". Mixed numbers ("1 1/2") only when
 * `allowMixed`. Returns the exact value and its written form.
 */
export function parseFraction(
  raw: string,
  { allowMixed = false } = {},
): {
  value: Frac;
  form: 'whole' | 'fraction' | 'mixed' | 'decimal';
  whole?: number;
  part?: Frac;
} | null {
  const s = stripThousands(normalizeInput(raw));
  const whole = /^([+-]?\d+)$/.exec(s.replace(/ /g, ''));
  if (whole) return { value: { n: Number(whole[1]), d: 1 }, form: 'whole' };
  const frac = /^([+-]?)\s?(\d+)\s?\/\s?(\d+)$/.exec(s);
  if (frac) {
    const d = Number(frac[3]);
    if (d === 0) return null;
    const n = Number(frac[2]) * (frac[1] === '-' ? -1 : 1);
    return { value: { n, d }, form: 'fraction' };
  }
  if (allowMixed) {
    const mixed = /^([+-]?)(\d+)\s(\d+)\s?\/\s?(\d+)$/.exec(s);
    if (mixed) {
      const w = Number(mixed[2]);
      const pn = Number(mixed[3]);
      const d = Number(mixed[4]);
      if (d === 0) return null;
      const sign = mixed[1] === '-' ? -1 : 1;
      return {
        value: { n: sign * (w * d + pn), d },
        form: 'mixed',
        whole: w,
        part: { n: pn, d },
      };
    }
  }
  return null;
}

/** A number or fraction ("4", "-2.5", "1/2"), as an exact value. */
export function parseRational(raw: string): Frac | null {
  const f = parseFraction(raw, { allowMixed: true });
  if (f) return f.value;
  return decimalToFrac(raw);
}
