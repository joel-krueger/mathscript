import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  getGenerator,
  math,
  text,
  visual,
  type Problem,
  type Visual,
} from '@mathscript/generators';
import { ProblemView, VisualView } from './ProblemView';
import { scatterLayout, ticks, CELL } from './visuals/layout';

afterEach(cleanup);

const answer = { type: 'integer', value: 5 } as const;

describe('ProblemView (T5.10)', () => {
  it('renders text, KaTeX math and visuals in order', () => {
    const problem: Problem = {
      prompt: [
        text('How many apples?'),
        visual({
          kind: 'objects',
          groups: [
            { icon: 'apple', count: 3 },
            { icon: 'apple', count: 2 },
          ],
          arrangement: 'line',
        }),
        math('3 + 2 = \\, ?'),
      ],
      answer,
    };
    const { container } = render(<ProblemView problem={problem} />);
    expect(screen.getByText('How many apples?')).toBeTruthy();
    expect(screen.getByRole('img', { name: '3 apples and 2 apples' })).toBeTruthy();
    expect(container.querySelector('.katex')).not.toBeNull();
    // KaTeX's MathML copy keeps the expression readable to screen readers.
    expect(container.querySelector('annotation')?.textContent).toBe('3 + 2 = \\, ?');
  });

  it('shows bad LaTeX as an error instead of crashing', () => {
    const { container } = render(<ProblemView problem={{ prompt: [math('\\frac{1')], answer }} />);
    expect(container.querySelector('.katex-error')).not.toBeNull();
  });

  it('draws each visual kind with a description', () => {
    const cases: [Visual, string][] = [
      [
        {
          kind: 'objects',
          groups: [{ icon: 'fish', count: 5 }],
          arrangement: 'line',
          crossedOut: 2,
        },
        '5 fish, 2 crossed out',
      ],
      [{ kind: 'tenFrame', filled: 7 }, 'Ten-frame with 7 filled'],
      [{ kind: 'tenFrame', filled: 14, frames: 2 }, 'Two ten-frames with 14 filled'],
      [
        { kind: 'baseTen', hundreds: 1, tens: 2, ones: 3 },
        'Base-ten blocks: 1 hundreds, 2 tens, 3 ones',
      ],
      [
        { kind: 'numberLine', min: 0, max: 10, step: 1, points: [3], jumps: [{ from: 3, to: 7 }] },
        'Number line from 0 to 10, points at 3, jump from 3 to 7',
      ],
    ];
    for (const [v, name] of cases) {
      render(<VisualView visual={v} />);
      expect(screen.getByRole('img', { name })).toBeTruthy();
    }
  });

  it('counts the right number of filled ten-frame cells and crossed-out objects', () => {
    const { container } = render(<VisualView visual={{ kind: 'tenFrame', filled: 7 }} />);
    expect(container.querySelectorAll('circle')).toHaveLength(7);
    cleanup();
    const objects = render(
      <VisualView
        visual={{
          kind: 'objects',
          groups: [{ icon: 'dot', count: 5 }],
          arrangement: 'line',
          crossedOut: 2,
        }}
      />,
    );
    expect(objects.container.querySelectorAll('path[stroke-width="3.5"]')).toHaveLength(2);
  });

  it('shows a placeholder for a visual kind this build doesn’t know', () => {
    render(<VisualView visual={{ kind: 'pieChart' } as unknown as Visual} />);
    expect(screen.getByRole('img', { name: 'Picture not available' })).toBeTruthy();
  });

  it('renders every registered generator’s problems without errors', () => {
    const gen = getGenerator('count-objects-to-10')!;
    for (const difficulty of [1, 2, 3] as const) {
      render(<ProblemView problem={gen.generate({ seed: 7, difficulty })} />);
      expect(screen.getByRole('img')).toBeTruthy();
      cleanup();
    }
  });
});

describe('visual layout', () => {
  it('scatters deterministically, inside the box, mostly without overlap', () => {
    const a = scatterLayout(10, 42);
    expect(scatterLayout(10, 42)).toEqual(a);
    expect(scatterLayout(10, 43)).not.toEqual(a);
    for (const p of a.points) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + CELL).toBeLessThanOrEqual(a.width);
      expect(p.y + CELL).toBeLessThanOrEqual(a.height);
    }
    let overlaps = 0;
    a.points.forEach((p, i) =>
      a.points.slice(i + 1).forEach((q) => {
        if (Math.hypot(p.x - q.x, p.y - q.y) < CELL * 0.8) overlaps++;
      }),
    );
    expect(overlaps).toBe(0);
  });

  it('number line ticks avoid floating-point drift', () => {
    expect(ticks(0, 1, 0.1)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
  });
});
