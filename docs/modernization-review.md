# Lesson Engine — modernization review

## Scope and evidence

This iteration keeps the existing lesson JSON and teacher–student workflows. The local baseline (`d3870c4`) passed all 23 existing Node tests. New coverage checks homework/account isolation, private practice routing, lesson builder fragments/legacy data, and optional AI providers. Student history now follows the authenticated account, not the display name; teacher gradebooks are scoped before aggregation. Old submissions are retained for teacher review rather than silently attached to accounts with matching names.

The browser checks use the built frontend in local Chromium with entirely synthetic users, lessons and API responses. They do not prove an integration against the deployed Cloudflare Worker. Final local results: **44/44 Node tests passed**, production build succeeded, and `git diff --check` was clean. Vite reports a bundle-size advisory (main JavaScript chunk over 500 kB before gzip); code splitting can be optimized in a later pass.

The final redesigned UI preserved these actual browser interactions:
- Student dashboard → replay a submitted lesson → answer and finish; dictionary → personal trainer → finish. Neither sends room or homework state to the server.
- Guest homework link → enter name → answer → submit once → return to the role selection. No live-room writes.
- Student dashboard → join the 1:1 classroom by code → presence heartbeat and answer synchronization.
- Teacher library card/list views and mobile menu (including Escape), existing lesson edit, insert the four-block “Слова и маршрут” scenario, save with the original exercise still present in the submitted JSON.
- Teacher library, student dashboard and builder showed no horizontal overflow at 320, 390, 768, 1024, 1100 and 1280 CSS px. After compacting the mobile welcome section, the complete class-entry input and button fit within the 390×844 student viewport.

The revised desktop teacher layout is a dark navigation rail plus an illustrated library; the student and builder screens share the strongly colored visual language, with distinct learner and teaching tools. The screenshots use the same synthetic demo data as the prior revision. Physical devices, real student information, live AI generation, camera/microphone and audio quality were not tested.

## Product references

These are design and pedagogical references, not copied layouts or licensed assets.

