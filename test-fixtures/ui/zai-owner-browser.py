"""Actual built UI -> local workerd -> D1 -> intercepted synthetic provider."""
import json,os,subprocess
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
server=subprocess.Popen(['node',str(Path(__file__).with_name('zai-owner-probe.mjs')),'--serve'],stdout=subprocess.PIPE,text=True)
try:
 cfg=json.loads(server.stdout.readline());base=cfg['url'].rstrip('/');posts=[];errs=[]
 def intercept(route):
  if urlparse(route.request.url).netloc!=urlparse(base).netloc: return route.abort()
  if route.request.url.endswith('/api/owner/zai-diagnostic') and route.request.method=='POST': posts.append(route.request.post_data_json)
  return route.continue_()
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.environ.get('ZAI_TEST_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
  def studio(token):
   c=b.new_context(viewport={'width':1366,'height':1000},locale='ru-RU');c.route('**/*',intercept)
   c.add_init_script('localStorage.setItem("auth_jwt", '+json.dumps(token)+');');page=c.new_page();page.on('pageerror',lambda e:errs.append(str(e)))
   page.goto(base+'/teacher');page.get_by_role('button',name='Запросы к ИИ',exact=True).click();return page
  teacher=studio(cfg['teacher']);expect(teacher.get_by_role('heading',name='От идеи до урока')).to_be_visible();expect(teacher.get_by_role('region',name='Диагностика Z.ai')).to_have_count(0)
  admin=studio(cfg['ordinaryAdmin']);expect(admin.get_by_role('heading',name='От идеи до урока')).to_be_visible();expect(admin.get_by_role('region',name='Диагностика Z.ai')).to_have_count(0)
  first=studio(cfg['owner']);button=first.get_by_role('button',name='Отправить один тест в Z.ai');expect(button).to_be_visible();assert not posts
  button.click();expect(first.get_by_text('Сервер получил ожидаемый ответ',exact=False)).to_be_visible();expect(button).to_have_count(0)
  other=studio(cfg['owner']);expect(other.get_by_text('Сервер получил ожидаемый ответ',exact=False)).to_be_visible()
  assert posts==[{'confirm':'single-synthetic-test'}] and not errs,(posts,errs)
  b.close()
  print('PASS built UI: teacher and non-owner D1 admin cannot see test, owner sees explicit one-shot button, reopening reads stored result; only one POST')
finally:
 server.terminate();server.wait(timeout=10)
