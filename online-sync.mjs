// 只从本机站已入库的版本取稿。发送给公网的字段按白名单重新组装。
import { execFile } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { hash } from './store.mjs';
import { previews } from './image-sizes.mjs';
import { revisionOf } from './publish.mjs';

export function approvedCopy(dir,id){
  const db=new DatabaseSync(join(dir,'station.sqlite'),{readOnly:true});
  try {
    db.exec('BEGIN');
    const rows=db.prepare('SELECT * FROM submissions WHERE bookId=? ORDER BY chapterNumber').all(id);
    const info=JSON.parse(db.prepare('SELECT info FROM local_editions WHERE bookId=?').get(id).info);
    if(!rows.length || rows.length!==info.chapters.length || rows[0].id!==id ||
      rows.some((r,i)=>r.status!=='published'||r.owner!=='offline-listing-simulation'||r.chapterNumber!==i+1))
      throw Error('本机定稿与目录不符');
    const content=rows.map(r=>({title:r.chapterTitle,paragraphs:r.text.split(/\n[ \t]*\n/).map(s=>s.trim()).filter(Boolean)}));
    if(revisionOf(content)!==info.content) throw Error('本机正文与定稿不符');
    const {title,author,cover,intro}=rows[0];
    const chapters=content.map((part,i)=>{
      const meta=info.chapters[i];
      const images=meta.images.map(({after,alt,hash,width,height,type})=>({after,alt,hash,width,height,type}));
      return {...part,number:i+1,volume:meta.volume,images};
    });
    return {id,title,author,cover,intro,chapters};
  } finally { db.close(); }
}

function remote(host,command,input){
  return new Promise((ok,fail)=>{
    const child=execFile('/usr/bin/ssh',['-o','BatchMode=yes','-o','ConnectTimeout=12',host,command],
      {timeout:180000,maxBuffer:1024*1024},(error,out,err)=>{
        if(error) return fail(Error('公网同步未确认。'+err.trim().slice(0,180)));
        try { ok(JSON.parse(out)); } catch { fail(Error('未收到有效的上线回执')); }
      });
    child.stdin.on('error',()=>{}); // 连接提前断开时由退出状态和回执共同判定。
    child.stdin.end(input);
  });
}

export async function sendEdition(config,{first=false,send=remote}={}){
  const site=dirname(resolve(config)), dir=join(site,'书库');
  const {id,publication}=JSON.parse(await readFile(config,'utf8'));
  if(!publication) return;
  const {host,bookId,title}=publication;
  if(!/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(host)||bookId!==id) throw Error('请核对已授权的站点和书号');
  const book=approvedCopy(dir,id), revision=revisionOf(book);
  if(book.title!==title) throw Error('书名与已绑定的作品不符');
  const receipt=join(site,'公网回执.json');
  let last;
  try {last=JSON.parse(await readFile(receipt,'utf8'));} catch(e){if(e.code!=='ENOENT')throw e;}
  if(last && (last.id!==id || last.host!==host)) throw Error('回执与目标不符');
  if(last?.revision===revision) return {revision,unchanged:true};
  if(!last && (!first || publication.initial!==revision)) throw Error('请先确认首批定稿摘要');
  const widths=new Map(book.chapters.flatMap(c=>c.images.map(i=>[i.hash,i.width])));
  const keys=[...widths.keys()];
  // current 是指向实际版本的软链接。先进入版本目录，让 CLI 的入口路径与模块路径一致。
  const cmd='cd /opt/new-story/current && sudo -n -u new-story /opt/new-story/node/bin/node publish.mjs /var/lib/new-story';
  for(const key of keys){
    if(!/^[a-f0-9]{64}$/.test(key)) throw Error('插画摘要无效');
    if(last?.keys.includes(key) || (!last && publication.staged===revision)) continue;
    const bytes=await readFile(join(dir,'illustrations',key));
    if(hash(bytes)!==key)throw Error('本机插画不完整');
    const reply=await send(host,cmd+' --image '+key,bytes);
    if(reply.key!==key)throw Error('插画回执不符');
    if(publication.cwebp){
      const variants=await previews(publication.cwebp,join(dir,'illustrations',key),widths.get(key));
      for(const {size,digest,data} of variants){
        const ack=await send(host,cmd+' --image '+digest+' '+key+' '+size,data);
        if(ack.key!==digest)throw Error('阅读图回执不符');
      }
    }
  }
  if(revisionOf(approvedCopy(dir,id))!==revision) throw Error('已有更新的定稿，请重试');
  const packet=JSON.stringify({book,revision,parent:last?.revision??null});
  const result=await send(host,'sudo -n systemctl start new-story-backup.service && '+cmd+(last?'':' --first'),packet);
  if(result.revision!==revision) throw Error('公网版本与定稿不符');
  const temp=receipt+'.'+randomUUID();
  await writeFile(temp,JSON.stringify({host,id,revision,keys,at:new Date().toISOString()}),{flag:'wx',mode:0o600});
  await rename(temp,receipt);
  return result;
}

if(resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)){
  sendEdition(process.argv[2],{first:process.argv[3]==='--first'}).then(r=>console.log(r??'未绑定公网')).catch(e=>{
    console.error(e.message);process.exitCode=1;
  });
}
