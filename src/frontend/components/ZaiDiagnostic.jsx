import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../utils/api.js';

const path = '/api/owner/zai-diagnostic';
const notices = {
  ready: 'Доступна одна проверка для всей платформы.',
  running: 'Проверяем соединение…',
  pending: 'Попытка уже начата. Результат пока не записан; повторной отправки не будет.',
  verified: 'Сервер получил ожидаемый ответ от GLM-4.7-Flash. Генерация уроков через Z.ai не включена.',
  auth_denied: 'Сервис не подтвердил доступ. Повторной отправки не будет.',
  rate_limited: 'Сервис сообщил о лимите. Повторной отправки не будет.',
  unavailable: 'Доступность не подтверждена. Попытка использована.',
  unexpected: 'Ответ не соответствует проверяемой модели или формату. Попытка использована.',
  unknown: 'Не удалось прочитать результат. Обновите страницу, чтобы проверить статус без нового запроса в Z.ai.'
};

export function ZaiDiagnostic() {
  const [state,setState] = useState('loading');
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    apiFetch(path).then(data => { if (active) setState(data?.state || 'unknown'); })
      .catch(() => { if (active) setState('unknown'); });
    return () => { active = false; };
  }, []);
  const run = async () => {
    if (state !== 'ready' || lock.current) return;
    lock.current = true;
    setState('running');
    try {
      const result = await apiFetch(path, {method:'POST', body:JSON.stringify({confirm:'single-synthetic-test'})});
      setState(result?.state || 'unknown');
    } catch { setState('unknown'); }
  };
  if (state === 'off' || state === 'loading') return null;
  return <section className="paper-prompt-card" aria-label="Диагностика Z.ai">
    <div><span className="paper-mini-label">Для владельца</span><h2>Проверка соединения с Z.ai</h2>
      <p>Проверка отправит только фразу «Reply READY» в GLM-4.7-Flash. Уроки и данные учеников не передаются. Это не включает Z.ai в генераторе.</p>
      <p role="status">{notices[state] || notices.unknown}</p>
      {state === 'ready' && <button className="paper-primary" type="button" onClick={run}>Отправить один тест в Z.ai</button>}
    </div>
  </section>;
}
