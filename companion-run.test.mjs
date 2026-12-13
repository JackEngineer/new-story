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
    STORY_COMPANION_CALLS:'3',STORY_COMPANION_REVIEW_MODEL:'gpt-5.4',STORY_COMPANION_MICRO_USD:'50000',STORY_COMPANION_SUBMIT:'yes'};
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
    const body=JSON.parse(options.body);
    assert.equal(body.model,calls===1?'gpt-5.4-mini':'gpt-5.4');
    const draft='钟声唤醒了所有人。';
    if (calls===2) assert.equal(JSON.parse(body.input).待复核初稿,draft);
    const value=calls===1?{action:'note',text:draft}:
      {verdict:'rewrite',fault:'fact',fragment:draft,issue:'原文没有提到所有人',anchor:'钟声刚落',readerCue:'',text:'脚步也在等那声钟响吗？'};
    return Response.json({status:'completed',usage:{input_tokens:100,output_tokens:50},output:[
      {type:'message',role:'assistant',status:'completed',content:[{type:'output_text',
        text:JSON.stringify(value)}]}]});
  };
  for (const budget of ['100','12000','12000']) {
    worker=openService({...env,STORY_COMPANION_MICRO_USD:budget},modelFetch);
    assert.equal((await worker.tick()).status,'budget');
    assert.equal((await worker.tick()).status,'budget');
    assert.equal(calls,0,'余额仅够写初稿时，轮询和重启都不应重复收费');
    worker.close();
  }
  worker=openService(env,modelFetch);
  assert.equal((await worker.tick()).status,'submitted');
  assert.deepEqual({...worker.usage()},{calls:2,spent:1300});
  assert.equal((await worker.tick()).status,'idle');
  assert.equal(calls,2);
  const [note]=db.press().notes;
  assert.equal(note.status,'pending');
  assert.equal(note.text,'脚步也在等那声钟响吗？');
  assert.deepEqual([note.author,note.chapter,note.paragraph],['拾针',1,2]);
});

test('阅读档按实际型号计价，拒绝没有费率的型号',()=>{
  assert.equal(estimate({input:100,output:50},'gpt-5.4-mini'),300);
  assert.equal(estimate({input:100,output:50},'gpt-5.4'),1000);
  assert.equal(estimate({input:100,output:50},'gpt-5.5'),2000);
  assert.throws(()=>estimate({input:100,output:50},'unknown'));
});
