/**
 * Deep links (Staff Activity, notifications): bring the exact item into view
 * and flash it so the user sees what the link pointed at.
 */

/** Ring + tint shown on the target for a moment. Literal class names so Tailwind keeps them. */
export const FOCUS_FLASH_CLASSES = ['ring-2', 'ring-amber-400', 'ring-offset-2', 'bg-amber-50', 'dark:bg-amber-900/30'];

const FLASH_MS = 3500;

const ROW_TINT = 'rgba(251, 191, 36, 0.22)';
const ROW_EDGE = '#f59e0b';

/**
 * Table rows cannot draw a ring or reliably show a background (cells paint over
 * them), so the row is highlighted through its cells: a tint on every cell and
 * an amber outline made from the cells' top/bottom edges plus the outer sides.
 */
const flashTableRow = (row: HTMLTableRowElement): void => {
  const cells = Array.from(row.cells) as HTMLElement[];
  const saved = cells.map((cell) => [cell.style.backgroundColor, cell.style.boxShadow, cell.style.transition] as const);
  cells.forEach((cell, index) => {
    const edges = [`inset 0 2px 0 ${ROW_EDGE}`, `inset 0 -2px 0 ${ROW_EDGE}`];
    if (index === 0) edges.push(`inset 2px 0 0 ${ROW_EDGE}`);
    if (index === cells.length - 1) edges.push(`inset -2px 0 0 ${ROW_EDGE}`);
    cell.style.transition = 'background-color 0.3s';
    cell.style.backgroundColor = ROW_TINT;
    cell.style.boxShadow = edges.join(', ');
  });
  window.setTimeout(() => {
    cells.forEach((cell, index) => {
      [cell.style.backgroundColor, cell.style.boxShadow, cell.style.transition] = saved[index];
    });
  }, FLASH_MS);
};

/** Scrolls `element` to the centre and flashes it. Returns false when there is nothing to show. */
export const flashFocusTarget = (element: Element | null | undefined): boolean => {
  if (!element) return false;
  if (typeof (element as HTMLElement).scrollIntoView === 'function') {
    (element as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  if (element.tagName === 'TR') {
    flashTableRow(element as HTMLTableRowElement);
    return true;
  }
  element.classList.add(...FOCUS_FLASH_CLASSES);
  window.setTimeout(() => element.classList.remove(...FOCUS_FLASH_CLASSES), FLASH_MS);
  return true;
};

/**
 * Waits for the target to render (lists load asynchronously), then flashes it.
 * Gives up after `timeoutMs`. Returns a cancel function for effect cleanup.
 */
export const focusWhenReady = (find: () => Element | null | undefined, timeoutMs = 8000): (() => void) => {
  let cancelled = false;
  let frame = 0;
  const started = Date.now();
  const attempt = () => {
    if (cancelled) return;
    if (flashFocusTarget(find())) return;
    if (Date.now() - started > timeoutMs) return;
    frame = window.setTimeout(attempt, 120);
  };
  attempt();
  return () => {
    cancelled = true;
    window.clearTimeout(frame);
  };
};

/** Attribute that marks an item as a deep-link target: `data-focus-id="<id>"`. */
export const focusSelector = (id: string): string => `[data-focus-id="${CSS.escape(id)}"]`;
