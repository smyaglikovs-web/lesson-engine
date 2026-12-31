import React,{useState} from 'react';
import { CheckCircle2,Eye,Layers3 } from 'lucide-react';
import { LessonPreview } from '../LessonPreview.jsx';
import { DeviceVoiceControl } from '../ui/DeviceVoiceControl.jsx';
export function ScaffoldReviewPanel({proposal,onAccept,onDiscard}) {
  const [preview,setPreview]=useState(false),[checked,setChecked]=useState(false),[accepting,setAccepting]=useState(false);
  const [error,setError]=useState('');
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
    <p>План, текст, сценарий аудио и одно пробное задание. Остальные блоки добавите сами. Ничего не сохранено на сервере и прежний урок не заменён.</p>
    <ul>{proposal.lesson.pages.map((p,i)=><li key={p.id}>{i+1}. {p.title}<span>{p.blocks.length} блок.</span></li>)}</ul>
    <details open><summary className="font-bold text-sm">Основной текст</summary><p className="whitespace-pre-wrap max-h-56 overflow-auto">{proposal.reading}</p></details>
    <DeviceVoiceControl text={proposal.reading}/>
    <p><b>Пример задания:</b> {proposal.question}</p>
    <button type="button" className="creation-secondary" onClick={()=>setPreview(true)}><Eye size={18}/> Предпросмотр основы</button>
    <label className="lego-ai-consent"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> Проверил текст, план и пример задания. Открыть основу в LEGO-конструкторе.</label>
    {error&&<p role="alert" className="text-rose-700">{error}</p>}
    <div className="creation-actions">
      <button type="button" className="creation-secondary" disabled={accepting} onClick={onDiscard}>Отменить просмотр</button>
      <button type="button" className="creation-primary" disabled={!checked||accepting} onClick={accept}><CheckCircle2 size={18}/> Открыть основу в LEGO</button>
    </div>
    {preview&&<LessonPreview lesson={proposal.lesson} allowTeacherView onClose={()=>setPreview(false)}/>}
  </section>;
}
