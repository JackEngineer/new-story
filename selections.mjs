// 同一车站以北京时间换日。这里只从已上架首章选择，私人书架不参与。
export const stationDay = date => new Date(+date + 8*3600000).toISOString().slice(0,10);
export const validDay = day => typeof day==='string' && /^\d{4}-\d\d-\d\d$/.test(day)
  && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);

const clip = (text,n) => [...text].slice(0,n).join('');
function sentences(lines) {
  const list = [];
  for (const [index,line] of lines.entries()) {
    for (const match of line.matchAll(/[^。？！!?…\n]+(?:[。？！!?…]+[”’」』"']*)?/gu)) {
      const text = match[0].trim();
      if (text) list.push({text,paragraph:index+1,offset:match.index+match[0].indexOf(text)});
    }
  }
  return list;
}

export function excerpt(lines,opening='') {
  const parts = sentences(lines);
  let start, end;
  if (opening) {
    for (const [i,part] of parts.entries()) {
      if (!opening.startsWith(part.text)) continue;
      const next = parts[i+1];
      if (part.text===opening) start=end=part;
      else if (next && (part.paragraph===next.paragraph
        ? lines[part.paragraph-1].slice(part.offset,next.offset+next.text.length)===opening
        : part.text+'\n\n'+next.text===opening)) {
        start=part;
        end=next;
      }
      if (start) break;
    }
    if (!start) return null;
  } else {
    // 避免把最后一句当悬念，先选完整问句、有转折或时间反差的句子。
    let best = -Infinity;
    for (const part of parts.slice(0,Math.max(1,Math.min(parts.length-1,18)))) {
      const length = [...part.text].length;
      const score = (/[？?]/.test(part.text)?5:0) + (/却|竟|只有|从未|突然|第一次|最后|十年|直到|明明|原来|偏偏/.test(part.text)?3:0)
        + (length>=8 && length<=36?2:0) - (length>58?10:0);
      if (score>best) { best=score; start=end=part; }
    }
    start ??= {paragraph:1,offset:0,text:lines[0]};
    end ??= start;
    opening = clip(start.text,58);
    if (opening!==start.text) end={...start,text:opening};
  }
  const rest = lines[end.paragraph-1].slice(end.offset+end.text.length).trim() || lines[end.paragraph] || '';
  return {opening,paragraph:start.paragraph,continuation:clip(rest,60)};
}

export function createSelections({db,one,all,run,atomic,field,ensure,paragraphs,active}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS openings (
      bookId TEXT PRIMARY KEY REFERENCES submissions(id), opening TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS selections (
      date TEXT PRIMARY KEY, bookId TEXT NOT NULL REFERENCES submissions(id),
      opening TEXT NOT NULL, reason TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS daily_letters (
      owner TEXT PRIMARY KEY, date TEXT NOT NULL, bookId TEXT NOT NULL REFERENCES submissions(id)
    ) STRICT;
  `);
  function validate(text,value) {
    const opening = field(value ?? '','来信摘录',58,0,true);
    ensure(!opening || excerpt(paragraphs(text),opening),'请从第一章选取连续的一到两句原文，保留标点。');
    return opening;
  }
  const scheduled = day => all('SELECT * FROM selections WHERE date>=? ORDER BY date',day);
  function schedule(today,{date,bookId,reason,opening}) {
    ensure(validDay(date) && date>=today,'请选择今天或未来的日期。');
    if (bookId==='') run('DELETE FROM selections WHERE date=?',date);
    else {
      ensure(typeof bookId==='string' && active(bookId),'请选择已上架的故事。',404);
      const {text} = one('SELECT text FROM submissions WHERE id=?',bookId);
      const choice = validate(text,opening);
      run('INSERT OR REPLACE INTO selections VALUES (?,?,?,?)',date,bookId,choice,field(reason??'','推荐语',60,0));
    }
    run('DELETE FROM daily_letters WHERE date=?',date);
    return scheduled(today);
  }
  function ranked(day,marks) {
    const slot = one('SELECT * FROM selections WHERE date=?',day);
    const read = new Set(marks.filter(m=>m.chapter).map(m=>m.id));
    const rows = all(`SELECT s.id,s.owner,s.title,s.author,s.text,o.opening FROM submissions s
      LEFT JOIN openings o ON s.id=o.bookId WHERE chapterNumber=1 AND status='published' ORDER BY s.rowid`);
    if (!rows.length) return [];
    const pivot = Math.floor(Date.parse(day)/86400000)%rows.length;
    const priority = b => (read.has(b.id)?2:0)+(b.id===slot?.bookId?0:1);
    return rows.slice(pivot).concat(rows.slice(0,pivot)).sort((a,b)=>priority(a)-priority(b))
      .map(row=>({...row,read:read.has(row.id),pick:slot?.bookId===row.id?slot:null}));
  }
  return {
    submit(id,text,value) {
      const choice = validate(text,value);
      if (choice) run('INSERT INTO openings VALUES (?,?)',id,choice);
    },
    scheduled,
    schedule:(today,data)=>atomic(()=>schedule(today,data)),
    letters(day,owner,marks) {
      const rows = ranked(day,marks);
      if (!rows.length) return [];
      const first = one('SELECT bookId FROM daily_letters WHERE owner=? AND date=?',owner,day);
      const pin = rows.findIndex(b=>b.id===first?.bookId && (!b.read || rows[0].read));
      if (pin>0) rows.unshift(...rows.splice(pin,1));
      else if (pin<0) run('INSERT OR REPLACE INTO daily_letters VALUES (?,?,?)',owner,day,rows[0].id);
      return rows.map(({id,text,opening,pick,read})=>({
        id,editorial:!!pick?.reason,...excerpt(paragraphs(text),pick?pick.opening:opening),
        reason:pick?.reason || (pick?'编辑为今晚挑选的故事。':read?'重温读过的故事。':'从未读过的第一章开始。'),
      }));
    },
    next(day,id,marks) {
      const current = one('SELECT owner,author FROM submissions WHERE id=?',id);
      const rows = ranked(day,marks).filter(b=>b.id!==id && !b.read);
      const different = rows.find(b=>b.owner!==current.owner &&
        b.author.normalize('NFKC').trim()!==current.author.normalize('NFKC').trim());
      const choice = different || rows[0];
      if (!choice) return null;
      const {title,author,pick} = choice;
      const next = {id:choice.id,title,author};
      if (pick?.reason) return {...next,reason:pick.reason};
      const {opening}=excerpt(paragraphs(choice.text),pick?.opening || choice.opening);
      return {...next,reason:different?'换一位作者':'还没读过',opening};
    },
  };
}
