// 与正文渲染一致。只保留引文的起止位置，显示时仍从公开章节取原文。
function plain(line) { return line.replace(/^- /gm,'').replace(/\*\*(.+?)\*\*/g,'$1'); }
export function createSharing({db,one,run,atomic,ensure,field,chapterOf,owns,active,secret,hash}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS excerpt_permissions (
      bookId TEXT PRIMARY KEY REFERENCES submissions(id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS story_letters (
      digest TEXT PRIMARY KEY, bookId TEXT NOT NULL REFERENCES excerpt_permissions(bookId) ON DELETE CASCADE,
      chapter INTEGER NOT NULL, paragraph INTEGER NOT NULL, start INTEGER NOT NULL, length INTEGER NOT NULL,
      message TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS letters_for_book ON story_letters(bookId);
  `);
  function allowed(id) {
    return !!one('SELECT 1 FROM excerpt_permissions WHERE bookId=?',id);
  }
  function revoke(id) {
    run('DELETE FROM excerpt_permissions WHERE bookId=?',id);
  }
  function permission(owner,id,enabled) {
    ensure(owns(owner,id),'只有作者可以调整摘录权限。',403);
    ensure(typeof enabled==='boolean','请确认摘录权限。');
    if (enabled) run('INSERT OR IGNORE INTO excerpt_permissions VALUES (?)',id);
    else revoke(id);
  }
  function create(id,{chapter,paragraph,quote,message}) {
    const lines=chapterOf(id,chapter);
    ensure(allowed(id),'作者尚未开放摘录分享。',403);
    ensure(Number.isSafeInteger(paragraph) && paragraph>=1 && paragraph<=lines.length,'找不到这一段原文。');
    const original=plain(lines[paragraph-1]);
    const selected=field(quote,'原文摘录',180,1,true);
    const start=original.indexOf(selected);
    ensure(start>=0,'请从同一段原文中摘录，保留原来的文字和标点。');
    const words=field(message??'','寄语',80,0,true);
    ensure(!/[A-Za-z0-9_-]{43,}/.test(words),'请勿在寄语中填写车票或接续码。');
    const code=secret().slice(0,32);
    run('INSERT INTO story_letters VALUES (?,?,?,?,?,?,?)',hash(code),id,chapter,paragraph,start,selected.length,words);
    return {path:'/share/'+code};
  }
  function read(code) {
    const item=one('SELECT * FROM story_letters WHERE digest=?',hash(code));
    if (!item) return null;
    const {bookId,chapter,paragraph,start,length,message}=item;
    const book=active(bookId);
    if (!book || !allowed(bookId)) return null;
    const quote=plain(chapterOf(bookId,chapter)[paragraph-1]).slice(start,start+length);
    return {bookId,title:book.title,author:book.author,chapter,paragraph,quote,message};
  }
  return {allowed,revoke,read,permission:(...args)=>atomic(()=>permission(...args)),create:(...args)=>atomic(()=>create(...args))};
}
