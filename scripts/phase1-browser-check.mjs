// Optional local smoke check (Playwright and Chromium available in test environment).
// No production, external requests or service credentials. Run npm run build first.
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { readFile,stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { signJWT } from '../src/api/auth.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const secret='local-browser-phase1-synthetic-secret';
const root=path.resolve('dist');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.mjs':'text/javascript','.svg':'image/svg+xml','.json':'application/json','.woff2':'font/woff2'};
const assets=async request=>{
  let file=path.resolve(root,'.'+new URL(request.url).pathname);
  if(!file.startsWith(root+path.sep)&&file!==root)return new Response('Not found',{status:404});
  try{if(!(await stat(file)).isFile())file=path.join(root,'index.html');}catch{file=path.join(root,'index.html');}
  return new Response(await readFile(file),{headers:{'Content-Type':mime[path.extname(file)]||'application/octet-stream'}});
};
const mf=new Miniflare({modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'src/worker.js',modulesRoot:'.',
 compatibilityDate:readFileSync('wrangler.toml','utf8').match(/^compatibility_date\s*=\s*"([^"\n]+)"/m)[1],
 d1Databases:{DB:'synthetic-browser-only'},bindings:{JWT_SECRET:secret,TEACHER_PASSWORD:'synthetic-master-password'},serviceBindings:{ASSETS:assets},outboundService:()=>{throw Error('No external network in test');}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
const errors=[];
try {
 const origin=(await mf.ready).origin;
 const teacherToken=await signJWT({id:'usr_teacher',role:'teacher',name:'Teacher'},secret);
 await mf.dispatchFetch(origin+'/api/auth/me',{headers:{Authorization:'Bearer '+teacherToken}});
 const db=await mf.getD1Database('DB');
 const fixture={id:'lesson-phase1-synthetic',title:'Synthetic lesson',level:'B1',pages:[{id:'p1',title:'Question',blocks:[{id:'q',type:'multiple_choice',question:'Choose the word',options:['Correct','Wrong'],correct:0}]}]};
 await db.prepare('INSERT INTO lessons (id,teacher_id,title,level,data) VALUES (?,?,?,?,?)').bind(fixture.id,'usr_teacher',fixture.title,'B1',JSON.stringify(fixture)).run();
 async function context(viewport={width:1280,height:800}){
   const ctx=await browser.newContext({viewport});
   await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   return {page,ctx};
 }
 const {page:teacher,ctx:teacherCtx}=await context();
 await teacherCtx.addInitScript(token=>{localStorage.setItem('auth_jwt',token);},teacherToken);
 await teacher.goto(origin+'/teacher');await teacher.getByRole('button',{name:'Мои ученики',exact:true}).click();
 await teacher.getByLabel('Имя ученика',{exact:true}).fill('Anna');
 await teacher.getByRole('button',{name:'Добавить ученика'}).click();
 const card=teacher.locator('.ms-card').filter({hasText:'Anna'});
 await card.waitFor();
 await card.getByRole('button',{name:'Пригласить',exact:true}).click();
 const invite=await teacher.locator('#ms-copy-link').inputValue();
 assert.match(invite,/#student-invite=[a-f0-9]{64}$/);
 await teacher.getByRole('button',{name:'Закрыть',exact:true}).click();
 await teacher.getByRole('button',{name:'Библиотека',exact:true}).click();
 await teacher.getByRole('button',{name:'Отправить урок · Synthetic lesson'}).click();
 await teacher.getByLabel('Кому назначить урок?').selectOption({label:await teacher.locator('#ms-choose option').nth(1).textContent()});
 await teacher.getByRole('button',{name:'Назначить и получить ссылку'}).click();
 const assignment=await teacher.locator('#ms-copy-link').inputValue();
 assert.match(assignment,/\?assignment=asn_/);assert.ok(!assignment.includes('usr_managed_'));
 await teacher.getByRole('button',{name:'Закрыть',exact:true}).click();
 console.log('PASS teacher card, one-time invite, selected learner and assignment link');

 const {page:student,ctx:studentCtx}=await context({width:390,height:844});
 await student.goto(assignment);await student.getByRole('heading',{name:'Личное задание'}).waitFor();
 assert.equal(await student.getByText('Choose the word').count(),0);
 await student.goto(invite);await student.getByRole('heading',{name:'Вход по приглашению'}).waitFor();
 assert.ok(!student.url().includes('student-invite'));
 await student.getByRole('button',{name:'Войти в кабинет'}).click();
 await student.getByRole('heading',{name:'Мои задания'}).waitFor();
 const item=student.locator('.ms-assignment-list li').filter({hasText:'Synthetic lesson'});
 await item.getByRole('button',{name:'Открыть'}).waitFor();
 assert.equal(await student.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,'mobile dashboard overflows horizontally');
 if(process.env.PHASE1_SCREENSHOTS)await student.screenshot({path:process.env.PHASE1_SCREENSHOTS+'/student-dashboard.png',fullPage:true});
 await item.getByRole('button',{name:'Открыть'}).click();
 await student.getByText('Choose the word').waitFor();
 await student.reload();await student.getByText('Choose the word').waitFor();
 assert.equal(await student.getByPlaceholder('Ваше имя...').count(),0);
 await student.getByRole('button',{name:/Correct/}).click();
 await student.getByRole('button',{name:'Check Answer'}).click();
 await student.getByRole('button',{name:'Сдать',exact:true}).first().click();
 await student.getByRole('button',{name:'Сдать ➔',exact:true}).click();
 await student.getByRole('heading',{name:'Отличная работа!'}).waitFor();
 await student.getByRole('button',{name:'🏠 На главную'}).click();
 await student.getByRole('heading',{name:'Мои задания'}).waitFor();
 await student.locator('.ms-assignment-list li').filter({hasText:'Synthetic lesson'}).getByText('Сдано',{exact:true}).waitFor();
 await student.goto(assignment);await student.getByText('Это задание уже сдано.',{exact:false}).waitFor();
 console.log('PASS anonymous gate, invite auth, mobile dashboard, protected assignment, actual submit, submitted status');

 // A legacy guest link is still readable and prompts for guest name.
 const {page:guest}=await context({width:390,height:844});
 await guest.goto(origin+'/?homework='+fixture.id);
 await guest.getByPlaceholder('Ваше имя...').waitFor();
 const {page:replay}=await context();
 await replay.goto(invite);await replay.getByRole('button',{name:'Войти в кабинет'}).click();
 await replay.getByRole('alert').filter({hasText:'Приглашение недействительно'}).waitFor();
 console.log('PASS legacy guest URL and invite replay denied');

 await teacher.getByRole('button',{name:'Мои ученики',exact:true}).click();
 await teacher.locator('.ms-card').filter({hasText:'Anna'}).getByRole('button',{name:'Задания'}).click();
 await teacher.getByText('Баллы: 1 / 1').waitFor();
 await teacher.getByRole('button',{name:'Закрыть',exact:true}).click();
 if(process.env.PHASE1_SCREENSHOTS)await teacher.screenshot({path:process.env.PHASE1_SCREENSHOTS+'/teacher-roster.png',fullPage:true});
 console.log('PASS teacher sees graded submission');
 // Same browser storage, two live tabs. Switching account in one tab must
 // revalidate/reload the other and never retain the previous private UI.
 await student.goto(origin+'/student');
 await student.locator('.ms-assignment-list li').filter({hasText:'Synthetic lesson'}).getByText('Сдано',{exact:true}).waitFor();
 await teacher.getByLabel('Имя ученика',{exact:true}).fill('Bob');
 await teacher.getByRole('button',{name:'Добавить ученика'}).click();
 const cardBob=teacher.locator('.ms-card').filter({hasText:'Bob'});
 await cardBob.getByRole('button',{name:'Пригласить',exact:true}).click();
 const inviteBob=await teacher.locator('#ms-copy-link').inputValue();
 await teacher.getByRole('button',{name:'Закрыть',exact:true}).click();
 const second=await studentCtx.newPage();second.on('pageerror',e=>errors.push(e.message));
 await second.goto(inviteBob);await second.getByRole('button',{name:'Войти в кабинет'}).click();
 await second.locator('.sd-hero-greeting strong').filter({hasText:'Bob'}).waitFor();
 await student.locator('.sd-hero-greeting strong').filter({hasText:'Bob'}).waitFor();
 await student.getByText('Пока нет назначений.',{exact:true}).waitFor();
 assert.equal(await student.locator('.ms-assignment-list li').filter({hasText:'Synthetic lesson'}).count(),0);
 await student.goto(assignment);await student.getByText('Задание не найдено в вашем кабинете.',{exact:false}).waitFor();
 await second.getByRole('button',{name:'Выйти из кабинета',exact:true}).click();
 await second.getByRole('button',{name:'Выйти',exact:true}).click();
 await student.getByText('Откройте личное приглашение от преподавателя', {exact:false}).waitFor();
 assert.deepEqual(errors,[]);
 console.log('PASS two-tab account change auto-revalidates (A→B→logout), denies A assignment and discards stale UI');
 // Existing login UI is also tested through the new full-document boundary;
 // this is not just a synthetic JWT preloaded by the test.
 const {page:masterPage}=await context();
 await masterPage.goto(origin+'/teacher');
 await masterPage.getByRole('button',{name:'Пароль школы',exact:true}).click();
 await masterPage.getByLabel('Мастер-пароль преподавателя').fill('synthetic-master-password');
 await masterPage.getByRole('button',{name:'Войти по паролю'}).click();
 await masterPage.getByRole('button',{name:'Мои ученики',exact:true}).waitFor();
 const registration=await mf.dispatchFetch(origin+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Legacy learner',email:'legacy-learner@example.test',password:'synthetic-legacy-password',role:'student'})});
 assert.equal(registration.status,200);
 const {page:legacyPage}=await context();
 await legacyPage.goto(origin+'/student');
 await legacyPage.getByLabel('Email',{exact:true}).fill('legacy-learner@example.test');
 await legacyPage.getByLabel('Пароль',{exact:true}).fill('synthetic-legacy-password');
 await legacyPage.getByRole('button',{name:'Войти',exact:true}).click();
 await legacyPage.locator('.sd-hero-greeting strong').filter({hasText:'Legacy learner'}).waitFor();
 assert.equal(await legacyPage.getByRole('heading',{name:'Мои задания',exact:true}).count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS existing master password and legacy student email/password login; no page errors');
}finally{await browser.close();await mf.dispose();}
