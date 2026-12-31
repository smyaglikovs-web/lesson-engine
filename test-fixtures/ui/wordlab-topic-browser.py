"""Actual topic-generation teacher UI + local bundled Workerd/D1. All Groq requests are intercepted in the shared synthetic fixture; no real providers or user data.
Run npm run build; WORDLAB_CHROMIUM=/tmp/chromium python -u test-fixtures/ui/wordlab-topic-browser.py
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
 old_before=request('/api/lessons/'+cfg['old'])[1];dict_before=request('/api/dictionary',cfg['student'])[1]
 assert status()['saved']==1 and status()['providerCalls']==0
 # Authorization and consent fail before a provider call; old 8-row clients remain supported.
 payload={'topic':'Working with a new team','level':'C1','count':5,'avoidWords':[],'allowHosted':True}
 for token in (None,cfg['student']):assert request('/api/ai/vocab-generate',token,payload)[0]==403
 assert request('/api/ai/vocab-generate',cfg['teacher'],dict(payload,allowHosted=False))[0]==503
 assert status()['providerCalls']==0
 code,old_batch=request('/api/ai/vocab-generate',cfg['teacher'],dict(payload,topic='legacy batch',count=8));assert code==200 and len(old_batch['words'])==8 and old_batch['acceptedCount']==8 and status()['providerCalls']==1 and status()['saved']==1
 foreign=[];errors=[]
 def intercept(route):
  if urlparse(route.request.url).netloc!=urlparse(url).netloc and not route.request.url.startswith(('data:','blob:')):foreign.append(route.request.url);return route.abort()
  return route.continue_()
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ.get('WORDLAB_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
  teacher=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU');teacher.add_init_script('localStorage.setItem("auth_jwt",'+json.dumps(cfg['teacher'])+');');teacher.route('**/*',intercept);page=teacher.new_page();page.set_default_timeout(12000);page.on('pageerror',lambda e: errors.append(str(e)))
  def start_teacher():
   page.goto(url+'/teacher');page.get_by_role('button',name='Тренажёр',exact=True).click();expect(page.locator('#vocab-input')).to_be_visible();expect(page.locator('.vs-topic-generator')).to_be_visible()
  def parameters(topic,level,count):
   gen=page.locator('.vs-topic-generator');gen.locator('#vocab-generate-topic').fill(topic);gen.locator('#vocab-generate-level').select_option(level);gen.locator(f'input[name=vocab-topic-count][value="{count}"]').check();return gen
  def consent(gen,requests):return gen.get_by_role('checkbox',name=re.compile(f'Разрешаю до {requests} бесплатн'))
  def words(gen):return gen.locator('.vs-topic-preview-list li strong').all_text_contents()
  def marked(id):
   code,lesson=request('/api/lessons/'+id);assert code==200
   return lesson,next(b for p in lesson['pages'] for b in p['blocks'] if b.get('practiceMode')=='adaptive-v1')
  def calls(topic):return [c for c in status()['topicCalls'] if c['topic']==topic]
  def assert_no_more(topic,n):
   page.wait_for_timeout(350);assert len(calls(topic))==n
  start_teacher();gen=parameters('Working with a new team','C1',40);create=gen.get_by_role('button',name='Создать черновик слов');expect(create).to_be_disabled();allow=consent(gen,8);expect(allow).to_be_enabled();allow.check();expect(create).to_be_enabled();create.click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(40);expect(gen.get_by_role('button',name='Перенести 40 слов в таблицу')).to_be_enabled();batch40=words(gen);assert len(set(batch40))==40
  s=status();assert s['saved']==1 and s['providerCalls']==9 and s['unexpected']==0
  assert [call['count'] for call in calls('Working with a new team')]==[5]*8 and [call['avoidWords'] for call in calls('Working with a new team')]==[batch40[:i*5] for i in range(8)] and all(call['level']=='C1' for call in calls('Working with a new team'))
  assert page.locator('.vs-word-edit').count()==0
  gen.get_by_role('button',name='Перенести 40 слов в таблицу').click();expect(page.locator('.vs-word-edit')).to_have_count(40);expect(page.locator('#vocab-title')).to_have_value('Working with a new team');expect(page.locator('#vocab-level')).to_have_value('C1');expect(page.locator('.vs-ai-eligibility')).to_contain_text('Все строки уже заполнены');expect(page.get_by_role('button',name='Выбрать первые 6 неполных')).to_be_disabled();expect(page.get_by_role('button',name='Получить предложения')).to_be_disabled();assert status()['saved']==1
  page.get_by_role('button',name='Сохранить набор (40)').click();link40=page.get_by_label('Ссылка: Самостоятельная практика').input_value();id40=link40.split('trainer=')[1];lesson,deck=marked(id40);assert [c['front'] for c in deck['cards']]==batch40 and all(c['back'] and c['example'] for c in deck['cards']);assert lesson['level']=='C1' and status()['saved']==2
  print('PASS: consented C1 topic, 40 exactly unique complete rows in 8 real Workerd Groq mock calls, explicit transfer and save; complete import explanation; no fallback')
  start_teacher();page.locator('#vocab-title').fill('Keep teacher draft');page.locator('#vocab-level').select_option('B2');page.locator('#vocab-input').fill('NEGOTIATE\tсвой перевод\tI will NEGOTIATE the price.\noriginal term\tсвоё слово\tAn original term is helpful.');page.get_by_role('button',name='Разобрать список').click();expect(page.locator('.vs-word-edit')).to_have_count(2);assert page.get_by_label('Слово 1',exact=True).input_value()=='NEGOTIATE'
  # Reproduce the actual work/B2 request: one duplicate and one good term with inflected context.
  gen=parameters('work','B2',20);consent(gen,4).check();gen.get_by_role('button',name='Создать черновик слов').click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(19);resume=gen.get_by_role('button',name='Продолжить генерацию');expect(resume).to_be_disabled();expect(consent(gen,1)).to_be_enabled();assert words(gen)==batch40[:19] and status()['saved']==2
  # 4 approved requests only: 4 good terms + 3x5. Never sneak in a fifth call.
  assert_no_more('work',4);assert [c['avoidWords'] for c in calls('work')]==[[],batch40[:4],batch40[:9],batch40[:14]];assert [c['count'] for c in calls('work')]==[5,5,5,5]
  partial_row=gen.locator('.vs-topic-preview-list li').filter(has_text='follow up');expect(partial_row.locator('.vs-topic-missing-example')).to_contain_text('Нет подходящего примера');assert 'followed up' not in partial_row.inner_text();expect(page.locator('.vs-word-edit')).to_have_count(2);expect(page.get_by_label('Перевод 1',exact=True)).to_have_value('свой перевод');expect(page.get_by_role('button',name='Сохранить набор (2)')).to_be_disabled()
  consent(gen,1).check();resume.click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(20);expect(gen.get_by_role('button',name='Добавить 19 новых слов')).to_be_enabled();assert words(gen)==batch40[:20] and len(calls('work'))==5 and calls('work')[-1]['count']==1 and calls('work')[-1]['avoidWords']==batch40[:19]
  gen.get_by_role('button',name='Заменить текущий черновик').click();expect(page.get_by_role('dialog')).to_contain_text('Заменить текущий черновик?');page.get_by_role('button',name='Оставить текущий список').click();expect(page.locator('.vs-word-edit')).to_have_count(2);expect(page.get_by_label('Перевод 1',exact=True)).to_have_value('свой перевод');expect(gen.locator('.vs-topic-preview-list li')).to_have_count(20)
  gen.get_by_role('button',name='Добавить 19 новых слов').click();expect(page.locator('.vs-word-edit')).to_have_count(21);expect(page.get_by_label('Слово 1',exact=True)).to_have_value('NEGOTIATE');expect(page.get_by_label('Перевод 1',exact=True)).to_have_value('свой перевод');expect(page.get_by_label('Слово 2',exact=True)).to_have_value('original term');expect(page.locator('#vocab-title')).to_have_value('Keep teacher draft');assert page.locator('.vs-word-edit').nth(3).locator('textarea').input_value()=='';expect(page.locator('.vs-ai-eligibility')).to_contain_text('Подходят для дополнения: 1');expect(page.get_by_role('button',name='Сохранить набор (21)')).to_be_enabled();assert status()['saved']==2
  page.get_by_role('button',name='Сохранить набор (21)').click();link21=page.get_by_label('Ссылка: Самостоятельная практика').input_value();id21=link21.split('trainer=')[1];lesson,deck=marked(id21);assert lesson['title']=='Keep teacher draft' and [c['front'] for c in deck['cards']]==['NEGOTIATE','original term']+batch40[1:20] and deck['cards'][0]['back']=='свой перевод';bad=next(c for c in deck['cards'] if c['front']=='follow up');assert bad['back']=='связаться повторно' and not bad.get('example') and 'followed up' not in json.dumps(lesson);assert all(line=='связаться повторно → [follow up]' for p in lesson['pages'] for b in p['blocks'] if b['type']=='gap_fill' for line in (b.get('text') or '').splitlines() if '[follow up]' in line)
  # A validated meaning is still eligible for translation recall; no adaptive context task.
  subprocess.run(['node','--input-type=module','-e',"import{describePracticePack,readVocabPracticeLesson}from './src/frontend/utils/vocabPractice.js';import{readFileSync}from 'node:fs';import{strict as a}from 'node:assert';const p=readVocabPracticeLesson(JSON.parse(readFileSync(0,'utf8')));a.equal(describePracticePack(p.words.filter(w=>w.word==='follow up')).contextCount,0);a.equal(describePracticePack(p.words).contextCount,20);"],input=json.dumps(lesson),text=True,check=True)
  print('PASS: work/B2 partial kept 4, missing context visibly blank, reached 19 on consent cap4 and required explicit new consent for last term; cancel replace/append preserved teacher rows, saved usable translation without invalid context')
  start_teacher();gen=parameters('Workplace dialogue retry','B2',20);consent(gen,4).check();gen.get_by_role('button',name='Создать черновик слов').click();expect(gen.get_by_role('alert')).to_contain_text('бесплатные лимиты исчерпаны');expect(gen.locator('.vs-topic-preview-list li')).to_have_count(5);assert words(gen)==batch40[:5] and status()['saved']==3
  expect(consent(gen,3)).to_be_enabled(timeout=8000);assert_no_more('Workplace dialogue retry',2);resume=gen.get_by_role('button',name='Продолжить генерацию');expect(resume).to_be_disabled();consent(gen,3).check();resume.click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(10);expect(gen.get_by_role('alert')).to_contain_text('бесплатные сервисы недоступны');assert words(gen)==batch40[:10];assert_no_more('Workplace dialogue retry',4);expect(resume).to_be_disabled();consent(gen,2).check();resume.click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(20);expect(gen.get_by_role('button',name='Перенести 20 слов в таблицу')).to_be_enabled();assert words(gen)==batch40[:20] and status()['saved']==3
  retry_calls=calls('Workplace dialogue retry');assert [c['count'] for c in retry_calls]==[5]*6 and [c['avoidWords'] for c in retry_calls]==[[],batch40[:5],batch40[:5],batch40[:10],batch40[:10],batch40[:15]]
  print('PASS: real Worker 429 after5 and 503 after10, retained partial, explicit re-consent/resume only, no hidden retries or save')
  for topic in ['work length','work invalid']:
   start_teacher();gen=parameters(topic,'B2',10);consent(gen,2).check();gen.get_by_role('button',name='Создать черновик слов').click();expect(gen.get_by_role('alert')).to_be_visible();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(0);assert_no_more(topic,1);assert status()['saved']==3;expect(gen.get_by_role('button',name='Создать черновик слов')).to_be_disabled()
  print('PASS: truncated completion and zero valid rows fail safely, no partial JSON salvage, no auto retry or persistence')
  assert request('/api/lessons/'+cfg['old'])[1]==old_before and request('/api/dictionary',cfg['student'])[1]==dict_before
  guest=browser.new_context(viewport={'width':390,'height':844},locale='ru-RU');guest.route('**/*',intercept);p=guest.new_page();p.on('pageerror',lambda e: errors.append(str(e)));p.goto(link21);expect(p.locator('.vs-start-hero')).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1');p.goto(url+'/?trainer='+cfg['old']);expect(p.locator('.scrap-room')).to_be_visible();assert p.locator('.vs-practice-heading').count()==0
  s=status();assert s['saved']==3 and s['providerCalls']==22 and s['dictionary']==2 and s['submissions']==0 and s['unexpected']==0 and not foreign and not errors,(s,foreign,errors)
  print('PASS: generated pack opens adaptive practice on mobile; old trainer and personal dictionary unchanged; no automatic save, paid/external provider calls or unexpected JS errors')
  browser.close()
finally:server.terminate();server.wait(timeout=15)
