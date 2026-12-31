# Existing PDF import: local security update

The prior importer loaded PDF.js 3.11.174 from a third-party CDN. Mozilla's
[CVE-2024-4367 / GHSA-wgrm-67xf-hhpq](https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq)
lists versions up to 4.1.392 as affected and 4.2.67 as fixed. This update pins
the current verified stable release, [6.5.438](https://github.com/mozilla/pdf.js/releases/tag/v6.5.438),
from the official npm package. The build uses its legacy browser build for
compatibility and a matching hashed module worker. The parser is loaded only
for a PDF upload. The build serves versioned local CMaps, standard fonts,
image-decoder WASM and ICC profiles together with their license files; no PDF
scripting sandbox is used. Node 22.13+ (or Node 24+) is required by the package.

No lesson/book schema, database migration, AI settings or import redesign
are included. The existing text-first flow still extracts all pages with page
markers; low-text PDFs still prepare up to six page JPEGs at the original 1.25
scale (exceptionally large page canvases are bounded). Page rotation is
respected. The original source file is read in the browser, never uploaded by
the PDF parser. The existing later explicit AI scan action is unchanged; this
patch does not provide OCR or validate the AI service. Error handling preserves
the currently loaded material, and the parser's worker is destroyed on success
or failure. A patched parser is not a guarantee against every possible
malicious or resource-intensive PDF.

## Regression checks

```sh
npm run build
LEGO_EXPECT_STRICT=1 npm test
PDF_CHROMIUM=/path/to/chromium python test-fixtures/ui/pdf-import-browser.py
```

The browser harness runs the real bundled teacher UI and Worker API against
an ephemeral SQLite database. It requires Python Playwright, ReportLab, Pillow
and pypdf. It creates its own selectable, scanned, rotated and invalid PDF
files; verifies worker locality, error retention, existing JSON import and a
legacy book draft; aborts all non-local requests and asserts no AI calls or unexpected saves.
The explicit raw legacy chapter copy test creates only its expected local
personal copy, and reopening it does not duplicate it. It has no production credentials or source files.
