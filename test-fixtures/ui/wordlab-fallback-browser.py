"""Actual bundled Workerd/D1 teacher and learner browser with explicitly
intercepted Groq, optional OpenRouter and test-only Workers AI service binding.
No external inference or real account data. Run npm run build; then
WORDLAB_CHROMIUM=/tmp/chromium python -u test-fixtures/ui/wordlab-fallback-browser.py
"""
from pathlib import Path
import json,os,re,subprocess,urllib.request,urllib.error
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=Path(__file__).parent
server=None

def start_server(extra=None):
 global server,url,cfg
 server=subprocess.Popen(['node',str(base/'wordlab-worker-server.mjs')],stdout=subprocess.PIPE,text=True,env={**os.environ,'WORDLAB_FALLBACK_QA':'1',**(extra or {})})
 cfg=json.loads(server.stdout.readline());url='http://127.0.0.1:'+str(cfg['port'])
def stop_server():
 global server
 if server:server.terminate();server.wait(timeout=15);server=None
def request(path,token=None,body=None):
 q=urllib.request.Request(url+path,data=None if body is None else json.dumps(body).encode(),headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+token} if token else {})})
 try:
  with urllib.request.urlopen(q,timeout=10) as r:return r.status,json.load(r)
 except urllib.error.HTTPError as e:return e.code,json.load(e)
