# AI routing and free-capability map

Source-grounded dependency graph (Graphify-style manual trace, not an installed Graphify run). Baseline: production `bab3a53c5853716b221a9d1d2193227678917a1c` / tree `30d133f278cf643a4b6a99c2a2c012c0fbd00411`. The map separates actual call edges, configuration capability, consent, and outcome; a displayed provider does not promise live quota or model availability.

## Checked-in production policy

`wrangler.toml` binds D1 and Workers AI (`AI`), sets `AI_PROVIDER_MODE=free`, Groq hard-free and ZDR confirmation `true`, pinned Groq `qwen/qwen3.8-27b`, completion cap 850, OpenRouter disabled, Workers AI fallback and hard Workers Free confirmation `true`. No private model or hosted student-review authorization is set there. The code also requires actual configured server-side secrets; no secrets or runtime account data were inspected. The user's observed successful Groq response followed by 429 is consistent with the configured lane. Actual Workers plan, remaining daily neurons, live model capacities and credentials must be verified by the operator, not inferred from flags.

Cloudflare's [current pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) (updated Dec 23 2026) describes 10,000 free Neurons/day with a hard Free ceiling, daily reset 00:00 UTC; usage beyond allocation requires Workers Paid. Flags alone do not enforce a billing plan. The [July 28, 2026 model restriction](https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/) explicitly lists `@cf/google/gemma-4-26b-a4b-it` among models available on Free, not the paid-required group. Neither it nor `@cf/qwen/qwen3.8-27b` is in the current pricing page's paid-method list. The [November deprecation notice](https://developers.cloudflare.com/changelog/post/2026-11-05-planned-model-deprecations/) recommends both models. Check this list again before enabling or changing models; no model availability, quality or billing plan is guaranteed by these docs alone. Qwen's [model docs](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/) and pricing indicate its output neuron cost is higher than Gemma's; cap requests, do not treat Free as unlimited. No need to subscribe or add paid credits.

## Baseline dependency graph

```mermaid
flowchart TD
  T[Teacher browser] --> W[worker.js teacher auth + per-isolate 25/min guard]
  T --> BL[Builder browser AI — explicitly selected, local]
  T --> KL[Kokoro local Worker / device voice]
  T --> UA[Explicit audio upload, no inference]
  W --> F[generateFullLessonWithAI]
  W --> S[generateCompactScaffold]
  W --> P[generateProgressiveLessonStage]
  W --> L[transformBlockWithAI / explicitAiOperation]
  W --> V[generateVocabTopicBatch / suggestVocabEntries]
  W --> D[buildPdfStarter / scanDocumentAndBuildLesson]
  W --> PS[generatePodcastScript]
  W --> A[generateAudioWithAI]
  F --> I[inferFree]
  L --> I
  PS --> I
  D -->|legacy scan| I
  S --> C[inferCompactFree]
  P --> G[inferProgressiveGroq]
  V --> G
  D -->|PDF text AI starter| G
  D -->|source only| N[No provider]
  I -->|local configured| PR[Private operator endpoint]
  I -->|hosted consent + flags| OR[OpenRouter pinned free + ZDR + zero price]
  I -->|cap/eligibility| GQ[Groq Free]
  I -->|text, CF gate + route policy| CF[Cloudflare text]
  G --> GQ
  C --> G
  C -->|separate fallback consent; no source| CFS[Cloudflare single Gemma]
  A -->|private configured| PR
  A -->|hosted consent + CF gate| CFT[Workers AI Aura2 / Aura1]
  UA --> DB[D1 audio chunks + capability URL]
  A --> DB
```

Edges in plain language (all code paths below are in baseline unless the new Word Lab section says otherwise):

| UI / endpoint | Call path (source/function) | Eligible route under checked-in flags and current consent | Fallback / boundary |
|---|---|---|---|
| `CreateLessonView` ordinary `/api/ai/generate` | `src/api/ai.js::generateFullLessonWithAI` → `runAiPipeline` → `src/api/freeInference.js::inferFree` | Private if configured; Groq 850 cannot satisfy requested 3600 tokens; topic-only with explicit two switches can call CF single Gemma. OR disabled. | New UI `builder/aiRouteChoices.js` checks `fullLesson`; CF requires both `allowHosted` + `allowCloudflareFallback`, no source text. Older requests omitting the fallback field retain legacy policy; see debt below. |
| Starter `/api/ai/generate`, `mode=scaffold` | `compactScaffold.js::generateCompactScaffold` → `inferCompactFree` | Groq primary Qwen 850, explicit hosted consent. | One fixed Gemma CF if separately authorized, no provided source and hard-free gate; no OR/private for this route. Shared strict compact validator. |
| Four stages `/api/ai/generate-stage` | `progressiveLesson.js::generateProgressiveLessonStage` → `inferProgressiveGroq` | Groq Qwen 850 only; explicit hosted consent, teacher-signed checkpoint and bounded text. UI `builder/useProgressiveLesson.js` carries prior accepted stages. | No alternate provider; returns 60s cooldown between successful stages; delays/retries user-controlled. Source preservation and stage HMAC proof. |
| LEGO `/api/ai/transform-block` | `builder/BuilderAiModal.jsx` (browser model OR server by explicit choice) → `ai.js::transformBlockWithAI` → `aiBlocks.js::explicitAiOperation` → `inferFree` | Local browser option may need model download; server private if configured; eligible small single text operation may use `compactGroqEligible` and 850 Groq; larger operations request 2400 (legacy actions 3200) and skip Groq. CF legacy text path with hosted consent if configured. | Server generic pipeline may try several CF models, not the one-call separate CF consent design. Browser AI does not silently cloud-fallback. Existing fields/IDs and review required. No image generation. |
| PDF `/api/ai/scan-doc`, `mode=pdf_source_only` | `pdfStarter.js::buildPdfStarter` | No provider; exact source text/raster images imported locally. | Does not OCR, generate answers or infer missing text. |
| PDF `/api/ai/scan-doc`, `mode=pdf_starter` | `buildPdfStarter` → `inferProgressiveGroq` | One short selected text Groq request with consent; source inserted verbatim by server; one ungraded open task. | No cloud vision/source forwarding; scans rejected for this AI path; manual source-only still works. `builder/aiRouteChoices.js::preparePdfDraft` expects actual Groq for this mode, so fallback would require coordinated UI/server and explicit source consent. |
| Legacy PDF scan `/api/ai/scan-doc` other mode | `ai.js::scanDocumentAndBuildLesson` → `inferFree`, 2600 tokens | Text may use configured private or legacy CF with consent; image path private vision or configured OR/Groq with supported vision. Current Groq 850 can't satisfy requested 2600, CF generic pipeline excludes multimodal; no configured OR. | Modern UI uses modes above; no assumption that a vision capability means working scan with current cap. No fallback image guessing. |
| Word Lab `/api/ai/vocab-generate` | `VocabTopicGenerator.jsx` + `utils/vocabTopic.js` → `vocabSuggestions.js::generateVocabTopicBatch` → `inferProgressiveGroq` | Baseline Groq Qwen 850 only, explicit consent max ceil(remaining terms/5), accepted nonempty subset validated. | 429/invalid/503/stop halts; accepted words retained in tab-local preview, manual new consent. No CF/OR in baseline even if configured elsewhere. |
| Word Lab `/api/ai/vocab-suggest` | `VocabTrainerView.jsx` → `vocabSuggestions.js::suggestVocabEntries` → `inferProgressiveGroq` | Baseline one Groq request for up to 6 selected incomplete rows, explicit consent. | Only absent fields proposed; original example not sent, no silent overwrite. No CF/OR baseline. |
| Audio script `/api/ai/generate-podcast` | `builder/AudioBlockEditor.jsx` → `ai.js::generatePodcastScript` → `inferFree`, 2400 tokens | Private if configured, Groq850 skipped, legacy CF text under explicit hosted consent. | Actual provider can fail; manual script still editable. Existing source selection bounded; avoid silently clipping long source. |
| Voice `/api/ai/speak` | `AudioBlockEditor` reserve → `audio.js::generateAudioWithAI` | Local/private TTS if configured, else teacher explicitly allows hosted and CF gate true; CF Aura2 EN then Aura1, max 1800 chars per part, actual MP3 validated and stored. | Two-model fallback only for server speech, daily quota stops chain. Local Kokoro/Heart in `LocalKokoroAudio` + `kokoroLocal.worker.js` downloads verified public model assets, then local inference; explicit WAV upload separate (not external AI). Device voice and manually provided recordings independent, no automatic cloud speech. |
| Word lookup `/api/ai/lookup-word` | `BlockMedia.jsx` → `worker.js` → `runAiPipeline` (no `allowHosted`) | Private text only; otherwise manual word save. | No automatic hosted transfer of student text. |
| Open answer teacher review `/api/homework/evaluate-open-input` | `ai.js::evaluateOpenInputWithAI` → `inferFree` | Private if configured. Hosted exclusively requires `ALLOW_HOSTED_STUDENT_REVIEW=true` AND `allowHostedReview=true`; not set in checked-in config. | Manual review, no fake score if unavailable; never automatically opt in to provider fallback on learner data. |

`inferFree` (generic router) builds ordered candidates: private → explicitly pinned OR:free routes → Groq (only suitable budget/model/input) → CF text. Every hosted path requires explicit hosted consent and operator flags. Legacy CF models: `@cf/qwen/qwen3.8-27b`, `@cf/google/gemma-4-26b-a4b-it`, `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (configured preferred first). Generic pipeline max 5 attempts, 48s total wait, skips a provider after quota, and may switch models on invalid output. Modern topic FULL uses `cloudflarePolicy='single'`; no source; pinned Gemma JSON with `store:false`, thinking disabled, `rejectIfBusy:true`, 3500 token maximum. `inferCompactFree` invokes primary Groq then at most one explicitly approved Gemma fallback, same validation. `inferProgressiveGroq` intentionally one provider call, fixed model, max 850, safe input preflight and 10s timeout. `privateInference.js::inferenceMode` disables hosted in private/invalid modes; private endpoints must satisfy URL/token/model checks. All external fetches reject redirects without forwarding auth/source. `freeAiStatus` shows configured capability only, not a live meter. OpenRouter must remain off until actual account/free eligibility confirmed; when enabled, exact pinned `:free` model/provider, strict zero price, ZDR/no data collection, internal fallback disabled.

## New Word Lab-only fallback (integrated contract)

`src/api/freeInference.js::inferVocabFree` and `vocabFreeProviders` are the new Word Lab-only routing edges; both `vocabSuggestions.js` handlers call them. `src/frontend/utils/vocabProviders.js` validates returned traces, and `vocabTopic.js::generateTopicBatches` strictly accounts for the run. The new teacher Word Lab route uses configured eligible provider list `vocabProviders` from `/api/ai/status`. Explicitly consent to a named ordered provider subset and a fixed attempt budget. Server order Groq → pinned eligible OpenRouter Free when configured → one CF Gemma reserve; no private gateway or paid model substitution. Existing clients omitting `allowedProviders` remain Groq-only. New OR requires separate hard-free and ZDR confirmation flags plus exact pinned model/provider and a freshly checked zero-price endpoint; failed preflight consumes one consented attempt but sends no teacher material. Current production OR flag remains false. New UI max 5 terms/logical batch; older 8 accepted by API. Per-request `allowedProviders`, `skipProviders`, `attemptBudget` (remaining provider attempts (including a failed OR metadata preflight conservatively counted as one attempt), max eligible chain length); response identifies provider attempts/actual providers, exhausted providers, safe diagnostics, actual successful provider/model, same review-required validated rows and partial metadata. Across a user-approved run, if N logical batches and M consented providers, aggregate max N+M−1 provider attempts, and no more than N logical batches. Skip exhausted providers across subsequent batches in the run rather than retrying known 429. If target short, retain validated rows and require explicit renewed consent. Zero valid across the allowed chain, all providers exhausted, cancellation or unrecovered error stop; no hidden retry, no automatic transfer or persistence. Completion: one logical request, at most M provider attempts, explicitly selected rows only. Review partial missing examples manually; no generated context questions before a valid example. No student data or external links sent. Existing FULL/PDF/progressive/voice consent boundaries unchanged by this patch.

### Word Lab request state machine and quota estimate

```mermaid
stateDiagram-v2
  [*] --> ConfiguredProviders
  ConfiguredProviders --> ManualOnly: none eligible
  ConfiguredProviders --> Consent: choose topic/CEFR/count or incomplete rows
  Consent --> Batch: explicit named providers + max N+M-1 attempts
  Batch --> Candidate: skip exhausted; remaining budget >0
  Candidate --> Validate: one provider call
  Candidate --> Candidate: failure, exhaust provider, next allowed within budget
  Validate --> Preview: nonempty validated rows
  Validate --> Candidate: zero valid, next authorized provider within budget
  Preview --> Batch: remaining logical batches AND actual attempt budget
  Preview --> Stop: target or consent ceiling reached
  Candidate --> Stop: nothing allowed, quota/error, canceled or lost response
  Stop --> Consent: explicit later continuation; accepted terms retained
  Stop --> Edit: teacher transfers selected preview
  Edit --> Saved: teacher explicitly saves native lesson
  ManualOnly --> Edit
```

Using the official Gemma pricing above (9,091 neurons/M input and 27,273/M output), the 850 output-token cap accounts for about 23.2 neurons, plus ~9–18 input neurons at an illustrative 1–2k input tokens. After the first five Groq words, 20 total words would need three successful 5-word CF batches: about 97–124 neurons under those assumptions, roughly 100–150 as a planning estimate, not guaranteed measured usage. Actual token lengths, retries already consented, capacity and shared daily quota vary. Cloudflare server speech is much more expensive per character: Aura2 EN is ~2,727 neurons per 1,000 characters, so a full 1,800-character part can consume ~4,909 neurons before any alternate voice. Favor device/Kokoro local speech.

## Follow-up priorities (not included merely by this map)

1. Word Lab fallback is the urgent actual gap (user saw only 5 words then Groq 429). Validate cost/consent accounting and provider exhaustion end-to-end before deploy. Hard Workers Free plan remains mandatory even when flags are configured. Do not spend or enable paid OR balance to hide 429.
2. Centralize route-specific provider capability declarations and policy, rather than broad `text:true` in status. Some buttons currently imply availability while the requested output exceeds Groq850, or vision path cannot run. Keep manual/local fallback explicit. Modern source policy is narrower than legacy payload omission in FULL; new clients send explicit false, but historical endpoint with broad `allowHosted` omitting fallback can still transfer source to legacy CF. The source gate checks explicit source text; a topic/context field can still contain private details, so teacher disclosure must forbid those and any future wider automatic fallback should require explicit source-aware consent. Do not silently widen source routing. Plan version-aware compatibility/consent migration and tests before changing old API behavior.
3. Generic `inferFree` legacy tries up to 5 candidates and can run 3 CF models after invalid responses; deadline of `AI.run` only limits waiting, does not prove upstream inference canceled. Per-isolate rate limit is not a distributed spending meter; free flag isn't proof of plan. Prefer bounded explicit route-specific fallback and accurate actual attempts/diagnostics instead of repeating models. Existing generic routing remains unchanged pending proof and authorization.
4. The next high-priority availability gap is progressive generic-topic generation (four small Groq-only stages), then PDF text starter. Progressive generic topic with no source or context could reuse the bounded route after explicit provider consent, independent signing-secret guard and strict stage proof/validation. Compact topic with no source/context already has a separately opted CF fallback; improve route-specific status rather than hiding limits. Progressive and PDF source lanes are deliberately Groq-only: source text may be sensitive, stage checkpoints are signed and UI asserts actual PDF provider. Add fallback only after explicit teacher source scope, provider-permitted input schema and identical validators/checkpoints, not by inserting a generic retry behind existing consent. Never forward PDF images or learner data silently.
5. Audio local path is independently robust against provider quota; server script and TTS reserves should clearly separate availability of script vs audio and avoid multiple or unconsented provider calls. No fake transcript/score, no silent fallback to browser non-local voice. Keep PDF/LEGO manual paths and old stored lessons intact.

## Independent verification matrix for this hotfix

- Exact live base and candidate source + all strict tests/build; never actual Groq/OpenRouter/Cloudflare provider traffic or production D1. Actual local Workerd, synthetic D1 and teacher JWT/route checks; intercept Groq/OR outbound, synthetic CF binding bridge. Tests: no consent/wrong role/no config/invalid budget/provider; old Groq-only client; provider order and safe gates; 429 then fallback succeeds, no repeated exhausted provider, total attempts and logical batches bounded; partial rows and blank context preservation; all providers fail then stop with prior rows; completion proposals reviewed without overwriting existing fields; previous native trainer/homework/dictionary/AI manual path unchanged. Document actual test counts and caveats after integration.
