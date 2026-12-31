// The bundled legacy build supports a wider range of teacher browsers than
// the modern PDF.js build. Do not fetch a parser or its worker from a CDN.
import { getDocument, GlobalWorkerOptions, version } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;
const MAX_PAGE_SIDE = 4096;
const MAX_CANVAS_PIXELS = 8_000_000;

function localAssets() {
  const relative = import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : `${import.meta.env.BASE_URL}pdfjs/${version}/`;
  return new URL(relative, window.location.href).href;
}

async function renderPage(page) {
  // Retain the old 1.25 scale for ordinary pages. Limit unusually large pages
  // so malformed dimensions cannot directly allocate an enormous canvas.
  const natural = page.getViewport({ scale: 1 });
  if (!Number.isFinite(natural.width) || !Number.isFinite(natural.height) || natural.width <= 0 || natural.height <= 0) {
    throw new Error('Некорректный размер страницы PDF');
  }
  const scale = Math.min(1.25, MAX_PAGE_SIDE / Math.max(natural.width, natural.height),
    Math.sqrt(MAX_CANVAS_PIXELS / (natural.width * natural.height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  try {
    // No annotation layer, scripting manager or PDF links are created; only
    // the static page appearance is rendered to an image.
    await page.render({ canvas, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.8);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** Preserve existing importer semantics: extract text with page markers;
 * if the document has little text, return previews of its first six pages.
 * Neither this function nor its worker uploads the document.
 */
export async function readPdfForImport(file) {
  const root = localAssets();
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: root + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: root + 'standard_fonts/',
    wasmUrl: root + 'wasm/',
    iccUrl: root + 'iccs/',
    // PDF.js removed this old eval feature after CVE-2024-4367. Retain the
    // explicit false flag as defense-in-depth if compatible versions change.
    isEvalSupported: false,
    enableXfa: false,
    disableWorkerRendering: true,
  });
  try {
    const pdf = await task.promise;
    let text = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      try {
        const content = await page.getTextContent();
        text += `\n--- PAGE ${i} ---\n` + content.items.map(item => item.str || '').join(' ');
      } finally {
        page.cleanup();
      }
    }
    const cleanChars = text.replace(/--- PAGE \d+ ---/g, '').trim();
    if (cleanChars.length > 80) return { text, images: [] };

    const images = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 6); i++) {
      const page = await pdf.getPage(i);
      try { images.push(await renderPage(page)); }
      finally { page.cleanup(); }
    }
    return { text, images };
  } finally {
    // Release the worker, caches, page data and fonts on success AND error.
    await task.destroy();
  }
}
