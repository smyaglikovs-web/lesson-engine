"""Actual built editor + real local Worker API + direct Kokoro q8 ONNX WASM with audited US Misaki.
Uses a previously downloaded checksum-verified public ONNX model, served through
an intercepted fixed asset URL. No external API or production data. Set
KOKORO_QA_MODEL, KOKORO_QA_CHROMIUM, and KOKORO_QA_OUTPUT.
"""
from pathlib import Path
import base64,hashlib,json,os,re,subprocess,urllib.request,time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=Path(__file__).parent
model=Path(os.environ['KOKORO_QA_MODEL'])
assert model.stat().st_size==92361116
assert hashlib.sha256(model.read_bytes()).hexdigest()=='fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478'
model_url='https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/onnx/model_quantized.onnx'
out=Path(os.environ.get('KOKORO_QA_OUTPUT','/tmp/kokoro-permissive-test'));out.mkdir(parents=True,exist_ok=True)
server=subprocess.Popen(['node',str(base/'lego-worker-server.mjs')],stdout=subprocess.PIPE,text=True)
try:
 cfg=json.loads(server.stdout.readline());url='http://127.0.0.1:'+str(cfg['port'])
 def status():return json.load(urllib.request.urlopen(url+'/__qa/status'))
 script="Hi, it's Maya from the station café. We usually close at three, but this Friday we're staying open until six because there's a concert nearby. We're serving baked potatoes with tomato sauce, and our new bean soup is ready at noon. My brother normally makes the soup, but today he's helping customers. If you prefer a mild sauce, just ask when you order. There is also fresh bread on the counter, and we have a small garden behind the café. On warm days, people sit outside and watch the trains arrive. This week, we are trying a new lunch menu with a salad and a cup of tea. If you have only ten minutes, you can order a sandwich to take with you. We accept cash and cards, and there is a small table near the door for orders to go. You can call us before noon to book a table for your friends. We will be happy to see you. Please tell us what you think of the new menu."
 lesson={'title':'Synthetic café listening','level':'A2','topic':'Café hours','pages':[{'id':'p1','title':'Listen','blocks':[{'id':'h1','type':'heading','level':2,'text':'Café hours'},{'id':'reading','type':'text','text':'Read the notice.'},{'id':'b-audio','type':'audio','mode':'device_voice','title':'Listen to the café','transcript':script,'scriptDraft':[script],'url':''}]}]}
 requests=[];model_calls=[];blocked=[];uploads=[];chunk_parts={};errors=[]
 legacy={f'https://cdn.jsdelivr.net/npm/mobile-drag-drop@2.3.0-rc.2/{f}' for f in ('default.css','index.min.js','scroll-behaviour.min.js')}
 def unexpected():return [u for u in blocked if u not in legacy]
 def route(req):
  r=req.request; u=r.url
  if u==model_url:
   assert r.method=='GET' and r.post_data is None
   model_calls.append(u)
   return req.fulfill(status=307,headers={'Access-Control-Allow-Origin':'*','Location':url+'/__qa/kokoro-model'})
  if urlparse(u).netloc!=urlparse(url).netloc and not u.startswith(('blob:','data:')):
   blocked.append(u);return req.abort()
  requests.append((r.method,u))
  if '/api/audio-upload/' in u and '/chunk/' in u and r.method=='POST':
   assert r.headers['x-audio-share-consent']=='public-by-id-v1';chunk_parts[int(u.rsplit('/',1)[1])]=base64.b64decode(r.post_data_buffer)
  if u.endswith('/api/audio-upload/start'):
   assert r.headers['x-audio-share-consent']=='public-by-id-v1' and len(r.post_data_buffer)==44;uploads.append(r.post_data_buffer)
  if u.endswith('/api/ai/audio-upload'):
   assert r.method=='POST' and r.headers['content-type']=='audio/wav' and r.headers['x-audio-share-consent']=='public-by-id-v1'
   data=r.post_data_buffer
   assert data[:4]==b'RIFF' and data[8:12]==b'WAVE' and data[20:22]==b'\x01\x00' and len(data)<=1152044
   uploads.append(data)
  return req.continue_()
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('KOKORO_QA_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--single-process','--no-zygote','--disable-features=AudioServiceOutOfProcess,IsolateOrigins,site-per-process'])
  ctx=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU',accept_downloads=True)
  ctx.add_init_script('localStorage.setItem("auth_jwt", '+json.dumps(cfg['teacher'])+');')
  ctx.route('**/*',route);page=ctx.new_page();page.set_default_timeout(12000);page.on('pageerror',lambda e: errors.append(str(e)));page.on('requestfailed',lambda r:print('requestfailed',r.url,r.failure,flush=True));page.on('console',lambda m: print(m.type,m.text[:200]) if m.type in ('warning','error') else None)
  page.goto(url+'/teacher');page.get_by_role('button',name=re.compile('Создать урок')).first.click();page.get_by_role('button',name='JSON',exact=True).click();page.get_by_label('JSON урока').fill(json.dumps(lesson));page.get_by_role('button',name='Открыть в конструкторе').click()
  panel=page.locator('section[aria-label="Локальная озвучка Kokoro"]');expect(panel).to_be_visible();button=panel.get_by_role('button',name='Скачать модель при необходимости и озвучить');expect(button).to_be_enabled();assert not model_calls and not uploads
  page.screenshot(path=str(out/'kokoro-editor-before.png'),animations='disabled',full_page=True)
  started=time.monotonic();button.click();
  try:page.wait_for_function("/Прослушайте запись|озвучка не завершена|Не удалось запустить/.test(document.querySelector('section[aria-label=\"Локальная озвучка Kokoro\"] [role=status]')?.textContent||'')",timeout=900000)
  except Exception:
   print('model_calls',model_calls,'blocked',blocked,'requests',requests[-20:],'errors',errors,flush=True);raise
  print('status',panel.locator('[role=status]').inner_text(),flush=True);assert 'Прослушайте запись' in panel.locator('[role=status]').inner_text()
  assert model_calls==[model_url] and not uploads and not unexpected() and status()=={'saved':0,'providerCalls':0}
  audios=panel.locator('audio');assert audios.count()==1,audios.count();durations=[];download_bytes=[]
  print('cold preview seconds',round(time.monotonic()-started,2),flush=True)
  for i in range(audios.count()):
   audio=audios.nth(i);audio.evaluate("a=>new Promise((resolve,reject)=>{if(a.readyState>=1)return resolve(); const t=setTimeout(()=>reject(Error('audio timeout')),20000);a.addEventListener('loadedmetadata',()=>{clearTimeout(t);resolve();},{once:true});})");duration=audio.evaluate('a=>a.duration');assert 45<=duration<=90,duration;durations.append(duration)
   with page.expect_download() as downloaded:panel.get_by_role('link',name='Скачать WAV').nth(i).click()
   path=out/'heart-misaki-continuous.wav';downloaded.value.save_as(path);wav=path.read_bytes();assert wav[:4]==b'RIFF' and wav[20:22]==b'\x01\x00';download_bytes.append(wav)
  expect(panel.get_by_role('button',name='Добавить проверенные записи в урок')).to_be_disabled();page.screenshot(path=str(out/'kokoro-editor-preview.png'),animations='disabled',full_page=True)
  panel.get_by_role('checkbox').check();panel.get_by_role('button',name='Добавить проверенные записи в урок').click();panel.get_by_text('Записи добавлены в блок.',exact=False).wait_for(timeout=90000)
  assert len(uploads)==1 and b''.join(v for _,v in sorted(chunk_parts.items()))==download_bytes[0] and status()=={'saved':0,'providerCalls':0}
  page.get_by_role('button',name='JSON',exact=True).click();updated=json.loads(page.get_by_label('JSON урока').input_value());audio_block=next(b for b in updated['pages'][0]['blocks'] if b['type']=='audio');assert audio_block['transcript']==script and len(audio_block['tracks'])==1 and audio_block['tracks'][0]['text']==script and all(t['engine']=='kokoro-local' and t['speaker']=='af_heart' for t in audio_block['tracks']);assert audio_block['tracks'][0]['audioTransport']=='chunked-wav-v1';assert audio_block['url'].startswith('/api/audio/') and 'blob:' not in json.dumps(updated);assert next(b for b in updated['pages'][0]['blocks'] if b['id']=='reading')['text']=='Read the notice.'
  for i,track in enumerate(audio_block['tracks']):assert urllib.request.urlopen(url+track['audioUrl']).read()==download_bytes[i]
  page.get_by_role('button',name='Открыть в конструкторе').click();page.get_by_role('button',name='Сохранить',exact=True).first.click();page.get_by_text('Synthetic café listening',exact=True).first.wait_for();assert status()=={'saved':1,'providerCalls':0}
  # New teacher page, fresh worker, same browser profile: generate a short local preview and reuse verified model cache, no upload.
  page.reload();page.get_by_text('Synthetic café listening',exact=True).first.wait_for();page.get_by_role('button',name=re.compile('Создать урок')).first.click();page.get_by_role('button',name='JSON',exact=True).click();short=json.loads(json.dumps(lesson));short['title']='Cache-only preview';b=short['pages'][0]['blocks'][2];b['transcript']='Hello, this is a local voice test.';b['scriptDraft']=[b['transcript']];page.get_by_label('JSON урока').fill(json.dumps(short));page.get_by_role('button',name='Открыть в конструкторе').click();panel=page.locator('section[aria-label="Локальная озвучка Kokoro"]');panel.get_by_role('button',name='Скачать модель при необходимости и озвучить').click();panel.get_by_text('Прослушайте запись',exact=False).wait_for(timeout=90000);assert len(model_calls)==1 and len(uploads)==1 and status()=={'saved':1,'providerCalls':0}
  # A real guest/student opens the saved homework in a separate context: only the native file, one uninterrupted player.
  req=urllib.request.Request(url+'/api/lessons',headers={'Authorization':'Bearer '+cfg['teacher']});saved=json.load(urllib.request.urlopen(req));lesson_id=next(x['id'] for x in saved if x['title']==lesson['title'])
  student=browser.new_context(viewport={'width':1024,'height':768},locale='ru-RU');student.route('**/*',route);sp=student.new_page();sp.on('pageerror',lambda e: errors.append(str(e)));sp.goto(url+'/?homework='+lesson_id);name=sp.get_by_placeholder('Ваше имя...');name.wait_for();name.fill('Synthetic learner');sp.get_by_role('button',name=re.compile('Войти в урок')).click();player=sp.locator('.pe-audio audio');expect(player).to_have_count(1);player.evaluate("a=>new Promise((resolve,reject)=>{if(a.readyState>=1)return resolve();const t=setTimeout(()=>reject(Error('student audio timeout')),15000);a.addEventListener('loadedmetadata',()=>{clearTimeout(t);resolve();},{once:true});})");assert abs(player.evaluate('a=>a.duration')-durations[0])<.01
  transcript=sp.locator('.pe-audio details');assert transcript.count()==1 and not transcript.evaluate('d=>d.open');sp.locator('.pe-audio').get_by_role('button',name=re.compile('Повторить')).click();sp.wait_for_function("document.querySelector('.pe-audio audio').currentTime > .1",timeout=12000);player.evaluate('a=>a.currentTime=a.duration-.18');sp.wait_for_function("document.querySelector('.pe-audio audio').ended",timeout=12000);transcript.locator('summary').click();assert transcript.evaluate('d=>d.open') and script in transcript.inner_text();sp.screenshot(path=str(out/'kokoro-student-continuous.png'),full_page=True,animations='disabled');assert len(model_calls)==1 and len(uploads)==1
  assert not unexpected() and not errors,(blocked,errors)
  print('Blocked only pre-existing external assets:',blocked,flush=True)
  print('PASS: real minute-long Kokoro teacher UI, one continuous WAV/one guest player, transcript closed until click, playback reaches end; fixed model GET once across fresh teacher worker, no hosted model call or upload on preview, explicit bounded upload exact bytes, unchanged other block, explicit save; durations',durations)
  browser.close()
finally:
 server.terminate();server.wait(timeout=10)
