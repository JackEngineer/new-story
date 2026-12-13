import test from 'node:test';
import assert from 'node:assert/strict';
import { createModel, maxInputTokens, maxOutputTokens } from './companion-model.mjs';

const note={mode:'note',memory:['起风了。'],passages:['有人在门口扫雪。','扫帚在门槛前又停了一次。']};
const reply={...note,mode:'reply',parentText:'他怎么每次都绕开门槛？',text:'他会不会怕吵醒孩子？'};
const apiKey='fictional-test-key';
const usage={input:321,output:49};
const decision={action:'note',text:'风停了，扫帚为什么也停了？'};
const message=value=>({type:'message',status:'completed',role:'assistant',
  content:[{type:'output_text',text:JSON.stringify(value)}]});
const result={status:'completed',output:[message(decision)],usage:{input_tokens:321,output_tokens:49}};

test('拾针只发送必要字段，限制工具、跳转和输出，预留覆盖原文与提示',async ()=>{
  for (const task of [note,reply]) {
    let request;
    const value={...decision,action:task.mode};
    const decide=createModel({apiKey,fetchImpl:async (url,options)=>{
      request={url,...options};
      return Response.json({...result,output:[{type:'reasoning',summary:[]},message(value)]});
    }});
    const input={parentText:'禁传',text:'禁传',...task,token:'禁传',owner:'禁传',next:'禁传'};
    assert.deepEqual(await decide(input),{...value,usage});
    assert.equal(request.url,'https://api.openai.com/v1/responses');
    assert.equal(request.method,'POST');
    assert.equal(request.redirect,'error');
    assert.ok(request.signal instanceof AbortSignal);
    const headers=new Headers(request.headers);
    assert.equal(headers.get('authorization'),'Bearer '+apiKey);
    assert.equal(headers.get('content-type'),'application/json');
    const body=JSON.parse(request.body);
    assert.equal(body.model,'gpt-5.4-mini');
    assert.equal(body.store,false);
    assert.equal(body.max_output_tokens,maxOutputTokens);
    assert.equal(maxOutputTokens,300);
    assert.deepEqual(body.tools,[]);
    assert.equal(body.tool_choice,'none');
    assert.match(body.instructions,/拾针/);
    assert.deepEqual(JSON.parse(body.input),task);
    assert.ok(!request.body.includes(apiKey) && !request.body.includes('禁传'));
    const format=body.text.format;
    assert.equal(format.type,'json_schema');
    assert.equal(format.strict,true);
    assert.equal(format.schema.additionalProperties,false);
    assert.deepEqual(format.schema.required,['action','text']);
    assert.deepEqual(format.schema.properties.action.enum,[task.mode,'skip']);
    assert.ok(maxInputTokens(input)>Buffer.byteLength(request.body));
    assert.equal(maxInputTokens(input),maxInputTokens(task));
  }
});

test('允许沉默，缺少必要信息时不调用模型',async ()=>{
  let count=0;
  const skip={action:'skip',text:''};
  const decide=createModel({apiKey,fetchImpl:async ()=>{
    count++;
    return Response.json({...result,output:[message(skip)]});
  }});
  assert.deepEqual(await decide(reply),{...skip,usage});
  for (const bad of [{...note,mode:'post'},{...note,passages:[]},{...note,passages:[{text:'不可嵌套'}]},
    {...reply,text:' '},{...reply,parentText:undefined},{...note,memory:[false]}]) {
    await assert.rejects(decide(bad));
    assert.throws(()=>maxInputTokens(bad));
  }
  assert.equal(count,1);
  for (const invalid of ['',undefined,'  ','测试\n换行']) assert.throws(()=>createModel({apiKey:invalid}));
});

test('拒答、截断、越权、混合消息、无效用量或格式全部拦截，错误不带正文',async ()=>{
  const privateText='这句只供测试';
  const refusal={type:'refusal',refusal:privateText};
  const msg=message(decision);
  const invalid=[
    {status:'incomplete'},{error:{message:privateText}},{incomplete_details:{reason:'max_output_tokens'}},
    {output:[]},{output:[{...msg,status:'incomplete'}]},{output:[{...msg,role:'user'}]},
    {output:[{...msg,content:[refusal]}]},{output:[{...msg,content:[...msg.content,refusal]}]},
    {output:[msg,msg]},{output:[msg,{type:'function_call'}]},
    {output:[{...msg,content:[{type:'output_text',text:privateText}]}]},
    ...[{action:'reply',text:privateText},{action:'skip',text:privateText},{...decision,role:privateText},
      {...decision,text:' '},{...decision,text:'长'.repeat(401)},{...decision,text:123},null]
      .map(value=>({output:[message(value)]})),
    {usage:null},{usage:{input_tokens:-1,output_tokens:2}},{usage:{input_tokens:20,output_tokens:'1'}},
  ];
  for (const bad of invalid) {
    const decide=createModel({apiKey,fetchImpl:async ()=>Response.json({...result,...bad})});
    await assert.rejects(decide(note),e=>{
      assert.ok(!e.stack.includes(privateText));
      if (!Object.hasOwn(bad,'usage')) assert.deepEqual(e.usage,usage);
      return true;
    });
  }
});

test('模型服务错误不泄漏密钥或源文本，不自动重试',async ()=>{
  const secret=apiKey+note.passages[0];
  for (const status of [401,429,500,200,0]) {
    let calls=0;
    const decide=createModel({apiKey,fetchImpl:async ()=>{
      calls++;
      if (!status) throw new Error(secret);
      return new Response(secret,{status});
    }});
    await assert.rejects(decide(note),e=>{
      assert.ok(!e.stack.includes(apiKey) && !e.stack.includes(note.passages[0]));
      assert.equal(e.cause,undefined);
      if (status>=400) assert.equal(e.status,status);
      return true;
    });
    assert.equal(calls,1);
  }
});

test('超时中止请求，禁止无限等待',async ()=>{
  const decide=createModel({apiKey,timeoutMs:15,fetchImpl:(_, {signal})=>new Promise((resolve,reject)=>{
    const watchdog=setTimeout(()=>resolve(Response.json(result)),1500);
    signal.addEventListener('abort',()=>{
      clearTimeout(watchdog);
      reject(signal.reason);
    },{once:true});
  })});
  await assert.rejects(decide(note),/超时/);
  assert.throws(()=>createModel({apiKey,timeoutMs:0}));
});
