import { describe, expect, it } from 'vitest';
import { CatalogError } from './catalog.js';
import { parseInline, parseLessonBody, parseLessons } from './lessons.js';
import { loadCatalog } from './load.js';

describe('lesson format (T10.1)', () => {
  it('inline: bold and math', () => {
    expect(parseInline('So **2 more** is $3 + 2$.')).toEqual([
      { type: 'text', value: 'So ' },
      { type: 'text', value: '2 more', bold: true },
      { type: 'text', value: ' is ' },
      { type: 'math', latex: '3 + 2' },
      { type: 'text', value: '.' },
    ]);
  });

  it('blocks: headings, paragraphs, lists, visuals, examples', () => {
    const blocks = parseLessonBody(
      [
        '# Title',
        'One line',
        'and the next.',
        '',
        '- first',
        '- second',
        '```visual',
        '{ "kind": "tenFrame", "filled": 4 }',
        '```',
        '::example 2',
      ].join('\n'),
    );
    expect(blocks).toEqual([
      { type: 'heading', text: 'Title' },
      { type: 'paragraph', inline: [{ type: 'text', value: 'One line and the next.' }] },
      {
        type: 'list',
        items: [[{ type: 'text', value: 'first' }], [{ type: 'text', value: 'second' }]],
      },
      { type: 'visual', visual: { kind: 'tenFrame', filled: 4 } },
      { type: 'example', difficulty: 2 },
    ]);
  });

  it('reports bad visuals, unknown directives, and unclosed blocks with line numbers', () => {
    const issues: string[] = [];
    parseLessonBody(
      '```visual\n{ "kind": "nope" }\n```\n::quiz\n::example 4\n```visual\n{}',
      issues,
      'x.md',
    );
    expect(issues).toEqual([
      expect.stringMatching(/^x\.md, line 1: bad visual/),
      'x.md, line 4: unknown directive "::quiz"',
      'x.md, line 5: ::example takes a difficulty of 1, 2 or 3',
      'x.md, line 6: the ```visual block is never closed',
      'x.md: the lesson is empty',
    ]);
  });

  it('checks front matter, the file name, and the skill', () => {
    const catalog = loadCatalog();
    const file = (name: string, fm: string) => ({ name, text: `---\n${fm}\n---\nHello.\n` });
    expect(() =>
      parseLessons(
        [
          file('add-within-5.md', 'skill: add-within-5\ntitle: Hi\nversion: 0\nexampleSeed: 1'),
          file('wrong.md', 'skill: add-within-10\ntitle: Hi\nversion: 1\nexampleSeed: 1'),
          file('nope.md', 'skill: nope\ntitle: Hi\nversion: 1\nexampleSeed: 1'),
          { name: 'bare.md', text: 'No front matter' },
        ],
        catalog,
      ),
    ).toThrow(CatalogError);
    const issues = (fn: () => unknown) => {
      try {
        fn();
      } catch (err) {
        return (err as CatalogError).issues;
      }
      return [];
    };
    const noGenerator = file(
      'count-to-100.md',
      'skill: count-to-100\ntitle: Hi\nversion: 1\nexampleSeed: 1',
    );
    noGenerator.text = noGenerator.text.replace('Hello.', '::example 1');
    expect(issues(() => parseLessons([noGenerator], catalog))).toEqual([
      'lessons/count-to-100.md: worked examples need the skill to have a generator',
    ]);
  });

  it('the shipped lessons load', () => {
    const { lessons = [] } = loadCatalog();
    expect(lessons.map((l) => l.skill)).toEqual([
      'add-within-10',
      'add-within-5',
      'compare-numbers-to-10',
      'count-objects-to-10',
      'subtract-within-5',
    ]);
    expect(lessons.every((l) => l.blocks.some((b) => b.type === 'example'))).toBe(true);
  });
});
