// Optional local smoke check; no network or production data.
// Requires npm run build and local Playwright + Chromium.
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {readFile,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {signJWT} from '../src/api/auth.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const secret='synthetic-browser-telegram-only-secret',root=path.resolve('dist');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.mjs':'text/javascript','.svg':'image/svg+xml','.json':'application/json','.woff2':'font/woff2'};
const assets=async request=>{
 let file=path.resolve(root,'.'+new URL(request.url).pathname);if(!file.startsWith(root+path.sep)&&file!==root)return new Response('Not found',{status:404});
 try{if(!(await stat(file)).isFile())file=path.join(root,'index.html');}catch{file=path.join(root,'index.html');}
 return new Response(await readFile(file),{headers:{'Content-Type':mime[path.extname(file)]||'application/octet-stream'}});
};
const mock=`import {WorkerEntrypoint} from 'cloudflare:workers';export class MockTransport extends WorkerEntrypoint{async refreshStudent(){return {status:200,data:{success:true}};}} export default {async fetch(r,env){const method=new URL(r.url).pathname.slice(1);return Response.json(await env.LESSON[method](await r.json()));}};`;
const mf=new Miniflare({workers:[
 {name:'lessons',modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'src/worker-entry.js',modulesRoot:'.',compatibilityDate:'2024-09-23',d1Databases:{DB:'synthetic-browser-telegram'},bindings:{JWT_SECRET:secret,TELEGRAM_ENABLED:'true'},serviceBindings:{ASSETS:assets,TELEGRAM:{name:'bot',entrypoint:'MockTransport'}},outboundService:()=>{throw Error('Network forbidden');}},
 {name:'bot',modules:true,script:mock,compatibilityDate:'2024-09-23',serviceBindings:{LESSON:{name:'lessons',entrypoint:'TelegramBridge'}},outboundService:()=>{throw Error('Network forbidden');}}
]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const origin=(await mf.ready).origin,bot=await mf.getWorker('bot'),errors=[];
 const teacher=await signJWT({id:'usr_synthetic_teacher',role:'teacher',name:'Teacher'},secret);
 const ctx=await browser.newContext({viewport:{width:1280,height:800}});
 await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await ctx.addInitScript(token=>localStorage.setItem('auth_jwt',token),teacher);
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/teacher');await page.getByRole('button',{name:'Мои ученики',exact:true}).waitFor();await page.getByRole('button',{name:'Мои ученики',exact:true}).click();
 await page.getByLabel('Имя ученика',{exact:true}).fill('Synthetic learner');
 await page.getByRole('button',{name:'Добавить ученика'}).click();
 const card=page.locator('.ms-card').filter({hasText:'Synthetic learner'});
 await card.getByRole('button',{name:'Telegram',exact:true}).click();
 await page.getByRole('button',{name:'Создать ссылку Telegram'}).click();
 const first=await page.locator('#ms-copy-link').inputValue();assert.match(first,/https:\/\/t\.me\/lessonenginebot\?start=[A-Za-z0-9_-]{43}/);
 await page.getByText('Личная одноразовая ссылка. Не пересылайте:',{exact:false}).waitFor();
 await page.getByRole('button',{name:'Отменить приглашение'}).click();
 await page.getByRole('button',{name:'Создать ссылку Telegram'}).click();
 const second=await page.locator('#ms-copy-link').inputValue();assert.notEqual(first,second);
 const who={telegramUserId:'123456789',chatId:'123456789'};
 const rpc=async(method,p)=>await (await bot.fetch('https://mock-bot.invalid/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)})).json();
 assert.equal((await rpc('claimPairing',{...who,token:new URL(first).searchParams.get('start'),approvalMode:'auto'})).status,409);
 const claim=await rpc('claimPairing',{...who,token:new URL(second).searchParams.get('start'),approvalMode:'auto',displayName:'Synthetic Telegram'});assert.equal(claim.status,200);
 await page.getByRole('button',{name:'Обновить статус'}).click();
 await page.getByText('Ожидает подключения ученика',{exact:true}).waitFor();
 assert.equal(await page.locator('#ms-tg-code').count(),0);
 assert.equal(await page.getByRole('button',{name:'Подтвердить привязку'}).count(),0);
 const accepted=await rpc('consentPairing',{...who,pairId:claim.data.pairId,approvalMode:'auto'});assert.equal(accepted.data.linked,true);
 await page.getByRole('button',{name:'Обновить статус'}).click();
 await page.getByRole('button',{name:'Отключить Telegram'}).waitFor();
 assert.equal(await page.locator('#ms-tg-code').count(),0);
 assert.equal(await page.locator('#ms-copy-link').count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
 assert.deepEqual(errors,[]);
 console.log('PASS teacher UI, private invite warning, revoke/rotate, auto binding with no code/approval button, correct linked status; no page errors');
 await ctx.close();
}finally{await browser.close();await mf.dispose();}
