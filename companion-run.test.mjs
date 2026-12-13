import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {openPilot,openService,estimate} from './companion-run.mjs';
import {openStore} from './store.mjs';
import {createStation} from './server.mjs';

test('命令行默认停用，缺少预算、书目或站点授权不能启动，不输出凭证',()=>{
  const env={OPENAI_API_KEY:'test-model-secret',STORY_COMPANION_PASS:'test-pass-secret'};
  for (const enabled of ['', 'yes']) {
    const result=spawnSync(process.execPath,['companion-run.mjs','once'],{
      encoding:'utf8',env:{...env,STORY_MODEL_ENABLED:enabled},
    });
    assert.equal(result.status,enabled?1:0);
    assert.doesNotMatch(result.stdout+result.stderr,/test-model-secret|test-pass-secret/);
  }
  assert.throws(()=>openService({...env,STORY_COMPANION_SITE:'http://somewhere.example'}));
  assert.equal(estimate({input:100,output:50}),300);
  assert.equal(estimate({input:1,output:1}),6);
  assert.throws(()=>openPilot({base:'https://public.example'}));
});
test('通过隔离站贯通阅读、结构化输出和送审，严格分离两种凭证并按用量结算',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'station-service-'));
  const db=openStore(dir);
  const {id}=db.submit('writer',{title:'雨声',author:'青山',cover:'harbor',consent:true,
    chapterTitle:'入夜',text:'屋外的雨点打着窗子。\n\n钟声刚落，门外就响起了脚步声。\n\n暗号紫铃铛。'});
  db.review('submissions',id,{action:'approve'});
  const pass=db.issueAgent('拾针');
  const server=await createStation({dir,companionBook:id});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const base='http://127.0.0.1:'+server.address().port;
  const env={STORY_MODEL_ENABLED:'yes',OPENAI_API_KEY:'fictional-model-key',STORY_COMPANION_PASS:pass,
    STORY_COMPANION_SITE:base,STORY_COMPANION_BOOK:id,STORY_COMPANION_DIR:dir,
    STORY_COMPANION_CALLS:'3',STORY_COMPANION_MICRO_USD:'20000',STORY_COMPANION_SUBMIT:'yes'};
  let calls=0,worker;
  t.after(async()=>{
    worker?.close();
    db.close();
    await new Promise(done=>server.close(done));
    await rm(dir,{recursive:true,force:true});
  });
  const modelFetch=async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(options.headers.Authorization,'Bearer fictional-model-key');
    assert.ok(!options.body.includes(pass));
    assert.doesNotMatch(options.body,/暗号紫铃铛|青山|fictional-model-key/);
    calls++;
    return Response.json({status:'completed',usage:{input_tokens:100,output_tokens:50},output:[
      {type:'message',role:'assistant',status:'completed',content:[{type:'output_text',
        text:JSON.stringify({action:'note',anchor:'钟声刚落',readerCue:'',text:'脚步也在等那声钟响吗？'})}]}]});
  };
  worker=openService({...env,STORY_COMPANION_MICRO_USD:'100'},modelFetch);
  assert.equal((await worker.tick()).status,'budget');
  assert.equal(calls,0);
  worker.close();
  worker=openService(env,modelFetch);
  assert.equal((await worker.tick()).status,'submitted');
  assert.equal(worker.usage().spent,300);
  assert.equal((await worker.tick()).status,'idle');
  assert.equal(calls,1);
  const [note]=db.press().notes;
  assert.equal(note.status,'pending');
  assert.deepEqual([note.author,note.chapter,note.paragraph],['拾针',1,2]);
});

test('阅读档按实际型号计价，拒绝没有费率的型号',()=>{
  assert.equal(estimate({input:100,output:50},'gpt-5.4-mini'),300);
  assert.equal(estimate({input:100,output:50},'gpt-5.4'),1000);
  assert.equal(estimate({input:100,output:50},'gpt-5.5'),2000);
  assert.throws(()=>estimate({input:100,output:50},'unknown'));
});
