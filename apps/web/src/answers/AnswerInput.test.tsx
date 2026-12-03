import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ItemInput } from '@mathscript/shared';
import { AnswerInput } from './AnswerInput';

afterEach(cleanup);

function setup(input: ItemInput, value?: string) {
  const onChange = vi.fn();
  const onSubmit = vi.fn();
  render(<AnswerInput input={input} value={value} onChange={onChange} onSubmit={onSubmit} />);
  const last = () => onChange.mock.calls.at(-1)?.[0] as string | undefined;
  return { onChange, onSubmit, last };
}
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('answer inputs (T8.2)', () => {
  it('number pad: taps, minus, delete, and Enter submits', () => {
    const { last, onSubmit } = setup({ type: 'integer' });
    tap('1');
    tap('2');
    expect(last()).toBe('12');
    tap('Minus');
    expect(last()).toBe('-12');
    tap('Delete');
    expect(last()).toBe('-1');
    fireEvent.keyDown(screen.getByLabelText('Your answer'), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('number pad keys are at least 48px tall', () => {
    setup({ type: 'integer' });
    for (const key of screen.getAllByRole('button')) expect(key.className).toMatch(/\bh-14\b/);
  });

  it('keyboard typing works and letters are ignored', () => {
    const { last, onChange } = setup({ type: 'decimal' });
    const box = screen.getByLabelText('Your answer');
    fireEvent.change(box, { target: { value: '2.5' } });
    expect(last()).toBe('2.5');
    onChange.mockClear();
    fireEvent.change(box, { target: { value: '2.5a' } });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('fraction: the pad types into the focused box; incomplete is empty', () => {
    const { last } = setup({ type: 'fraction' });
    tap('3');
    expect(last()).toBe('');
    fireEvent.focus(screen.getByLabelText('Denominator (bottom)'));
    tap('4');
    expect(last()).toBe('3/4');
  });

  it('mixed number: whole alone, or whole and fraction', () => {
    const { last } = setup({ type: 'mixedNumber' });
    tap('2');
    expect(last()).toBe('2');
    fireEvent.change(screen.getByLabelText('Numerator (top)'), { target: { value: '1' } });
    expect(last()).toBe('');
    fireEvent.change(screen.getByLabelText('Denominator (bottom)'), { target: { value: '3' } });
    expect(last()).toBe('2 1/3');
  });

  it('multiple choice: the chosen option is pressed', () => {
    const { last } = setup({ type: 'multipleChoice', options: ['6', '8'] }, '8');
    expect(screen.getByRole('button', { name: '8' }).getAttribute('aria-pressed')).toBe('true');
    tap('6');
    expect(last()).toBe('6');
  });

  it('comparison buttons have spoken names', () => {
    const { last } = setup({ type: 'comparison' });
    tap('greater than');
    expect(last()).toBe('>');
  });

  it('other types get a text box with a hint', () => {
    const { last } = setup({ type: 'coordinate' });
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: ' (3, -2) ' } });
    expect(last()).toBe('(3, -2)');
    expect(screen.getByText('Like (3, -2)')).toBeTruthy();
  });
});
