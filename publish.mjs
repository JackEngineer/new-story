// 仅供服务器上的运维命令调用。没有 HTTP 写入入口。
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { readFileSync, lstatSync, writeFileSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash } from './store.mjs';
import { relocate } from './edition.mjs';

export const revisionOf=book=>hash(JSON.stringify(book));
function check(value,reason) { if (!value) throw Error(reason); }
function validate(book,dir) {
  check(/^ns-[a-f0-9-]{36}$/.test(book.id) && book.title && book.author && book.chapters.length,'作品信息不完整');
  const seen=new Set();
  for(const [index,c] of book.chapters.entries()){
    check(c.number===index+1 && c.title && c.paragraphs.length && c.paragraphs.every(p=>typeof p==='string' &&
      p.trim()===p && p && !/\n[ \t]*\n/.test(p)),'章号或段落有误');
    for(const i of c.images){
      check(Number.isInteger(i.after) && i.after>=0 && i.after<=c.paragraphs.length &&
        /^[0-9a-f]{64}$/.test(i.hash) && ['png','jpeg'].includes(i.type),'插画位置或格式有误');
      if(seen.has(i.hash)) continue;
      const file=join(dir,'illustrations',i.hash);
      check(lstatSync(file).isFile() && hash(readFileSync(file))===i.hash,'服务器插画不完整');
      seen.add(i.hash);
    }
  }
  return seen.size;
}

export function publish(dir,{book,parent,revision},initial=false){
  check(revisionOf(book)===revision,'定稿摘要不符');
  const images=validate(book,dir);
  const {id,title,author,intro,cover,chapters}=book;
  const owner='serial:'+id;
  const file=join(dir,'station.sqlite');
  check(lstatSync(file).isFile(),'书库不可用');
  const db=new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
    check(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='local_editions'").get(),'不能写入本机书库');
    const record=db.prepare('SELECT info FROM published_editions WHERE bookId=?').get(id);
    const old=record && JSON.parse(record.info);
    const rows=db.prepare('SELECT * FROM submissions WHERE bookId=? ORDER BY chapterNumber').all(id);
    if(!old){
      check(initial && parent===null && !rows.length && !db.prepare('SELECT 1 FROM submissions WHERE title=?').get(title),'需先单独确认首次上架');
    } else {
      check(rows.length===old.chapters.length && chapters.length>=rows.length &&
        !db.prepare('SELECT 1 FROM completed_books WHERE bookId=?').get(id),'禁止删除章节或覆盖完结状态');
      check(rows.every((r,i)=>r.owner===owner && r.status==='published' && r.chapterNumber===i+1 &&
        r.title===title && r.author===author && r.intro===intro && r.cover===cover &&
        old.chapters[i].digest===revisionOf([r.chapterTitle,r.text])),'站内作品已有其他修改，停止覆盖');
      if(old.revision===revision) {
        db.exec('ROLLBACK');
        return {revision,unchanged:true,images};
      }
      check(!initial && old.revision===parent,'线上版本已变化，请核对后再同步');
    }
    db.exec('CREATE TABLE IF NOT EXISTS local_unplaced (noteId TEXT PRIMARY KEY REFERENCES notes(id),original TEXT NOT NULL,previous TEXT NOT NULL,canRestore INTEGER NOT NULL) STRICT');
    const totals={revision,images,added:[],revised:[],bookmarks:0,notes:0,detached:0,restored:0};
    const now=new Date().toISOString();
    const info=chapters.map((c,i)=>{
      const row=rows[i],text=c.paragraphs.join('\n\n');
      if(!row){
        db.prepare("INSERT INTO submissions (id,bookId,chapterNumber,owner,title,author,intro,cover,chapterTitle,text,status,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,'published',?,?)")
          .run(i?'ns-'+randomUUID():id,id,c.number,owner,title,author,intro,cover,c.title,text,now,now);
        totals.added.push(c.number);
      } else {
        if(row.text!==text) relocate(db,id,c.number,row.text.split('\n\n'),c.paragraphs,totals);
        if(row.chapterTitle!==c.title || row.text!==text || old.chapters[i].volume!==c.volume ||
           JSON.stringify(old.chapters[i].images)!==JSON.stringify(c.images)){
          db.prepare('UPDATE submissions SET chapterTitle=?,text=? WHERE id=?').run(c.title,text,row.id);
          totals.revised.push(c.number);
        }
      }
      return {digest:revisionOf([c.title,text]),textVersion:hash(text),volume:c.volume,images:c.images};
    });
    db.prepare('INSERT INTO published_editions VALUES (?,?) ON CONFLICT(bookId) DO UPDATE SET info=excluded.info')
      .run(id,JSON.stringify({revision,chapters:info}));
    check(db.prepare("SELECT count(*) n FROM submissions WHERE bookId=? AND status='published'").get(id).n===chapters.length,'发布回读失败');
    db.exec('COMMIT');
    return totals;
  } catch(e){
    if(db.isTransaction) db.exec('ROLLBACK');
    throw e;
  } finally { db.close(); }
}

if(resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)){
  process.umask(0o077);
  try {
    if(process.argv[3]==='--image'){
      const bytes=readFileSync(0), key=hash(bytes);
      check(key===process.argv[4] && bytes.length<=24*1024*1024,'插画传输不完整');
      let name=key;
      if(process.argv.length>5){
        const [source,size]=process.argv.slice(5);
        check(/^[a-f0-9]{64}$/.test(source) && ['480','800','1120'].includes(size),'插画规格无效');
        check(bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' &&
          bytes.readUInt32LE(4)+8===bytes.length,'阅读图格式无效');
        name=source+'-'+size+'.webp';
      }
      const target=join(process.argv[2],'illustrations',name),temp=target+'.'+randomUUID();
      writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});
      renameSync(temp,target);
      console.log(JSON.stringify({key}));
    } else {
      const packet=JSON.parse(readFileSync(0,'utf8'));
      const result=publish(process.argv[2],packet,process.argv[3]==='--first');
      console.log(JSON.stringify(result));
    }
  } catch(e) {
    console.error('定稿未发布。'+(e.code||e.message));
    process.exitCode=1;
  }
}
