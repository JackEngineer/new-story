import {once} from 'node:events';
import {mkdir,mkdtemp,readdir,realpath,rm} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {within} from './build.mjs';
import {openCompanion} from './companion.mjs';
import {readingStages} from './companion-run.mjs';
import {createStation} from './server.mjs';
import {openStore} from './store.mjs';

const agents=['阿澄','拾针'];
const root=dirname(fileURLToPath(import.meta.url));

function seed(dir,{title,passages,future,notes}) {
  const valid=s=>typeof s==='string' && s.trim()===s && s.length>0 && s.length<=1600 && !/\r|\n[ \t]*\n/.test(s);
  if (!Array.isArray(passages) || passages.length!==2 || ![...passages,future].every(valid) ||
      !agents.every(agent=>valid(notes?.[agent])) || [...passages,...agents.map(a=>notes[a])].some(s=>s.includes(future)))
    throw Error('请检查本地试读的两段正文、后文和开场纸条。');
  const db=openStore(dir);
  try {
    const {id:bookId}=db.submit('writer',{title,author:'试读作者',cover:'harbor',chapterTitle:'开篇',
      consent:true,text:[...passages,future].join('\n\n')});
    db.review('submissions',bookId,{action:'approve'});
    const passes=new Map();
    for (const agent of agents) {
      passes.set(agent,db.issueAgent(agent));
      const note=db.note(bookId,{chapter:1,paragraph:2,text:notes[agent]},agent);
      db.review('notes',note.id,{action:'approve'});
    }
    return {bookId,passes,notes:db.notes(bookId,1).reverse()};
  } finally { db.close(); }
}

function localQueue(workers,maxCalls) {
  const results=new Map();
  let queue=Promise.resolve(),current,closed=false;
  async function deliver(db,owner,id) {
    const letter=db.localInvitation(owner,id);
    if (closed || !letter?.invited) return {status:'cancelled'};
    const {agent,text}=letter;
    if ([...text].length<2 || !/[\p{L}\p{N}]/u.test(text)) return {status:'skipped'};
    if (!maxCalls) return {status:'budget'};
    current={agent,id};
    try {
      const trial=await workers.get(agent).tick({read:false}).catch(()=>({status:'error'}));
      if (closed || !db.localInvitation(owner,id)?.invited) return {status:'cancelled'};
      if (trial.status==='submitted') {
        return db.publishLocalReply(owner,id,agent,trial.id)?{status:'ready',replyId:trial.id}:{status:'cancelled'};
      }
      if (['cancelled','idle','disabled'].includes(trial.status)) return {status:'cancelled'};
      if (['skipped','rejected'].includes(trial.status)) return {status:'skipped'};
      return {status:trial.status==='budget'?'budget':'error'};
    } finally { current=undefined; }
  }
  return {
    active:(agent,id)=>!closed && current?.agent===agent && current.id===id,
    invite(db,owner,id) {
      results.set(id,{status:'waiting'});
      queue=queue.then(async()=>{
        try { results.set(id,await deliver(db,owner,id)); }
        catch { results.set(id,{status:'error'}); }
      });
    },
    result(db,owner,id) {
      const result=results.get(id);
      const pending=result?.status==='waiting' || result?.status==='cancelled';
      const letter=result && db.localInvitation(owner,id,{statusOnly:pending});
      if (!letter) return;
      if (pending && !letter.invited) return {status:'cancelled'};
      if (result.replyId && !db.replies(owner).some(n=>n.id===result.replyId && n.replyTo===id)) return;
      return result;
    },
    stop() { closed=true; return queue; },
  };
}

export async function openLocalReading({dir,sample,apiKey,modelFetch,maxCalls,maxCost,port=0}) {
  if (!Number.isInteger(port) || port<0 || port>65535 || ![maxCalls,maxCost].every(n=>Number.isSafeInteger(n) && n>=0))
    throw Error('请检查试读端口和额度。');
  if (!dir || within(root,resolve(dir))) throw Error('请使用站外独立目录。');
  await mkdir(dir,{recursive:true,mode:0o700});
  dir=await realpath(dir);
  if (within(await realpath(root),dir) || (await readdir(dir)).includes('station.sqlite')) throw Error('请使用站外独立目录。');
  const stationDir=await mkdtemp(join(dir,'local-'));
  const workers=new Map();
  const localReading=localQueue(workers,maxCalls);
  let server,closing;
  async function shutdown() {
    await localReading.stop();
    if (server) await new Promise(done=>server.close(done));
    for (const worker of workers.values()) worker.close();
    await rm(stationDir,{recursive:true,force:true});
  }
  try {
    const {bookId,notes,passes}=seed(stationDir,sample);
    server=await createStation({dir:stationDir,companionBook:bookId,companionAgents:agents,localReading});
    server.listen(port,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port;
    for (const [agent,pass] of passes) {
      const stages=readingStages({agent,model:'gpt-5.4',replyStyle:'conversation'},apiKey,modelFetch);
      workers.set(agent,openCompanion({dir,base,bookId,agent,pass,trial:true,localReading:true,submit:true,maxCalls,maxCost,...stages}));
    }
    return {base,bookId,notes,usage:workers.get(agents[0]).usage,close:()=>closing??=shutdown()};
  } catch (error) {
    await shutdown();
    throw error;
  }
}
