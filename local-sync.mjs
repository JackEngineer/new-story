// 本机普通读者站专用。不能用投稿接口或公网服务触发。
import { randomUUID } from 'node:crypto';
import { DatabaseSync, backup } from 'node:sqlite';
import { watch } from 'node:fs';
import { chmod, lstat, mkdir, readdir, realpath, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { within } from './build.mjs';
import { digest, positions, scanManuscript, stableRead } from './manuscript.mjs';
import { excerpt } from './selections.mjs';

const here=fileURLToPath(import.meta.url);
const project=dirname(here);
const localOwner='offline-listing-simulation';
const booksRoot='书库';
const controls=['动态账本与状态追踪','剧情进度与章纲表','伏笔与爽点回收表','热梗与喜剧包袱弹药库'];
const fingerprint=rows=>digest(JSON.stringify(rows.map(({title,paragraphs})=>({title,paragraphs}))));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

async function binding(file) {
  const site=dirname(resolve(file));
  const dir=join(site,booksRoot),database=join(dir,'station.sqlite');
  if (within(project,site) || await realpath(site)!==site || await realpath(database)!==database ||
      (await lstat(database)).nlink!==1) throw Error('请使用仓库外独立的本机读者站');
  const c=JSON.parse((await stableRead(resolve(file),65536)).bytes.toString('utf8'));
  if (!/^ns-[a-f0-9-]{36}$/.test(c.id) || !/^[a-f0-9]{64}$/.test(c.baseline)) throw Error('请核对本机书号与初始版本');
  return {...c,site,dir,database};
}

async function location(file) {
  const c=await binding(file);
  const outside=async path=>{
    const full=resolve(c.site,path);
    if (within(project,full) || await realpath(full)!==full || !(await lstat(full)).isDirectory())
      throw Error('稿件、插画及控纲应位于仓库外的独立目录');
    return full;
  };
  return {...c,source:await outside(c.source),art:c.art && await outside(c.art),
    control:c.control && await outside(c.control)};
}

async function ledgers(folder) {
  if (!folder) return [];
  const files=await readdir(folder);
  const stamps=[];
  for (const prefix of controls) {
    const matches=files.filter(f=>f.startsWith(prefix+'_v') && f.endsWith('.md'));
    if (matches.length!==1) throw Error('请保留唯一的 '+prefix+' 正式版本');
    const {bytes,hash,mtime}=await stableRead(join(folder,matches[0]),4*1024*1024);
    const text=new TextDecoder('utf8',{fatal:true}).decode(bytes);
    const heading=text.split('\n',1)[0];
    const n=Number(/截至第\s*(\d+)\s*章/.exec(heading)?.[1]);
    if (!n) throw Error(prefix+' 首行缺少定稿进度');
    let scope;
    if (prefix===controls[1]) {
      const lines=text.split(/\r?\n/).filter(line=>line.trim().startsWith('本次定稿章号'));
      if (lines.length) {
        const list=/^本次定稿章号[：: \t]+(\d+(?:[、,， \t]+\d+)*)$/.exec(lines[0].trim());
        if (!list || lines.length!==1) throw Error('请在章纲中只保留一行本次定稿章号');
        scope=list[1].split(/[、,， \t]+/).map(Number);
      }
    }
    stamps.push({hash,mtime,n,scope});
  }
  return stamps;
}

function databaseState(db,config) {
  const {id,baseline}=config;
  const rows=db.prepare("SELECT id,chapterNumber,chapterTitle AS title,text,owner,status FROM submissions WHERE bookId=? AND status IN ('pending','published','hidden') ORDER BY chapterNumber").all(id);
  if (!rows.length || rows[0].id!==id || rows.some((r,i)=>r.owner!==localOwner || r.status!=='published' || r.chapterNumber!==i+1))
    throw Error('只允许同步已绑定的本机模拟连载，且不能有待审或隐藏章节');
  if (db.prepare('SELECT 1 FROM completed_books WHERE bookId=?').get(id)) throw Error('作品已完结，请先核对连载状态');
  for (const row of rows) row.paragraphs=row.text.split(/\n[ \t]*\n/).map(line=>line.trim()).filter(Boolean);
  const ready=db.prepare("SELECT 1 FROM sqlite_master WHERE name='local_editions' AND type='table'").get();
  const state=ready && db.prepare('SELECT info FROM local_editions WHERE bookId=?').get(id);
  const info=state ? JSON.parse(state.info) : null;
  if (fingerprint(rows)!==(info?.content || baseline) || (info && (info.baseline!==baseline || rows.length!==info.chapters.length)))
    throw Error('网站内容与上次记录不一致，已停止覆盖');
  return {rows,info};
}

function changes(old,source) {
  const {rows,info}=old;
  if (source.chapters.length<rows.length) throw Error('正式稿缺少已上架章节，拒绝自动删除');
  const delta={added:[],revised:[],art:[],versions:[]};
  for (const [i,c] of source.chapters.entries()) {
    const row=rows[i], previous=info?.chapters[i];
    if (!row) delta.added.push(c.number);
    else {
      if (c.title!==row.title || c.volume!==previous?.volume || !same(c.paragraphs,row.paragraphs)) delta.revised.push(c.number);
      if (!same(c.images,previous?.images || [])) delta.art.push(c.number);
    }
    if (c.stamp!==previous?.stamp) delta.versions.push(c.number);
  }
  return delta;
}

function approval(source,old,mode,scope,delta,ledgers) {
  const count=source.chapters.length;
  if (mode==='check') return 'preview';
  if (mode==='approve' && (!scope.length || scope.some(n=>!Number.isInteger(n) || n<1 || n>count)))
    throw Error('请指定本次确认的章号');
  if (!delta.versions.length) return 'unchanged';
  if (ledgers.some(l=>l.n!==count)) throw Error('四份控纲与正式稿末章不一致，请先完成定稿和记账');
  if (mode==='approve') {
    const extra=delta.versions.filter(n=>!scope.includes(n));
    if (extra.length) throw Error('另有本次未确认的章节，暂未同步：'+extra.join('、'));
    return 'approved';
  }
  // 只有全部四份新控纲在本批稿件落盘后写完，才可自动认定第六步完成。
  // 缺任一信号都保留旧版，手动定稿指令也只接收明确列出的章号。
  const last=old.info?.ledgers;
  const newest=Math.max(...delta.versions.map(n=>source.chapters[n-1].latest));
  if (!last || !ledgers.length || !ledgers.every((s,i)=>s.hash!==last[i] && s.mtime>=newest)) return 'waiting';
  // 旧章即使放在正式稿目录，也可能仍是修订草稿。用章纲中本批章号圈定自动同步范围。
  const confirmed=ledgers[1].scope || delta.added;
  if (delta.versions.some(n=>!confirmed.includes(n))) return 'waiting';
  return 'approved';
}

function relocate(db,bookId,number,before,after,totals) {
  const {exact,bookmark}=positions(before,after);
  const marks=db.prepare('SELECT owner,block,finished,fraction FROM pass_books WHERE bookId=? AND chapter=?').all(bookId,number);
  for (const m of marks) {
    const block=m.finished ? after.length : bookmark(m.block);
    const fraction=m.finished ? 1 : m.block && !exact(m.block) ? 0 : m.fraction;
    db.prepare('UPDATE pass_books SET block=?,fraction=? WHERE owner=? AND bookId=?').run(block,fraction,m.owner,bookId);
    if (block!==m.block || fraction!==m.fraction) totals.bookmarks++;
  }
  // 纸条和所有回复一起移动。匹配有歧义时保留原文和审核状态，不把讨论挂到猜测的段落。
  const notes=db.prepare('SELECT id,paragraph,status FROM notes WHERE bookId=? AND chapter=?').all(bookId,number);
  for (const note of notes) {
    if (note.status==='detached') {
      const saved=db.prepare('SELECT original,previous,canRestore FROM local_unplaced WHERE noteId=?').get(note.id);
      if (!saved?.canRestore) continue;
      const index=after.indexOf(saved.original);
      if (index<0 || after.lastIndexOf(saved.original)!==index) continue;
      db.prepare('UPDATE notes SET paragraph=?,status=? WHERE id=?').run(index+1,saved.previous,note.id);
      db.prepare('DELETE FROM local_unplaced WHERE noteId=?').run(note.id);
      totals.restored++;
      continue;
    }
    const target=exact(note.paragraph);
    if (target) {
      if (target!==note.paragraph) {
        db.prepare('UPDATE notes SET paragraph=? WHERE id=?').run(target,note.id);
        totals.notes++;
      }
    } else {
      const line=before[note.paragraph-1];
      if (!line) throw Error('纸条的原始段落不存在');
      const unique=before.indexOf(line)===before.lastIndexOf(line);
      db.prepare('INSERT INTO local_unplaced VALUES (?,?,?,?)').run(note.id,line,note.status,Number(unique));
      db.prepare("UPDATE notes SET status='detached' WHERE id=?").run(note.id);
      totals.detached++;
    }
  }
  const links=db.prepare('SELECT digest,paragraph FROM story_letters WHERE bookId=? AND chapter=?').all(bookId,number);
  for (const link of links) {
    const target=exact(link.paragraph);
    if (!target) throw Error('已有摘录的原文发生变化，请先核对摘录');
    db.prepare('UPDATE story_letters SET paragraph=? WHERE digest=?').run(target,link.digest);
  }
  if (number===1) {
    const quotes=db.prepare("SELECT opening FROM openings WHERE bookId=? UNION SELECT opening FROM selections WHERE bookId=? AND opening<>''").all(bookId,bookId);
    if (quotes.some(row=>!excerpt(after,row.opening))) throw Error('已选来信与新版首章不匹配，请先核对摘录');
  }
}

function apply(db,config,old,source,proof,totals) {
  const {id,baseline}=config;
  db.exec('CREATE TABLE IF NOT EXISTS local_editions (bookId TEXT PRIMARY KEY REFERENCES submissions(id),info TEXT NOT NULL) STRICT; '
    +'CREATE TABLE IF NOT EXISTS local_unplaced (noteId TEXT PRIMARY KEY REFERENCES notes(id),original TEXT NOT NULL,previous TEXT NOT NULL,canRestore INTEGER NOT NULL) STRICT;');
  const now=new Date().toISOString();
  const metadata=[];
  for (const [i,c] of source.chapters.entries()) {
    const row=old.rows[i], previous=old.info?.chapters[i], text=c.paragraphs.join('\n\n');
    let textVersion=previous?.textVersion;
    if (!row) {
      const chapterId='ns-'+randomUUID();
      db.prepare("INSERT INTO submissions (id,bookId,chapterNumber,owner,title,author,intro,cover,chapterTitle,text,status,createdAt,updatedAt) "
        +"SELECT ?,id,?,owner,title,author,intro,cover,?,?,'published',?,? FROM submissions WHERE id=?")
        .run(chapterId,c.number,c.title,text,now,now,id);
    } else if (totals.revised.includes(c.number)) {
      if (!same(c.paragraphs,row.paragraphs)) {
        relocate(db,id,c.number,row.paragraphs,c.paragraphs,totals);
        textVersion=digest(text);
      }
      // 修订不抢占最近上架排序，保留原章 ID、上架时间和读者的追更计数。
      db.prepare('UPDATE submissions SET chapterTitle=?,text=? WHERE id=?').run(c.title,text,row.id);
    }
    metadata.push({stamp:c.stamp,version:c.version,volume:c.volume,images:c.images,textVersion});
  }
  const info={baseline,content:fingerprint(source.chapters),chapters:metadata,ledgers:proof.map(l=>l.hash),syncedAt:now};
  db.prepare('INSERT INTO local_editions VALUES (?,?) ON CONFLICT(bookId) DO UPDATE SET info=excluded.info').run(id,JSON.stringify(info));
  totals.unplaced=db.prepare("SELECT count(*) AS n FROM notes WHERE bookId=? AND status='detached'").get(id).n;
  const saved=databaseState(db,config);
  if (!same(saved.info,info)) throw Error('同步结果回读不一致');
}

async function privateDirectory(path) {
  await mkdir(path,{recursive:true,mode:0o700});
  if (await realpath(path)!==path || ((await lstat(path)).mode & 0o077)) throw Error('请使用只对当前用户可见的本机目录');
  return path;
}

// 插画按内容地址存放。事务提交前只能由本机文件系统看到，原图被替换后旧版仍可用。
async function stagePictures(dir,assets) {
  if (!assets.size) return;
  const folder=await privateDirectory(join(dir,'illustrations'));
  for (const {file,image} of assets.values()) {
    const target=join(folder,image.hash);
    try {
      if ((await stableRead(target,24*1024*1024)).hash===image.hash) continue;
    } catch (err) { if (err.code!=='ENOENT') throw err; }
    const material=await stableRead(file,24*1024*1024);
    if (material.hash!==image.hash) throw Error('插画仍在变化，保留上一版');
    const temp=join(folder,randomUUID()+'.tmp');
    await writeFile(temp,material.bytes,{mode:0o600,flag:'wx'});
    await rename(temp,target);
  }
}

async function snapshot(db,site) {
  const folder=await privateDirectory(join(site,'backups'));
  const name=new Date().toISOString().replaceAll(':','-')+'-'+randomUUID()+'.sqlite';
  const path=join(folder,name);
  await backup(db,path);
  await chmod(path,0o600);
  const check=new DatabaseSync(path,{readOnly:true});
  try {
    if (check.prepare('PRAGMA quick_check').get().quick_check!=='ok') throw Error('备份未通过完整性检查');
  } finally { check.close(); }
  return name;
}

export async function syncBook(file,{mode='check',chapters=[]}={}) {
  if (!['check','approve','resume'].includes(mode)) throw Error('未知的同步方式');
  const config=await location(file);
  const db=new DatabaseSync(config.database,{readOnly:mode==='check'});
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; BEGIN');
    const old=databaseState(db,config);
    db.exec('COMMIT');
    const proof=await ledgers(config.control);
    const source=await scanManuscript(config);
    const delta=changes(old,source);
    const state=approval(source,old,mode,chapters,delta,proof);
    const totals={state,...delta,chapters:source.chapters.length,paragraphs:source.chapters.reduce((n,c)=>n+c.paragraphs.length,0),
      unplaced:db.prepare("SELECT count(*) n FROM notes WHERE bookId=? AND status='detached'").get(config.id).n,
      images:source.assets.size,bookmarks:0,notes:0,detached:0,restored:0};
    if (state!=='approved') return totals;
    await stagePictures(config.dir,source.assets);
    totals.backup=await snapshot(db,config.site);
    const final=await scanManuscript(config);
    if (!same(source.chapters.map(c=>[c.stamp,c.latest]),final.chapters.map(c=>[c.stamp,c.latest])) ||
        !same(proof,await ledgers(config.control)) || !same(config,await location(file)))
      throw Error('定稿或控纲仍在变化，保留上一版');
    db.exec('BEGIN IMMEDIATE');
    const current=databaseState(db,config);
    if (!same(old.info,current.info)) {
      const next=changes(current,source);
      if (next.versions.length) throw Error('另一批同步已先完成，请重新核对');
      db.exec('ROLLBACK');
      return {...totals,...next,state:'unchanged'};
    }
    apply(db,config,current,source,proof,totals);
    db.exec('COMMIT');
    return {...totals,state:'synced'};
  } catch(error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  } finally { db.close(); }
}

