"""PDF importer regression: built UI + actual Worker + in-memory SQLite.
Run npm run build, then PDF_CHROMIUM=/path/to/chromium python test-fixtures/ui/pdf-import-browser.py
Requires Playwright, ReportLab, Pillow and pypdf. All PDF fixtures are synthetic and
created locally; every non-local browser request is blocked. No inference.
"""
from pathlib import Path
import json
import os
import re
import subprocess
import tempfile
import urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image, ImageDraw
from pypdf import PdfReader, PdfWriter

base = Path(__file__).parent
with tempfile.TemporaryDirectory(prefix='pdf-import-qa-') as tmp:
    files = Path(tmp)
    text_pdf = files / 'selectable.pdf'
    c = canvas.Canvas(str(text_pdf), pagesize=(300, 500))
    for label in ('FIRST PAGE: a useful original sentence to test that local text extraction works without internet access.',
                  'SECOND PAGE: the second original page confirms there is no truncation for selectable text.'):
        c.setFont('Helvetica', 10)
        for i in range(0, len(label), 35):
            c.drawString(20, 450 - 15 * (i // 35), label[i:i+35])
        c.showPage()
    c.save()

    bitmap = Image.new('RGB', (300, 500), 'white')
    d = ImageDraw.Draw(bitmap)
    d.rectangle((15, 20, 280, 150), fill='red')
    d.rectangle((15, 300, 280, 480), fill='blue')
    d.text((25, 200), 'Original test bitmap', fill='black')
    scanned = files / 'scanned.pdf'
    c = canvas.Canvas(str(scanned), pagesize=(300, 500))
    for _ in range(8):
        c.drawImage(ImageReader(bitmap), 0, 0, width=300, height=500)
        c.showPage()
    c.save()
    rotated = files / 'rotated.pdf'
    writer = PdfWriter()
    writer.add_page(PdfReader(scanned).pages[0].rotate(90))
    with rotated.open('wb') as output:
        writer.write(output)
    invalid = files / 'invalid.pdf'
    invalid.write_bytes(b'Not a PDF')

    server = subprocess.Popen(['node', str(base / 'lego-worker-server.mjs')], stdout=subprocess.PIPE,
                              text=True, env={**os.environ, 'PDF_IMPORT_QA': '1'})
    try:
        cfg = json.loads(server.stdout.readline())
        url = 'http://127.0.0.1:' + str(cfg['port'])
        headers = {'Authorization': 'Bearer ' + cfg['teacher']}
        def get(path):
            return json.load(urllib.request.urlopen(urllib.request.Request(url + path, headers=headers)))
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.environ.get('PDF_CHROMIUM', '/usr/bin/chromium'),
                                        headless=True, args=['--no-sandbox', '--disable-dev-shm-usage',
                                                            '--disable-gpu', '--disable-background-networking'])
            ctx = browser.new_context(viewport={'width': 1366, 'height': 1000}, locale='ru-RU')
            ctx.add_init_script('localStorage.setItem("auth_jwt", ' + json.dumps(cfg['teacher']) + ');')
            requested, external, workers, errors = [], [], [], []
            def restrict(route):
                target = route.request.url
                (requested if urlparse(target).netloc == urlparse(url).netloc else external).append(target)
                if urlparse(target).netloc == urlparse(url).netloc:
                    route.continue_()
                else:
                    route.abort()
            ctx.route('**/*', restrict)
            page = ctx.new_page()
            page.set_default_timeout(20000)
            page.on('worker', lambda w: workers.append(w.url))
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(url + '/teacher')
            page.get_by_role('button', name=re.compile('Создать урок')).first.click()
            page.get_by_role('button', name='PDF / Учебник').click()
            file_input = page.get_by_label('Загрузить PDF, изображение или текстовый файл')
            text_box = page.locator('#creation-doc-text')
            file_input.set_input_files(str(text_pdf))
            expect(page.get_by_text('Текст из selectable.pdf извлечён.', exact=False)).to_be_visible()
            extracted = text_box.input_value()
            assert '--- PAGE 1 ---' in extracted and '--- PAGE 2 ---' in extracted
            assert 'FIRST PAGE:' in extracted and 'SECOND PAGE:' in extracted
            assert page.get_by_alt_text(re.compile('Скан страницы')).count() == 0
            print('PASS: selectable PDF imports text from both pages locally')

            file_input.set_input_files(str(scanned))
            expect(page.get_by_text('Первые 6 страниц подготовлены', exact=False)).to_be_visible()
            expect(page.get_by_alt_text(re.compile('Скан страницы'))).to_have_count(6)
            assert not re.sub(r'--- PAGE \d+ ---','',text_box.input_value()).strip(), 'A raster scan must not invent OCR text'
            assert page.get_by_alt_text('Скан страницы 1', exact=True).evaluate(
                '(img) => img.complete && img.naturalWidth > 0 && img.src.startsWith("data:image/jpeg")')
            print('PASS: bitmap-only scanned PDF renders first six pages as local JPEGs')

            file_input.set_input_files(str(rotated))
            expect(page.get_by_text('Первые 1 страниц подготовлены', exact=False)).to_be_visible()
            expect(page.get_by_alt_text(re.compile('Скан страницы'))).to_have_count(1)
            preview = page.get_by_alt_text('Скан страницы 1', exact=True)
            dims = preview.evaluate('(img) => [img.naturalWidth, img.naturalHeight]')
            assert dims[0] > dims[1] > 0, dims
            # Verify rendered content, not merely an empty white canvas.
            assert preview.evaluate("""img => {
              const c=document.createElement('canvas'); c.width=img.naturalWidth; c.height=img.naturalHeight;
              const x=c.getContext('2d'); x.drawImage(img,0,0);
              const rgba=x.getImageData(0,0,c.width,c.height).data;
              return rgba.some((v,i) => i%4===0 && v>150 && rgba[i+1]<100 && rgba[i+2]<100);
            }""")
            before = (text_box.input_value(), preview.get_attribute('src'))
            print('PASS: rotated bitmap PDF respects orientation and contains rendered pixels', dims)

            file_input.set_input_files(str(invalid))
            expect(page.get_by_role('alert').filter(has_text='Не удалось прочитать файл')).to_be_visible()
            assert before == (text_box.input_value(), preview.get_attribute('src'))
            assert not any(box.is_checked() for box in page.locator('.lego-ai-consent input').all()), 'No implicit hosted consent'
            assert any('pdf.worker' in w and w.startswith(url + '/') for w in workers), workers
            assert not any('pdf.js' in x or 'pdfjs' in x for x in external), external
            assert any('pdfImport-' in x for x in requested), requested
            assert get('/__qa/status')['providerCalls'] == 0
            print('PASS: invalid PDF preserves loaded material; local worker verified; no AI or external PDF requests')

            # Switch back through ordinary teacher workflows after PDF use.
            page.get_by_role('button', name='JSON', exact=True).click()
            payload = {'title':'Imported JSON', 'level':'A2', 'topic':'Testing', 'pages':[
                {'id':'p-json','title':'Part 1','blocks':[{'id':'b-json','type':'text','text':'JSON import still works.'}]}]}
            json_path = files / 'lesson.json'
            json_path.write_text(json.dumps(payload))
            page.get_by_label('Загрузить JSON', exact=True).set_input_files(str(json_path))
            expect(page.get_by_text('JSON загружен.', exact=False)).to_be_visible()
            page.get_by_role('button', name='Открыть в конструкторе').click()
            expect(page.get_by_placeholder('Введите текст истории или статьи...')).to_have_value('JSON import still works.')
            print('PASS: prior JSON import opens the editable lesson after PDF import')

            page.get_by_role('button', name='Библиотека', exact=True).click()
            page.get_by_role('button', name='Учебники', exact=True).click()
            page.locator('.paper-book-cover').filter(has_text='Old schoolbook').click()
            page.locator('summary').filter(has_text='Unit 1').click()
            chapter_before = get('/api/books/old-chapter')
            page.get_by_role('button', name='Новая копия Old chapter').click()
            expect(page.get_by_placeholder('Введите текст истории или статьи...')).to_have_value('Original schoolbook text.')
            page.get_by_role('button', name='JSON', exact=True).click()
            chapter_draft = json.loads(page.get_by_label('JSON урока').input_value())
            assert chapter_draft['pages'] == chapter_before['pages']
            assert chapter_draft['topic'] == chapter_before['topic']
            assert chapter_draft['folder_name'] == chapter_before['folder_name']
            assert get('/api/books/old-chapter') == chapter_before
            assert get('/__qa/status') == {'saved':0, 'providerCalls':0}
            assert not errors, errors
            print('PASS: legacy book source opens a new personal draft unchanged; no saved or provider calls')

            # Explicitly open a personal copy of an earlier raw book row that
            # has catalog title/level/section but no metadata in its JSON.
            def open_raw_copy():
                page.get_by_role('button', name='Библиотека', exact=True).click()
                page.get_by_role('button', name='Учебники', exact=True).click()
                page.locator('.paper-book-cover').filter(has_text='Raw schoolbook').click()
                page.locator('summary').filter(has_text='Unit 2').click()
                page.get_by_role('button', name='Редактировать личную копию Raw chapter').click()
                expect(page.get_by_placeholder('Введите текст истории или статьи...')).to_have_value('Original schoolbook text.')
                page.get_by_role('button', name='JSON', exact=True).click()
                return json.loads(page.get_by_label('JSON урока').input_value())
            raw_before = get('/api/books/raw-old-chapter')
            raw_copy = open_raw_copy()
            assert raw_copy['title'] == 'Raw chapter' and raw_copy['level'] == 'A2'
            assert raw_copy['topic'] == 'Unit 2'
            assert raw_copy['folder_name'] == 'Raw schoolbook / Unit 2'
            assert get('/__qa/status') == {'saved':1,'providerCalls':0}
            assert open_raw_copy()['id'] == raw_copy['id']
            assert get('/__qa/status') == {'saved':1,'providerCalls':0}
            assert get('/api/books/raw-old-chapter') == raw_before
            assert not errors, errors
            print('PASS: raw legacy schoolbook opens and reopens its same personal copy; source preserved')
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)