def status():return request('/__qa/status')[1]
def calls(topic):return [c for c in status()['fallbackCalls'] if c.get('topic')==topic]
def route_calls(topic):return [c for c in status()['fallbackRequestLog'] if c.get('topic')==topic]
def payload(topic,**kw):return{'topic':topic,'level':'B2','count':5,'avoidWords':[],'allowHosted':True,**kw}
try:
 start_server();chain=['groq','cloudflare'];assert request('/api/ai/status',cfg['teacher'])[1]['vocabProviders']==chain;assert status()['saved']==1 and status()['providerCalls']==0
 old_before=request('/api/lessons/'+cfg['old'])[1];dict_before=request('/api/dictionary',cfg['student'])[1]
 p=payload('work route budget',allowedProviders=chain,skipProviders=[],attemptBudget=2);endpoint='/api/ai/vocab-generate'
 for token in (None,cfg['student']):assert request(endpoint,token,p)[0]==403
 assert request(endpoint,cfg['teacher'],dict(p,allowHosted=False))[0]==503
 assert request(endpoint,cfg['teacher'],dict(p,allowedProviders=['groq','paid-model']))[0]==422
 assert request(endpoint,cfg['teacher'],dict(p,attemptBudget=0))[0]==422
 assert status()['providerCalls']==0
 code,old=request(endpoint,cfg['teacher'],payload('work groq only'));assert code==429 and [c['provider'] for c in calls('work groq only')]==['groq']
 code,one=request(endpoint,cfg['teacher'],dict(p,attemptBudget=1));assert code==429 and one['providerAttempts']==1 and one['attemptedProviders']==['groq'] and one['exhaustedProviders']==['groq']
 code,res=request(endpoint,cfg['teacher'],dict(p,skipProviders=['groq'],attemptBudget=1));assert code==200 and res['provider']=='cloudflare' and res['providerAttempts']==1 and [c['provider'] for c in calls('work route budget')]==chain
 assert status()['providerCalls']==3 and status()['saved']==1
 print('PASS: actual Worker status, wrong role/no consent/unknown provider/zero budget no call; legacy default Groq-only; attempt cap1 stops and explicit skip allows CF')
 foreign=[];errors=[]
 def intercept(route):
  if urlparse(route.request.url).netloc!=urlparse(url).netloc and not route.request.url.startswith(('data:','blob:')):foreign.append(route.request.url);return route.abort()
  return route.continue_()
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ.get('WORDLAB_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
  teacher=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU');teacher.add_init_script('localStorage.setItem("auth_jwt",'+json.dumps(cfg['teacher'])+');');teacher.route('**/*',intercept);page=teacher.new_page();page.set_default_timeout(12000);page.on('pageerror',lambda e: errors.append(str(e)))
  def start_teacher():
   page.goto(url+'/teacher');page.get_by_role('button',name='Тренажёр',exact=True).click();expect(page.locator('#vocab-input')).to_be_visible();expect(page.locator('.vs-topic-generator')).to_be_visible()
  def parameters(topic,count):
   gen=page.locator('.vs-topic-generator');gen.locator('#vocab-generate-topic').fill(topic);gen.locator('#vocab-generate-level').select_option('B2');gen.locator(f'input[name=vocab-topic-count][value="{count}"]').check();return gen
  def consent(gen,requests):return gen.get_by_role('checkbox',name=re.compile(f'Разрешаю до {requests} бесплатн'))
  def words(gen):return gen.locator('.vs-topic-preview-list li strong').all_text_contents()
  def marked(link):
   code,lesson=request('/api/lessons/'+link.split('trainer=')[1]);assert code==200
   return lesson,next(b for p in lesson['pages'] for b in p['blocks'] if b.get('practiceMode')=='adaptive-v1')
  def no_more(topic,n):page.wait_for_timeout(300);assert len(calls(topic))==n
  start_teacher();gen=parameters('work fallback',20);create=gen.get_by_role('button',name='Создать черновик слов');expect(create).to_be_disabled();allow=consent(gen,5);expect(allow).to_be_enabled();expect(gen.locator('.vs-provider-plan')).to_contain_text('Groq → Cloudflare');allow.check();create.click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(20);expect(gen.get_by_role('button',name='Перенести 20 слов в таблицу')).to_be_enabled();batch20=words(gen);assert len(batch20)==len(set(batch20))==20
  no_more('work fallback',5);actual=calls('work fallback');assert [c['provider'] for c in actual]==['groq','groq','cloudflare','cloudflare','cloudflare'];assert [c['avoidWords'] for c in actual]==[[],batch20[:5],batch20[:5],batch20[:10],batch20[:15]]
  logical=route_calls('work fallback');assert len(logical)==4 and [c['skipProviders'] for c in logical]==[[],[],['groq'],['groq']] and [c['attemptBudget'] for c in logical]==[2,2,1,1] and all(c['allowedProviders']==chain and c['allowHosted'] is True for c in logical)
  expect(gen.locator('.vs-provider-trace')).to_contain_text('5 / 5');expect(gen.locator('.vs-provider-trace')).to_contain_text('Groq');expect(gen.locator('.vs-provider-results')).to_contain_text('Groq 5');expect(gen.locator('.vs-provider-results')).to_contain_text('Cloudflare 15');assert status()['saved']==1 and page.locator('.vs-word-edit').count()==0
  gen.get_by_role('button',name='Перенести 20 слов в таблицу').click();expect(page.locator('.vs-word-edit')).to_have_count(20);expect(page.locator('.vs-ai-eligibility')).to_contain_text('Все строки уже заполнены');assert status()['saved']==1;page.get_by_role('button',name='Сохранить набор (20)').click();link20=page.get_by_label('Ссылка: Самостоятельная практика').input_value();lesson,deck=marked(link20);assert [c['front'] for c in deck['cards']]==batch20 and status()['saved']==2
  print('PASS: real user pattern 5 words then Groq429; one explicit 5-attempt consent finishes 20 via 4 logical batches, actual Groq5/CF15, no further exhausted Groq calls, no auto save')
  start_teacher();gen=parameters('work partial fallback',40);consent(gen,9).check();gen.get_by_role('button',name='Создать черновик слов').click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(39);resume=gen.get_by_role('button',name='Продолжить генерацию');expect(resume).to_be_disabled();expect(consent(gen,2)).to_be_enabled();no_more('work partial fallback',9);assert len(route_calls('work partial fallback'))==8 and [c['provider'] for c in calls('work partial fallback')]==['groq','groq']+['cloudflare']*7;expect(gen.locator('.vs-provider-trace')).to_contain_text('9 / 9');expect(gen.locator('.vs-topic-preview-list li').filter(has_text='follow up').locator('.vs-topic-missing-example')).to_be_visible();assert len(set(words(gen)))==39 and words(gen)[:20]==batch20
  assert status()['saved']==2;consent(gen,2).check();resume.click();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(40);expect(gen.get_by_role('button',name='Перенести 40 слов в таблицу')).to_be_enabled();assert len(calls('work partial fallback'))==11 and len(route_calls('work partial fallback'))==9 and calls('work partial fallback')[-1]['count']==1
  gen.get_by_role('button',name='Перенести 40 слов в таблицу').click();expect(page.locator('.vs-word-edit')).to_have_count(40);assert page.locator('.vs-word-edit').nth(2).locator('textarea').input_value()=='';page.get_by_role('button',name='Сохранить набор (40)').click();link40=page.get_by_label('Ссылка: Самостоятельная практика').input_value();lesson,deck=marked(link40);bad=next(c for c in deck['cards'] if c['front']=='follow up');assert bad['back']=='связаться повторно' and not bad.get('example') and 'followed up' not in json.dumps(lesson);assert len(deck['cards'])==40 and status()['saved']==3
  print('PASS: partial duplicate/invalid context preserved, 39 after 8 logical/9 actual approved, new explicit consent completes 40; missing context stayed blank through real D1 save')
  start_teacher();gen=parameters('work all quota',20);consent(gen,5).check();gen.get_by_role('button',name='Создать черновик слов').click();expect(gen.get_by_role('alert')).to_be_visible();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(5);no_more('work all quota',3);assert [c['provider'] for c in calls('work all quota')]==['groq','groq','cloudflare'];expect(gen.locator('.vs-provider-trace')).to_contain_text('3 / 5');expect(gen.locator('.vs-provider-trace')).to_contain_text('Groq → Cloudflare');expect(gen.get_by_role('button',name='Продолжить генерацию')).to_be_disabled();expect(gen.get_by_role('button',name='Перенести 5 слов в таблицу')).to_be_enabled();assert status()['saved']==3
  print('PASS: both providers exhausted (Groq429, CF3036), 5 prior rows retained, actual attempts3, no automatic retry or save')
  start_teacher();page.locator('#vocab-title').fill('Review suggestions');page.locator('#vocab-input').fill('negotiate\tвести переговоры\t\ndeadline\t\tThe deadline is next Friday.\nfollow up');page.get_by_role('button',name='Разобрать список').click();expect(page.locator('.vs-word-edit')).to_have_count(3)
  for term in ('negotiate','deadline','follow up'):page.get_by_role('checkbox',name=f'Дополнить {term} с ИИ').check()
  complete=page.get_by_role('button',name='Получить предложения');expect(complete).to_be_disabled();page.get_by_role('checkbox',name=re.compile('Разрешаю до 2 бесплатных запросов: Groq → Cloudflare')).check();complete.click();review=page.locator('.vs-ai-review');expect(review).to_be_visible();trace=page.locator('.vs-ai-box .vs-provider-trace');expect(trace).to_contain_text('2 / 2');expect(trace).to_contain_text('Cloudflare');suggest=[c for c in status()['fallbackCalls'] if c.get('kind')=='suggest'];assert [c['provider'] for c in suggest]==chain and all('example' not in item for c in suggest for item in c['items']);assert status()['saved']==3
  review.locator('article').filter(has_text='negotiate').get_by_role('checkbox').check();review.locator('article').filter(has_text='deadline').get_by_role('checkbox').check();review.get_by_role('button',name='Применить выбранные').click();expect(page.locator('.vs-word-edit').nth(0).locator('textarea')).to_have_value('We negotiate a new contract.');expect(page.get_by_label('Перевод 2',exact=True)).to_have_value('крайний срок');expect(page.get_by_label('Перевод 3',exact=True)).to_have_value('');expect(page.locator('.vs-word-edit').nth(1).locator('textarea')).to_have_value('The deadline is next Friday.');expect(page.get_by_label('Перевод 1',exact=True)).to_have_value('вести переговоры')
  print('PASS: selected missing-field completion Groq429→CF actual2/2; teacher reviews and applies chosen fields only, previous values/examples preserved')
  start_teacher();gen=parameters('work invalid',10);consent(gen,3).check();gen.get_by_role('button',name='Создать черновик слов').click();expect(gen.get_by_role('alert')).to_be_visible();expect(gen.locator('.vs-topic-preview-list li')).to_have_count(0);no_more('work invalid',2);assert status()['saved']==3
  assert request('/api/lessons/'+cfg['old'])[1]==old_before and request('/api/dictionary',cfg['student'])[1]==dict_before
  guest=browser.new_context(viewport={'width':390,'height':844},locale='ru-RU');guest.route('**/*',intercept);p=guest.new_page();p.on('pageerror',lambda e: errors.append(str(e)));p.goto(link40);expect(p.locator('.vs-start-hero')).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1');p.goto(url+'/?trainer='+cfg['old']);expect(p.locator('.scrap-room')).to_be_visible();assert p.locator('.vs-practice-heading').count()==0
  s=status();assert s['saved']==3 and s['providerCalls']==26 and s['metadataCalls']==0 and s['dictionary']==2 and s['submissions']==0 and s['unexpected']==0 and not foreign and not errors,(s,foreign,errors)
  print('PASS: zero useful rows from both providers stops; generated mobile and old native links/dictionary unchanged; OR disabled, no real external traffic')
  browser.close()
 stop_server()
 # Synthetic OR configured only in independent fixture, not in real production.
 for paid in (False,True):
  start_server({'WORDLAB_FALLBACK_OR':'1','WORDLAB_FALLBACK_OR_PAID':'1' if paid else '0'});chain3=['groq','openrouter','cloudflare'];assert request('/api/ai/status',cfg['teacher'])[1]['vocabProviders']==chain3
  code,res=request(endpoint,cfg['teacher'],payload('work router',allowedProviders=chain3,skipProviders=[],attemptBudget=3));assert code==200 and res['provider']==('cloudflare' if paid else 'openrouter') and res['providerAttempts']==(3 if paid else 2) and res['attemptedProviders']==(chain3 if paid else chain3[:2]);assert status()['metadataCalls']==1 and [x['provider'] for x in calls('work router')]==(['groq','cloudflare'] if paid else ['groq','openrouter']) and status()['unexpected']==0 and status()['saved']==1
  print('PASS: synthetic OR '+('nonzero price metadata -> no inference POST, bounded CF reserve' if paid else 'zero-price verified pin -> one authorized inference, no CF')+'; no real calls')
  stop_server()
finally:stop_server()
