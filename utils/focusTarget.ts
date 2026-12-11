/**
 * Deep links (Staff Activity, notifications): bring the exact item into view
 * and flash it so the user sees what the link pointed at.
 */

/** Ring + tint shown on the target for a moment. Literal class names so Tailwind keeps them. */
export const FOCUS_FLASH_CLASSES = ['ring-2', 'ring-amber-400', 'ring-offset-2', 'bg-amber-50', 'dark:bg-amber-900/30'];

const FLASH_MS = 2400;

/** Scrolls `element` to the centre and flashes it. Returns false when there is nothing to show. */
export const flashFocusTarget = (element: Element | null | undefined): boolean => {
  if (!element) return false;
  if (typeof (element as HTMLElement).scrollIntoView === 'function') {
    (element as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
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
