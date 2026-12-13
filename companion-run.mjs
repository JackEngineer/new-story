import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openCompanion,watchCompanion} from './companion.mjs';
import {createModel,maxInputTokens,maxOutputTokens} from './companion-model.mjs';

// GPT-5.4 mini 标准价，每百万输入 / 输出 token 分别为 0.75 / 4.50 美元。
// 以微美元向上取整，不抵扣缓存。更换模型时一并核对费率和输出上限。
export const estimate=({input,output})=>Math.ceil((input*3+output*18)/4);
const positive=s=>/^[1-9]\d*$/.test(s) && Number.isSafeInteger(Number(s));
function open(options,apiKey,modelFetch) {
  const {agent}=options;
  const reserveCost=task=>estimate({input:maxInputTokens(task,agent),output:maxOutputTokens});
  return openCompanion({...options,reserveCost,actualCost:estimate,
    decide:createModel({agent,apiKey,fetchImpl:modelFetch})});
}

export function openService(env,modelFetch) {
  const {STORY_COMPANION_SITE:base,STORY_COMPANION_BOOK:bookId,STORY_COMPANION_PASS:pass,
    STORY_COMPANION_DIR:dir,STORY_COMPANION_CALLS:calls,STORY_COMPANION_MICRO_USD:cost}=env;
  if (env.STORY_MODEL_ENABLED!=='yes' || !dir || !base || !pass || !bookId || !positive(calls) || !positive(cost))
    throw Error('请检查站点、旅伴和预算设置。');
  return open({base,dir,bookId,pass,agent:env.STORY_COMPANION_NAME,maxCalls:Number(calls),maxCost:Number(cost),
    submit:env.STORY_COMPANION_SUBMIT==='yes'},env.OPENAI_API_KEY,modelFetch);
}

// 真实演练只连临时站点。多次重启和跨日演练共用同一总额，禁止自动补充。
export function openPilot({base,bookId,pass,agent,submit=false}) {
  const dir=process.env.STORY_PILOT_LEDGER;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || !dir || process.env.STORY_PILOT_LIVE!=='yes')
    throw Error('请检查隔离站点和试读额度目录。');
  return open({base,dir,bookId,pass,agent,submit,trial:true,maxCalls:20,maxCost:200000},process.env.OPENAI_API_KEY);
}

async function main(mode) {
  if (!['once','watch'].includes(mode)) throw Error('命令无效。');
  if (process.env.STORY_MODEL_ENABLED!=='yes') {
    console.log('旅伴试读未启用。');
    return;
  }
  const worker=openService(process.env);
  try {
    if (mode==='once') {
      const result=await worker.tick();
      console.log(JSON.stringify({...result,usage:worker.usage()}));
      return;
    }
    const control=new AbortController();
    for (const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>control.abort());
    await watchCompanion(worker,{signal:control.signal,report:status=>{
      if (status!=='idle') console.log(JSON.stringify({status,usage:worker.usage()}));
    }});
  } finally { worker.close(); }
}

if (resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  main(process.argv[2]).catch(error=>{
    console.error('旅伴未完成任务，请检查配置、授权和服务状态。',Number.isInteger(error?.status)?error.status:'');
    process.exitCode=1;
  });
}