- [Duolingo teaching method](https://blog.duolingo.com/duolingo-teaching-method/) and [habit formation](https://blog.duolingo.com/how-duolingo-streak-builds-habit/): visible progress and motivating repetition, based on actual learning activity.
- [Genially education templates](https://genially.com/templates/education/): reusable interactive lesson fragments.
- [Preply classroom](https://help.preply.com/en/articles/4984620-plan-your-lessons-and-teach-in-preply-classroom): a unified 1:1 teaching workspace with shared tools.
- [Nearpod](https://nearpod.com/how-nearpod-works): separate teacher-paced and independent lessons; evidence of participation.
- [Busuu vocabulary review](https://help.busuu.com/hc/en-us/articles/16911730266513-What-is-Vocabulary-Review): prioritize words that learners need to revisit.

## Next steps

1. Spaced repetition from actual word practice history, with due dates and simple correct/incorrect review outcomes.
2. A teacher feedback inbox: structured comments, optional corrections, learner acknowledgement and revision, with proper per-account permissions.
3. More pedagogical game mechanics: scenario-based choices, timed speaking tasks and short retrieval challenges; measure learning rather than decorative scores.
4. Pronunciation practice after selecting, configuring and verifying a speech provider, including a non-AI fallback and informed consent for microphone recordings.

## Deployment gate (not deployed)

- Back up D1, stage against a copy, and verify a deliberately configured strong private `JWT_SECRET`. The current legacy fallback is not acceptable for production; plan invalidation/re-login when correcting it. Never commit secrets.
- Before expanding to unrelated teachers/students, complete access-control review of room ownership/membership, public-link exercise and private teacher-note payloads, and guest dictionary identity. Old local homework/live drafts are room-scoped on a shared device; isolate or safely migrate them rather than risking recovery of the wrong student's work.
- Check link compatibility, account sign-in, existing notebook/lesson persistence, actual simultaneous teacher + learner interactions, and production limits. The browser suite is not a full security or accessibility certification.
- Set up providers following [AI setup](./ai-setup.md); test real output/availability/quotas and cost policy, privacy for student text/recordings, speech range playback on iOS, and any microphone permission UI. Local tests use mocked responses. Verify Cloudflare staging before publication and maintain a rollback point.

## Design iteration 3 — Paper Studio

Responding to feedback that V2's arrangement worked but the colors and styling needed more character, the same functional layouts were revised into an original student scrapbook: cobalt, sunshine, tomato, mint/lime and purple paper, cream notebook backgrounds, ink outlines and shadows, taped layers, torn edges, and editorial collage artwork. Teacher library, role selection, learner dashboard, visual lesson builder and actual 1:1 classroom share this visual direction. High-contrast lesson surfaces keep text and answer controls readable. The lesson hero, vocabulary cards, progress, teacher-side slide participant controls, notes and whiteboard are part of the actual React application, not a separate design mockup.

V3 was independently built and tested locally with synthetic API records. The 44 existing automated tests pass, Vite builds, and `git diff --check` passes. Integrated Chromium smoke confirms teacher card/list and mobile menu, editing/reordering and inserting a lesson scenario without replacing existing content, learner replay and dictionary trainer without room writes, guest homework submission once, and live-class entry, presence and answer writes. A separate authored cafe lesson checks both actual participant views, vocabulary-card flip, multiple-choice feedback, teacher slide broadcast, teacher notes, whiteboard and mobile drawer; teacher/student room layout fits 320–1366 CSS px. Teacher library/student dashboard/builder were also tested from 320 to 1280 CSS px without horizontal overflow. All screenshots are from synthetic local sessions; no real user data, deployed APIs, or production integrations were exercised. No new runtime dependency or database migration is introduced by this design iteration.

## Design iterations 4–5 — Paper Studio Editorial

Feedback prioritised a high-end design for adult as well as younger learners, not a retro rigid square UI: softer asymmetric corners and paper shadows, restrained green in large surfaces rather than fluorescent section labels, warm cream, cobalt, ochre, coral, plum and sage. Self-hosted Onest and Literata include Cyrillic/Latin subsets and OFL licenses in `public/fonts/`; no font CDN dependency. Teacher/student dashboards, library, books, gradebook, prompts, authentication, dictionary, trainer, creation modes, exercise blocks and classroom/whiteboard share this design system. Original SVG paper reactions retain the existing reaction payloads; short original procedural UI sound effects are muted by a persistent setting and never auto-play before browser interaction.

Functional work: dictionary search/filter/sort and deletion confirmation; CSV/TSV and unambiguous single-word/duplicate-translation vocabulary exercises; private training and homework links clearly distinguished; creation-mode and JSON roundtrip guard, robust visual draft recovery including malformed JSON, confirm/undo for AI-generated replacement, long-lesson navigation; flashcard one-at-a-time recall and keyboard/pointer accessible drag/drop exercise alternatives. The printed discussion disk matches a fixed pointer to the actual selected topic, supports no-repeat lesson rounds and reset, honours reduced motion, restores synced selection, and lists the full topics separately. It is an original design, informed by [Wheel of Names FAQ](https://wheelofnames.com/faq), [Picker Wheel](https://pickerwheel.com/) and [Wordwall random wheel](https://content.wordwall.net/hc/en-us/articles/360015837878-How-to-create-a-Random-Wheel-activity).

Classroom: a teacher can preview pages without unintentionally broadcasting; an explicit new broadcast can bring a learner back even to the same page. Learner independent browsing persists across normal heartbeats; remote answer removal and retry preserve current pending local answers. The three-sheet teacher whiteboard auto-opens and synchronizes drawing while a stroke is still in progress, text after a short debounce, sheet switching and teacher close; learner view is read-only. Queued updates are serialized/coalesced, stale sessions guarded, retry does not lose the latest local draft, and the already established room JSON structure remains compatible. New state fields are additive; no database schema migration was introduced. Backend patches named JSON fields atomically rather than overwriting simultaneous independent changes.

Validation: 70 Node tests pass (including geometry for 1–125 discussion topics, room broadcast identity, state reconciliation, board coalescing/retry/stale sessions, sound shape/unlock/mute, vocabulary and draft recovery); Vite production build succeeds. Chromium smoke uses both authored synthetic API fixtures and actual local Worker handlers backed by temporary in-memory SQLite. Two independent browser clients plus a late-joining third context verified page navigation and resynchronization, live answers/clear, reactions, unsaved notes, mid-stroke board visibility, typed text, failed-send retry, read-only learner, learner dismissal, teacher closure, reopening, and pending close acknowledgement. At measured local conditions, text appeared approximately 423 ms after the final key; this is not a production latency guarantee. Teacher/student/builder and classroom were checked across mobile and desktop widths; no horizontal overflow in tested layouts. AI generation and document import in UI checks use fixture responses, not live inference; sound signals were synthesized and verified programmatically without claiming physical-device subjective audio quality.

**Before production:** deploy a separate branch to isolated Cloudflare staging with a D1 copy, configure/verify strong private JWT_SECRET and plan legacy session re-login; bind room management to actual owner, invitation/session identity to participants, limit room data/teacher note visibility, validate public lesson payloads and recording/privacy; verify D1 JSON/RETURNING support, response limits for the three-sheet PNG snapshots, actual two-device latency/poll intervals, concurrent read/write quotas and cost. Live TTS/AI, physical device microphone and actual browser audio quality must still be checked in staging. Local Worker SQL tests use an adapter, not deployed Cloudflare infrastructure. The original remote main and existing live platform remain untouched.
