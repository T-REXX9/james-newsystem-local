import { afterEach, describe, expect, it, vi } from 'vitest';
import { FOCUS_FLASH_CLASSES, flashFocusTarget, focusSelector, focusWhenReady } from '../focusTarget';

describe('focusTarget', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  it('scrolls the target into view and flashes it briefly', () => {
    vi.useFakeTimers();
    const target = document.createElement('div');
    target.scrollIntoView = vi.fn();
    document.body.appendChild(target);

    expect(flashFocusTarget(target)).toBe(true);
    expect(target.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(target.classList.contains(FOCUS_FLASH_CLASSES[0])).toBe(true);
    vi.advanceTimersByTime(4000);
    expect(target.classList.contains(FOCUS_FLASH_CLASSES[0])).toBe(false);
  });

  it('waits for a target that renders later', () => {
    vi.useFakeTimers();
    focusWhenReady(() => document.querySelector(focusSelector('report-7')));
    const target = document.createElement('div');
    target.dataset.focusId = 'report-7';
    target.scrollIntoView = vi.fn();
    document.body.appendChild(target);
    vi.advanceTimersByTime(200);
    expect(target.scrollIntoView).toHaveBeenCalled();
  });

  it('highlights a table row through its cells, then restores them', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<table><tbody><tr data-focus-id="line-1"><td style="background-color: white">A</td><td>B</td><td>C</td></tr></tbody></table>';
    const row = document.querySelector('tr') as HTMLTableRowElement;
    row.scrollIntoView = vi.fn();
    const [first, middle, last] = Array.from(row.cells) as HTMLElement[];

    expect(flashFocusTarget(row)).toBe(true);
    expect(row.classList.contains(FOCUS_FLASH_CLASSES[0])).toBe(false);
    for (const cell of [first, middle, last]) {
      expect(cell.style.backgroundColor).not.toBe('');
      expect(cell.style.backgroundColor).not.toBe('white');
      expect(cell.style.boxShadow).toMatch(/inset 0(px)? 2px 0(px)?/);
    }
    expect(first.style.boxShadow).toMatch(/inset 2px 0(px)? 0(px)?/);
    expect(last.style.boxShadow).toMatch(/inset -2px 0(px)? 0(px)?/);
    expect(middle.style.boxShadow).not.toMatch(/inset 2px 0(px)? 0(px)?/);

    vi.advanceTimersByTime(4000);
    expect(first.style.backgroundColor).toBe('white');
    expect(middle.style.backgroundColor).toBe('');
    expect(last.style.boxShadow).toBe('');
  });

  it('does nothing when there is no target', () => {
    expect(flashFocusTarget(null)).toBe(false);
  });
});
