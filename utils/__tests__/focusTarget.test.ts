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
    vi.advanceTimersByTime(3000);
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

  it('does nothing when there is no target', () => {
    expect(flashFocusTarget(null)).toBe(false);
  });
});
