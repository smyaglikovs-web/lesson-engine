"""Synthetic end-to-end frontend regression: real built teacher/guest routes,
local Worker auth, legacy duplicate content, storage denial/conflict, and local
MIT drag/drop assets; never touches real services or provider data.
Run npm run build; FRONT_AUDIT_CHROMIUM=/tmp/chromium python test-fixtures/ui/frontend-audit-browser.py
"""
from pathlib import Path
import json,os,re,subprocess,urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
server=subprocess.Popen(['node',str(Path(__file__).parent/'lego-worker-server.mjs')],stdout=subprocess.PIPE,text=True)
try:
 cfg=json.loads(server.stdout.readline());url='http://127.0.0.1:'+str(cfg['port'])
 old={'id':'legacy-dups','title':'Legacy duplicate IDs','level':'B1','topic':'Compatibility','pages':[
  {'id':'dup-page','title':'First old page','blocks':[{'id':'dup-block','type':'text','text':'Keep first identical ID.', 'oldFlag':123},{'id':'dup-block','type':'text','text':'Delete only this block.'},{'id':'keep','type':'heading','level':2,'text':'Keep heading'}]},
  {'id':'dup-page','title':'Second old page','blocks':[{'id':'dup-block','type':'text','text':'Keep second page.'}]}]}
 bank={'id':'legacy-bank','title':'Legacy word bank','level':'B1','topic':'A bank','pages':[{'id':'p','title':'Bank','blocks':[{'id':'bank','type':'gap_fill_bank','instruction':'Fill the mixed blanks','text':'A [___] B [cat] C [?] D [dog|hound] E [] End'}]}]+[{'id':'p'+str(i),'title':'Page '+str(i),'blocks':[]} for i in range(2,15)]}
 category={'id':'legacy-category','title':'Legacy categories','level':'A2','topic':'Sort','pages':[{'id':'p','title':'Categories','blocks':[{'id':'sort','type':'categorization','categories':['Fruit','Other'],'items':[{'id':'apple','text':'Apple','categoryIndex':'0'},{'id':'book','text':'Book','categoryIndex':'1'},{'id':'unknown','text':'Unknown word','categoryIndex':None}]},{'id':'mc','type':'multiple_choice','question':'Choose','options':['A','B'],'correct':0}]}]}
 foreign=[];errors=[];submissions=[];auth_fail=[True];mutations=[]
 def intercept(route):
  u=urlparse(route.request.url)
  if u.netloc!=urlparse(url).netloc:foreign.append(route.request.url);return route.abort()
  if u.path=='/api/auth/me' and auth_fail[0]:auth_fail[0]=False;return route.fulfill(status=503,json={'error':'Synthetic transient outage'})
  if u.path=='/api/lessons' and route.request.method=='GET':return route.fulfill(json=[{k:old[k] for k in ['id','title','level','topic']}|{'teacher_id':'qa-teacher'}])
  if u.path=='/api/lessons/legacy-dups':return route.fulfill(json=old)
  if u.path=='/api/lessons/legacy-bank':return route.fulfill(json=bank)
  if u.path=='/api/lessons/legacy-category':return route.fulfill(json=category)
  if u.path=='/api/ai/status':return route.fulfill(json={'mode':'disabled','providers':[]})
  if u.path=='/api/homework/submit':
   submissions.append(route.request.post_data_json)
   return route.fulfill(json={'error':'Synthetic no acknowledgement'} if len(submissions)==1 else {'success':True,'id':'synthetic-submission','score':2,'total_questions':2,'percentage':100})
  if route.request.method!='GET' and u.path.startswith('/api/'):mutations.append(u.path);return route.abort()
  return route.continue_()
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('FRONT_AUDIT_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
  teacher=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU');teacher.add_init_script('localStorage.setItem("auth_jwt", '+json.dumps(cfg['teacher'])+');');teacher.route('**/*',intercept)
  def page_of(context):
   page=context.new_page();page.set_default_timeout(12000);page.on('pageerror',lambda e: errors.append(str(e)));return page
  page=page_of(teacher);page.goto(url+'/teacher');expect(page.get_by_text('Не удалось проверить вход',exact=True)).to_be_visible();assert page.evaluate('localStorage.getItem("auth_jwt")')==cfg['teacher'];page.get_by_role('button',name='Повторить подключение').click()
  edit=page.get_by_role('button',name='Редактировать · Legacy duplicate IDs');expect(edit).to_be_visible();edit.click();expect(page.locator('.lesson-studio')).to_be_visible()
  modules=page.locator('.studio-module');assert modules.count()==3
  modules.nth(1).get_by_title('Удалить блок').click();page.get_by_role('button',name='Удалить',exact=True).click();expect(modules).to_have_count(2)
  page.get_by_role('button',name='JSON',exact=True).click();result=json.loads(page.get_by_label('JSON урока').input_value());assert result['pages'][0]['blocks']==[old['pages'][0]['blocks'][0],old['pages'][0]['blocks'][2]] and result['pages'][1]==old['pages'][1]
  page.get_by_role('button',name='Открыть в конструкторе').click();expect(page.locator('.studio-page-active input')).to_have_value('First old page')
  # A forged external custom payload must never splice pages or insert a block.
  data=page.evaluate_handle("()=>{const d=new DataTransfer();d.setData('page-tab-idx','NaN');return d}")
  page.locator('.studio-page-active').dispatch_event('drop',{'dataTransfer':data});expect(page.locator('.studio-page-active input')).to_have_value('First old page')
  data=page.evaluate_handle("()=>{const d=new DataTransfer();d.setData('text/plain','palette:heading');return d}");modules.first.dispatch_event('drop',{'dataTransfer':data});expect(modules).to_have_count(2)
  # Actual native page drag and keyboard button are both safe with duplicate IDs.
  page.locator('.studio-page-other').first.drag_to(page.locator('.studio-page-active'))
  page.get_by_role('button',name='JSON',exact=True).click();result=json.loads(page.get_by_label('JSON урока').input_value());assert [x['title'] for x in result['pages']]==['Second old page','First old page'],result
  page.get_by_role('button',name='Открыть в конструкторе').click();page.locator('.studio-page-other').filter(has_text='First old page').click();page.locator('.studio-page-delete').click();page.get_by_role('button',name='Удалить страницу',exact=True).click();page.get_by_role('button',name='JSON',exact=True).click();result=json.loads(page.get_by_label('JSON урока').input_value());assert result['pages']==[old['pages'][1]]
  print('PASS: transient startup auth keeps token and retries; legacy duplicates delete only selected, forged drop ignored, native page drag preserves data')
  # Fresh concurrent tabs share original slot; compare-before-write guards it.
  a=page_of(teacher);b=page_of(teacher)
  for current in [a,b]:
   current.goto(url+'/teacher');current.get_by_role('button',name=re.compile('Создать урок')).first.click();current.get_by_role('button',name='Lego Конструктор',exact=True).click();expect(current.locator('.lesson-studio')).to_be_visible()
  a.get_by_placeholder('Введите текст истории или статьи...').fill('First tab must survive.');expect(a.get_by_text('Черновик сохранён на устройстве',exact=True)).to_be_visible();original=a.evaluate("localStorage.getItem('lesson-draft:qa-teacher:new')")
  b.get_by_placeholder('Введите текст истории или статьи...').fill('Second tab unsaved work.');expect(b.get_by_text('Черновик изменён в другой вкладке',exact=False)).to_be_visible();assert b.evaluate("localStorage.getItem('lesson-draft:qa-teacher:new')")==original
  b.get_by_role('button',name='JSON',exact=True).click();assert 'Second tab unsaved work.' in b.get_by_label('JSON урока').input_value();assert a.evaluate("localStorage.getItem('lesson-draft:qa-teacher:new')")==original
  print('PASS: two existing browser tabs cannot overwrite one another; second draft remains in JSON editor')
  # Guest on a touch-sized viewport with local storage access denied for room keys.
  guest=browser.new_context(viewport={'width':390,'height':844},locale='ru-RU',is_mobile=True,has_touch=True)
  guest.add_init_script("""(()=>{for(const method of ['getItem','setItem','removeItem']){const original=Storage.prototype[method];Storage.prototype[method]=function(key,...args){if(String(key).startsWith('ls_'))throw new DOMException('Synthetic storage denial','SecurityError');return original.call(this,key,...args)}}})()""");guest.route('**/*',intercept)
  student=page_of(guest);student.goto(url+'/?homework=legacy-bank');student.get_by_placeholder('Ваше имя...').fill('Synthetic learner');student.get_by_role('button',name='Войти в урок ➔').tap();expect(student.get_by_text('Локальное сохранение ответов недоступно.',exact=False)).to_be_visible()
  assert student.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1');expect(student.locator('.scrap-long-progress')).to_be_visible()
  task=student.locator('.pe-bank');assert task.locator('input').count()==3
  assert task.locator('.pe-banktray').get_by_role('button').count()==2
  task.get_by_label('Пропуск без ключа 1').fill('first manual answer');task.get_by_label('Пропуск без ключа 2').fill('second manual answer');task.get_by_label('Пропуск без ключа 3').fill('third manual answer')
  task.get_by_role('button',name=re.compile('Пропуск 1:')).tap();task.get_by_role('button',name='cat',exact=True).tap();task.get_by_role('button',name=re.compile('Пропуск 2:')).tap();task.get_by_role('button',name='dog',exact=True).tap()
  task.get_by_role('button',name='Check Answers').tap();expect(task.get_by_text('All graded gaps completed correctly.',exact=False)).to_be_visible()
  def submit():
   student.get_by_role('button',name='Сдать',exact=True).tap();student.get_by_role('button',name='Сдать ➔',exact=True).tap()
  submit();expect(student.get_by_text('Synthetic no acknowledgement',exact=False)).to_be_visible();expect(task).to_be_visible();submit();expect(student.get_by_text('Работа успешно сдана!',exact=False)).to_be_visible()
  assert submissions[0]==submissions[1];answer=submissions[0]['answers']['bank'];assert answer['placedSlots']['0']['text']=='cat' and answer['placedSlots']['2']['text']=='dog' and len(answer['manualAnswers'])==3
  print('PASS: actual guest touch taps, 3 manual/2 graded keyed blanks, storage denial no crash, 14-page indicator, bad submit acknowledgement retained answers, confirmed retry')
  # Stored legacy numeric-string placements must remain visible and editable,
  # invalid old placements return to the bank, unknown keys are ungraded.
  legacy=browser.new_context(viewport={'width':390,'height':844},locale='ru-RU');legacy.route('**/*',intercept)
  raw={'sort':{'placements':{'apple':'0','book':None,'unknown':'4','stale':1},'submitted':False},'mc':{'selected':'','submitted':False}}
  legacy.add_init_script('localStorage.setItem("ls_student_id","stu_legacyfixture");localStorage.setItem("ls_student_name","Legacy fixture");localStorage.setItem("ls_ans_legacy-category",'+json.dumps(json.dumps(raw))+');')
  sp=page_of(legacy);sp.goto(url+'/?homework=legacy-category');sort=sp.locator('.pe-sort');expect(sort.get_by_role('button',name='Вернуть слово: Apple')).to_be_visible();expect(sort.get_by_role('button',name='Check',exact=True)).to_be_disabled();expect(sp.locator('.pe-choice').get_by_role('button',name='Check Answer')).to_be_disabled()
  sort.get_by_role('button',name='Book',exact=True).click();sort.get_by_role('button',name='Поместить в папку: Other').click();sort.get_by_role('button',name='Unknown word',exact=True).click();sort.get_by_role('button',name='Поместить в папку: Other').click();sort.get_by_role('button',name='Check',exact=True).click();expect(sort.get_by_text('2 of 2',exact=True)).to_be_visible();expect(sort.get_by_role('button',name='Unknown word — проверит преподаватель')).to_be_visible()
  print('PASS: restored legacy string category index stays visible, stale/invalid placements cannot lock sorting, missing key reviewed not penalized, blank MC not treated as option zero')
  assert not foreign and not errors and not mutations,(foreign,errors,mutations)
  assert json.load(urllib.request.urlopen(url+'/__qa/status'))=={'saved':0,'providerCalls':0}
  print('PASS: no runtime third-party CDN/network requests, no unexpected JS errors or production mutations')
  browser.close()
finally:server.terminate();server.wait(timeout=10)
