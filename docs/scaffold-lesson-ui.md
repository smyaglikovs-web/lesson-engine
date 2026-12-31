# Compact starter lesson

The default quick AI topic mode is **Стартовый план**: one explicit request
to the configured verified-free Groq path. It prepares native outline pages,
one main reading, one example multiple-choice exercise, and a matching audio
transcript. Other generation paths are secondary; manual LEGO and JSON editing
retain their original behavior. A configuration flag is not a guarantee of
live quota or future availability.

The teacher sees the proposed page titles, actual reading, transcript/voice
control and example question. The native preview and review checkbox precede
explicit acceptance into LEGO. Existing replacement confirmation and undo
protect prior material. Acceptance is a local editor change, not a server
save. There is no automatic cloud audio creation.

The explicit `audio.mode: 'device_voice'` variant is valid with a nonempty
transcript and no recording URL. Only a browser voice reporting both
`localService === true` and an English language is selectable. Playback is
deliberate, with pause/resume/stop; if no matching voice exists, the interface
says so rather than silently invoking a remote one. This is speech on the
current device, not a downloadable recording. Existing recorded audio and the
teacher's explicit audio generation/URL workflow remain supported.

## Checks

```sh
npm run build
LEGO_EXPECT_STRICT=1 npm test
SCAFFOLD_CHROMIUM=/path/to/chromium python test-fixtures/ui/scaffold-browser.py
PROGRESSIVE_CHROMIUM=/path/to/chromium python test-fixtures/ui/progressive-lesson-browser.py
```

The compact browser harness uses the real editor, local synthetic Worker data,
a mock compact provider response, and an instrumented speech API. It verifies
one explicit request, native proposal shape and review, local-only voice
selection and controls (including remote-only unavailability), no fabricated
audio URL, no server save, existing draft confirmation/undo and JSON roundtrip.
It does not claim that a real device has an installed English local voice or
that Groq has remaining quota.
