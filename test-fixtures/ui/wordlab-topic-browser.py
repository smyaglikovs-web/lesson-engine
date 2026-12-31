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
 # Authentication and consent fail before an upstream call on actual workerd.
 payload={'topic':'Working with a new team','level':'C1','count':8,'avoidWords':[],'allowHosted':True}
 for token in (None,cfg['student']):assert request('/api/ai/vocab-generate',token,payload)[0]==403
 assert request('/api/ai/vocab-generate',cfg['teacher'],dict(payload,allowHosted=False))[0]==503
 assert status()['providerCalls']==0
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
  start_teacher();gen=parameters('Working with a new team','C1',40);create=gen.get_by_role('button',name='Создать черновик слов');expect(create).to_be_disabled();allow=consent(gen,5);expect(allow).to_be_enabled();allow.check();expect(create).to_be_enabled();create.click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(40);expect(gen.get_by_role('button',name='Перенести 40 слов в таблицу')).to_be_enabled();batch40=words(gen);assert len(set(batch40))==40
  s=status();assert s['saved']==1 and s['providerCalls']==5 and s['unexpected']==0
  assert [call['count'] for call in s['topicCalls']]==[8]*5 and [call['avoidWords'] for call in s['topicCalls']]==[batch40[:i*8] for i in range(5)] and all(call['level']=='C1' and call['topic']=='Working with a new team' for call in s['topicCalls'])
  # The preview is independent. Transfer and save are separate teacher actions.
  assert page.locator('.vs-word-edit').count()==0
  gen.get_by_role('button',name='Перенести 40 слов в таблицу').click();expect(page.locator('.vs-word-edit')).to_have_count(40);expect(page.locator('#vocab-title')).to_have_value('Working with a new team');expect(page.locator('#vocab-level')).to_have_value('C1');expect(page.locator('.vs-ai-eligibility')).to_contain_text('Все строки уже заполнены');expect(page.get_by_role('button',name='Выбрать первые 6 неполных')).to_be_disabled();expect(page.get_by_role('button',name='Получить предложения')).to_be_disabled();assert status()['saved']==1
  page.get_by_role('button',name='Сохранить набор (40)').click();link40=page.get_by_label('Ссылка: Самостоятельная практика').input_value();id40=link40.split('trainer=')[1];lesson,deck=marked(id40);assert [c['front'] for c in deck['cards']]==batch40 and all(c['back'] and c['example'] for c in deck['cards']);assert lesson['level']=='C1' and status()['saved']==2
  print('PASS: consented C1 topic, 40 exactly unique complete rows in 5 real Workerd Groq mock calls, explicit transfer and save, complete import explanation; no fallback')
  start_teacher();page.locator('#vocab-title').fill('Keep teacher draft');page.locator('#vocab-level').select_option('B2');page.locator('#vocab-input').fill('NEGOTIATE\tсвой перевод\tI will NEGOTIATE the price.\noriginal term\tсвоё слово\tAn original term is helpful.');page.get_by_role('button',name='Разобрать список').click();expect(page.locator('.vs-word-edit')).to_have_count(2);assert page.get_by_label('Слово 1',exact=True).input_value()=='NEGOTIATE'
  gen=parameters('Workplace dialogue retry','B2',20);consent(gen,3).check();gen.get_by_role('button',name='Создать черновик слов').click();expect(gen.get_by_role('alert')).to_contain_text('лимит Groq');expect(gen.locator('.vs-topic-preview-list li')).to_have_count(8);partial8=words(gen);assert partial8==batch40[:8];assert status()['providerCalls']==7 and status()['saved']==2;expect(page.locator('.vs-word-edit')).to_have_count(2);expect(page.get_by_label('Перевод 1',exact=True)).to_have_value('свой перевод');expect(page.get_by_role('button',name='Сохранить набор (2)')).to_be_disabled()
  # Wait past real Retry-After, no hidden retry and new consent is necessary.
  expect(consent(gen,2)).to_be_enabled(timeout=8000);assert status()['providerCalls']==7;resume=gen.get_by_role('button',name='Продолжить генерацию');expect(resume).to_be_disabled();consent(gen,2).check();resume.click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(16);expect(gen.get_by_role('alert')).to_contain_text('Groq недоступен');assert words(gen)==batch40[:16] and status()['providerCalls']==9 and status()['saved']==2
  expect(resume).to_be_disabled();page.wait_for_timeout(350);assert status()['providerCalls']==9;consent(gen,1).check();resume.click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(20);expect(gen.get_by_role('button',name='Добавить 19 новых слов')).to_be_enabled();final20=words(gen);assert final20==batch40[:20] and status()['providerCalls']==10
  calls=status()['topicCalls'][5:];assert [c['count'] for c in calls]==[8,8,8,4,4] and [c['avoidWords'] for c in calls]==[[],batch40[:8],batch40[:8],batch40[:16],batch40[:16]]
  gen.get_by_role('button',name='Заменить текущий черновик').click();expect(page.get_by_role('dialog')).to_contain_text('Заменить текущий черновик?');page.get_by_role('button',name='Оставить текущий список').click();expect(page.locator('.vs-word-edit')).to_have_count(2);expect(page.get_by_label('Перевод 1',exact=True)).to_have_value('свой перевод');expect(gen.locator('.vs-topic-preview-list li')).to_have_count(20)
  gen.get_by_role('button',name='Добавить 19 новых слов').click();expect(page.locator('.vs-word-edit')).to_have_count(21);expect(page.get_by_label('Слово 1',exact=True)).to_have_value('NEGOTIATE');expect(page.get_by_label('Перевод 1',exact=True)).to_have_value('свой перевод');expect(page.get_by_label('Слово 2',exact=True)).to_have_value('original term');expect(page.locator('#vocab-title')).to_have_value('Keep teacher draft');expect(page.get_by_role('button',name='Сохранить набор (21)')).to_be_enabled();assert status()['saved']==2
  page.get_by_role('button',name='Сохранить набор (21)').click();link21=page.get_by_label('Ссылка: Самостоятельная практика').input_value();id21=link21.split('trainer=')[1];lesson,deck=marked(id21);assert lesson['title']=='Keep teacher draft' and [c['front'] for c in deck['cards']]==['NEGOTIATE','original term']+batch40[1:20] and deck['cards'][0]['back']=='свой перевод'
  print('PASS: 429 after 8, 503 after 16, exact partial retention/new consent/manual resume without hidden retry or duplicate, explicit replace cancellation and append 19, teacher draft untouched until application')
  assert request('/api/lessons/'+cfg['old'])[1]==old_before and request('/api/dictionary',cfg['student'])[1]==dict_before
  guest=browser.new_context(viewport={'width':390,'height':844},locale='ru-RU');guest.route('**/*',intercept);p=guest.new_page();p.on('pageerror',lambda e: errors.append(str(e)));p.goto(link40);expect(p.locator('.vs-start-hero')).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1');p.goto(url+'/?trainer='+cfg['old']);expect(p.locator('.scrap-room')).to_be_visible();assert p.locator('.vs-practice-heading').count()==0
  s=status();assert s['saved']==3 and s['providerCalls']==10 and s['dictionary']==2 and s['submissions']==0 and s['unexpected']==0 and not foreign and not errors,(s,foreign,errors)
  print('PASS: generated pack opens adaptive practice on mobile; old trainer and personal dictionary unchanged; no automatic save, paid/external provider calls or unexpected JS errors')
  browser.close()
finally:server.terminate();server.wait(timeout=15)
