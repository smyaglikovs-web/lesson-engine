// Local Chromium + real Worker, no Telegram/network or production data.
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {readFile,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {signJWT} from '../src/api/auth.js';
import {weekMonday,civilDay} from '../src/bookingGridTime.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const secret='synthetic-browser-booking-only',root=path.resolve('dist');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.mjs':'text/javascript','.svg':'image/svg+xml','.json':'application/json','.woff2':'font/woff2'};
const assets=async request=>{let file=path.resolve(root,'.'+new URL(request.url).pathname);if(!file.startsWith(root+path.sep)&&file!==root)return new Response('Not found',{status:404});try{if(!(await stat(file)).isFile())file=path.join(root,'index.html');}catch{file=path.join(root,'index.html');}return new Response(await readFile(file),{headers:{'Content-Type':mime[path.extname(file)]||'application/octet-stream'}});};
const mf=new Miniflare({modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'src/worker.js',modulesRoot:'.',compatibilityDate:'2024-09-23',d1Databases:{DB:'synthetic-browser-booking'},bindings:{JWT_SECRET:secret},serviceBindings:{ASSETS:assets},outboundService:()=>{throw Error('Network forbidden');}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const origin=(await mf.ready).origin,errors=[],teacherToken=await signJWT({id:'usr_synthetic_teacher',role:'teacher',name:'Teacher'},secret);
 const call=async(path,token,body)=>{const r=await mf.dispatchFetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});let d=await r.json();assert.equal(r.status,200,JSON.stringify(d));return d;};
 await call('/api/auth/me',teacherToken);
 const learner=(await call('/api/teacher/students',teacherToken,{name:'Synthetic learner'})).id;
 const invitation=await call('/api/teacher/students/'+learner+'/invite',teacherToken,{});
 const learnerToken=(await call('/api/auth/student-invite',null,{token:invitation.token})).token;
 async function context(token,viewport,timezoneId){const ctx=await browser.newContext({viewport,timezoneId});await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());await ctx.addInitScript(t=>localStorage.setItem('auth_jwt',t),token);const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));return p;}
 const teacher=await context(teacherToken,{width:1280,height:800},'Europe/Minsk');await teacher.goto(origin+'/teacher');await teacher.getByRole('button',{name:'Мои ученики',exact:true}).click();
 const tp=teacher.getByRole('region',{name:'Расписание преподавателя'});await tp.getByRole('heading',{name:'Запланировать урок'}).waitFor();
 const current=weekMonday(Date.now()/1000,'Europe/Minsk'),week1=civilDay(current,7),week2=civilDay(current,14);
 const dm=d=>d.split('-').slice(1).reverse().join('.');
 const label=(d,h,state)=>dm(d)+' '+h+':00 — '+h+':50. '+state;
 await tp.getByLabel('Часовой пояс расписания').selectOption('Europe/Minsk');
 await tp.getByRole('button',{name:'Следующая неделя'}).click();
 await tp.getByRole('button',{name:label(week1,'13','Закрыто'),exact:true}).click();
 await tp.getByRole('button',{name:'Следующая неделя'}).click();
 await tp.getByRole('button',{name:label(week2,'16','Закрыто'),exact:true}).click();
 await tp.getByRole('button',{name:'Сохранить (2)'}).click();
 await tp.getByRole('button',{name:label(week2,'16','Свободно'),exact:true}).waitFor();
 assert.equal((await call('/api/teacher/booking',teacherToken)).slots.length,2);
 const pupil=await context(learnerToken,{width:390,height:844},'America/New_York');await pupil.goto(origin+'/student');const sp=pupil.getByRole('region',{name:'Запланировать урок'});await sp.getByRole('heading',{name:'Запланировать урок'}).waitFor();
 const collapse=sp.getByRole('button',{name:'Показать расписание',exact:true});assert.equal(await collapse.getAttribute('aria-expanded'),'false');await collapse.focus();await collapse.press('Enter');
 await sp.getByRole('button',{name:'Следующая неделя'}).click();await sp.getByRole('button',{name:label(week1,'13','Свободно'),exact:true}).click();
 await sp.getByRole('button',{name:'Следующая неделя'}).click();await sp.getByRole('button',{name:label(week2,'16','Свободно'),exact:true}).click();
 await sp.getByRole('button',{name:'Предыдущая неделя'}).click();assert.equal(await sp.getByRole('button',{name:label(week1,'13','Выбрано'),exact:true}).getAttribute('aria-pressed'),'true');
 await sp.getByRole('button',{name:'Свернуть расписание',exact:true}).click();assert.equal(await sp.locator('.lb-student-week-panel').isVisible(),false);assert.equal(await sp.getByRole('button',{name:'Отправить запрос (2)'}).isVisible(),true);await sp.getByRole('button',{name:'Показать расписание',exact:true}).click();assert.equal(await sp.getByRole('button',{name:label(week1,'13','Выбрано'),exact:true}).getAttribute('aria-pressed'),'true');
 for(const width of [320,360,390]){await pupil.setViewportSize({width,height:844});const m=await sp.locator('.lb-week-scroll').evaluate(e=>({scroll:e.scrollWidth,client:e.clientWidth}));assert.equal(m.scroll,m.client);assert.equal(await sp.locator('.lb-cell').first().evaluate(e=>e.getBoundingClientRect().height),30);assert.equal(await pupil.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}

 await sp.getByRole('button',{name:'Отправить запрос (2)'}).click();await sp.getByRole('heading',{name:'Запрос ожидает решения'}).waitFor();
 await tp.getByRole('button',{name:'Обновить расписание'}).click();const req=tp.locator('.lb-request').filter({hasText:'Synthetic learner'});await req.waitFor();await req.getByRole('radio').nth(1).check();await req.getByRole('button',{name:'Подтвердить',exact:true}).click();await teacher.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();await tp.getByRole('button',{name:'Отменить урок'}).waitFor();
 await sp.getByRole('button',{name:'Обновить расписание'}).click();await sp.getByText('Следующий урок',{exact:true}).waitFor();await sp.locator('.lb-next strong').waitFor();
 assert.equal(await pupil.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);assert.equal(await teacher.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
 if(process.env.BOOKING_SCREENSHOTS){await sp.screenshot({path:process.env.BOOKING_SCREENSHOTS+'/student-booking.png'});await tp.screenshot({path:process.env.BOOKING_SCREENSHOTS+'/teacher-booking.png'});}
 await tp.getByRole('button',{name:'Отменить урок'}).click();await teacher.getByRole('dialog').getByRole('button',{name:'Отменить урок',exact:true}).click();await tp.getByText('Запланированных уроков пока нет.').waitFor();await sp.getByRole('button',{name:'Обновить расписание'}).click();await sp.getByText('Последний запрос: Урок отменён').waitFor();assert.equal(await sp.locator('.lb-next').count(),0);
 assert.deepEqual(errors,[]);console.log('PASS browser: teacher publishes 2 across weeks, pupil selects across weeks, teacher confirms 1, learner next lesson, explicit different device zones, cancellation; no horizontal overflow or page errors');
}finally{await browser.close();await mf.dispose();}
