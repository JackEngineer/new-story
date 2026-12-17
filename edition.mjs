import { excerpt } from './selections.mjs';

// 进度以一开始的段号为准，0 为章首。纸条只允许回到能精确识别的段落。
export function positions(before, after) {
  const index = lines => {
    const result=new Map();
    lines.forEach((text,i)=>result.set(text,result.has(text) ? 0 : i+1));
    return result;
  };
  const old=index(before), current=index(after);
  function exact(n) {
    const text=before[n-1];
    return old.get(text)===n ? current.get(text) || 0 : 0;
  }
  function bookmark(n) {
    if (n===0 || exact(n)) return n===0 ? 0 : exact(n);
    const text=before[n-1];
    const candidates=[];
    // 拆段、并段或小幅润色时，优先找仍保留原段首尾的唯一候选。
    const prefix=text.slice(0,14), suffix=text.slice(-14);
    after.forEach((line,i)=>{
      if (line===text || (text.length>=14 && (line.includes(prefix) || line.includes(suffix)))) candidates.push(i+1);
    });
    if (candidates.length===1) return candidates[0];
    let a=n-1, b=n+1;
    while (a>0 && !exact(a)) a--;
    while (b<=before.length && !exact(b)) b++;
    const start=exact(a), end=exact(b) || (after.length+1);
    const target=start<end ? start+(n-a)*(end-start)/(b-a) : n;
    if (candidates.length) return candidates.reduce((x,y)=>Math.abs(x-target)<=Math.abs(y-target) ? x : y);
    return Math.max(1,Math.min(after.length,Math.round(target)));
  }
  return {exact,bookmark};
}

export function relocate(db,bookId,number,before,after,totals) {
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
