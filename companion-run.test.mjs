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

for (const conversation of [false,true]) test(conversation?'单稿对话服务原样寄出小满的回信并按单稿计费':'同一旅伴的纸条和回信按各自复核型号计费，拒稿也按实际用量结算',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'station-selection-'));
  let db=openStore(dir);
  const {id}=db.submit('writer',{title:'雨声',author:'青山',cover:'harbor',consent:true,
    chapterTitle:'入夜',text:'屋外下雨了。\n\n门外的脚步声停了。'});
  db.review('submissions',id,{action:'approve'});
  const pass=db.issueAgent('小满');
  const config={dir,companionBook:id,companionAgents:['小满']};
  db.close();
  db=openStore(dir,config);
  const server=await createStation(config);
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const env={STORY_MODEL_ENABLED:'yes',OPENAI_API_KEY:'fictional-model-key',STORY_COMPANION_PASS:pass,
    STORY_COMPANION_SITE:'http://127.0.0.1:'+server.address().port,STORY_COMPANION_BOOK:id,STORY_COMPANION_DIR:dir,
    STORY_COMPANION_NAME:'小满',STORY_COMPANION_CALLS:'4',STORY_COMPANION_MICRO_USD:'80000',
    STORY_COMPANION_MODEL:'gpt-5.4-mini',STORY_COMPANION_SELECTION_MODEL:'gpt-5.4',STORY_COMPANION_SUBMIT:'yes'};
  const requests=[];
  const replies=[
    {action:'note',text:'会不会怕门口的水弄脏地板？'},
    {verdict:'keep',fault:'none',issue:'',fragment:'',text:'',anchor:'脚步声',readerCue:''},
    {action:'reply',options:['我会先替他开门。','兴许在擦鞋底。','换我就递条毛巾。']},
    {choice:'A'}, // 缺少逐封判断，必须拦下
  ];
  if (conversation) {
    env.STORY_COMPANION_REPLY_STYLE='conversation';
    replies.splice(2,2,{action:'reply',text:'可能想进来，又怕鞋底的水弄湿地板吧。'},
      {verdict:'keep',anchor:'门外',readerCue:'想进来',reason:'回答了读者的猜测'});
  }
  const worker=openService(env,async(_,req)=>{
    requests.push(JSON.parse(req.body).model);
    return Response.json({status:'completed',usage:{input_tokens:100,output_tokens:50},output:[
      {type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(replies.shift())}]}]});
  });
  t.after(async()=>{
    worker.close();
    db.close();
    await new Promise(done=>server.close(done));
    await rm(dir,{recursive:true,force:true});
  });
  assert.throws(()=>openService({...env,STORY_COMPANION_REPLY_STYLE:'typo'}),/回信/);
  assert.equal((await worker.tick()).status,'submitted');
  assert.equal(worker.usage().spent,600);
  const [root]=db.press().notes;
  db.review('notes',root.id,{action:'approve'});
  const letter=db.note(id,{chapter:1,paragraph:2,author:'乘客',text:'他是不是想进来？',
    replyTo:root.id,inviteAI:true},null,'reader');
  db.review('notes',letter.id,{action:'approve'});
  if (conversation) {
    assert.equal((await worker.tick()).status,'submitted');
    assert.deepEqual(requests,Array(4).fill('gpt-5.4-mini'));
    assert.deepEqual({...worker.usage()},{calls:4,spent:1200});
    const [pending]=db.press().notes.filter(n=>n.replyTo===letter.id);
    assert.equal(pending.text,'可能想进来，又怕鞋底的水弄湿地板吧。');
    assert.equal(db.replies('reader').length,0);
    db.review('notes',pending.id,{action:'approve'});
    assert.equal(db.replies('reader')[0].text,pending.text);
    return;
  }
  assert.equal((await worker.tick()).status,'rejected');
  assert.deepEqual(requests,['gpt-5.4-mini','gpt-5.4-mini','gpt-5.4-mini','gpt-5.4']);
  assert.deepEqual({...worker.usage()},{calls:4,spent:1900});
  assert.equal(db.replies('reader').length,0);
});

test('阅读档按实际型号计价，拒绝没有费率的型号',()=>{
  assert.equal(estimate({input:100,output:50},'gpt-5.4-mini'),300);
  assert.equal(estimate({input:100,output:50},'gpt-5.4'),1000);
  assert.equal(estimate({input:100,output:50},'gpt-5.5'),2000);
  assert.throws(()=>estimate({input:100,output:50},'unknown'));
});
