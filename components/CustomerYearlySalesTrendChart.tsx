import React, { useId, useLayoutEffect, useRef, useState } from 'react';

export type TrendYear = { year: number; total: number; isCurrentYear: boolean };

const tooltipPeso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 2 });
const axisPeso = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  notation: 'compact',
  maximumFractionDigits: 1,
});

const HEIGHT = 176;
const PLOT_TOP = 12;
const PLOT_BOTTOM = HEIGHT - 26;
const Y_AXIS_WIDTH = 52;
const PLOT_INSET_X = 18;
const MIN_LABEL_SPACING = 40;
const TOOLTIP_HALF_WIDTH = 72;

const round = (value: number) => Math.round(value * 10) / 10;

/** Round the axis maximum up to a 1/2/2.5/5 × 10ⁿ step so gridlines read cleanly. */
export const niceTicks = (max: number, targetCount = 4): number[] => {
  if (!(max > 0)) return [0, 1];
  const rawStep = max / targetCount;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rawStep) ?? 10 * magnitude;
  const count = Math.ceil(max / step);
  return Array.from({ length: count + 1 }, (_, index) => index * step);
};

type Point = { x: number; y: number };

/** Monotone cubic (Fritsch–Carlson) segments: smooth, but never overshoots the data, so the curve can't dip below ₱0. */
const monotoneSegments = (points: Point[]): string[] => {
  const n = points.length;
  if (n < 2) return [];
  const slopes = points.slice(0, -1).map((point, index) => (points[index + 1].y - point.y) / (points[index + 1].x - point.x));
  const tangents = points.map((_, index) => {
    if (index === 0) return slopes[0];
    if (index === n - 1) return slopes[n - 2];
    return slopes[index - 1] * slopes[index] <= 0 ? 0 : (slopes[index - 1] + slopes[index]) / 2;
  });
  slopes.forEach((slope, index) => {
    if (slope === 0) {
      tangents[index] = 0;
      tangents[index + 1] = 0;
      return;
    }
    const a = tangents[index] / slope;
    const b = tangents[index + 1] / slope;
    const magnitude = a * a + b * b;
    if (magnitude > 9) {
      const tau = 3 / Math.sqrt(magnitude);
      tangents[index] = tau * a * slope;
      tangents[index + 1] = tau * b * slope;
    }
  });
  return slopes.map((_, index) => {
    const start = points[index];
    const end = points[index + 1];
    const third = (end.x - start.x) / 3;
    return `C${round(start.x + third)} ${round(start.y + tangents[index] * third)} ${round(end.x - third)} ${round(end.y - tangents[index + 1] * third)} ${round(end.x)} ${round(end.y)}`;
  });
};

