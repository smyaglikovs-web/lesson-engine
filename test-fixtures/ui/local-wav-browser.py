"""Actual built editor + real Worker API + existing offline Kokoro WAV.
No external model code bundled or called. Set WAV_QA_SOURCE to genuine float32
24kHz mono WAV, WAV_QA_CANONICAL to matching normalized PCM16 WAV.
"""
from pathlib import Path
import json,os,re,subprocess,urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=Path(__file__).parent
source=Path(os.environ['WAV_QA_SOURCE']);expected=Path(os.environ['WAV_QA_CANONICAL']).read_bytes()
assert source.read_bytes()[20:22]==b'\x03\x00' and expected[20:22]==b'\x01\x00'
out=Path(os.environ.get('WAV_QA_OUTPUT','/tmp/local-wav-editor-test'));out.mkdir(parents=True,exist_ok=True)
server=subprocess.Popen(['node',str(base/'lego-worker-server.mjs')],stdout=subprocess.PIPE,text=True)
try:
 cfg=json.loads(server.stdout.readline());url='http://127.0.0.1:'+str(cfg['port'])
 def status():return json.load(urllib.request.urlopen(url+'/__qa/status'))
 script="Hi, it's Maya from the station café. We usually close at three, but this Friday we're staying open until six because there's a concert nearby. We're serving baked potatoes with tomato sauce, and our new bean soup is ready at noon. My brother normally makes the soup, but today he's helping customers. If you prefer a mild sauce, just ask when you order."
 lesson={'title':'Synthetic café WAV','level':'A2','topic':'Café hours','pages':[{'id':'p1','title':'Listen','blocks':[{'id':'h1','type':'heading','level':2,'text':'Café hours'},{'id':'reading','type':'text','text':'Read the notice.'},{'id':'b-audio','type':'audio','mode':'device_voice','title':'Listen to the café','transcript':script,'scriptDraft':[script],'url':''}]}]}
 uploads=[];blocked=[];errors=[];legacy={f'https://cdn.jsdelivr.net/npm/mobile-drag-drop@2.3.0-rc.2/{f}' for f in ('default.css','index.min.js','scroll-behaviour.min.js')}
 def route(req):
  r=req.request; u=r.url
  if urlparse(u).netloc!=urlparse(url).netloc and not u.startswith(('blob:','data:')):blocked.append(u);return req.abort()
  if u.endswith('/api/ai/audio-upload'):
   assert r.method=='POST' and r.headers['content-type']=='audio/wav' and r.headers['x-audio-share-consent']=='public-by-id-v1';uploads.append(r.post_data_buffer)
  return req.continue_()
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('WAV_QA_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--single-process','--no-zygote','--disable-features=AudioServiceOutOfProcess,IsolateOrigins,site-per-process'])
  ctx=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU');ctx.add_init_script('localStorage.setItem("auth_jwt", '+json.dumps(cfg['teacher'])+');');ctx.route('**/*',route);page=ctx.new_page();page.set_default_timeout(12000);page.on('pageerror',lambda e: errors.append(str(e)))
  page.goto(url+'/teacher');page.get_by_role('button',name=re.compile('Создать урок')).first.click();page.get_by_role('button',name='JSON',exact=True).click();page.get_by_label('JSON урока').fill(json.dumps(lesson));page.get_by_role('button',name='Открыть в конструкторе').click()
  panel=page.locator('section[aria-label="Добавить локальную WAV-запись"]');expect(panel).to_be_visible();page.get_by_label('Выбрать локальные WAV').set_input_files(str(source));panel.get_by_text('Прослушайте каждый файл',exact=False).wait_for();assert not uploads and status()=={'saved':0,'providerCalls':0}
  audio=panel.locator('audio');page.wait_for_function("document.querySelector('section[aria-label=\"Добавить локальную WAV-запись\"] audio')?.readyState >=1",timeout=20000);duration=audio.evaluate('a=>a.duration');assert abs(duration-22.725)<.01
  expect(panel.get_by_role('button',name='Добавить проверенные записи в урок')).to_be_disabled();page.screenshot(path=str(out/'manual-wav-preview.png'),animations='disabled',full_page=True)
  panel.get_by_role('checkbox').check();panel.get_by_role('button',name='Добавить проверенные записи в урок').click();panel.get_by_text('Записи добавлены в блок.',exact=False).wait_for(timeout=30000);assert uploads==[expected] and status()=={'saved':0,'providerCalls':0}
  page.get_by_role('button',name='JSON',exact=True).click();updated=json.loads(page.get_by_label('JSON урока').input_value());audio_block=next(b for b in updated['pages'][0]['blocks'] if b['type']=='audio');assert audio_block['transcript']==script and audio_block['tracks'][0]['text']==script and audio_block['tracks'][0]['engine']=='uploaded-wav' and 'speaker' not in audio_block['tracks'][0];assert audio_block['url'].startswith('/api/audio/') and 'blob:' not in json.dumps(updated);assert next(b for b in updated['pages'][0]['blocks'] if b['id']=='reading')['text']=='Read the notice.';assert urllib.request.urlopen(url+audio_block['url']).read()==expected
  page.get_by_role('button',name='Открыть в конструкторе').click();page.get_by_role('button',name='Сохранить',exact=True).first.click();page.get_by_text('Synthetic café WAV',exact=True).first.wait_for();assert status()=={'saved':1,'providerCalls':0};assert not [u for u in blocked if u not in legacy] and not errors,(blocked,errors)
  print('PASS: real local importer converts 22.725s genuine Heart Float32 WAV to exact PCM16; preview before any request; explicit upload, GET exact bytes, preserved text/blocks, ordinary save; no hosted inference/model SDK.')
  ctx.close();browser.close()
finally:
 server.terminate();server.wait(timeout=10)
