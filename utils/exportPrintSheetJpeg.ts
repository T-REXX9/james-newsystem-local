import html2canvas from 'html2canvas';

export interface ExportPrintSheetJpegOptions {
  element: HTMLElement;
  filename: string;
  quality?: number;
  /** Lay the sheet out at this width while capturing, so the image does not depend on the screen size. */
  layoutWidth?: number;
  /** Minimum pixels per CSS pixel; keeps small text readable on standard-density screens. */
  minScale?: number;
  /** Split sheets taller than this (CSS px) into numbered images, cut between table rows. */
  maxPageHeight?: number;
}

/** Page boundaries for a tall sheet: each cut is the last row edge that fits and does not slice a row in a neighbouring table. */
export function getPageCuts(height: number, rows: Array<{ top: number; bottom: number }>, maxPageHeight?: number): number[] {
  const cuts = [0];
  if (!maxPageHeight || height <= maxPageHeight) return [0, height];
  const edges = rows
    .map((row) => Math.round(row.bottom))
    .filter((edge) => !rows.some((row) => row.top + 1 < edge && edge < row.bottom - 1))
    .sort((a, b) => a - b);
  while (height - cuts[cuts.length - 1] > maxPageHeight) {
    const start = cuts[cuts.length - 1];
    const fitting = edges.filter((edge) => edge > start && edge <= start + maxPageHeight);
    cuts.push(fitting.length ? fitting[fitting.length - 1] : start + maxPageHeight);
  }
  return [...cuts, height];
}

/**
 * Capture a print-sheet DOM node as a JPEG download.
 * Used so Export JPEG matches the print layout (not the editable form).
 */
export async function exportPrintSheetAsJpeg({
  element,
  filename,
  quality = 0.92,
  layoutWidth,
  minScale = 0,
  maxPageHeight,
}: ExportPrintSheetJpegOptions): Promise<void> {
  await document.fonts?.ready;

  const previousWidth = element.style.width;
  if (layoutWidth) element.style.width = `${layoutWidth}px`;
  try {
    await captureSheet({ element, filename, quality, minScale, maxPageHeight });
  } finally {
    element.style.width = previousWidth;
  }
}

function getRowRanges(sheet: HTMLElement): Array<{ top: number; bottom: number }> {
  const sheetTop = sheet.getBoundingClientRect().top;
  return Array.from(sheet.querySelectorAll('tr')).map((row) => {
    const rect = row.getBoundingClientRect();
    return { top: rect.top - sheetTop, bottom: rect.bottom - sheetTop };
  });
}

async function captureSheet({
  element,
  filename,
  quality,
  minScale,
  maxPageHeight,
}: { element: HTMLElement; filename: string; quality: number; minScale: number; maxPageHeight?: number }): Promise<void> {
  const bounds = element.getBoundingClientRect();
  const exportWidth = Math.ceil(Math.max(element.scrollWidth, element.clientWidth, bounds.width, 1));
  let exportHeight = Math.ceil(Math.max(element.scrollHeight, element.clientHeight, bounds.height, 1));
  let rows = maxPageHeight ? getRowRanges(element) : [];
  if (maxPageHeight && document.documentElement.clientWidth < exportWidth) {
    // The capture uses a wider window than this screen, so measure in that layout instead.
    await renderSheet(element, exportWidth, 1, 0, 1, 1, (clone) => {
      exportHeight = Math.ceil(clone.getBoundingClientRect().height);
      rows = getRowRanges(clone);
    });
  }
  const cuts = getPageCuts(exportHeight, rows, maxPageHeight);
  const pageCount = cuts.length - 1;
  const baseName = filename.replace(/\.jpg$/, '');

  for (let page = 0; page < pageCount; page += 1) {
    const canvas = await renderSheet(element, exportWidth, exportHeight, cuts[page], cuts[page + 1] - cuts[page], minScale);
    await downloadCanvas(canvas, pageCount > 1 ? `${baseName}-page-${page + 1}-of-${pageCount}.jpg` : `${baseName}.jpg`, quality);
  }
}

function renderSheet(
  element: HTMLElement,
  exportWidth: number,
  exportHeight: number,
  y: number,
  height: number,
  minScale: number,
  onLayout?: (clone: HTMLElement) => void,
): Promise<HTMLCanvasElement> {
  return html2canvas(element, {
    backgroundColor: '#ffffff',
    scale: Math.max(minScale, Math.min(2, window.devicePixelRatio || 1.5)),
    useCORS: true,
    width: exportWidth,
    height,
    y,
    scrollX: 0,
    scrollY: 0,
    windowWidth: Math.max(document.documentElement.clientWidth, exportWidth),
    windowHeight: Math.max(document.documentElement.clientHeight, exportHeight),
    onclone: (_document, clonedElement) => {
      clonedElement.style.width = `${exportWidth}px`;
      clonedElement.style.height = 'auto';
      clonedElement.style.minHeight = `${exportHeight}px`;
      clonedElement.style.overflow = 'visible';
      clonedElement.style.boxShadow = 'none';
      clonedElement.style.border = 'none';
      clonedElement.style.margin = '0';
      clonedElement.style.borderRadius = '0';
      onLayout?.(clonedElement);
    },
  });
}

function downloadCanvas(canvas: HTMLCanvasElement, filename: string, quality: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Unable to create JPEG image.'));
          return;
        }

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        resolve();
      },
      'image/jpeg',
      quality
    );
  });
}

export function waitForPrintSheet(getSheet: () => HTMLElement | null, timeoutMs = 3000): Promise<HTMLElement> {
  return new Promise((resolve, reject) => {
    const started = Date.now();

    const tick = () => {
      const sheet = getSheet();
      if (sheet && sheet.offsetWidth > 0 && sheet.offsetHeight > 0) {
        resolve(sheet);
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error('Print layout was not ready for export.'));
        return;
      }
      window.requestAnimationFrame(tick);
    };

    window.requestAnimationFrame(tick);
  });
}