function describe(r) {
  const list=ns=>ns.length ? ns.join('、') : '无';
  const status={preview:'预览',waiting:'尚未收到本批完整的定稿信号，保留上一版',unchanged:'无变更',synced:'已同步'}[r.state];
  return [status,r.chapters+' 章，'+r.paragraphs+' 段，'+r.images+' 张插画',
    '新增 '+list(r.added),'修订 '+list(r.revised),'插画调整 '+r.art.length+' 章',
    r.versions.length && r.state!=='synced' ? '待确认章号 '+list(r.versions) : '',
    r.state==='synced' ? '迁移书签 '+r.bookmarks+' 条，迁移纸条 '+r.notes+' 条' : '',
    r.unplaced ? '待核对纸条 '+r.unplaced+' 条' : '',
    r.backup ? '备份 '+r.backup : ''].filter(Boolean).join(' · ');
}

// 仅监听写作流程第六步的控纲变动。普通的正文保存不会触发上架。
export async function watchFinals(file,report=console.log) {
  let watcher,timer,pending=Promise.resolve(),closed=false;
  function check() {
    pending=pending.then(async()=>{
      if (closed) return;
      try { report(describe(await syncBook(file,{mode:'resume'}))); }
      catch (e) { report('同步暂停，保留原版。'+(e.code || e.message)); }
    });
    return pending;
  }
  try {
    const {control}=await location(file);
    watcher=control && watch(control,(_,name)=>{
      if (name && !controls.some(prefix=>name.startsWith(prefix))) return;
      clearTimeout(timer);
      timer=setTimeout(check,1200);
    });
  } catch (e) {
    report('无法开启控纲监听，保留原版。'+(e.code || e.message));
    return ()=>{};
  }
  watcher?.on('error',()=>report('控纲监听已停止，请使用定稿同步命令并重启本机读者站。'));
  await check();
  return ()=>{closed=true;clearTimeout(timer);watcher?.close();return pending;};
}

async function run([mode,file,...args]) {
  process.umask(0o077);
  if (!file || !['check','approve','resume','serve'].includes(mode))
    throw Error('用法：node local-sync.mjs check|approve|resume|serve 站外配置 [已定稿章号 ...]');
  if (mode!=='serve') {
    const result=await syncBook(file,{mode,chapters:args.map(Number)});
    console.log(describe(result));
    return;
  }
  const {createStation}=await import('./server.mjs');
  const config=await binding(file);
  const server=await createStation({dir:config.dir,localBookId:config.id});
  const stop=await watchFinals(file,line=>console.log(new Date().toISOString(),line));
  server.once('close',stop);
  server.listen(4368,'127.0.0.1',()=>console.log('本机普通读者站已开启 http://127.0.0.1:4368/'));
}
if (resolve(process.argv[1] || '')===here) run(process.argv.slice(2)).catch(e=>{
  console.error('本机同步未完成。'+(e.code || e.message));
  process.exitCode=1;
});
