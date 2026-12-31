// Only the server's explicitly configured Word Lab list is eligible. A generic
// text-model flag is insufficient to opt a provider into hosted vocabulary work.
export const VOCAB_PROVIDER_ORDER = Object.freeze(['groq', 'openrouter', 'cloudflare']);
const LABELS = Object.freeze({ groq: 'Groq', openrouter: 'OpenRouter', cloudflare: 'Cloudflare' });
export const vocabProviderLabel = provider => LABELS[provider] || 'Бесплатный сервис';
export const vocabProviderChain = providers => providers.map(vocabProviderLabel).join(' → ');
export const vocabProvidersFromStatus = status => VOCAB_PROVIDER_ORDER.filter(provider => Array.isArray(status?.vocabProviders) && status.vocabProviders.includes(provider));
export const approvedVocabProviders = providers => Array.isArray(providers) && providers.length > 0 && providers.length === new Set(providers).size && providers.every(p => VOCAB_PROVIDER_ORDER.includes(p)) ? VOCAB_PROVIDER_ORDER.filter(p => providers.includes(p)) : [];
export const vocabAttemptLimit = (logicalRequests, providerCount) => logicalRequests > 0 && providerCount > 0 ? logicalRequests + providerCount - 1 : 0;

// A server trace must fit the explicit provider list and remaining consent.
// A malformed or unconfirmed trace stops the client run, never starts a retry.
export function readVocabProviderTrace(data, { allowedProviders, skipProviders = [], attemptBudget, success = false }) {
  const allowed = approvedVocabProviders(allowedProviders);
  const attempts = data?.providerAttempts;
  const attempted = data?.attemptedProviders;
  const exhausted = data?.exhaustedProviders;
  const validList = (items, permitted) => Array.isArray(items) && items.length === new Set(items).size && items.every(p => permitted.includes(p));
  if (!allowed.length || !Number.isInteger(attemptBudget) || attemptBudget < 1 || attemptBudget > allowed.length || !Number.isInteger(attempts) || attempts < 0 || attempts > attemptBudget || !validList(attempted, allowed.filter(p => !skipProviders.includes(p))) || attempted.length !== attempts || !validList(exhausted, allowed) || (success && (!attempted.includes(data.provider) || exhausted.includes(data.provider)))) throw Error('Сервис не подтвердил разрешённый бесплатный маршрут. Новые запросы остановлены.');
  if (attempted.some((provider, i) => i > 0 && allowed.indexOf(attempted[i-1]) > allowed.indexOf(provider))) throw Error('Сервис не подтвердил порядок бесплатных провайдеров. Новые запросы остановлены.');
  return { providerAttempts: attempts, attemptedProviders: [...attempted], exhaustedProviders: [...exhausted], provider: success ? data.provider : null };
}
