"""Word Lab real teacher + learner UI on actual local Workerd and D1; one
intercepted Groq Free response only, no live providers or production data.
Run npm run build; WORDLAB_CHROMIUM=/tmp/chromium python test-fixtures/ui/wordlab-browser.py
"""
from pathlib import Path
import json,os,re,subprocess,urllib.request,urllib.error
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=Path(__file__).parent
server=subprocess.Popen(['node',str(base/'wordlab-worker-server.mjs')],stdout=subprocess.PIPE,text=True)
try:
 cfg=json.loads(server.stdout.readline());url='http://127.0.0.1:'+str(cfg['port'])
 def request(path,token=None,body=None):
  q=urllib.request.Request(url+path,data=None if body is None else json.dumps(body).encode(),headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+token} if token else {})})
  try:
   with urllib.request.urlopen(q,timeout=10) as r:return r.status,json.load(r)
  except urllib.error.HTTPError as e:return e.code,json.load(e)
 def status():return request('/__qa/status')[1]
 original_status=status();assert original_status['saved']==1 and original_status['dictionary']==2 and original_status['submissions']==0
 old_before=request('/api/lessons/'+cfg['old'])[1];dict_before=request('/api/dictionary',cfg['student'])[1]
 rows=[('negotiate','вести переговоры',''),('deadline','','The deadline is next Friday.'),('follow up','',''),('confirm','подтвердить','Please confirm your plans.'),('available','свободный','Are you available today?'),('flexible','гибкий','Our plan is flexible.'),('schedule','расписание','Check the schedule now.'),('meeting','встреча','The meeting starts soon.'),('report','отчет','Read the report today.'),('budget','бюджет','Review the budget carefully.'),('approval','одобрение','We need approval first.'),('decision','решение','Make a decision tomorrow.'),('request','запрос','I received your request.'),('update','обновление','Here is an update.'),('task','задание','Finish the task today.'),('progress','прогресс','We made progress.'),('project','проект','Our project is ready.'),('feedback','отзыв','Please share feedback.'),('brief','краткий','This explanation has no target term.'),('supplier','поставщик','Call the supplier today.')]
 bare='airport bicycle candle desk envelope folder garden harbour island jacket kettle lantern mirror notebook office pencil quarter river shelter ticket umbrella village window yard zebra bakery curtain driver engine forest glove hotel journey kitchen library market notice orange parcel quiet'.split();assert len(bare)==40
 foreign=[];errors=[];teacher_requests=[];guest_requests=[]
 speech_script="""(local)=>{window.__spoken=[];let voices=[];const synth=new EventTarget();window.__setLocal=enabled=>{voices=[{name:'Remote',lang:'en-US',localService:false},...(enabled?[{name:'Local',lang:'en-US',localService:true}]:[])];synth.dispatchEvent(new Event('voiceschanged'))};window.__setLocal(local);synth.getVoices=()=>voices;synth.speak=u=>{if(!u.voice?.localService)throw Error('Remote voice');window.__spoken.push(u.text);u.onstart?.();setTimeout(()=>u.onend?.(),15)};synth.cancel=()=>{};Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(text){this.text=text;}},configurable:true});}"""
 def intercept(log):
  def handle(route):
   r=route.request;u=urlparse(r.url)
   if u.netloc!=urlparse(url).netloc and not r.url.startswith(('blob:','data:')):foreign.append(r.url);return route.abort()
   if u.path.startswith('/api/'):log.append((r.method,u.path))
   return route.continue_()
  return handle
 def page_of(context):
  p=context.new_page();p.set_default_timeout(12000);p.on('pageerror',lambda e: errors.append(str(e)));return p
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ.get('WORDLAB_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
  teacher=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU');teacher.grant_permissions(['clipboard-read','clipboard-write'],origin=url);teacher.add_init_script('localStorage.setItem("auth_jwt",'+json.dumps(cfg['teacher'])+');');teacher.route('**/*',intercept(teacher_requests));page=page_of(teacher)
  def start_teacher():
   page.goto(url+'/teacher');page.get_by_role('button',name='Тренажёр',exact=True).click();expect(page.locator('#vocab-input')).to_be_visible()
  start_teacher();page.locator('#vocab-title').fill('Word Lab twenty');page.locator('#vocab-input').fill('\n'.join('\t'.join(row) if row[1] or row[2] else row[0] for row in rows));page.get_by_role('button',name='Разобрать список').click();expect(page.locator('.vs-word-edit')).to_have_count(20)
  assert status()['providerCalls']==0 and status()['saved']==1
  assert page.get_by_label('Слово 3',exact=True).input_value()=='follow up' and page.get_by_label('Перевод 3',exact=True).input_value()==''
  for term in ('negotiate','deadline','follow up'):page.get_by_role('checkbox',name=f'Дополнить {term} с ИИ').check()
  propose=page.get_by_role('button',name='Получить предложения');expect(propose).to_be_disabled();page.get_by_role('checkbox',name=re.compile('Разрешаю один бесплатный запрос Groq')).check();expect(propose).to_be_enabled();propose.click();review=page.locator('.vs-ai-review');expect(review).to_be_visible();assert status()['providerCalls']==1 and status()['saved']==1
  assert page.get_by_label('Перевод 2',exact=True).input_value()=='' and page.locator('.vs-word-edit').nth(0).locator('textarea').input_value()==''
  review.locator('article').filter(has_text='negotiate').get_by_role('checkbox').check();review.locator('article').filter(has_text='deadline').get_by_role('checkbox').check();review.get_by_role('button',name='Применить выбранные').click();expect(page.locator('.vs-word-edit').nth(0).locator('textarea')).to_have_value('We negotiate a new contract.');expect(page.get_by_label('Перевод 2',exact=True)).to_have_value('крайний срок');expect(page.get_by_label('Перевод 3',exact=True)).to_have_value('');expect(page.locator('.vs-word-edit').nth(1).locator('textarea')).to_have_value(rows[1][2]);expect(page.get_by_label('Перевод 1',exact=True)).to_have_value(rows[0][1]);assert status()['providerCalls']==1
  page.get_by_role('button',name='Сохранить набор (20)').click();share=page.locator('.vs-share');expect(share).to_be_visible();link20=share.get_by_label('Ссылка: Самостоятельная практика').input_value();id20=link20.split('trainer=')[1];assert urlparse(link20).netloc==urlparse(url).netloc;assert share.get_by_label('Ссылка: Домашняя работа').count()==1
  share.locator('.vs-share-card').filter(has_text='Самостоятельная практика').get_by_role('button',name='Копировать').click();assert page.evaluate('navigator.clipboard.readText()')==link20
  saved20=request('/api/lessons/'+id20)[1];deck=next(b for p in saved20['pages'] for b in p['blocks'] if b.get('practiceMode')=='adaptive-v1');assert len(deck['cards'])==20 and deck['cards'][2]['front']=='follow up' and deck['cards'][2]['back']=='' and deck['cards'][2].get('example','')==''
  graded=[b for p in saved20['pages'] for b in p['blocks'] if b['type'] in ['multiple_choice','matching','gap_fill','gap_fill_bank','inline_select']];assert graded and not any('follow up' in json.dumps(b) for b in graded);assert status()['saved']==2 and status()['dictionary']==2
  print('PASS: actual teacher 20 mixed rows, explicit 3-row Groq mock request/selected proposals only, original metadata retained, copied practice link, D1 deck exact and no graded bare item')
  start_teacher();page.locator('#vocab-title').fill('Word Lab forty bare');page.locator('#vocab-input').fill('\n'.join(bare+['excess']));expect(page.get_by_role('button',name='Разобрать список')).to_be_disabled();page.locator('#vocab-input').fill('\n'.join(bare));page.get_by_role('button',name='Разобрать список').click();expect(page.locator('.vs-word-edit')).to_have_count(40);page.get_by_role('button',name='Сохранить набор (40)').click();expect(page.locator('.vs-share')).to_be_visible();link40=page.get_by_label('Ссылка: Самостоятельная практика').input_value();id40=link40.split('trainer=')[1];assert page.get_by_label('Ссылка: Домашняя работа').count()==0
  saved40=request('/api/lessons/'+id40)[1];blocks40=[b for p in saved40['pages'] for b in p['blocks']];d40=next(b for b in blocks40 if b.get('practiceMode')=='adaptive-v1');assert [c['front'] for c in d40['cards']]==bare and all(c['back']=='' for c in d40['cards']);assert all(b['type'] not in ['multiple_choice','matching','gap_fill','gap_fill_bank','inline_select'] for b in blocks40);assert status()['saved']==3 and status()['providerCalls']==1
  print('PASS: 41 blocked, 40 bare words save via D1 without translations/invented grading, only practice link')
  # Guest actual adaptive route. Stub only the device speech API, never a service.
  guest=browser.new_context(viewport={'width':390,'height':844},locale='ru-RU',has_touch=True);guest.add_init_script('('+speech_script+')(true)');guest.route('**/*',intercept(guest_requests));sp=page_of(guest);sp.goto(link20);expect(sp.get_by_role('button',name=re.compile('Развёрнутая практика'))).to_be_enabled();sp.get_by_role('button',name=re.compile('Развёрнутая практика')).click();sp.get_by_role('button',name='Начать раунд').click();expect(sp.locator('.vs-practice-heading')).to_be_visible();assert sp.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1');assert sp.locator('.scrap-room').count()==0
  words={c['front']:c['back'] for c in deck['cards']};examples={c['front']:c.get('example','') for c in deck['cards']};normalized=lambda s:' '.join(s.split())
  wrong_word=None;other=[];retry_seen=False;skipped=0;context_seen=0;count=0
  for _ in range(60):
   if sp.locator('.vs-round-summary').is_visible():break
   q=sp.locator('.vs-question-card');expect(q).to_be_visible();mode=q.locator('.vs-question-type').inner_text().strip();heading=normalized(q.locator('#question-heading').inner_text());is_retry='Повторение слова' in q.locator('.vs-question-meta').inner_text()
   options=q.locator('.vs-option strong').all_text_contents();expected=None;word=None
   if 'Узнать' in mode:word=heading;expected=words[word]
   elif 'Услышать' in mode or 'Написать' in mode:
    q.locator('.vs-listen-button').click();sp.wait_for_function('window.__spoken.length>0');word=sp.evaluate('window.__spoken.at(-1)');expected=word
   elif 'Вспомнить' in mode:word=next(w for w,t in words.items() if t==heading);expected=word
   elif 'В контексте' in mode:
    options_match=[w for w,s in examples.items() if s and normalized(re.sub(r'(?<!\w)'+re.escape(w)+r'(?!\w)','_______',s,count=1,flags=re.I))==heading]
    assert len(options_match)==1,(heading,options_match);word=options_match[0];expected=word;context_seen+=1
   else:raise AssertionError(mode)
   assert word in words and expected is not None
   if count==0:
    assert options and expected in options,options;wrong_word=word;choice=next(x for x in options if x!=expected);q.locator('.vs-option').filter(has=sp.get_by_text(choice,exact=True)).click();q.get_by_role('button',name=re.compile('Проверить ответ')).click();expect(q.locator('.vs-feedback')).to_have_attribute('data-result','incorrect');expect(q.locator('.vs-feedback')).to_contain_text('после других заданий')
   elif count==5 and not is_retry:
    q.get_by_role('button',name='Пропустить без оценки').click();expect(q.locator('.vs-feedback')).to_have_attribute('data-result','skipped');skipped+=1
   else:
    if is_retry:
     assert word==wrong_word and len(set(other))>=2,other;retry_seen=True
    if options:q.locator('.vs-option').filter(has=sp.get_by_text(expected,exact=True)).click()
    else:q.get_by_label('Ваш ответ').fill(expected)
    q.get_by_role('button',name=re.compile('Проверить ответ')).click();expect(q.locator('.vs-feedback')).to_have_attribute('data-result','correct')
   if wrong_word is not None and word!=wrong_word and not retry_seen:other.append(word)
   count+=1;q.locator('.vs-next').click()
  expect(sp.locator('.vs-round-summary')).to_be_visible();assert retry_seen and skipped==1 and context_seen>0;expect(sp.locator('.vs-summary-metrics')).to_contain_text('пропущено');expect(sp.get_by_text('Дополнительных попыток: 1.',exact=False)).to_be_visible();expect(sp.get_by_role('button',name='Следующий раунд')).to_be_enabled();sp.get_by_role('button',name='Следующий раунд').click();expect(sp.locator('.vs-round-chip')).to_contain_text('2/2');assert not any(method!='GET' for method,_ in guest_requests),guest_requests
  print(f'PASS: guest 10-word episode ({count} answers), five task modes, verified context only, wrong answer delayed ≥2 distinct terms, skip ungraded, corrected retry separate, next round; no learner answer POST')
  # No local English voice: all bare tasks are optional and must be skippable.
  no_voice=browser.new_context(viewport={'width':390,'height':844},locale='ru-RU',has_touch=True);no_voice.add_init_script('('+speech_script+')(false)');no_voice.route('**/*',intercept(guest_requests));np=page_of(no_voice);np.goto(link40);expect(np.get_by_text('Локальный английский голос не найден.',exact=False)).to_be_visible();expect(np.get_by_role('button',name='Начать раунд')).to_be_disabled();np.evaluate('window.__setLocal(true)');expect(np.get_by_role('button',name=re.compile('На слух'))).to_be_enabled();np.get_by_role('button',name=re.compile('На слух')).click();np.get_by_role('button',name='Начать раунд').click();expect(np.locator('.vs-practice-heading')).to_be_visible();np.evaluate('window.__setLocal(false)');expect(np.locator('.vs-listen-button')).to_be_disabled();expect(np.get_by_text('Локальный английский голос недоступен.',exact=False)).to_be_visible();expect(np.get_by_role('button',name=re.compile('Проверить ответ'))).to_be_disabled();np.get_by_role('button',name='Пропустить без оценки').click();expect(np.locator('.vs-feedback')).to_have_attribute('data-result','skipped');assert np.evaluate('window.__spoken.length')==0;expect(np.locator('.vs-round-chip')).to_contain_text('1/4')
  print('PASS: 40 bare words begin four personal episodes; remote-only voice cannot play or create a false answer, skip without grade')
  native=browser.new_context(viewport={'width':1000,'height':800},locale='ru-RU');native.route('**/*',intercept(guest_requests));new_hw=page_of(native);new_hw.goto(url+'/?homework='+id20);expect(new_hw.locator('.scrap-room')).to_be_visible();assert new_hw.locator('.vs-practice-heading').count()==0;old=page_of(native);old.goto(url+'/?trainer='+cfg['old']);expect(old.locator('.scrap-room')).to_be_visible();assert old.locator('.vs-practice-heading').count()==0;old.locator('.pe-choice').get_by_role('button',name=re.compile('поезд')).click();old.locator('.pe-choice').get_by_role('button',name='Check Answer').click();expect(old.locator('.pe-choice')).to_contain_text('Correct!');assert status()['submissions']==0
  hw=page_of(native);hw.goto(url+'/?homework='+cfg['old']);hw.get_by_placeholder('Ваше имя...').fill('Synthetic old-homework guest');hw.get_by_role('button',name=re.compile('Войти в урок')).click();hw.locator('.pe-choice').get_by_role('button',name=re.compile('поезд')).click();hw.locator('.pe-choice').get_by_role('button',name='Check Answer').click();hw.locator('.scrap-finish').click();hw.get_by_role('button',name='Сдать ➔',exact=True).click();expect(hw.get_by_text('Работа успешно сдана!',exact=False)).to_be_visible();assert status()['submissions']==1
  logged=browser.new_context(viewport={'width':1000,'height':800},locale='ru-RU');logged.add_init_script('localStorage.setItem("auth_jwt",'+json.dumps(cfg['student'])+');');logged.route('**/*',intercept(guest_requests));dp=page_of(logged);dp.goto(url+'/student');dp.get_by_role('button',name='Мой словарь',exact=True).click();expect(dp.get_by_text('dictionary fixture',exact=True)).to_be_visible();expect(dp.get_by_text('dictionary bare',exact=True)).to_be_visible();expect(dp.locator('.vp-primary--sun')).to_contain_text('2');dp.locator('.vp-primary--sun').click();expect(dp.locator('.vs-start-hero')).to_be_visible();assert request('/api/dictionary',cfg['student'])[1]==dict_before;assert request('/api/lessons/'+cfg['old'])[1]==old_before
  assert status()['saved']==3 and status()['dictionary']==2 and status()['submissions']==1 and status()['providerCalls']==1 and status()['unexpected']==0 and not foreign and not errors,(status(),foreign,errors)
  print('PASS: old trainer stays native/unsent, old graded homework submits normally in actual D1, existing dictionary starts local adaptive practice unchanged. No external traffic or unexpected JS errors.')
  browser.close()
finally:server.terminate();server.wait(timeout=15)
