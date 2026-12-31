"""Real teacher editor, mocked staged API and deterministic browser clock.
Run npm run build; PROGRESSIVE_CHROMIUM=/path/to/chromium python test-fixtures/ui/progressive-lesson-browser.py
Uses the real local Worker for auth/library and a strictly synthetic Groq response.
"""
from pathlib import Path
import json
import os
import re
import subprocess
import urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = Path(__file__).parent
out = Path(os.environ.get('PROGRESSIVE_QA_OUTPUT','/tmp/progressive-lesson-test'))
out.mkdir(parents=True,exist_ok=True)
server = subprocess.Popen(['node',str(base/'lego-worker-server.mjs')],stdout=subprocess.PIPE,text=True)
try:
    cfg = json.loads(server.stdout.readline())
    url = 'http://127.0.0.1:'+str(cfg['port'])
    def status(): return json.load(urllib.request.urlopen(url+'/__qa/status'))
    final = {'title':'Library visit', 'level':'A2','topic':'Library visit','pages':[
        {'id':'p'+str(i),'title':'Part '+str(i),'blocks':[
          {'id':'b'+str(i),'type':'text','text':'Read the synthetic text for part '+str(i)+'.'},
          {'id':'q'+str(i),'type':'multiple_choice','question':'Choose the correct word.','options':['book','banana'],'correct':0}
        ]} for i in range(1,5)]}
    payload = {'topic':'Library visit','level':'A2','context':'Adult learner','text':'The teacher brings a short article to class. Students read it and discuss the main ideas.','format':'homework','durationMinutes':60}
    seen=[]; failed=[0]; whole=[]; invalid=[]; errors=[]
    def mock(route):
        path=urlparse(route.request.url).path
        if urlparse(route.request.url).netloc!=urlparse(url).netloc:
            return route.abort()
        if path=='/api/ai/status':
            return route.fulfill(json={'mode':'hosted','local':{'text':False},'providers':[{'provider':'groq','text':True,'progressiveLesson':True}]})
        if path=='/api/ai/generate-stage':
            body=route.request.post_data_json
            n=body.get('stage'); seen.append(body)
            for k,v in payload.items():
                if body.get(k)!=v: invalid.append((k,body.get(k),v))
            if body.get('allowHosted') is not True: invalid.append('missing explicit consent')
            expected=[{'version':1,'stage':j,'content':{'native':'Stage '+str(j)},'proof':'test-proof-'+str(j)} for j in range(1,n)]
            if body.get('completed') != expected: invalid.append(('stage chain',body.get('completed'),expected))
            if n==2 and failed[0]<2:
                failed[0]+=1
                return route.fulfill(status=429,json={'error':'Synthetic quota','code':'free_quota','retryAfterSeconds':125})
            data={'success':True,'stage':n,'provider':'groq','model':'synthetic-test-model','requiresTeacherReview':True,
                  'stageData':{'version':1,'stage':n,'content':{'native':'Stage '+str(n)},'proof':'test-proof-'+str(n)}}
            if n<4:data.update(nextStage=n+1,cooldownSeconds=60)
            else:data['jsonText']=json.dumps(final)
            return route.fulfill(json=data)
        if path=='/api/ai/generate':
            whole.append(route.request.post_data_json)
            return route.fulfill(json={'success':True,'jsonText':json.dumps(final)})
        return route.continue_()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('PROGRESSIVE_CHROMIUM','/usr/bin/chromium'),
                                   headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
        ctx=browser.new_context(viewport={'width':1366,'height':1000},locale='ru-RU',reduced_motion='reduce')
        ctx.add_init_script('localStorage.setItem("auth_jwt", '+json.dumps(cfg['teacher'])+');')
        ctx.route('**/*',mock)
        page=ctx.new_page();page.set_default_timeout(15000)
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.clock.install()
        page.goto(url+'/teacher')
        page.get_by_role('button',name=re.compile('Создать урок')).first.click()
        page.get_by_role('button',name='Lego Конструктор',exact=True).click()
        text=page.get_by_placeholder('Введите текст истории или статьи...')
        original='Old teacher draft must not be overwritten.'
        text.fill(original)
        page.clock.fast_forward(300)
        page.get_by_role('button',name='Быстрая AI тема',exact=True).click()
        page.get_by_role('button',name=re.compile('Поэтапно · бесплатный Groq')).click()
        panel=page.get_by_role('region',name='Поэтапный урок')
        expect(panel).to_be_visible()
        page.locator('#creation-topic').fill(payload['topic'])
        page.locator('#creation-topic-level').select_option(payload['level'])
        page.locator('#creation-context').fill('я'*301)
        page.locator('#creation-source').fill('Short source.')
        expect(panel.get_by_text('Источник короче 12 слов.',exact=False)).to_be_visible()
        page.locator('#creation-source').fill(payload['text'])
        expect(panel.get_by_text('Исходный текст сохранится без изменений.',exact=False)).to_be_visible()
        page.locator('#creation-format').select_option(payload['format'])
        page.locator('#progressive-duration').fill(str(payload['durationMinutes']))
        consent=panel.get_by_role('checkbox',name=re.compile('Разрешаю'))
        expect(consent).not_to_be_checked()
        expect(panel.get_by_role('button',name='Начать поэтапно')).to_be_disabled()
        consent.check()
        expect(panel.get_by_text('Контекст для поэтапного режима',exact=False)).to_be_visible()
        expect(panel.get_by_role('button',name='Начать поэтапно')).to_be_disabled()
        page.locator('#creation-context').fill(payload['context'])
        expect(consent).not_to_be_checked()
        consent.check()
        ordinary_before=page.evaluate("localStorage.getItem('lesson-draft:qa-teacher:new')")
        assert original in ordinary_before
        panel.get_by_role('button',name='Начать поэтапно').click()
        bar=panel.get_by_role('progressbar',name='Готовые этапы')
        expect(bar).to_have_attribute('aria-valuenow','1')
        assert len(seen)==1
        expect(panel.get_by_text('Продолжим автоматически.',exact=False)).to_be_visible()
        page.screenshot(path=str(out/'progressive-cooldown.png'),animations='disabled')
        panel.get_by_role('button',name='Пауза',exact=True).click()
        page.clock.fast_forward(62000)
        assert len(seen)==1
        assert page.evaluate("localStorage.getItem('lesson-draft:qa-teacher:new')")==ordinary_before
        page.set_viewport_size({'width':320,'height':800})
        page.screenshot(path=str(out/'progressive-mobile.png'),full_page=True,animations='disabled')
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
        page.set_viewport_size({'width':1366,'height':1000})
        print('PASS: input limits, explicit consent, first stage receipt, cooldown pause and mobile layout; original draft retained')

        # Exit/reload and recover original draft before returning to stage checkpoint.
        panel.get_by_role('button',name='Закрыть с сохранением этапов').click()
        assert len(seen)==1
        page.reload()
        page.get_by_role('button',name=re.compile('Создать урок')).first.click()
        page.get_by_role('button',name='Восстановить',exact=True).click()
        expect(page.get_by_placeholder('Введите текст истории или статьи...')).to_have_value(original)
        page.get_by_role('button',name='Открыть этапы').click()
        panel=page.get_by_role('region',name='Поэтапный урок')
        bar=panel.get_by_role('progressbar',name='Готовые этапы')
        expect(bar).to_have_attribute('aria-valuenow','1')
        consent=panel.get_by_role('checkbox',name=re.compile('Разрешаю'))
        expect(consent).not_to_be_checked()
        expect(panel.get_by_role('button',name='Продолжить этапы')).to_be_disabled()
        assert len(seen)==1
        consent.check()
        panel.get_by_role('button',name='Продолжить этапы').click()
        expect(panel.get_by_role('alert').filter(has_text='Synthetic quota')).to_be_visible()
        assert [x['stage'] for x in seen]==[1,2]
        expect(bar).to_have_attribute('aria-valuenow','1')
        page.clock.fast_forward(100000)
        assert len(seen)==2
        expect(consent).not_to_be_checked()
        consent.check()
        panel.get_by_role('button',name='Продолжить этапы').click()
        page.clock.fast_forward(20000)
        assert len(seen)==2,seen
        with page.expect_response(lambda response: response.url.endswith('/api/ai/generate-stage') and response.status==429):
            page.clock.fast_forward(6000)
        expect(panel.get_by_role('alert').filter(has_text='Synthetic quota')).to_be_visible()
        assert [x['stage'] for x in seen]==[1,2,2]
        page.clock.fast_forward(126000)
        assert len(seen)==3 # deadline expired, but errors never retry automatically
        expect(consent).not_to_be_checked()
        consent.check()
        panel.get_by_role('button',name='Продолжить этапы').click()
        expect(bar).to_have_attribute('aria-valuenow','2')
        assert [x['stage'] for x in seen]==[1,2,2,2]
        print('PASS: close/refresh restores only paused stages, new consent required; 429 honors 125-second cooldown and never retries automatically after errors')

        page.clock.fast_forward(59000)
        assert len(seen)==4
        page.clock.fast_forward(2000)
        expect(bar).to_have_attribute('aria-valuenow','3')
        page.clock.fast_forward(61000)
        expect(bar).to_have_attribute('aria-valuenow','4')
        assert [x['stage'] for x in seen]==[1,2,2,2,3,4],seen
        assert not invalid,invalid
        review=panel.get_by_test_id('progressive-review')
        expect(review).to_be_visible()
        expect(review.get_by_role('button',name='Открыть проверенный черновик')).to_be_disabled()
        assert status()=={'saved':0,'providerCalls':0}
        assert original in page.evaluate("localStorage.getItem('lesson-draft:qa-teacher:new')")
        page.screenshot(path=str(out/'progressive-review.png'),animations='disabled')
        review.get_by_role('button',name='Предпросмотр четырёх частей').click()
        dialog=page.get_by_role('dialog',name='Предпросмотр урока')
        expect(dialog.get_by_text('Страница 1 из 4')).to_be_visible()
        dialog.get_by_role('combobox',name='Страница урока').select_option('3')
        expect(dialog.get_by_text('Страница 4 из 4')).to_be_visible()
        dialog.get_by_role('button',name='Закрыть',exact=True).click()
        review.get_by_role('checkbox').check()
        review.get_by_role('button',name='Открыть проверенный черновик').click()
        expect(page.get_by_text('Заменить текущий черновик?',exact=True)).to_be_visible()
        page.get_by_role('button',name='Отмена',exact=True).last.click()
        expect(review).to_be_visible()
        assert original in page.evaluate("localStorage.getItem('lesson-draft:qa-teacher:new')")
        review.get_by_role('button',name='Открыть проверенный черновик').click()
        page.get_by_role('button',name='Создать новый вариант').click()
        expect(page.locator('.lesson-studio')).to_be_visible()
        expect(page.get_by_placeholder('Введите текст истории или статьи...')).to_have_value('Read the synthetic text for part 1.')
        assert status()=={'saved':0,'providerCalls':0}
        page.get_by_role('button',name='Вернуть предыдущий урок').click()
        page.get_by_role('button',name='Вернуть',exact=True).click()
        expect(page.get_by_placeholder('Введите текст истории или статьи...')).to_have_value(original)
        print('PASS: all four native pages; preview and explicit review gate, cancel preserves prior draft; apply never saves, undo restores prior draft')

        # Original full-generation route still works for the same teacher.
        page.get_by_role('button',name='Быстрая AI тема',exact=True).click()
        page.get_by_role('button',name=re.compile('Обычная генерация')).click()
        page.locator('#creation-topic').fill('Ordinary route')
        page.get_by_role('button',name='Сгенерировать урок').click()
        page.get_by_role('button',name='Создать новый вариант').click()
        expect(page.locator('.lesson-studio')).to_be_visible()
        assert len(whole)==1 and whole[0]['topic']=='Ordinary route'
        assert whole[0]['allowHosted'] is False
        assert len(seen)==6 and status()=={'saved':0,'providerCalls':0}
        assert not errors,errors
        print('PASS: original one-request generation remains functional and does not invoke staged endpoint')
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=10)
