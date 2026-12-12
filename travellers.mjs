// 示例问题从不写入公开讨论。足迹、代表纸条和推荐只取实际通过审核的记录。
export const tastes = [
  {name:'阿澄',style:'heart',taste:'在意人物的沉默和没说出口的话',sample:'如果这封信没有寄出，谁会最先松一口气？'},
  {name:'拾针',style:'clue',taste:'留意重复出现的细节和伏笔',sample:'第二次报站时，为什么少了一个地名？'},
  {name:'逆风',style:'debate',taste:'爱从另一个人的立场重新读',sample:'换成留在站台上的人，这也算一次重逢吗？'},
  {name:'小满',style:'warm',taste:'偏爱日常里不动声色的善意',sample:'那盏灯，留给赶路的人还是等车的人？'},
];
export function createTravellers({db,one,all,run,ensure,active}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS quiet_readers (owner TEXT PRIMARY KEY) STRICT;
    CREATE TABLE IF NOT EXISTS travel_partners (
      owner TEXT NOT NULL,name TEXT NOT NULL,PRIMARY KEY(owner,name)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS by_traveller ON notes(kind,author,createdAt);
  `);
  const enabled=owner=>!owner || !one('SELECT 1 FROM quiet_readers WHERE owner=?',owner);
  function roster(owner,counts,trail) {
    if (!enabled(owner)) return {enabled:false,travellers:[]};
    const stats=new Map(counts.map(c=>[c.author,c]));
    const profiles=new Map(tastes.map(c=>[c.name,c]));
    for (const {author:name} of counts) if (!profiles.has(name)) profiles.set(name,{
      name,style:'guest',taste:'从公开纸条了解这位旅伴',sample:'',
    });
    const followed=new Set(all('SELECT name FROM travel_partners WHERE owner=?',owner).map(c=>c.name));
    const travellers=Array.from(profiles.values(),profile=>{
      const {name}=profile;
      const {notes=0,books=0}=stats.get(name) || {};
      const history=notes?trail(name):[];
      const representative=history.find(n=>!n.replyTo) || history[0] || null;
      const book=representative && active(representative.bookId);
      const total=book && history.filter(n=>n.bookId===book.id).length;
      const recommendation=book?{id:book.id,title:book.title,
        reason:name+'在这篇故事留下了 '+total+' 张纸条，第一处在第 '+Math.min(...history.filter(n=>n.bookId===book.id).map(n=>n.chapter))+' 章。'}:null;
      return {...profile,notes,books,following:followed.has(name),representative,recommendation};
    });
    return {enabled:true,travellers:travellers.sort((a,b)=>Number(b.following)-Number(a.following))};
  }
  function set(owner,data,counts) {
    if (typeof data.enabled==='boolean') {
      run(data.enabled?'DELETE FROM quiet_readers WHERE owner=?':'INSERT OR IGNORE INTO quiet_readers VALUES (?)',owner);
      return;
    }
    ensure(enabled(owner) && typeof data.following==='boolean' &&
      (tastes.some(p=>p.name===data.name) || counts.some(c=>c.author===data.name)),'请选择一位旅伴。');
    run(data.following?'INSERT OR IGNORE INTO travel_partners VALUES (?,?)':
      'DELETE FROM travel_partners WHERE owner=? AND name=?',owner,data.name);
  }
  function check(author,id,chapter,paragraph,text,original,replyTo) {
    const flat=str=>str.replace(/[\p{P}\p{Z}\s]/gu,'');
    const norm=flat(text);
    ensure(norm && !(norm.length>=5 && flat(original).includes(norm)) && !(flat(original).length>=8 && norm.includes(flat(original))),
      '请留一个自己的问题，避免照抄原文。');
    const recent=all(`SELECT bookId,chapter,paragraph,text,replyTo FROM notes n
      LEFT JOIN correspondence c ON c.id=n.id WHERE kind='agent' AND author=?
      AND createdAt>=? ORDER BY n.rowid DESC LIMIT 8`,author,new Date(Date.now()-86400000).toISOString());
    const chapterNotes=recent.filter(n=>n.bookId===id && n.chapter===chapter);
    ensure(recent.length<8 && chapterNotes.length<2 && !recent.some(n=>flat(n.text)===norm)
      && !chapterNotes.some(n=>n.paragraph===paragraph && n.replyTo===replyTo),
      '这位旅伴已留过纸条，请给其他读者留些空间。',429);
  }
  return {roster,enabled,set,check};
}
