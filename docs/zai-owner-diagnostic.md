# One-time Z.ai connection diagnostic (opt-in)

This is **not** an educational backend, a lesson-content test or a fallback. The existing provider order is untouched. No student, teacher, prompt-template, vocabulary, document or lesson data is sent. Never use a real provider key in the test fixtures.

**Before any production use:** independently confirm the standard API account cannot be charged and the exact model is still free in [Z.ai's price table](https://docs.z.ai/guides/overview/pricing). A cheaper-sounding alternative, even FlashX, is not the same model. Keep the key only in the Worker's secret binding `ZAI_API_KEY`; do not put it in a repo, frontend, log, chat or test. If these conditions cannot be established, leave the feature off. No deploy/configuration or live request is performed by the tests below.

The nonsecret deployment variable `ZAI_DIAGNOSTIC_FREE_CONFIRMED=true` attests only to the exact one-shot test. It does not run anything on build, deployment, page preview or opening the app. A new deployment or another account must make its own price/account check before retaining this variable; remove it if the attestation is no longer current. Private/disabled AI modes refuse the test. Only the canonical master-password login (`master_owner`) can open **Запросы к ИИ → Проверка соединения с Z.ai → Отправить один тест в Z.ai**. Opening this panel only reads status. Other D1 admin accounts, teachers and students cannot run the test.

The fixed request to the standard v4 chat-completion endpoint is “Reply READY”, `glm-4.7-flash`, 64 output tokens maximum, no tools, no retries, no redirects and no other provider. Only an HTTP 200 JSON reply with the exact selected model, one completed assistant message and READY counts as verified. The UI presents categories, not provider output. A failure is inconclusive, not proof the account is unusable.

A dedicated D1 singleton is created only on explicit authorized POST. A claimed attempt is consumed, including on timeout, a lost acknowledgement or a worker crash. There is deliberately no in-app reset. No schema or data changes are made to lessons/books. Once tested, the operator may remove the attestation to hide/disable the diagnostic. Do not remove the marker to retry. Educational use remains a separate decision and is not enabled here.

Local checks (disposable DB, synthetic keys, outbound intercepted):
```sh
npm ci
LEGO_EXPECT_STRICT=1 npm test
npm run build
node test-fixtures/ui/zai-owner-probe.mjs
ZAI_TEST_CHROMIUM=/path/to/chromium python3 test-fixtures/ui/zai-owner-browser.py
```
