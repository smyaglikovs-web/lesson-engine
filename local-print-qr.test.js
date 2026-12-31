import test from 'node:test';
import assert from 'node:assert/strict';
import { makePrintQr, printQrPayload, MAX_PRINT_QR_BYTES } from './src/frontend/utils/printQr.js';

const origin = 'https://lesson.test';

test('print QR preserves external URL exactly, including escaped and Unicode text', () => {
  const value = 'https://example.test/курс?clip=a%2Fb&topic=☕#part';
  assert.equal(printQrPayload(value, origin), value);
  const code = makePrintQr(value, origin);
  assert.equal(code.payload, value);
  assert.equal(code.size, code.modules.length + 8);
  assert.ok(code.modules.every(row => row.length === code.modules.length));
  assert.match(code.path, /^M4 4h7v1h-7z/);
});

test('print QR gives a scanner a complete same-origin media URL', () => {
  const code = makePrintQr('/api/media/qa-recording.wav?part=1#listen', origin);
  assert.equal(code.payload, origin + '/api/media/qa-recording.wav?part=1#listen');
  assert.ok(code.path.length > 0);
});

test('print QR rejects unsupported, malformed and oversized payloads without a network fallback', () => {
  for (const value of ['', undefined, 'javascript:alert(1)', 'data:text/plain,test', 'blob:https://example.test/x', 'https://', 'https://example.test/a\nnext', 'https://example.test/'+ 'x'.repeat(MAX_PRINT_QR_BYTES)]) assert.equal(makePrintQr(value, origin), null);
});
