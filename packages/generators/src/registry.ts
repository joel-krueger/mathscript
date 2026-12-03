import type { Generator } from './types.js';
import { ALL_GENERATORS } from './generators/index.js';

// The generator registry (T5.2). Add new generators to ALL_GENERATORS in generators/index.ts.

export interface Registry {
  get(key: string): Generator | undefined;
  list(): Generator[];
}

/** Builds a registry, rejecting duplicate keys. */
export function createRegistry(generators: readonly Generator[]): Registry {
  const byKey = new Map<string, Generator>();
  for (const gen of generators) {
    if (byKey.has(gen.key)) throw new Error(`Duplicate generator key "${gen.key}"`);
    if (!Number.isInteger(gen.version) || gen.version < 1) {
      throw new Error(`Generator "${gen.key}" needs a positive integer version`);
    }
    byKey.set(gen.key, gen);
  }
  const sorted = [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
  return { get: (key) => byKey.get(key), list: () => [...sorted] };
}

const registry = createRegistry(ALL_GENERATORS);

export const getGenerator = (key: string) => registry.get(key);
export const listGenerators = () => registry.list();
