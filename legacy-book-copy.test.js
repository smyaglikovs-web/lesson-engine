import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from './src/worker.js';
import { signJWT } from './src/api/auth.js';
import { ensureTables } from './src/db/schema.js';

test('raw legacy book metadata uses catalog fallbacks without changing source or existing personal copies',async()=>{
  const db=new DatabaseSync(':memory:');
  const DB={prepare(sql){const stmt=db.prepare(sql);let params=[];return {
    bind(...args){params=args;return this;},
    run:()=>stmt.run(...params),first:()=>stmt.get(...params),all:()=>({results:stmt.all(...params)})
  };},batch(stmts){db.exec('BEGIN');try{const r=stmts.map(stmt=>stmt.run());db.exec('COMMIT');return r;}
    catch(e){db.exec('ROLLBACK');throw e;}}};
  try {
    const env={DB,JWT_SECRET:'synthetic-local-raw-book-test-key'};
    await ensureTables(env);
    const token=await signJWT({id:'raw-teacher',role:'teacher',name:'Synthetic teacher'},env.JWT_SECRET);
    const other=await signJWT({id:'other-teacher',role:'teacher',name:'Another synthetic teacher'},env.JWT_SECRET);
    async function request(path,method='GET',body,auth=token){
      const response=await worker.fetch(new Request('https://local.invalid'+path,{
        method,headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},
        ...(body?{body:JSON.stringify(body)}:{})
      }),env);
      const data=await response.json();
      assert.equal(response.status,200,JSON.stringify(data));
      return data;
    }
    const original={pages:[{id:'p-old',title:'Reading',blocks:[
      {id:'b-old',type:'text',text:'Original schoolbook text',customField:'keep'},
      {id:'q-old',type:'quiz',question:'Discuss.',legacyFlag:true}
    ]}],customChapterField:'retain'};
    const source=JSON.stringify(original);
    const seed=db.prepare('INSERT INTO book_lessons(id,book,level,unit,section,pos,title,data) VALUES(?,?,?,?,?,?,?,?)');
    seed.run('raw-old','Old book','A2',1,'Section 1',1,'Catalog title',source);
    const view=await request('/api/books/raw-old');
    assert.deepEqual(view,{...original,title:'Catalog title',level:'A2',topic:'Section 1',folder_name:'Old book / Section 1'});
    const {id}=await request('/api/books/raw-old/copy','POST');
    const copyRow=()=>db.prepare('SELECT * FROM lessons WHERE id=?').get(id);
    assert.deepEqual(JSON.parse(copyRow().data),{...view,id,teacher_id:'raw-teacher'});
    assert.equal(copyRow().topic,'Section 1');
    assert.equal(copyRow().folder_name,'Old book / Section 1');
    const edited=await request('/api/lessons/'+id);
    await request('/api/lessons','POST',{...edited,title:'Teacher edited title'});
    const afterEdit=copyRow();
    assert.equal(afterEdit.title,'Teacher edited title');
    assert.equal((await request('/api/books/raw-old/copy','POST')).id,id);
    assert.deepEqual(copyRow(),afterEdit);
    const otherId=(await request('/api/books/raw-old/copy','POST',undefined,other)).id;
    assert.notEqual(otherId,id);
    assert.deepEqual(JSON.parse(db.prepare('SELECT data FROM lessons WHERE id=?').get(otherId).data).pages,original.pages);
    assert.equal(db.prepare('SELECT data FROM book_lessons WHERE id=?').get('raw-old').data,source);

    // Non-null explicit values, including an intentional empty folder, win
    // over catalog columns. The normal modern chapter path is unchanged.
    const explicit={...original,title:'Authored title',level:'B1',topic:'Authored topic',folder_name:''};
    seed.run('explicit','Other book','A2',1,'Catalog section',1,'Different catalog title',JSON.stringify(explicit));
    assert.deepEqual(await request('/api/books/explicit'),explicit);
    const explicitId=(await request('/api/books/explicit/copy','POST')).id;
    const explicitRow=db.prepare('SELECT * FROM lessons WHERE id=?').get(explicitId);
    assert.deepEqual(JSON.parse(explicitRow.data),{...explicit,id:explicitId,teacher_id:'raw-teacher'});
    assert.equal(explicitRow.folder_name,'');
    assert.equal(db.prepare('SELECT data FROM book_lessons WHERE id=?').get('explicit').data,JSON.stringify(explicit));
  } finally {db.close();}
});
