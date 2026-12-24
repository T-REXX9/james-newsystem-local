import { describe, expect, it, vi } from 'vitest';
import { getPageCuts } from '../exportPrintSheetJpeg';

vi.mock('html2canvas', () => ({ default: vi.fn() }));

const rows = (count: number, height: number, offset = 0) =>
  Array.from({ length: count }, (_, index) => ({ top: offset + index * height, bottom: offset + (index + 1) * height }));

describe('getPageCuts', () => {
  it('keeps a sheet on one image when it fits or no limit is set', () => {
    expect(getPageCuts(900, rows(9, 100), 1000)).toEqual([0, 900]);
    expect(getPageCuts(5000, rows(50, 100))).toEqual([0, 5000]);
  });

  it('cuts between rows and covers the whole height', () => {
    expect(getPageCuts(2500, rows(25, 100, 30), 1000)).toEqual([0, 930, 1930, 2500]);
  });

  it('does not slice a row in a neighbouring table', () => {
    const left = [{ top: 0, bottom: 500 }, { top: 500, bottom: 950 }];
    const right = [{ top: 0, bottom: 500 }, { top: 500, bottom: 1100 }];
    expect(getPageCuts(1200, [...left, ...right], 1000)).toEqual([0, 500, 1200]);
  });
});
