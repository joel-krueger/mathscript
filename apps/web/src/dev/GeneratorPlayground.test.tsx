import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp, signedOut, stubApi } from '../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('generator playground (T5.12)', () => {
  it('shows a problem, steps seeds and difficulties, and checks answers', async () => {
    stubApi({ 'GET /auth/me': { body: signedOut } });
    renderApp('/dev/generators');
    expect(await screen.findByRole('heading', { name: 'Generator playground' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Generator'), { target: { value: 'add-within-10' } });
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    const answer = screen.getByTestId('answer').textContent!;
    expect(screen.getByText('What number is missing?')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Try an answer'), { target: { value: answer } });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByRole('status').textContent).toBe('Correct');

    fireEvent.change(screen.getByLabelText('Try an answer'), { target: { value: 'banana' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByRole('status').textContent).toMatch(/Can’t read that: Type a whole number/);

    const seed = screen.getByLabelText('Seed') as HTMLInputElement;
    const before = seed.value;
    fireEvent.click(screen.getByRole('button', { name: 'Next seed' }));
    expect(Number(seed.value)).toBe(Number(before) + 1);
    // A new problem clears the old verdict.
    expect(screen.queryByRole('status')).toBeNull();
  });
});
