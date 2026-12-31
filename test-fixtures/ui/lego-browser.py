"""Baseline V5 UI integration: run after npm run build, with local Chromium.
Requires Python Playwright, no external browser network or real AI service.
Output screenshots are private local scratch, not checked into git.
"""
from pathlib import Path
import json, os, re, subprocess, urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=Path(__file__).parent
out=Path(os.environ.get('LEGO_QA_OUTPUT','/tmp/lesson-engine-lego-test'))
out.mkdir(parents=True,exist_ok=True)
server=subprocess.Popen(['node',str(base/'lego-worker-server.mjs')],stdout=subprocess.PIPE,text=True)
try:
 cfg=json.loads(server.stdout.readline())
 url='http://127.0.0.1:'+str(cfg['port'])
 def status():return json.load(urllib.request.urlopen(url+'/__qa/status'))
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('LEGO_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
  ctx=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU',reduced_motion='reduce')
  ctx.add_init_script('localStorage.setItem("auth_jwt", '+json.dumps(cfg['teacher'])+');')
  page=ctx.new_page();page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
  ctx.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' else r.abort())
  page.goto(url+'/teacher')
  page.get_by_role('button',name=re.compile('Создать урок')).first.click()
  page.locator('#creation-topic').fill('Change a meeting');page.locator('#creation-topic-level').select_option('A1')
  page.locator('#creation-format').select_option('live')
  page.locator('#creation-source').fill('Eva has a meeting at ten on Friday in Room 2. Tom cannot come at ten. Eleven is free for both. They agree on eleven, Room 2. Tom will bring the papers.')
  page.get_by_role('button',name='Сгенерировать урок').click()
  page.locator('.lesson-studio').wait_for()
  assert status()=={'saved':0,'providerCalls':1}
  text=page.get_by_placeholder('Введите текст истории или статьи...')
  original=text.input_value()
  assert 'Room 2' in original
  page.screenshot(path=str(out/'lego-generated-draft.png'),animations='disabled')
  block=page.locator('.studio-module').filter(has=text)
  block.get_by_role('button',name='Редактор с ИИ').click()
  dialog=page.get_by_role('dialog',name='Редактор с ИИ')
  dialog.get_by_role('button',name='Сократи',exact=True).click()
  dialog.get_by_role('button',name='Показать результат').click()
  dialog.get_by_text('Пока ничего не изменено',exact=False).wait_for()
  assert text.input_value()==original
  assert status()['saved']==0
  page.screenshot(path=str(out/'lego-revision-preview.png'),animations='disabled')
  dialog.get_by_role('button',name='Заменить блок').click()
  revised=text.input_value();assert revised!=original and 'Friday in Room 2' in revised
  assert status()['saved']==0
  block=page.locator('.studio-module').filter(has=text)
  count=page.locator('.studio-module').count()
  block.get_by_role('button',name='Редактор с ИИ').click()
  dialog.get_by_role('button',name='Добавить после').click()
  # Default add selection is a comprehension quiz; no other types.
  dialog.get_by_role('button',name='Показать результат').click()
  dialog.get_by_text('Пока ничего не изменено',exact=False).wait_for()
  assert page.locator('.studio-module').count()==count
  dialog.get_by_role('button',name='Добавить в урок').click()
  assert page.locator('.studio-module').count()==count+1
  assert text.input_value()==revised
  assert status()['saved']==0
  page.get_by_role('button',name='Сохранить',exact=True).first.click()
  page.get_by_text('Change a meeting',exact=True).first.wait_for()
  assert status()['saved']==1
  assert not errors,errors
  print('PASS: real frontend full generated draft, no auto-save; individual shorten preview before mutation; append confirms new block without replacing original; explicit Save persists one local lesson; no page errors.')
  ctx.close();browser.close()
finally:
 server.terminate();server.wait(timeout=10)
