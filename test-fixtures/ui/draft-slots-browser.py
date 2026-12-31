"""Actual built creator, real local Worker auth, synthetic drafts and storage quota.
No external provider calls. Run after npm run build; DRAFT_CHROMIUM=/tmp/chromium.
"""
from pathlib import Path
import json,os,re,subprocess,urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=Path(__file__).parent
server=subprocess.Popen(['node',str(base/'lego-worker-server.mjs')],stdout=subprocess.PIPE,text=True)
try:
 cfg=json.loads(server.stdout.readline());url='http://127.0.0.1:'+str(cfg['port'])
 root='lesson-draft:qa-teacher:new'
 original={'id':'lesson-old12345678','title':'Original draft','level':'B1','topic':'Original topic','pages':[{'id':'p1','title':'Reading','blocks':[{'id':'b1','type':'text','text':'Original teacher material.','legacyFlag':'unchanged'}]}]}
 old={root:json.dumps(original),root+':id':original['id'],root+':before-json':json.dumps(original),root+':progressive-v1':'opaque original checkpoint'}
 requests=[];errors=[]
 def intercept(route):
  u=urlparse(route.request.url)
  if u.netloc!=urlparse(url).netloc:return route.abort()
  if u.path=='/api/ai/status':return route.fulfill(json={'mode':'hosted','local':{'text':False},'providers':[{'provider':'groq','text':True,'scaffold':True,'progressiveLesson':True}]})
  if u.path.startswith('/api/ai/'):requests.append(u.path);return route.abort()
  return route.continue_()
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('DRAFT_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
  ctx=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU');ctx.add_init_script('localStorage.setItem("auth_jwt", '+json.dumps(cfg['teacher'])+');')
  ctx.route('**/*',intercept);page=ctx.new_page();page.set_default_timeout(12000);page.on('pageerror',lambda e: errors.append(str(e)))
  page.goto(url+'/teacher');page.evaluate('(rows)=>{for(const [k,v] of Object.entries(rows))localStorage.setItem(k,v)}',old)
  def entry(reload=False):
   if reload:page.reload()
   page.get_by_role('button',name=re.compile('Создать урок')).first.click()
  def unchanged():
   assert page.evaluate('(keys)=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]))',list(old))==old
  def mode_buttons():return page.get_by_role('group',name='Способ создания урока').get_by_role('button')
  def mode_enabled():
   expect(mode_buttons()).to_have_count(4)
   for button in mode_buttons().all():
    expect(button).to_be_enabled();assert button.evaluate('(el)=>getComputedStyle(el).cursor')=='pointer'
  def shelf(title):
   detail=page.locator('.creation-draft-shelf');expect(detail).to_be_visible()
   if detail.get_attribute('open') is None:detail.locator('summary').click()
   return detail.locator('.creation-draft-row').filter(has_text=title).get_by_role('button',name='Открыть черновик')
  entry();expect(page.get_by_text('Есть локальный черновик',exact=True)).to_be_visible();mode_enabled();unchanged()
  page.set_viewport_size({'width':320,'height':800});assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1');page.set_viewport_size({'width':1366,'height':1000})
  page.get_by_role('button',name='Восстановить',exact=True).click();expect(page.get_by_placeholder('Введите текст истории или статьи...')).to_have_value('Original teacher material.')
  page.get_by_role('button',name='JSON',exact=True).click();restored=json.loads(page.get_by_label('JSON урока').input_value());assert restored==original
  unchanged();print('PASS: existing pending draft opens exactly, old identity/payload and companions retained')
  for name in ['Быстрая AI тема','PDF / Учебник','Lego Конструктор','JSON']:
   entry(True);mode_enabled();page.get_by_role('button',name=name,exact=True).click();mode_enabled();expect(page.get_by_role('button',name=name,exact=True)).to_have_attribute('aria-pressed','true');unchanged()
   if name=='Быстрая AI тема':
    group=page.get_by_role('group',name='Способ AI генерации');expect(group.get_by_role('button')).to_have_count(3)
    for b in group.get_by_role('button').all():expect(b).to_be_enabled();b.click()
    page.get_by_role('button',name=re.compile('Стартовый план')).click()
    expect(page.get_by_role('checkbox',name=re.compile('Разрешаю отправить тему'))).not_to_be_checked()
    expect(page.get_by_role('button',name='Создать основу урока')).to_be_disabled()
   elif name=='PDF / Учебник':expect(page.locator('#creation-doc-text')).to_be_enabled()
   elif name=='Lego Конструктор':expect(page.locator('.lesson-studio')).to_be_visible()
   else:expect(page.get_by_label('JSON урока')).to_be_enabled()
  print('PASS: all four mode cards directly create independent session; all three generation choices enabled; consent remains fresh')
  entry(True);page.get_by_role('button',name='Новый урок',exact=True).click();mode_enabled();page.get_by_role('button',name='Lego Конструктор',exact=True).click()
  text=page.get_by_placeholder('Введите текст истории или статьи...');text.fill('New second lesson material.')
  expect(page.get_by_text('Черновик сохранён на устройстве',exact=True)).to_be_visible();unchanged()
  page.get_by_role('button',name='JSON',exact=True).click();field=page.get_by_label('JSON урока');new=json.loads(field.input_value());new['title']='Second independent lesson';field.fill(json.dumps(new));expect(page.get_by_text('Черновик сохранён на устройстве',exact=True)).to_be_visible()
  newkey=page.evaluate('(root)=>Object.keys(localStorage).find(k=>k.startsWith(root+":slot:")&&localStorage.getItem(k)?.includes("Second independent lesson")&&!k.endsWith(":before-json"))',root)
  assert newkey and new['id']!=original['id']
  page.get_by_role('button',name='Открыть в конструкторе').click();expect(text).to_have_value('New second lesson material.')
  page.evaluate("""(key)=>{window.__save=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===key)throw new DOMException('Synthetic quota','QuotaExceededError');return window.__save.call(this,k,v)}}""",newkey)
  text.fill('Unsaved new edit under quota.');expect(page.get_by_text('Не удалось сохранить черновик.',exact=False)).to_be_visible();unchanged()
  shelf('Original draft').click();expect(page.get_by_text('Текущий черновик не сохранён на устройстве.',exact=False)).to_be_visible();expect(text).to_have_value('Unsaved new edit under quota.');unchanged()
  page.evaluate('()=>{Storage.prototype.setItem=window.__save;}');shelf('Original draft').click()
  expect(page.get_by_text('Есть локальный черновик',exact=True)).to_be_visible();unchanged();page.get_by_role('button',name='Восстановить',exact=True).click();expect(text).to_have_value('Original teacher material.')
  entry(True);shelf('Second independent lesson').click();expect(page.get_by_text('Есть локальный черновик',exact=True)).to_be_visible();page.get_by_role('button',name='Восстановить',exact=True).click();expect(text).to_have_value('Unsaved new edit under quota.')
  page.get_by_role('button',name='JSON',exact=True).click();assert json.loads(page.get_by_label('JSON урока').input_value())['id']==new['id'];unchanged()
  assert not requests and not errors,(requests,errors)
  assert json.load(urllib.request.urlopen(url+'/__qa/status'))=={'saved':0,'providerCalls':0}
  print('PASS: separate autosave/identity, quota warning blocks switch, retry persists, both drafts recover after reload, zero AI calls or DB saves')
  browser.close()
finally:server.terminate();server.wait(timeout=10)
