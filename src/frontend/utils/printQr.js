import qrcode from 'qrcode-generator';

// The upstream encoder's default conversion is 8-bit, so use exact UTF-8
// for non-ASCII lesson links. The encoder has no network or DOM dependency.
const utf8 = new TextEncoder();
qrcode.stringToBytes = value => Array.from(utf8.encode(value));
export const MAX_PRINT_QR_BYTES = 2048;

export function printQrPayload(value, origin) {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u001f\u007f]/u.test(value)) return null;
  const raw = value.trim();
  try {
    const absolute = /^https?:\/\//i.test(raw);
    // Root-relative media files need an absolute URL when scanned on a phone.
    // Preserve an already-absolute link verbatim, including the query/fragment.
    if (!absolute && !raw.startsWith('/')) return null;
    const url = absolute ? new URL(raw) : new URL(raw, origin);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const payload = absolute ? raw : url.href;
    return utf8.encode(payload).length <= MAX_PRINT_QR_BYTES ? payload : null;
  } catch { return null; }
}

export function makePrintQr(value, origin) {
  const payload = printQrPayload(value, origin);
  if (!payload) return null;
  try {
    const code = qrcode(0, 'M');
    code.addData(payload, 'Byte');
    code.make();
    const size = code.getModuleCount();
    const modules = Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => code.isDark(row, col)));
    // Vector artwork retains the required four-module white quiet zone in print.
    let path = '';
    for (let row = 0; row < size; row++) {
      for (let start = 0; start < size;) {
        if (!modules[row][start]) { start++; continue; }
        let end = start + 1;
        while (end < size && modules[row][end]) end++;
        const length = end - start;
        path += `M${start + 4} ${row + 4}h${length}v1h-${length}z`;
        start = end;
      }
    }
    return { payload, modules, size: size + 8, path };
  } catch { return null; }
}
