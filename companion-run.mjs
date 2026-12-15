import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openCompanion,watchCompanion} from './companion.mjs';
import {chooseReply,createDraft,createReviewer,maxDraftTokens,maxReviewTokens,reviewInputLimit,reviewOutputLimit,outputLimit,estimate} from './companion-model.mjs';

export {estimate};
const positive=s=>/^[1-9]\d*$/.test(s) && Number.isSafeInteger(Number(s));
export function readingStages({agent,model,reviewModel=model,selectionModel=reviewModel,replyStyle},apiKey,fetchImpl) {
  if (replyStyle!==undefined && replyStyle!=='conversation') throw Error('请检查旅伴回信模式。');
  const reviewer=variant=>({
    model:variant,review:createReviewer({agent,model:variant,apiKey,fetchImpl,replyStyle}),
  });
  const single=reviewer(reviewModel);
  const selection=selectionModel===reviewModel?single:reviewer(selectionModel);
  const editor=task=>chooseReply(agent,task.mode,replyStyle)?selection:single;
  function reserve(task,draft) {
    const variant=editor(task).model;
    const input=draft===undefined?reviewInputLimit(task,agent,variant,replyStyle):maxReviewTokens(task,draft,agent,variant,replyStyle);
    return estimate({input,output:reviewOutputLimit(task,agent,variant,replyStyle)},variant);
  }
  return {
    decide:createDraft({agent,model,apiKey,fetchImpl,replyStyle}),
    review:(task,draft)=>editor(task).review(task,draft),
    reserveCost:task=>estimate({input:maxDraftTokens(task,agent,model,replyStyle),output:outputLimit(model)},model),
    actualCost:usage=>estimate(usage,model),
    reserveReviewCost:reserve,
    reviewLimit:task=>reserve(task),
    actualReviewCost:(usage,task)=>estimate(usage,editor(task).model),
  };
}

function open(options,apiKey,modelFetch) {
  return openCompanion({...options,...readingStages(options,apiKey,modelFetch)});
}

export function openService(env,modelFetch) {
  const {STORY_COMPANION_SITE:base,STORY_COMPANION_BOOK:bookId,STORY_COMPANION_PASS:pass,
    STORY_COMPANION_DIR:dir,STORY_COMPANION_CALLS:calls,STORY_COMPANION_MICRO_USD:cost}=env;
  if (env.STORY_MODEL_ENABLED!=='yes' || !dir || !base || !pass || !bookId || !positive(calls) || !positive(cost))
    throw Error('请检查站点、旅伴和预算设置。');
  return open({base,dir,bookId,pass,agent:env.STORY_COMPANION_NAME,model:env.STORY_COMPANION_MODEL,
    replyStyle:env.STORY_COMPANION_REPLY_STYLE,
    reviewModel:env.STORY_COMPANION_REVIEW_MODEL,selectionModel:env.STORY_COMPANION_SELECTION_MODEL,
    maxCalls:Number(calls),maxCost:Number(cost),
    submit:env.STORY_COMPANION_SUBMIT==='yes'},env.OPENAI_API_KEY,modelFetch);
}

// 真实演练只连临时站点。多次重启和跨日演练共用同一总额，禁止自动补充。
export function openPilot({base,bookId,pass,agent,submit=false}) {
  const dir=process.env.STORY_PILOT_LEDGER;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || !dir || process.env.STORY_PILOT_LIVE!=='yes')
    throw Error('请检查隔离站点和试读额度目录。');
  return open({base,dir,bookId,pass,agent,model:process.env.STORY_COMPANION_MODEL,
    replyStyle:process.env.STORY_COMPANION_REPLY_STYLE,
    reviewModel:process.env.STORY_COMPANION_REVIEW_MODEL,selectionModel:process.env.STORY_COMPANION_SELECTION_MODEL,
    submit,trial:true,maxCalls:20,maxCost:200000},process.env.OPENAI_API_KEY);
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
