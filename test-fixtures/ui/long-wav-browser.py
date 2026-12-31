"""Synthetic canonical 60-second WAV, actual built teacher editor, local Worker
storage/legacy URL and a guest's recoverable continuous player. No model or
external services. Run after npm run build with WAV_QA_CHROMIUM=/tmp/chromium.
"""
from pathlib import Path
import base64, json, os, re, subprocess, tempfile, urllib.request, wave
from array import array
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=Path(__file__).parent
server=subprocess.Popen(['node',str(base/'lego-worker-server.mjs')],stdout=subprocess.PIPE,text=True)
try:
 cfg=json.loads(server.stdout.readline());url='http://127.0.0.1:'+str(cfg['port'])
 def status():return json.load(urllib.request.urlopen(url+'/__qa/status'))
 with tempfile.TemporaryDirectory(prefix='synthetic-minute-wav-') as tmp:
  source=Path(tmp)/'synthetic-minute.wav'
  samples=array('h',((i%401-200)*7 for i in range(60*24000)))
  if __import__('sys').byteorder!='little':samples.byteswap()
  with wave.open(str(source),'wb') as wav:wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(24000);wav.writeframes(samples.tobytes())
  expected=source.read_bytes();assert len(expected)==2880044
  script='Synthetic continuous minute recording for testing native playback.'
  lesson={'title':'Synthetic minute WAV','level':'A2','topic':'Listening','pages':[{'id':'p1','title':'Listen','blocks':[{'id':'reading','type':'text','text':'Other existing content remains.'},{'id':'audio','type':'audio','mode':'device_voice','title':'Continuous recording','transcript':script,'scriptDraft':[script],'url':''}]}]}
  uploads={};starts=[];foreign=[];errors=[];failed=[False];guest_requests=[]
  def route(req):
   r=req.request;u=urlparse(r.url)
   if u.netloc!=urlparse(url).netloc and not r.url.startswith(('blob:','data:')):foreign.append(r.url);return req.abort()
   if u.path=='/api/audio-upload/start':assert r.headers['x-audio-share-consent']=='public-by-id-v1';starts.append(r.post_data_buffer)
   if '/api/audio-upload/' in u.path and '/chunk/' in u.path and r.method=='POST':assert r.headers['x-audio-share-consent']=='public-by-id-v1';uploads[int(u.path.rsplit('/',1)[1])]=base64.b64decode(r.post_data_buffer)
   return req.continue_()
  def guest_route(req):
   u=urlparse(req.request.url)
   if u.netloc==urlparse(url).netloc and '/api/audio/' in u.path:
    guest_requests.append(u.path)
    if '/chunk/' in u.path and not failed[0]:failed[0]=True;return req.fulfill(status=503,body='Synthetic temporary failure')
   return route(req)
  with sync_playwright() as p:
   browser=p.chromium.launch(executable_path=os.environ.get('WAV_QA_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process','--no-zygote','--disable-features=AudioServiceOutOfProcess,IsolateOrigins,site-per-process','--disable-background-networking'])
   teacher=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU');teacher.add_init_script('localStorage.setItem("auth_jwt", '+json.dumps(cfg['teacher'])+');');teacher.route('**/*',route);page=teacher.new_page();page.set_default_timeout(12000);page.on('pageerror',lambda e: errors.append(str(e)));page.goto(url+'/teacher')
   page.get_by_role('button',name=re.compile('Создать урок')).first.click();page.get_by_role('button',name='JSON',exact=True).click();page.get_by_label('JSON урока').fill(json.dumps(lesson));page.get_by_role('button',name='Открыть в конструкторе').click()
   panel=page.locator('section[aria-label="Добавить локальную WAV-запись"]');expect(panel).to_be_visible();page.get_by_label('Выбрать локальные WAV').set_input_files(str(source));panel.get_by_text('Прослушайте каждый файл',exact=False).wait_for();assert not starts and not uploads and status()=={'saved':0,'providerCalls':0}
   audio=panel.locator('audio');page.wait_for_function("document.querySelector('section[aria-label=\"Добавить локальную WAV-запись\"] audio')?.readyState >=1",timeout=20000);assert abs(audio.evaluate('a=>a.duration')-60)<.01
   button=panel.get_by_role('button',name='Добавить проверенные записи в урок');expect(button).to_be_disabled();panel.get_by_role('checkbox').check();button.click();panel.get_by_text('Записи добавлены в блок.',exact=False).wait_for(timeout=90000);assert len(starts)==1 and len(uploads)==10 and b''.join(uploads[n] for n in sorted(uploads))==expected
   page.get_by_role('button',name='JSON',exact=True).click();updated=json.loads(page.get_by_label('JSON урока').input_value());audio_block=updated['pages'][0]['blocks'][1];assert audio_block['transcript']==script and len(audio_block['tracks'])==1 and audio_block['tracks'][0]['audioTransport']=='chunked-wav-v1' and audio_block['tracks'][0]['engine']=='uploaded-wav' and 'blob:' not in json.dumps(updated);assert updated['pages'][0]['blocks'][0]==lesson['pages'][0]['blocks'][0]
   assert urllib.request.urlopen(url+audio_block['url']).read()==expected;assert status()=={'saved':0,'providerCalls':0}
   page.get_by_role('button',name='Открыть в конструкторе').click();page.get_by_role('button',name='Сохранить',exact=True).first.click();page.get_by_text(lesson['title'],exact=True).first.wait_for();assert status()=={'saved':1,'providerCalls':0}
   # Guest gets exactly one native player after retry of a real chunk failure.
   student=browser.new_context(viewport={'width':1024,'height':768},locale='ru-RU');student.route('**/*',guest_route);sp=student.new_page();sp.set_default_timeout(15000);sp.on('pageerror',lambda e: errors.append(str(e)));sp.goto(url+'/?homework='+updated['id']);sp.get_by_placeholder('Ваше имя...').fill('Synthetic learner');sp.get_by_role('button',name=re.compile('Войти в урок')).click();task=sp.locator('.pe-audio');expect(task.get_by_role('alert')).to_contain_text('Не удалось загрузить запись');task.get_by_role('button',name=re.compile('Повторить загрузку')).click();player=task.locator('audio');expect(player).to_have_count(1);player.evaluate("a=>new Promise((resolve,reject)=>{if(a.readyState>=1)return resolve();const t=setTimeout(()=>reject(Error('audio timeout')),20000);a.addEventListener('loadedmetadata',()=>{clearTimeout(t);resolve();},{once:true});})");assert abs(player.evaluate('a=>a.duration')-60)<.01;assert not task.locator('details').evaluate('d=>d.open');task.get_by_role('button',name=re.compile('Повторить')).click();sp.wait_for_function("document.querySelector('.pe-audio audio').currentTime>.1",timeout=12000);player.evaluate('a=>a.currentTime=a.duration-.18');sp.wait_for_function("document.querySelector('.pe-audio audio').ended",timeout=12000)
   assert failed[0] and any('/manifest' in path for path in guest_requests) and any('/chunk/9' in path for path in guest_requests);assert not foreign and not errors,(foreign,errors);assert status()=={'saved':1,'providerCalls':0}
   print('PASS: actual teacher preview/consent, 60s exact canonical bytes in ten internal chunks, single saved native guest playback with failed chunk/retry, seek/end, existing content preserved; no external model/API calls')
   browser.close()
finally:server.terminate();server.wait(timeout=10)
