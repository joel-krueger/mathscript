import type { Rng } from '@mathscript/shared';
import type { ObjectIcon } from './prompt.js';

// Word-problem helpers (T5.9): names, objects with correct plurals, and simple templates.

/** Short, easy-to-read first names from many backgrounds. Neutral: no gendered pronouns needed. */
export const NAMES = [
  'Amara',
  'Ben',
  'Chen',
  'Diego',
  'Fatima',
  'Hana',
  'Isaac',
  'Jada',
  'Kai',
  'Leila',
  'Mateo',
  'Nia',
  'Omar',
  'Priya',
  'Quinn',
  'Rosa',
  'Sam',
  'Tariq',
  'Uma',
  'Wei',
  'Yusuf',
  'Zoe',
  'Aiden',
  'Mei',
  'Noah',
  'Ava',
  'Ravi',
  'Lena',
  'Kofi',
  'Sofia',
] as const;

export interface Noun {
  singular: string;
  plural: string;
  /** The countable-objects icon for this noun, if there is one. */
  icon?: ObjectIcon;
}

/** Everyday countable things. Plurals are spelled out, so irregular ones are right. */
export const NOUNS: readonly Noun[] = [
  { singular: 'apple', plural: 'apples', icon: 'apple' },
  { singular: 'star', plural: 'stars', icon: 'star' },
  { singular: 'ball', plural: 'balls', icon: 'ball' },
  { singular: 'fish', plural: 'fish', icon: 'fish' },
  { singular: 'flower', plural: 'flowers', icon: 'flower' },
  { singular: 'car', plural: 'cars', icon: 'car' },
  { singular: 'dot', plural: 'dots', icon: 'dot' },
  { singular: 'book', plural: 'books' },
  { singular: 'box', plural: 'boxes' },
  { singular: 'pencil', plural: 'pencils' },
  { singular: 'sticker', plural: 'stickers' },
  { singular: 'cookie', plural: 'cookies' },
  { singular: 'leaf', plural: 'leaves' },
  { singular: 'mouse', plural: 'mice' },
  { singular: 'peach', plural: 'peaches' },
  { singular: 'strawberry', plural: 'strawberries' },
];

export const PICTURE_NOUNS = NOUNS.filter((n): n is Noun & { icon: ObjectIcon } => !!n.icon);

/** The noun for an icon. */
export function nounForIcon(icon: ObjectIcon): Noun {
  return PICTURE_NOUNS.find((n) => n.icon === icon) ?? { singular: icon, plural: `${icon}s` };
}

/** "1 apple", "3 apples", "0 apples". */
export const countNoun = (n: number, noun: Noun) => `${n} ${n === 1 ? noun.singular : noun.plural}`;

export const pickName = (rng: Rng) => rng.pick(NAMES);
export const pickNoun = (rng: Rng, nouns: readonly Noun[] = NOUNS) => rng.pick(nouns);

/** Two different names. */
export function pickNames(rng: Rng, count: number): string[] {
  return rng.shuffle(NAMES).slice(0, count);
}

/**
 * Fills "{name} has {apples}." from `vars`. A value of `[n, noun]` becomes "n apples" with the
 * right plural. Throws on a missing variable so typos fail in tests, not in front of students.
 */
export function fill(
  template: string,
  vars: Record<string, string | number | [number, Noun]>,
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const v = vars[key];
    if (v === undefined) throw new Error(`Template variable {${key}} is missing`);
    return Array.isArray(v) ? countNoun(v[0], v[1]) : String(v);
  });
}
