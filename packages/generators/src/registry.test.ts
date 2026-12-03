import { describe, expect, it } from 'vitest';
import { createRegistry, getGenerator, listGenerators } from './registry.js';
import { text } from './prompt.js';
import { defineGenerator } from './types.js';

const dummy = defineGenerator({
  key: 'dummy',
  version: 1,
  description: 'Always 2.',
  generate: () => ({ prompt: [text('1 + 1?')], answer: { type: 'integer', value: 2 } }),
});

describe('registry (T5.2)', () => {
  it('looks generators up by key and lists them sorted', () => {
    const zed = { ...dummy, key: 'zed' };
    const reg = createRegistry([zed, dummy]);
    expect(reg.get('dummy')).toBe(dummy);
    expect(reg.get('missing')).toBeUndefined();
    expect(reg.list().map((g) => g.key)).toEqual(['dummy', 'zed']);
  });

  it('rejects duplicate keys and bad versions', () => {
    expect(() => createRegistry([dummy, dummy])).toThrow(/Duplicate generator key "dummy"/);
    expect(() => createRegistry([{ ...dummy, version: 0 }])).toThrow(/version/);
  });

  it('the default registry has the Kindergarten generators', () => {
    expect(listGenerators().map((g) => g.key)).toEqual([
      'add-within-10',
      'add-within-5',
      'compare-numbers-to-10',
      'count-objects-to-10',
      'subtract-within-5',
    ]);
    expect(getGenerator('add-within-10')?.version).toBe(1);
  });
});
