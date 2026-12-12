import { validDay, stationDay } from './selections.mjs';

const dayNumber = day => Date.parse(day)/86400000;
const events = ['home','letter','unseal','swap','enter','effective','chapter','save','follow','note','replied','share','arrival'];
const visit = row=>['home','arrival','enter'].includes(row.event);
const rate = (numerator,denominator) => ({numerator,denominator});

// 日粒度，无 URL、设备标识、票据、笔名、原文、留言内容或时间戳。
export function createMetrics({db,one,run,secret,hash,ensure}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS measure_key (id INTEGER PRIMARY KEY, salt TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS station_events (
      day TEXT NOT NULL, actor TEXT NOT NULL, kind TEXT NOT NULL, variant TEXT NOT NULL,
      event TEXT NOT NULL, bookId TEXT NOT NULL, writer TEXT NOT NULL, pen TEXT NOT NULL, chapter INTEGER NOT NULL,
      UNIQUE(day,actor,event,bookId,chapter)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS events_by_actor ON station_events(actor,day);
  `);
  if (!one('SELECT 1 FROM measure_key WHERE id=1')) run('INSERT OR IGNORE INTO measure_key VALUES (1,?)',secret());
  const salt=one('SELECT salt FROM measure_key WHERE id=1').salt;
  const opaque=(kind,id)=>hash(salt+':'+kind+':'+id);
  function log({day,owner,kind='human',variant='B',event,bookId='',chapter=0}) {
    ensure(validDay(day) && !!owner && ['human','agent'].includes(kind) && ['A','B'].includes(variant)
      && events.includes(event) && typeof bookId==='string','请检查阅读记录。');
    const book=bookId && one("SELECT owner,author FROM submissions WHERE id=? AND chapterNumber=1 AND status='published'",bookId);
    ensure(event==='home'?!bookId:!!book,'未找到已上架作品。',404);
    if (event==='chapter') ensure(Number.isSafeInteger(chapter) && chapter>0 && one(
      "SELECT 1 FROM submissions WHERE bookId=? AND status='published' AND chapterNumber=?",bookId,chapter),'章号有误。');
    const actor=opaque(kind,owner);
    // 未进入正文的孤立事件不能占用当天首次有效阅读的位置。
    if (event==='effective' && !one(
      "SELECT 1 FROM station_events WHERE actor=? AND day=? AND bookId=? AND event='enter'",actor,day,bookId)) return;
    // 同日先从分享进书，再由首页重开同一本，保留首页转化且不重复计入正文人数。
    if (event==='enter' && one(`SELECT 1 FROM station_events h JOIN station_events e
        ON e.actor=h.actor AND e.day=h.day AND e.rowid<h.rowid
        WHERE h.actor=? AND h.day=? AND h.event='home' AND e.event='enter' AND e.bookId=?`,actor,day,bookId))
      event='fromHome';
    run('INSERT OR IGNORE INTO station_events VALUES (?,?,?,?,?,?,?,?,?)',day,actor,kind,variant,event,bookId,
      event==='effective'?opaque('writer',book.owner):'',event==='effective'?opaque('pen',book.author.normalize('NFKC').trim()):'',
      event==='chapter'?chapter:0);
  }
  return {log,report:options=>report(db,options)};
}

function summarize(people,from,to,asOf) {
  const counts=Object.fromEntries(events.map(name=>[name,0]));
  const chapters=new Map();
  let newFromShare=0, replyReturn=0, engaged=0, started=0, read=0, mature=0, changed=0, next=0, matureNext=0;
  for (const rows of people) {
    const current=rows.filter(r=>r.day>=from && r.day<=to);
    const has=new Set(current.map(r=>r.event));
    for (const name of has) if (Object.hasOwn(counts,name)) counts[name]++;
    const first=rows.find(visit);
    const entered=new Set(), completed=new Set(), effective=new Set();
    let home=false, afterHome=false, afterEntry=false;
    for (const r of current) {
      if (r.event==='home') home=true;
      if (r.event==='fromHome') afterHome ||= home;
      if (r.event==='enter') { entered.add(r.bookId); afterHome ||= home; }
      if (r.event==='effective') { effective.add(r.bookId); afterEntry ||= entered.has(r.bookId); }
      if (r.event==='chapter') {
        const key=r.bookId+'/'+r.chapter;
        if (completed.has(key)) continue;
        completed.add(key);
        if (!chapters.has(key)) chapters.set(key,{bookId:r.bookId,chapter:r.chapter,readers:0});
        chapters.get(key).readers++;
      }
    }
    if (afterHome) started++;
    if (afterEntry) read++;
    if (effective.size && (has.has('note') || has.has('share'))) engaged++;
    const delivery=current.find(r=>r.event==='replied');
    if (delivery && rows.some(r=>visit(r) && r.day>delivery.day)) replyReturn++;
    if (!first || first.day<from || first.day>to) continue;
    if (first.event==='arrival' && entered.has(first.bookId)) newFromShare++;
    const d=dayNumber(first.day);
    const later=r=>dayNumber(r.day)-d;
    if (dayNumber(asOf)-d>=2) {
      matureNext++;
      if (rows.some(r=>visit(r)&&later(r)===1)) next++;
    }
    const initial=rows.filter(r=>r.event==='effective' && r.day===first.day);
    if (!initial.length || dayNumber(asOf)-d<8) continue;
    mature++;
    const returned=rows.some(r=>r.event==='effective' && later(r)>=1 && later(r)<=7
      && !initial.some(first=>first.writer===r.writer || first.pen===r.pen || first.bookId===r.bookId)
      && rows.some(v=>v.day===r.day && v.event==='enter' && v.bookId===r.bookId && v.rowid<r.rowid));
    if (returned) changed++;
  }
  return {...counts,newFromShare,replyReturn,chapters:[...chapters.values()],
    homeToRead:rate(started,counts.home),readToEffective:rate(read,counts.enter),engaged:rate(engaged,counts.effective),
    nextDay:rate(next,matureNext),crossAuthor:rate(changed,mature)};
}

export function report(db,{from,to,asOf=stationDay(new Date())}={}) {
  const since=from ?? db.prepare('SELECT min(day) AS first FROM station_events').get().first ?? asOf;
  const through=to??asOf;
  if (![since,through,asOf].every(validDay) || since>through) throw new Error('请检查统计日期，格式为 YYYY-MM-DD。');
  const rows=db.prepare('SELECT rowid,* FROM station_events WHERE day<=? ORDER BY day,rowid').all(asOf);
  const people=Map.groupBy(rows,r=>r.actor);
  const readers=[...people.values()].filter(history=>history[0].kind==='human');
  const count=group=>summarize(group,since,through,asOf);
  const groups={};
  for (const variant of ['A','B']) groups[variant]=count(readers.filter(rows=>(rows.find(visit)??rows[0]).variant===variant));
  const agents=count([...people.values()].filter(rows=>rows[0].kind==='agent'));
  return {from:since,to:through,asOf,overall:count(readers),groups,agents:{enter:agents.enter,note:agents.note}};
}
