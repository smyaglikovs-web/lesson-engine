# Local print QR encoding

The A4 worksheet generates QR codes entirely on the device, with no request to a remote QR service. The encoder is the exact pinned `qrcode-generator@2.0.4` npm package (MIT, copyright 2009 Kazuhiko Arase), from [upstream tag js2.0.4](https://github.com/kazuhikoarase/qrcode-generator/tree/83b7e8fe3fddd3b0368dbafd6ce56995bd25e3c8). The exact upstream license is distributed at `/licenses/qrcode-generator-2.0.4-LICENSE.txt`.

Absolute HTTP(S) links retain their complete original payload; root-relative media links become absolute on the Lesson Engine origin so printed codes can be scanned from another device. Oversized, unsupported or malformed payloads show an explicit status instead of sending them to any service.
