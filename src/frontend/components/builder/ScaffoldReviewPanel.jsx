import React,{useState} from 'react';
import { CheckCircle2,Eye,Layers3 } from 'lucide-react';
import { LessonPreview } from '../LessonPreview.jsx';
import { DeviceVoiceControl } from '../ui/DeviceVoiceControl.jsx';
export function ScaffoldReviewPanel({proposal,onAccept,onDiscard}) {
  const [preview,setPreview]=useState(false),[checked,setChecked]=useState(false),[accepting,setAccepting]=useState(false);
  const [error,setError]=useState('');
  const quality=proposal.readingQuality;
  async function accept(){
    if(!checked||accepting)return;
    setAccepting(true);setError('');
    try{await onAccept(proposal);}catch(e){setError(e.message||'Не удалось открыть основу урока.');}
    finally{setAccepting(false);}
  }
  return <section className="progressive-review" data-testid="scaffold-review" aria-label="Проверка основы урока">
    <h3><Layers3 size={19} className="inline-block mr-1"/> Основа урока готова</h3>
    <strong>{proposal.lesson.title||"Урок по теме"}</strong>
    {proposal.provider&&<p className="creation-help">Провайдер: {proposal.provider==='cloudflare'?'Cloudflare Workers Free · отдельно разрешённый резерв':'Groq Free'}.</p>}
    <p>Основной текст для выбранного уровня, план страниц, сценарий аудио и одно пробное задание. Остальные упражнения добавьте в LEGO. Ничего не сохранено на сервере, прежний урок не заменён.</p>
    <ul>{proposal.lesson.pages.map((p,i)=><li key={p.id}>{i+1}. {p.title}<span>{p.blocks.length} блок.</span></li>)}</ul>
    <details open><summary className="font-bold text-sm">Основной текст{quality?` · ${quality.words} слов`:''}</summary><p className="whitespace-pre-wrap max-h-80 overflow-auto">{proposal.reading}</p></details>
    {quality?.status==='source'?<p className="creation-help">Ваш исходный текст сохранён без изменений. Проверьте его сложность и соответствие цели урока.</p>:
      quality?.status==='short'?<p role="alert" className="creation-notice creation-error">Текст короче цели ({quality.words} слов вместо {quality.minWords}–{quality.maxWords}). Это предварительный вариант: проверьте и дополните чтение в LEGO. Длина не подтверждает CEFR.</p>:
      quality?.status==='long'?<p role="status" className="creation-notice">Текст длиннее цели ({quality.words} слов вместо {quality.minWords}–{quality.maxWords}), но сохранён полностью. Проверьте сложность и длительность урока; при необходимости сократите или разделите чтение в LEGO. Длина не подтверждает CEFR.</p>:
      quality?.status==='on_target'?<p className="creation-help">Объём: {quality.words} слов, цель {quality.minWords}–{quality.maxWords}{quality.functionalGenre?' для указанного жанра':''}. Проверьте содержание, лексику и соответствие CEFR: объём сам по себе не подтверждает уровень.</p>:null}
    <DeviceVoiceControl text={proposal.reading}/>
    <p className="creation-help">Аудиофайл не создавался. {proposal.audioPartsCount>1?`Сценарий разделён на ${proposal.audioPartsCount} частей без потери текста для последующей озвучки. `:''}{proposal.audioNeedsManualSplit?'Для записи длинного исходника разделите сценарий в аудиоблоках. ':''}В LEGO можно отдельно создать локальную запись Heart; длинную запись потребуется разделить на короткие дорожки для хранения.</p>
    <p><b>Пример задания:</b> {proposal.question}</p>
    <button type="button" className="creation-secondary" onClick={()=>setPreview(true)}><Eye size={18}/> Предпросмотр основы</button>
    <label className="lego-ai-consent"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> Проверил сложность, привязку текста к теме, план и пример задания. Открыть основу в LEGO-конструкторе.</label>
    {error&&<p role="alert" className="text-rose-700">{error}</p>}
    <div className="creation-actions">
      <button type="button" className="creation-secondary" disabled={accepting} onClick={onDiscard}>Отменить просмотр</button>
      <button type="button" className="creation-primary" disabled={!checked||accepting} onClick={accept}><CheckCircle2 size={18}/> Открыть основу в LEGO</button>
    </div>
    {preview&&<LessonPreview lesson={proposal.lesson} allowTeacherView onClose={()=>setPreview(false)}/>}
  </section>;
}
