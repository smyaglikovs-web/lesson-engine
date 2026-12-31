// Test-only frontend adapter. Serves the actual built dist and calls the real
// Worker catch-all API with a memory database and deterministic provider.
// Binds only localhost; no paid services or production credentials.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve, extname } from 'node:path';
import worker from '../../src/worker.js';
import { signJWT } from '../../src/api/auth.js';
import { ensureTables } from '../../src/db/schema.js';
import { fullA1ProviderFixture, validRevision, validChoice, validInline } from '../lego-generation-fixtures.js';
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){const stmt=db.prepare(sql);let params=[];return {
  bind(...args){params=args;return this;},
  run:()=>stmt.run(...params),first:()=>stmt.get(...params),all:()=>({results:stmt.all(...params)})
};},batch(stmts){db.exec('BEGIN');try{const r=stmts.map(stmt=>stmt.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
const providerCalls=[];
const env={DB,JWT_SECRET:crypto.randomUUID(),AI_PROVIDER_MODE:'hosted',AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true',
  AI:{run:async(model,input)=>{
    providerCalls.push({model});
    const prompt=input.messages[0].content;
    const userContent=input.messages[1].content;
    if(/paragraph_1|4-stage|four-stage/i.test(prompt))return {response:JSON.stringify(fullA1ProviderFixture())};
    if(/Revise exactly ONE|operation.*revise|shorten|Сократи/i.test(prompt+' '+userContent))return {response:JSON.stringify(validRevision)};
    if(/inline_select/.test(prompt))return {response:JSON.stringify(validInline)};
    return {response:JSON.stringify(validChoice)};
  }}};
const teacher=await signJWT({id:'qa-teacher',role:'teacher',name:'Synthetic teacher'},env.JWT_SECRET);
const student=await signJWT({id:'qa-student',role:'student',name:'Synthetic student'},env.JWT_SECRET);
if (process.env.PDF_IMPORT_QA === '1') {
  await ensureTables(env);
  // A pre-existing book source (not re-imported or normalized by this test).
  const chapter={title:'Old chapter',topic:'Unit topic',level:'A2',folder_name:'Old schoolbook / Unit 1',
    pages:[{id:'p-old',title:'Reading',blocks:[
      {id:'b-old',type:'text',text:'Original schoolbook text.',legacyNote:'keep'},
      {id:'q-old',type:'quiz',question:'Discuss the picture.',legacyNote:'keep too'}
    ]}]};
  db.prepare('INSERT INTO book_lessons(id,book,level,unit,section,pos,title,data) VALUES(?,?,?,?,?,?,?,?)')
    .run('old-chapter','Old schoolbook','A2',1,'Unit 1',1,chapter.title,JSON.stringify(chapter));
  // An older chapter stored without redundant metadata in the JSON payload.
  db.prepare('INSERT INTO book_lessons(id,book,level,unit,section,pos,title,data) VALUES(?,?,?,?,?,?,?,?)')
    .run('raw-old-chapter','Raw schoolbook','A2',1,'Unit 2',1,'Raw chapter',
      JSON.stringify({pages:chapter.pages}));
}
const root=resolve(fileURLToPath(new URL('../../dist/',import.meta.url)));
const mime={'.html':'text/html;charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.wasm':'application/wasm','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{
  const base='http://127.0.0.1:'+server.address().port;
  const url=new URL(req.url,base);
  if(url.pathname==='/__qa/kokoro-model' && process.env.KOKORO_QA_MODEL){
    const model=process.env.KOKORO_QA_MODEL, info=await stat(model);
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':info.size,'Access-Control-Allow-Origin':'*','Access-Control-Allow-Private-Network':'true'});
    createReadStream(model).pipe(res);return;
  }
  if(url.pathname==='/__qa/status'){
    const rows=db.prepare('SELECT count(*) n FROM lessons').get()?.n;
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({saved:rows,providerCalls:providerCalls.length}));return;
  }
  if(url.pathname.startsWith('/api/')){
    const parts=[];for await(const chunk of req)parts.push(chunk);
    const body=parts.length?Buffer.concat(parts):undefined;
    const response=await worker.fetch(new Request(url,{method:req.method,headers:req.headers,
      ...(req.method!=='GET'&&req.method!=='HEAD'?{body}: {})}),env);
    res.writeHead(response.status,Object.fromEntries(response.headers.entries()));
    res.end(Buffer.from(await response.arrayBuffer()));return;
  }
  let file=resolve(join(root,decodeURIComponent(url.pathname)));
  if(!file.startsWith(root+'/')&&file!==root){res.writeHead(403);res.end();return;}
  try {if(!(await stat(file)).isFile())file=join(root,'index.html');}catch{file=join(root,'index.html');}
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});res.end(bytes);
});
server.listen(0,'127.0.0.1',()=>console.log(JSON.stringify({port:server.address().port,teacher,student})));
