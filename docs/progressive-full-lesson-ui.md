# Optional four-stage full lesson generation

In the existing teacher **Быстрая AI тема** screen, select **Поэтапно · бесплатный
Groq**. Ordinary one-request generation remains available, independently.
The staged start is disabled unless the server advertises the specifically
configured Groq capability `progressiveLesson:true`; this capability is
configuration status, not proof of remaining quota or successful inference.

- The teacher explicitly authorizes all four requests in the run. Topic,
  CEFR, context, source text, format and duration are frozen. The smaller
  staged limits are displayed in UTF-8 bytes; there is no silent truncation.
  For source-based staged lessons the server preserves the supplied original
  reading verbatim and generates supporting practice. Source CEFR still
  needs teacher review. Material shorter than 12 words is unsuitable for
  full generation; use a LEGO block or provide more confirmed material.
- Each successful response advances one verified signed stage. The browser
  observes the server cooldown (at least 60 seconds between stages) and any
  longer quota wait. Errors stop the run and require a new explicit resume;
  no hidden provider fallback or automatic error retry.
- A separate local checkpoint is saved before and after each request, under
  the teacher/lesson draft key. It contains the frozen input and received
  signed stages, not authentication tokens or consent. Pausing, closing or
  refreshing leaves received stages intact; the current in-flight request
  may be lost on refresh, but its cooldown remains. A resumed run requires
  consent again. Local-storage denial/quota errors are surfaced.
- Browser Web Locks (when available) and a teacher-scoped local cooldown
  reduce accidental overlap between tabs on the same origin. Server-side
  validation, quota enforcement and teacher-bound stage proofs remain
  authoritative; the browser is not a provider quota or billing authority.
- On four successful stages, the native lesson is reviewed using the actual
  interactive preview before explicit acceptance into the constructor.
  Existing material is never automatically replaced or saved to the server.
  Existing replacement confirmation and undo continue to work. A separate
  checkpoint is retained if persisting the accepted local draft fails.
- This remains an experimental opt-in path: 3–4 minutes is an estimate,
  not a guarantee. A rate limit may require much longer. No private student
  details are necessary for the prompts.

## Verification

```sh
npm run build
LEGO_EXPECT_STRICT=1 npm test
PROGRESSIVE_CHROMIUM=/path/to/chromium python test-fixtures/ui/progressive-lesson-browser.py
```

The browser harness runs the real bundled editor and local Worker for
teacher authentication/library. It intercepts only the stage/status and
ordinary-generation API with synthetic data; external requests are blocked.
Its deterministic clock exercises the actual 60-second cooldown and
125-second 429 wait without real waits. It checks explicit authorization,
input limits, paused refresh/close recovery, no automatic retry after expiry,
four-page preview and acceptance, existing draft preservation/undo, mobile
width and the unchanged ordinary generation path. It makes no actual
provider calls, and no server lesson saves.
