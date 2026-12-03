import { describe, expect, it } from 'vitest';
import { latexToSpeech } from './speech';

describe('latexToSpeech', () => {
  it.each([
    ['4 + 1 = \\, ?', '4 plus 1 equals what'],
    ['5 - 3 = \\, ?', '5 minus 3 equals what'],
    ['3 \\times 4', '3 times 4'],
    ['12 \\div 3', '12 divided by 3'],
    ['\\frac{3}{4} + \\frac{1}{4}', '3 over 4 plus 1 over 4'],
    ['7 \\, \\square \\, 9', '7 blank 9'],
    ['x \\le -2', 'x is less than or equal to negative 2'],
    ['6 > 2', '6 is greater than 2'],
  ])('%s → %s', (latex, words) => expect(latexToSpeech(latex)).toBe(words));
});