/** Width of the element, rounded to whole pixels so sub-pixel jitter never re-renders. */
const useElementWidth = <T extends HTMLElement>() => {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const update = (next: number) => setWidth(Math.max(0, Math.round(next)));
    update(element.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => update(entries[0]?.contentRect.width ?? 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
};

const describeYear = ({ year, isCurrentYear }: TrendYear) => `${year} ${isCurrentYear ? 'year to date' : 'full year'}`;

const CustomerYearlySalesTrendChart: React.FC<{ years: TrendYear[] }> = ({ years }) => {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const gradientId = `yearly-sales-fill-${useId().replace(/:/g, '')}`;

  const count = years.length;
  const ticks = niceTicks(Math.max(0, ...years.map((entry) => entry.total)));
  const axisMax = ticks[ticks.length - 1];
  const plotLeft = Y_AXIS_WIDTH + PLOT_INSET_X;
  const plotRight = Math.max(plotLeft, width - PLOT_INSET_X);
  const plotWidth = plotRight - plotLeft;
  const xAt = (index: number) => (count === 1 ? plotLeft + plotWidth / 2 : plotLeft + (index * plotWidth) / (count - 1));
  const yAt = (value: number) => PLOT_BOTTOM - (value / axisMax) * (PLOT_BOTTOM - PLOT_TOP);
  const points = years.map((entry, index) => ({ x: xAt(index), y: yAt(entry.total) }));

  // Partial current year gets a dashed final segment so a YTD dip doesn't read as a full-year drop.
  const segments = monotoneSegments(points);
  const hasPartialYear = count > 1 && years[count - 1].isCurrentYear;
  const solidSegments = hasPartialYear ? segments.slice(0, -1) : segments;
  const start = points[0];
  const solidPath = start ? `M${round(start.x)} ${round(start.y)}${solidSegments.join('')}` : '';
  const dashedPath = hasPartialYear ? `M${round(points[count - 2].x)} ${round(points[count - 2].y)}${segments[count - 2]}` : '';
  const last = points[count - 1];
  const areaPath = start && count > 1
    ? `M${round(start.x)} ${PLOT_BOTTOM}L${round(start.x)} ${round(start.y)}${segments.join('')}L${round(last.x)} ${PLOT_BOTTOM}Z`
    : '';

  // Thin year labels instead of scrolling; first and latest years always stay visible.
  const pointSpacing = count > 1 ? plotWidth / (count - 1) : plotWidth;
  const labelStep = Math.max(1, Math.ceil(MIN_LABEL_SPACING / Math.max(1, pointSpacing)));
  const isLabelVisible = (index: number) =>
    index === count - 1 || (index % labelStep === 0 && (count - 1 - index) * pointSpacing >= MIN_LABEL_SPACING);

  const indexFromClientX = (clientX: number, element: Element) => {
    const offset = clientX - element.getBoundingClientRect().left;
    if (count === 1) return 0;
    const raw = Math.round(((offset - plotLeft) / plotWidth) * (count - 1));
    return Math.min(count - 1, Math.max(0, raw));
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, (current: number) => number> = {
      ArrowLeft: (current) => Math.max(0, current - 1),
      ArrowRight: (current) => Math.min(count - 1, current + 1),
      Home: () => 0,
      End: () => count - 1,
    };
    if (event.key === 'Escape') {
      setActiveIndex(null);
      return;
    }
    const move = keys[event.key];
    if (!move) return;
    // The customer detail modal switches tabs on window-level arrow keys; keep them inside the chart.
    event.preventDefault();
    event.stopPropagation();
    setActiveIndex((current) => move(current ?? count - 1));
  };

  const active = activeIndex === null ? null : years[activeIndex];
  const activePoint = activeIndex === null ? null : points[activeIndex];
  const tooltipAbove = activePoint ? activePoint.y > 60 : true;

  return (
    <div
      ref={containerRef}
      className="relative w-full min-w-0 rounded-md text-brand-blue outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 dark:text-blue-400 dark:focus-visible:ring-offset-slate-900"
      style={{ height: HEIGHT }}
      role="group"
      aria-roledescription="chart"
      aria-label={`Annual sales trend from ${years[0].year} to ${years[count - 1].year}. Use left and right arrow keys to read each year.`}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onBlur={() => setActiveIndex(null)}
      data-testid="customer-yearly-sales-chart"
      data-year-count={count}
    >
      <span className="sr-only">
        {years.map((entry) => `${describeYear(entry)}: ${tooltipPeso.format(entry.total)}`).join('; ')}
      </span>
      <span className="sr-only" aria-live="polite">
        {active ? `${describeYear(active)}: ${tooltipPeso.format(active.total)}` : ''}
      </span>

      {width > 0 ? (
        <svg
          className="absolute inset-0 block touch-pan-y select-none"
          width={width}
          height={HEIGHT}
          aria-hidden="true"
          onPointerMove={(event) => setActiveIndex(indexFromClientX(event.clientX, event.currentTarget))}
          onPointerDown={(event) => setActiveIndex(indexFromClientX(event.clientX, event.currentTarget))}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') setActiveIndex(null);
          }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity={0.18} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0.01} />
            </linearGradient>
          </defs>

          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={Y_AXIS_WIDTH}
                x2={width}
                y1={round(yAt(tick))}
                y2={round(yAt(tick))}
                className="stroke-slate-200 dark:stroke-slate-700"
                strokeDasharray={tick === 0 ? undefined : '3 4'}
              />
              <text
                x={Y_AXIS_WIDTH - 8}
                y={round(yAt(tick))}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-slate-400 text-[10px] tabular-nums dark:fill-slate-500"
              >
                {axisPeso.format(tick)}
              </text>
            </g>
          ))}

          {activePoint ? (
            <line x1={round(activePoint.x)} x2={round(activePoint.x)} y1={PLOT_TOP} y2={PLOT_BOTTOM} className="stroke-slate-300 dark:stroke-slate-600" />
          ) : null}

          {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}
          {solidPath && solidSegments.length > 0 ? (
            <path d={solidPath} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" data-testid="customer-yearly-sales-line" />
          ) : null}
          {dashedPath ? (
            <path d={dashedPath} fill="none" stroke="currentColor" strokeWidth={2.5} strokeDasharray="5 5" strokeLinecap="round" data-testid="customer-yearly-sales-ytd-line" />
          ) : null}

          {points.map((point, index) => (
            <circle
              key={years[index].year}
              cx={round(point.x)}
              cy={round(point.y)}
              r={index === activeIndex ? 5 : 3}
              strokeWidth={2}
              className={index === activeIndex ? 'fill-current stroke-white dark:stroke-slate-900' : 'fill-white stroke-current dark:fill-slate-900'}
            />
          ))}

          {years.map((entry, index) => (isLabelVisible(index) || index === activeIndex ? (
            <text
              key={entry.year}
              x={round(xAt(index))}
              y={HEIGHT - 6}
              textAnchor="middle"
              className={`text-[10px] tabular-nums ${index === activeIndex ? 'fill-slate-700 font-semibold dark:fill-slate-200' : 'fill-slate-500 dark:fill-slate-400'}`}
            >
              {entry.year}
            </text>
          ) : null))}
        </svg>
      ) : null}

      {active && activePoint ? (
        <div
          className="pointer-events-none absolute z-10 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-lg dark:border-slate-600 dark:bg-slate-800"
          style={{
            left: Math.min(Math.max(activePoint.x, TOOLTIP_HALF_WIDTH), Math.max(TOOLTIP_HALF_WIDTH, width - TOOLTIP_HALF_WIDTH)),
            top: activePoint.y,
            transform: tooltipAbove ? 'translate(-50%, calc(-100% - 10px))' : 'translate(-50%, 10px)',
          }}
          data-testid="customer-yearly-sales-tooltip"
        >
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{describeYear(active)}</p>
          <p className="mt-0.5 text-sm font-bold tabular-nums text-brand-blue dark:text-blue-300">{tooltipPeso.format(active.total)}</p>
        </div>
      ) : null}
    </div>
  );
};

export default CustomerYearlySalesTrendChart;
