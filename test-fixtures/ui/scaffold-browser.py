"""Real teacher editor, local Worker, synthetic compact Groq and browser voice.
No external calls. Run after npm run build with SCAFFOLD_CHROMIUM=/path/to/chromium.
"""
from pathlib import Path
import json,os,re,subprocess,urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=Path(__file__).parent
out=Path(os.environ.get('SCAFFOLD_QA_OUTPUT','/tmp/scaffold-ui-test'));out.mkdir(parents=True,exist_ok=True)
server=subprocess.Popen(['node',str(base/'lego-worker-server.mjs')],stdout=subprocess.PIPE,text=True)
try:
 cfg=json.loads(server.stdout.readline());url='http://127.0.0.1:'+str(cfg['port'])
 def status():return json.load(urllib.request.urlopen(url+'/__qa/status'))
 reading='Mia takes a short bus trip to the library. She borrows a book and meets her friend outside.'
 native={'title':'Library visit','level':'A2','topic':'Library visit','pages':[
  {'id':'p1','title':'Reading and listening','blocks':[{'id':'h1','type':'heading','level':2,'text':'Read and listen'},{'id':'r','type':'text','text':reading}]},
  {'id':'p2','title':'Example practice','blocks':[{'id':'h2','type':'heading','level':2,'text':'Practice'},{'id':'q','type':'multiple_choice','question':'Where does Mia go?','options':['Library','Station'],'correct':0}]},
  {'id':'p3','title':'Add your own activities','blocks':[{'id':'h3','type':'heading','level':2,'text':'Build your own activities'}]}
 ]}
 sent=[];bad=[]
 def mock(route):
  u=urlparse(route.request.url)
  if u.netloc!=urlparse(url).netloc:return route.abort()
  if u.path=='/api/ai/status':return route.fulfill(json={'mode':'hosted','local':{'text':False},'providers':[{'provider':'groq','text':True,'scaffold':True,'progressiveLesson':True}]})
  if u.path=='/api/ai/generate':
   sent.append(route.request.post_data_json)
   return route.fulfill(json={'success':True,'mode':'scaffold','outline':True,'requiresTeacherReview':True,'jsonText':json.dumps(native),
    'audioDraft':{'pageId':'p1','block':{'id':'b-audio','type':'audio','mode':'device_voice','title':'Listen to the reading','transcript':reading,'scriptDraft':[reading],'url':''}}})
  if u.path.startswith('/api/ai/'):bad.append(u.path);return route.abort()
  return route.continue_()
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('SCAFFOLD_CHROMIUM','/usr/bin/chromium'),headless=True,
    args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
  ctx=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU')
  ctx.add_init_script('localStorage.setItem("auth_jwt", '+json.dumps(cfg['teacher'])+');')
  ctx.add_init_script("""(() => {
    window.__voiceCalls=[];window.__voices=[{name:'Remote',lang:'en-US',localService:false},{name:'Local',lang:'en-GB',localService:true}];
    const synth=new EventTarget();
    synth.getVoices=()=>window.__voices;
    synth.speak=u=>window.__voiceCalls.push({event:'speak',name:u.voice.name,local:u.voice.localService,text:u.text});
    synth.cancel=()=>window.__voiceCalls.push({event:'cancel'});
    synth.pause=()=>window.__voiceCalls.push({event:'pause'});
    synth.resume=()=>window.__voiceCalls.push({event:'resume'});
    Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(text){this.text=text;}},configurable:true});
  })()""")
  ctx.route('**/*',mock);page=ctx.new_page();page.set_default_timeout(12000);errors=[]
  page.on('pageerror',lambda e: errors.append(str(e)))
  page.goto(url+'/teacher')
  page.get_by_role('button',name=re.compile('Создать урок')).first.click()
  expect(page.get_by_role('button',name=re.compile('Стартовый план'))).to_have_attribute('aria-pressed','true')
  page.get_by_role('button',name='Lego Конструктор',exact=True).click()
  text=page.get_by_placeholder('Введите текст истории или статьи...')
  original='Existing teacher material must stay untouched.'
  text.fill(original)
  page.get_by_role('button',name='JSON',exact=True).click()
  assert original in page.get_by_label('JSON урока').input_value()
  page.get_by_role('button',name='Открыть в конструкторе').click()
  expect(text).to_have_value(original)
  page.get_by_role('button',name='Быстрая AI тема',exact=True).click()
  page.locator('#creation-topic').fill('Library visit')
  page.locator('#creation-topic-level').select_option('A2')
  page.locator('#creation-context').fill('я'*301)
  page.locator('#creation-source').fill(reading)
  button=page.get_by_role('button',name='Создать основу урока')
  expect(button).to_be_disabled()
  expect(page.locator('#scaffold-context-limit')).to_contain_text('602/600 байт')
  page.get_by_role('checkbox',name=re.compile('Разрешаю отправить тему')).check()
  expect(button).to_be_disabled()
  assert not sent
  page.get_by_role('button',name=re.compile('Обычная генерация')).click()
  expect(page.get_by_text('Цель, аудитория и предпочтения занятия · до 5 000 знаков')).to_be_visible()
  assert page.locator('#creation-context').input_value()=='я'*301
  page.get_by_role('button',name=re.compile('Стартовый план')).click()
  page.locator('#creation-context').fill('Adult beginner')
  page.locator('#creation-source').fill('я'*1251)
  expect(page.locator('#scaffold-source-limit')).to_contain_text('2502/2500 байт')
  page.get_by_role('checkbox',name=re.compile('Разрешаю отправить тему')).check()
  expect(button).to_be_disabled()
  assert page.locator('#creation-source').input_value()=='я'*1251 and not sent
  page.locator('#creation-source').fill(reading)
  page.locator('#creation-topic').fill('a'*201)
  expect(page.locator('#scaffold-topic-limit')).to_contain_text('201/200 знаков')
  page.get_by_role('checkbox',name=re.compile('Разрешаю отправить тему')).check()
  expect(button).to_be_disabled()
  page.locator('#creation-topic').fill('Library visit')
  page.get_by_role('checkbox',name=re.compile('Разрешаю отправить тему')).check()
  page.screenshot(path=str(out/'scaffold-form.png'),full_page=True,animations='disabled')
  button.click()
  review=page.get_by_test_id('scaffold-review');expect(review).to_be_visible()
  page.screenshot(path=str(out/'scaffold-review.png'),full_page=True,animations='disabled')
  assert len(sent)==1 and sent[0]['mode']=='scaffold'
  assert sent[0]['context']=='Adult beginner' and sent[0]['text']==reading and sent[0]['allowHosted'] is True
  assert status()=={'saved':0,'providerCalls':0}
  assert original in page.evaluate("localStorage.getItem('lesson-draft:qa-teacher:new')")
  expect(review.get_by_text(reading,exact=True)).to_be_visible()
  voice=review.get_by_role('button',name='Прослушать локальным голосом')
  expect(voice).to_be_enabled();voice.click()
  review.get_by_role('button',name='Пауза',exact=True).click()
  review.get_by_role('button',name='Продолжить',exact=True).click()
  review.get_by_role('button',name='Остановить',exact=True).click()
  calls=page.evaluate("window.__voiceCalls")
  assert [c for c in calls if c['event']=='speak']==[{'event':'speak','name':'Local','local':True,'text':reading}]
  assert any(c['event']=='pause' for c in calls) and any(c['event']=='resume' for c in calls)
  page.evaluate("window.__voices=[{name:'Remote',lang:'en-US',localService:false}]; window.speechSynthesis.dispatchEvent(new Event('voiceschanged'))")
  expect(review.get_by_text('Локальный английский голос не найден.',exact=False)).to_be_visible()
  expect(voice).to_be_disabled()
  print('PASS: default compact mode, one consented request, native preview, local-only voice play/pause/resume and remote-only unavailable')
  page.set_viewport_size({'width':320,'height':800})
  assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1')
  page.set_viewport_size({'width':1366,'height':1000})
  expect(review.get_by_role('button',name='Открыть основу в LEGO')).to_be_disabled()
  review.get_by_role('button',name='Предпросмотр основы').click()
  dialog=page.get_by_role('dialog',name='Предпросмотр урока')
  expect(dialog.get_by_text('Страница 1 из 3')).to_be_visible()
  dialog.get_by_role('button',name='Закрыть',exact=True).click()
  review.get_by_role('checkbox').check()
  review.get_by_role('button',name='Открыть основу в LEGO').click()
  expect(page.get_by_text('Заменить текущий черновик?',exact=True)).to_be_visible()
  page.get_by_role('button',name='Отмена',exact=True).last.click()
  expect(review).to_be_visible()
  assert original in page.evaluate("localStorage.getItem('lesson-draft:qa-teacher:new')")
  review.get_by_role('button',name='Открыть основу в LEGO').click()
  page.get_by_role('button',name='Создать новый вариант').click()
  expect(page.locator('.lesson-studio')).to_be_visible()
  page.get_by_role('button',name='JSON',exact=True).click()
  draft=json.loads(page.get_by_label('JSON урока').input_value())
  allblocks=[b for p0 in draft['pages'] for b in p0['blocks']]
  assert len(draft['pages'])==3 and sum(b['type']=='multiple_choice' for b in allblocks)==1
  audio=next(b for b in allblocks if b['type']=='audio')
  assert audio['mode']=='device_voice' and audio['transcript']==reading and audio['url']==''
  assert status()=={'saved':0,'providerCalls':0}
  page.get_by_role('button',name='Открыть в конструкторе').click()
  expect(page.locator('.lesson-studio')).to_be_visible()
  page.get_by_role('button',name='Вернуть предыдущий урок').click()
  page.get_by_role('button',name='Вернуть',exact=True).click()
  expect(text).to_have_value(original)
  assert status()=={'saved':0,'providerCalls':0} and not errors and not bad,(errors,bad)
  print('PASS: preview/teacher review, explicit replacement confirmation, native device audio (no URL), JSON round-trip, no auto-save; undo retains prior teacher material')
  browser.close()
finally:server.terminate();server.wait(timeout=10)
