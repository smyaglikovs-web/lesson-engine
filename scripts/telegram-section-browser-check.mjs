// Fully offline Chromium browser check using the exact generated Mini App and Widget HTML.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {miniHtml} from '../telegram-worker/mini-template.js';
import {widgetHtml} from '../telegram-worker/widget-template.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/tmp/chromium',headless:true,args:['--no-sandbox']});
const origin='https://lesson-engine-telegram.smyaglikovs.workers.dev';
const cabinet={success:true,linked:true,name:'Synthetic learner',assignments:[{id:'a',title:'Synthetic assigned lesson',status:'assigned',level:'A2'}],collections:[{id:'b',title:'Synthetic word collection',word_count:3,status:'assigned'}]};
const fakeInit='synthetic-init-data-only-in-body';
try {
 for(const [query,target] of [['','home'],['?section=assign','assign'],['?section=words','words'],['?tgWebAppStartParam=assign','assign'],['?tgWebAppStartParam=words','words'],['?section=quiz','home'],['?section=https%3A%2F%2Fexample.invalid','home'],['?section=invalid&tgWebAppStartParam=words','home']]){
  const context=await browser.newContext({viewport:{width:375,height:812}});const errors=[],requests=[];
  await context.route('**/*',async r=>{let u=new URL(r.request().url());if(u.origin==='https://telegram.org')return r.fulfill({contentType:'text/javascript',body:`window.Telegram={WebApp:{initData:${JSON.stringify(fakeInit)},ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){}}}`});if(u.origin!==origin)throw Error('Unexpected request: '+u.origin);if(u.pathname==='/mini')return r.fulfill({contentType:'text/html; charset=utf-8',body:miniHtml});if(u.pathname==='/api/mini/cabinet'){requests.push([u.href,r.request().postDataJSON()]);return r.fulfill({json:cabinet});}return r.fulfill({status:404});});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/mini'+query);await page.locator('#tabs button.active').waitFor();
  assert.equal(await page.locator('#tabs button.active').innerText(),{home:'Главная',assign:'Задания',words:'Слова'}[target]);
  if(target==='assign')assert.match(await page.locator('#app').innerText(),/Synthetic assigned lesson/);
  if(target==='words')assert.match(await page.locator('#app').innerText(),/Synthetic word collection/);
  assert.equal(requests.length,1);assert.deepEqual(requests[0], [origin+'/api/mini/cabinet',{initData:fakeInit}]);
  assert.deepEqual(errors,[]);await context.close();
 }
 // Public direct URL without Telegram initData does not reveal contents or trigger API.
 const c=await browser.newContext();let calls=0;await c.route('**/*',r=>{let u=new URL(r.request().url());if(u.pathname==='/mini')return r.fulfill({contentType:'text/html; charset=utf-8',body:miniHtml});if(u.origin==='https://telegram.org')return r.fulfill({contentType:'text/javascript',body:''});calls++;return r.fulfill({status:401});});const p=await c.newPage();await p.goto(origin+'/mini?section=words');assert.match(await p.locator('#app').innerText(),/Откройте приложение из личного чата с ботом/);assert.equal(calls,0);await c.close();
 // Widget opens real Main Mini App deep link instead of asking the panel to switch state.
 const ctx=await browser.newContext();await ctx.addInitScript(()=>{window.opened=[];window.requests=[];window.TelegramWidget={chatData:JSON.stringify({s:'home',due:1,sets:1,mini:'https://t.me/lessonenginebot?startapp'}),ready(){},onEvent(){},request(x){window.requests.push(x);return Promise.resolve({})},openTelegramLink(x){window.opened.push(x)},openLink(){throw Error('Wrong launch method')}}});await ctx.route(origin+'/widget',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:widgetHtml}));const widget=await ctx.newPage();await widget.goto(origin+'/widget');await widget.locator('.tile').nth(0).click();await widget.locator('.tile').nth(1).click();assert.deepEqual(await widget.evaluate(()=>window.opened),['https://t.me/lessonenginebot?startapp=assign','https://t.me/lessonenginebot?startapp=words']);assert.deepEqual(await widget.evaluate(()=>window.requests),[]);await ctx.close();
 console.log('PASS 8 direct section routes, unsigned access blocked, raw initData only POST body, both Widget links open exact Mini App section.');
}finally{await browser.close()}
