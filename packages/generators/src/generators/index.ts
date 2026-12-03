import type { Generator } from '../types.js';
import { addWithin10 } from './add-within-10.js';
import { addWithin5 } from './add-within-5.js';
import { compareNumbersTo10 } from './compare-numbers-to-10.js';
import { countObjectsTo10 } from './count-objects-to-10.js';
import { subtractWithin5 } from './subtract-within-5.js';

/** Every generator. Add new ones here; the catalog check fails for skills whose key is missing. */
export const ALL_GENERATORS: readonly Generator[] = [
  addWithin10,
  addWithin5,
  compareNumbersTo10,
  countObjectsTo10,
  subtractWithin5,
];
