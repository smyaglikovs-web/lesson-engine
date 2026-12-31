"""Synthetic-only layout regression in production build + actual local Worker.
Run npm run build, then IMAGE_CHROMIUM=/path/to/chromium python test-fixtures/ui/image-layout-browser.py.
Optional local-only JPEGs supplied by operator via IMAGE_LAYOUT_LOCAL_FIRST/SECOND;
never include user material or screenshots in git."""
from pathlib import Path
import os,json,io,base64,re,subprocess,urllib.request,copy
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
from PIL import Image,ImageDraw

base=Path(__file__).parent
out=Path(os.environ.get('IMAGE_LAYOUT_QA_OUTPUT','/tmp/image-layout-qa'))
out.mkdir(parents=True,exist_ok=True)
def synthetic(w,h,label):
 im=Image.new('RGB',(w,h),'#e0e9fa');d=ImageDraw.Draw(im);d.rectangle((0,0,w-1,h-1),outline='#a71928',width=max(3,w//32))
 d.rectangle((w//8,h//8,w*7//8,h*7//8),fill='#142f79');d.ellipse((w//3,h//3,w*2//3,h*2//3),fill='#efca4d');d.text((w//8,h//2),label,fill='white')
 d.text((w//8,h-30),'BOTTOM',fill='#142f79');f=io.BytesIO();im.save(f,'JPEG',quality=84)
 return 'data:image/jpeg;base64,'+base64.b64encode(f.getvalue()).decode()
def optional(name,default):
 path=os.environ.get(name)
 return 'data:image/jpeg;base64,'+base64.b64encode(Path(path).read_bytes()).decode() if path else default
portrait=optional('IMAGE_LAYOUT_LOCAL_FIRST',synthetic(480,720,'PORTRAIT'))
landscape=optional('IMAGE_LAYOUT_LOCAL_SECOND',synthetic(900,450,'LANDSCAPE'))
tiny=synthetic(160,100,'SMALL')
lesson={'id':'image-layout-qa','title':'Image layout synthetic fixture','level':'A2','topic':'Photo sizes','description':'Synthetic only','pages':[
 {'id':'p1','title':'Photos','blocks':[
 {'id':'portrait','type':'image','images':[{'url':portrait,'caption':'First portrait photo','custom':{'keep':True}}],'metadata':'kept'},
 {'id':'landscape','type':'photo','url':landscape,'caption':'Second landscape photo'},
 {'id':'gallery','type':'gallery','images':[portrait,{'url':landscape,'caption':'Gallery landscape','metadata':'keep'}],'caption':'Gallery caption'},
 {'id':'cover','type':'image','url':portrait,'caption':'Explicit crop','imageFit':'cover','imageSize':'large'},
 {'id':'tiny','type':'image','url':tiny,'caption':'Tiny source'},
 {'id':'before','type':'text','text':'Other existing content.'}
 ]}]}
server=subprocess.Popen(['node',str(base/'lego-worker-server.mjs')],stdout=subprocess.PIPE,text=True)
try:
 cfg=json.loads(server.stdout.readline());url='http://127.0.0.1:'+str(cfg['port'])
 hdr={'Authorization':'Bearer '+cfg['teacher'],'Content-Type':'application/json'}
 def req(path,data=None):return json.load(urllib.request.urlopen(urllib.request.Request(url+path,headers=hdr,data=None if data is None else json.dumps(data).encode())))
 assert req('/api/lessons',lesson)['success']
 before=req('/api/lessons/'+lesson['id'])
 errors=[];blocked=[]
 with sync_playwright() as pw:
  br=pw.chromium.launch(executable_path=os.environ.get('IMAGE_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
  def context(teacher=True,width=1366):
   ctx=br.new_context(viewport={'width':width,'height':940},locale='ru-RU',reduced_motion='reduce')
   if teacher:ctx.add_init_script('localStorage.setItem("auth_jwt", '+json.dumps(cfg['teacher'])+');')
   def restrict(r):
    if urlparse(r.request.url).netloc!=urlparse(url).netloc:blocked.append(r.request.url);return r.abort()
    return r.continue_()
   ctx.route('**/*',restrict)
   return ctx
  def page(ctx):
   p=ctx.new_page();p.set_default_timeout(12000);p.on('pageerror',lambda e: errors.append(str(e)));return p
  def measured(img):
   img.scroll_into_view_if_needed()
   expect(img).to_be_visible()
   img.evaluate('(i)=>i.decode()')
   return img.evaluate("""i=>({w:i.clientWidth,h:i.clientHeight,nw:i.naturalWidth,nh:i.naturalHeight,fit:getComputedStyle(i).objectFit,frame:i.parentElement.getBoundingClientRect().width,container:i.closest('.pe-image-gallery').getBoundingClientRect().width})""")
  def contain(img):
   m=measured(img)
   assert m['fit']=='contain' and m['w']>0 and m['h']>0,m
   assert abs(m['w']/m['h']-m['nw']/m['nh'])<max(.04,(m['nw']/m['nh'])*.035),m
   assert m['w']<=m['nw']+2 and m['h']<=m['nh']+2,m
   assert m['frame']<=m['container']+2,m
   return m
  def check(root,width):
   galleries=root.locator('.pe-image-gallery');expect(galleries).to_have_count(5)
   for i in [0,1,2,4]:
    g=galleries.nth(i);expect(g).to_have_attribute('data-image-fit','contain')
    for photo in g.locator('.pe-photo-media').all():contain(photo)
   p=contain(galleries.nth(0).locator('.pe-photo-media'));l=contain(galleries.nth(1).locator('.pe-photo-media'))
   crop=measured(galleries.nth(3).locator('.pe-photo-media'))
   assert crop['fit']=='cover' and abs(crop['w']/crop['h']-16/9)<.05,crop
   print(f'{width}px: first {p["nw"]}x{p["nh"]} -> {p["w"]}x{p["h"]}; second {l["nw"]}x{l["nh"]} -> {l["w"]}x{l["h"]}; explicit cover {crop["w"]}x{crop["h"]}',flush=True)
   return galleries
  tc=context();p=page(tc);p.goto(url+'/teacher')
  p.get_by_role('button',name='Предпросмотр · '+lesson['title'],exact=True).click()
  dialog=p.get_by_role('dialog',name='Предпросмотр урока');expect(dialog).to_be_visible()
  for width in [390,768,1366]:
   p.set_viewport_size({'width':width,'height':940});g=check(dialog,width)
   assert p.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1')
  # Photo lightbox must retain full original even after explicit cropping.
  g.nth(3).get_by_role('button',name=re.compile('Увеличить изображение')).click()
  zoom=dialog.locator('img[alt="Explicit crop"]').last
  expect(zoom).to_be_visible()
  assert zoom.evaluate('(i)=>getComputedStyle(i).objectFit')=='contain'
  dialog.get_by_role('button',name='Закрыть увеличенное изображение').click()
  dialog.get_by_role('button',name='Закрыть',exact=True).click()
  p.get_by_role('button',name='Редактировать · '+lesson['title'],exact=True).click()
  module=p.locator('.studio-module').first
  size=module.get_by_label('Размер фото в уроке');fit=module.get_by_label('Кадрирование фото в уроке')
  expect(size).to_have_value('medium');expect(fit).to_have_value('contain')
  module.get_by_role('button',name='Показать вид в уроке').click()
  preview=module.locator('.pe-image-gallery')
  size.select_option('small');small=contain(preview.locator('.pe-photo-media'))
  size.select_option('large');large=contain(preview.locator('.pe-photo-media'))
  assert large['w']>small['w'] or large['h']>small['h'],[small,large]
  fit.select_option('cover');m=measured(preview.locator('.pe-photo-media'));assert m['fit']=='cover'
  fit.select_option('contain');expect(preview).to_have_attribute('data-image-fit','contain')
  module.locator('.pe-image-editor-controls').scroll_into_view_if_needed()
  module.screenshot(path=str(out/'editor-fit-controls.png'),animations='disabled')
  p.get_by_role('button',name='Сохранить',exact=True).click()
  expect(p.get_by_role('button',name='Редактировать · '+lesson['title'],exact=True)).to_be_visible()
  after=req('/api/lessons/'+lesson['id'])
  changed=copy.deepcopy(before);changed['pages'][0]['blocks'][0].update(imageFit='contain',imageSize='large')
  assert after==changed,(after['pages'][0]['blocks'][0].keys(),changed['pages'][0]['blocks'][0].keys())
  print('PASS teacher editor preview/size/fit saved only chosen preferences; exact untouched content, IDs, order/URLs/captions',flush=True)
  student=context(False,390);s=page(student);s.goto(url+'/?trainer='+lesson['id'])
  for width in [320,390,768,1366]:
   s.set_viewport_size({'width':width,'height':940});g=check(s,width)
   assert s.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1')
  # Save local picture-only screenshot; no user files are included by default.
  g.nth(0).scroll_into_view_if_needed();g.nth(0).screenshot(path=str(out/'first-photo-student-desktop.png'),animations='disabled')
  s.set_viewport_size({'width':390,'height':844});g.nth(0).scroll_into_view_if_needed()
  g.nth(0).screenshot(path=str(out/'first-photo-student-mobile.png'),animations='disabled')
  g.nth(2).scroll_into_view_if_needed();g.nth(2).screenshot(path=str(out/'gallery-student-mobile.png'),animations='disabled')
  assert not errors,errors
  assert all(u.startswith('https://cdn.jsdelivr.net/npm/mobile-drag-drop@2.3.0-rc.2/') for u in blocked),blocked
  assert req('/__qa/status')['providerCalls']==0
  print('PASS all student/device layouts, full images with original aspect ratio, no overflow or page errors, no external traffic/AI',flush=True)
  br.close()
finally:
 server.terminate();server.wait(timeout=10)
