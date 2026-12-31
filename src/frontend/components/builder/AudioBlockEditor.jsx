import { ListeningPlayer, listeningSpeed } from '../BlockMedia.jsx';
import React, { useState, useEffect } from 'react';
import { apiFetch } from '../../utils/api.js';
import { useFeedback } from '../ui/FeedbackProvider.jsx';
import { DeviceVoiceControl } from '../ui/DeviceVoiceControl.jsx';
import { LocalWavImport } from './LocalWavImport.jsx';
import {LOCAL_SCRIPT_MAX_CHARS} from '../../../audioWavPlan.js';
import { LocalKokoroAudio } from './LocalKokoroAudio.jsx';

const field = 'w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900';
const action = 'rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50';

export function AudioBlockEditor({ block, onChange, pages, lessonTitle, sourceText, level, extractLessonContext }) {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState('');
  const [localBusy,setLocalBusy]=useState(false);
  const [kokoroBusy,setKokoroBusy]=useState(false);
  const [topic, setTopic] = useState('');
  const [custom, setCustom] = useState(false);
  const [allowHosted, setAllowHosted] = useState(false);
  const [aiStatus, setAiStatus] = useState(null);
  const [statusError, setStatusError] = useState(false);
  useEffect(() => {
    let current=true;
    apiFetch('/api/ai/status').then(data=>{if(current)setAiStatus(data);}).catch(()=>{if(current)setStatusError(true);});
    return ()=>{current=false;};
  }, []);
  const local=aiStatus?.local;
  const hosted=aiStatus?.providers?.filter(p=>p.provider!=='private')||[];
  const textAvailable=Boolean(local?.text || hosted.some(p=>p.text&&!p.publicOnly));
  const audioAvailable=Boolean(local?.tts || hosted.some(p=>p.tts));
  const speaker = block.speaker || 'luna';
  const tracks = block.tracks || [];
  const deviceOnly=block.mode==='device_voice'&&!block.url&&!tracks.some(t=>t.audioUrl);
  const speed = listeningSpeed(block.playbackSpeed);
  const changeSpeed = playbackSpeed => onChange({ ...block, playbackSpeed });
  const parts = block.scriptDraft || (tracks.length ? tracks.map(t => t.text || '') : [block.transcript || '']);

  async function createScript() {
    const consent=allowHosted;
    setAllowHosted(false);
    setBusy('Пишем сценарий…');
    try {
      const context = pages.flatMap(p => p.blocks || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
      const data = await apiFetch('/api/ai/generate-podcast', {
        method: 'POST',
        body: JSON.stringify({ topic, level, lessonTitle, sourceText: custom ? '' : String(context || extractLessonContext?.() || sourceText || '').slice(0,2200), allowHosted:consent })
      });
      if (!data?.parts?.length) throw new Error('Сценарий не получен');
      onChange({ ...block, title: data.title, scriptDraft: data.parts, ...(deviceOnly?{transcript:data.parts.join('\n\n')}: {}) });
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy('');
    }
  }

  async function speak() {
    const consent=allowHosted;
    setAllowHosted(false);
    const next = [];
    try {
      for (const [i, text] of parts.entries()) {
        const previous = block.audioDraft?.[i] || tracks[i];
        if (previous?.audioUrl && previous.text === text && previous.speaker === speaker && previous.engine !== 'aura-1') {
          next.push(previous);
          continue;
        }
        setBusy('Озвучиваем часть ' + (i + 1) + ' из ' + parts.length + '…');
        const result = await apiFetch('/api/ai/speak', {
          method: 'POST', body: JSON.stringify({ text, speaker, allowHosted:consent })
        });
        if (!result?.audioUrl) throw new Error('Сервис не вернул запись');
        next.push({ id: i + 1, title: 'Часть ' + (i + 1), text, audioUrl: result.audioUrl, speaker, engine: result.engine });
      }
      onChange({ ...block, mode:block.mode==='device_voice'?undefined:block.mode, url: next[0].audioUrl, tracks: next, transcript: parts.join('\n\n'),
        scriptDraft: undefined, audioDraft: undefined });
      toast.success('Все части готовы к прослушиванию');
    } catch (e) {
      onChange({ ...block, audioDraft: next, scriptDraft: parts });
      toast.error(e.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-3">
    <fieldset disabled={!!busy || localBusy || kokoroBusy} className="min-w-0 space-y-4 rounded-2xl bg-indigo-50 p-4">
      <h3 className="font-bold text-indigo-950">Аудирование на английском</h3>
      <div className="space-y-2 rounded-xl border border-slate-200 bg-white/80 p-3 text-xs text-slate-700">
        {aiStatus ? <p role="status">{textAvailable ? 'ИИ сценариев настроен' : 'ИИ сценариев не настроен'} · {audioAvailable ? 'резервная серверная озвучка настроена' : 'резервная серверная озвучка не настроена'}. Локальный Heart ниже не требует настройки API; одна запись до двух минут. Серверный резерв проверяется отдельно.</p> :
          <p role="status">{statusError?'Не удалось получить настройки ИИ.':'Проверяем настройки ИИ…'} Ручной сценарий и ссылка на запись доступны.</p>}
        {(!aiStatus || hosted.some(p=>p.text&&!p.publicOnly||p.tts)) && aiStatus?.mode!=='private' && <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={allowHosted} onChange={e=>setAllowHosted(e.target.checked)}/>
          <span>Разрешаю для следующего действия передать тему и фрагмент урока либо текст записи настроенным бесплатным облачным провайдерам. Без отметки сервер не передаёт текст облачным провайдерам. Локальный Heart ниже не отправляет сценарий и не использует эту отметку. Не включайте личные данные учеников.</span>
        </label>}
      </div>
      <input className={field} aria-label="Название записи" placeholder="Название записи" value={block.title || ''}
        onChange={e => onChange({ ...block, title: e.target.value })} />
      <div className="flex flex-wrap items-center gap-2">
        <select className="rounded-lg p-2 text-sm" aria-label="Источник" value={custom ? 'custom' : 'lesson'}
          onChange={e => {setCustom(e.target.value === 'custom');setAllowHosted(false);}}>
          <option value="lesson">По материалам урока</option><option value="custom">Своя тема</option>
        </select>
        <input aria-label="Тема" className="min-w-0 flex-1 rounded-xl p-2 text-sm"
          placeholder={custom ? 'Введите тему' : lessonTitle || 'Уточните тему'} value={topic} onChange={e => {setTopic(e.target.value);setAllowHosted(false);}} />
        <button type="button" className={action} disabled={custom && !topic.trim()} onClick={createScript}>Создать сценарий</button>
      </div>
      {parts.map((text, i) => (
        <label key={i} className="block text-sm font-semibold">Часть {i + 1} · {text.length}/{LOCAL_SCRIPT_MAX_CHARS}
          <textarea className={field + ' mt-1 font-normal'} rows={4} value={text} placeholder="Вставьте свой текст или создайте сценарий"
            onChange={e => {setAllowHosted(false);const next=parts.map((t,j)=>i===j?e.target.value:t);onChange({...block,scriptDraft:next,...(deviceOnly?{transcript:next.join('\n\n')}: {})});}} />
        </label>
      ))}
      <details className="rounded-xl border border-slate-200 bg-white/80 p-3">
       <summary className="cursor-pointer text-sm font-bold text-indigo-900">Резервная серверная озвучка (до 1800 символов в части)</summary>
       <div className="mt-3 flex flex-wrap items-center gap-3">
        <select className="rounded-lg p-2" aria-label="Резервный голос" value={speaker} onChange={e => onChange({ ...block, speaker: e.target.value })}>
          <option value="luna">Luna</option><option value="orion">Orion</option><option value="asteria">Asteria</option>
        </select>
        <button type="button" className={action} disabled={parts.some(t => !t.trim() || t.length > 1800)} onClick={speak}>
          {block.audioDraft ? 'Продолжить серверную озвучку' : 'Запустить серверную озвучку'}
        </button>
       </div>
      </details>
      <span role="status" className="text-sm">{busy}</span>
      {block.scriptDraft && <button type="button" className="text-sm font-bold text-indigo-700"
        onClick={() => onChange({ ...block, scriptDraft: undefined, audioDraft: undefined })}>Отменить правки сценария</button>}
      {deviceOnly&&<DeviceVoiceControl text={parts.join('\n\n')} speed={speed}/>}
      {block.scriptDraft && <p className="text-sm text-amber-900">{deviceOnly?'Текст доступен для локального голоса. Запись можно создать отдельно по желанию.':'Сценарий в черновике. До завершения озвучки ученик видит прежнюю запись.'}</p>}
      {(tracks.some(t => t.audioUrl) || block.url) && (
        <p className="text-sm text-indigo-900">Скорость для ученика · {speed}×. Выберите темп под плеером сразу для всех частей.</p>
      )}
      {tracks.map(t => t.audioUrl && <div key={t.id} className="text-sm">
        {t.title} {t.engine === 'aura-1' && '· резервный голос Asteria'}
        <ListeningPlayer key={t.audioUrl} src={t.audioUrl} transport={t.audioTransport} speed={speed} onSpeedChange={changeSpeed} />
      </div>)}
      {!tracks.length && <>
        <input className={field} aria-label="Ссылка на аудио" placeholder="Или вставьте ссылку на аудио" value={block.url || ''}
          onChange={e => onChange({ ...block, url: e.target.value, transcript: parts.join('\n\n') })} />
        {block.url && block.scriptDraft && <button type="button" className={action}
          onClick={() => onChange({ ...block, transcript: parts.join('\n\n'), scriptDraft: undefined, audioDraft: undefined })}>
          Сохранить текст для ссылки
        </button>}
        {block.url && <ListeningPlayer key={block.url} src={block.url} speed={speed} onSpeedChange={changeSpeed} />}
      </>}
    </fieldset>
    <LocalKokoroAudio disabled={!!busy||localBusy} onStart={()=>setAllowHosted(false)} parts={parts} onBusyChange={setKokoroBusy} onApply={(next,transcript)=>{
      onChange({...block,mode:block.mode==='device_voice'?undefined:block.mode,url:next[0].audioUrl,tracks:next,transcript,scriptDraft:undefined,audioDraft:undefined});
      toast.success('Локальные записи добавлены в урок');
    }}/>
    <LocalWavImport disabled={!!busy||kokoroBusy} parts={parts} onBusyChange={setLocalBusy} onApply={(next,transcript)=>{
      onChange({...block,mode:block.mode==='device_voice'?undefined:block.mode,url:next[0].audioUrl,tracks:next,transcript,scriptDraft:undefined,audioDraft:undefined});
      toast.success('Локальные записи добавлены в урок');
    }}/>
    </div>
  );
}
