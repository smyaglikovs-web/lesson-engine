// Offline Chromium test of the exact generated Mini App HTML (synthetic data).
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {miniHtml} from '../telegram-worker/mini-template.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/tmp/chromium',headless:true,args:['--no-sandbox']});
const origin='https://lesson-engine-telegram.smyaglikovs.workers.dev',signed='synthetic-init-only-in-body';
let booking={nextLesson:null,pending:true},calls=[];
try{
 const ctx=await browser.newContext({viewport:{width:375,height:812},timezoneId:'Europe/Minsk'});
 await ctx.route('**/*',r=>{let u=new URL(r.request().url());if(u.origin==='https://telegram.org')return r.fulfill({contentType:'text/javascript',body:`window.Telegram={WebApp:{initData:${JSON.stringify(signed)},ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){}}}`});if(u.origin!==origin)throw Error('Network forbidden');if(u.pathname==='/mini')return r.fulfill({contentType:'text/html; charset=utf-8',body:miniHtml});if(u.pathname==='/api/mini/cabinet'){calls.push(r.request().postDataJSON());return r.fulfill({json:{success:true,linked:true,name:'Synthetic',assignments:[],collections:[],booking}});}if(u.pathname==='/api/mini/handoff'){calls.push(r.request().postDataJSON());return r.fulfill({json:{success:true,url:'https://lessons.smyaglikovs.workers.dev/#telegram-access='+('a'.repeat(43))}});}return r.fulfill({status:404});});
 const errors=[],p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(origin+'/mini');await p.getByText('Запрос на урок ожидает решения преподавателя.').waitFor();booking={nextLesson:{startsAt:1800000000,endsAt:1800003600},pending:false};await p.getByRole('button',{name:'Обновить расписание'}).click();await p.locator('.booking strong').waitFor();assert.match(await p.locator('.booking strong').innerText(),/GMT\+3/);assert.equal(await p.getByText('Запрос на урок ожидает решения преподавателя.').count(),0);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await p.getByRole('button',{name:'Запланировать урок на сайте'}).click();await p.getByRole('button',{name:'Открыть на сайте'}).waitFor();assert.deepEqual(calls,Array(3).fill({initData:signed}));assert.deepEqual(errors,[]);await ctx.close();console.log('PASS Mini App pending → refresh confirmed next lesson → authorized web handoff, no overflow or URLs containing initData');
}finally{await browser.close()}
