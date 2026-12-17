const credential = value => typeof value==='string' && /^[A-Za-z0-9_-]{43}$/.test(value);

export function createPasses({db,one,all,run,atomic,active,chapterOf,checkText,ensure,now,hash,secret}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS personal_passes (
      owner TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, recovery TEXT UNIQUE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS pass_sessions (
      digest TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES personal_passes(owner),
      revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS pass_session_owner ON pass_sessions(owner);
    CREATE TABLE IF NOT EXISTS reading_codes (
      digest TEXT PRIMARY KEY, owner TEXT NOT NULL, bookId TEXT NOT NULL,
      expires INTEGER NOT NULL, UNIQUE(owner,bookId)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS reading_pairs (
      bookId TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL,
      PRIMARY KEY(bookId,a), UNIQUE(bookId,b), CHECK(a<>b)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS followed_books (
      owner TEXT NOT NULL REFERENCES personal_passes(owner),
      bookId TEXT NOT NULL REFERENCES submissions(id), PRIMARY KEY(owner,bookId)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS pass_books (
      owner TEXT NOT NULL REFERENCES personal_passes(owner),
      bookId TEXT NOT NULL REFERENCES submissions(id),
      saved INTEGER NOT NULL DEFAULT 0 CHECK(saved IN (0,1)),
      chapter INTEGER NOT NULL DEFAULT 0, block INTEGER NOT NULL DEFAULT 0,
      fraction REAL NOT NULL DEFAULT 0, finished INTEGER NOT NULL DEFAULT 0 CHECK(finished IN (0,1)),
      seenCount INTEGER NOT NULL DEFAULT 0, readOrder INTEGER NOT NULL DEFAULT 0,
      updatedAt TEXT NOT NULL, PRIMARY KEY(owner,bookId)
    ) STRICT;
  `);
  function pass(owner) {
    ensure(typeof owner==='string','车票无效，请刷新后重试。',403);
    const row = one('SELECT * FROM personal_passes WHERE owner=?',owner);
    ensure(row,'车票无效，请刷新后重试。',403);
    return row;
  }
  function session(raw) {
    return credential(raw) && one('SELECT owner,revoked FROM pass_sessions WHERE digest=?',hash(raw));
  }
  function attach(owner) {
    const cookie = secret();
    run('INSERT INTO pass_sessions(digest,owner) VALUES (?,?)',hash(cookie),owner);
    return {cookie};
  }
  function identify(raw) {
    const current = session(raw);
    if (current && !current.revoked) return {cookie:raw,owner:current.owner,id:pass(current.owner).id};
    // 撤销摘要必须留存，避免旧 Cookie 再次接管 hash(cookie) 下的旧投稿。
    const cookie = credential(raw) && !current ? raw : secret();
    const owner = hash(cookie), id = secret();
    run('INSERT INTO personal_passes(owner,id) VALUES (?,?)',owner,id);
    run('INSERT INTO pass_sessions(digest,owner) VALUES (?,?)',hash(cookie),owner);
    return {cookie,owner,id};
  }
  function book(owner,id) {
    pass(owner);
    ensure(typeof id==='string' && active(id),'这本书尚未上架。',404);
    return one("SELECT count(*) AS count FROM submissions WHERE bookId=? AND status='published'",id).count;
  }
  function prune(owner,id) {
    run(`DELETE FROM pass_books WHERE owner=? AND bookId=? AND chapter=0 AND saved=0
      AND NOT EXISTS (SELECT 1 FROM followed_books WHERE owner=? AND bookId=?)`,owner,id,owner,id);
  }
  function hasHistory(owner) {
    return one('SELECT 1 FROM submissions WHERE owner=? LIMIT 1',owner)
      || one('SELECT 1 FROM correspondence WHERE owner=? LIMIT 1',owner)
      || one('SELECT 1 FROM pass_books WHERE owner=? LIMIT 1',owner);
  }
  function writeMark(owner,id,{chapter,block,fraction,finished,seenCount}){
    const order = one('SELECT coalesce(max(readOrder),0)+1 AS value FROM pass_books WHERE owner=?',owner).value;
    run(`INSERT INTO pass_books(owner,bookId,chapter,block,fraction,finished,seenCount,readOrder,updatedAt)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(owner,bookId) DO UPDATE SET
      chapter=excluded.chapter,block=excluded.block,fraction=excluded.fraction,
      finished=excluded.finished,seenCount=excluded.seenCount,readOrder=excluded.readOrder,updatedAt=excluded.updatedAt`,
      owner,id,chapter,block,fraction,finished?1:0,seenCount,order,now());
    return order;
  }
  function partner(owner,id){
    const row=one('SELECT a,b FROM reading_pairs WHERE bookId=? AND (a=? OR b=?)',id,owner,owner);
    return row && (row.a===owner ? row.b : row.a);
  }
  function disconnect(owner,id){
    run('DELETE FROM reading_pairs WHERE bookId=? AND (a=? OR b=?)',id,owner,owner);
    run('DELETE FROM reading_codes WHERE owner=? AND bookId=?',owner,id);
  }
  function lookup(code){
    const row=credential(code) && one('SELECT * FROM reading_codes WHERE digest=? AND expires>?',hash(code),Date.now());
    ensure(row,'二维码已失效，请在电脑上重新生成。',410);
    const mark=one('SELECT * FROM pass_books WHERE owner=? AND bookId=?',row.owner,row.bookId);
    const info=active(row.bookId);
    ensure(info && mark?.chapter,'这本书暂时无法续读。',404);
    return {...row,mark,title:info.title};
  }
  return {
    identify: raw => atomic(() => identify(raw)),
    waiting:(owner,id,code)=>!!(credential(code) && one('SELECT 1 FROM reading_codes WHERE digest=? AND owner=? AND bookId=? AND expires>?',hash(code),owner,id,Date.now())),
    paired:(owner,id)=>!!partner(owner,id),
    startReading(owner,id,revision){
      return atomic(()=>{
        book(owner,id);
        const mark=one('SELECT chapter,readOrder FROM pass_books WHERE owner=? AND bookId=?',owner,id);
        ensure(mark?.chapter && mark.readOrder===revision,'书签已变化，请刷新后再扫码。',409);
        run('DELETE FROM reading_codes WHERE expires<=? OR (owner=? AND bookId=?)',Date.now(),owner,id);
        const code=secret();
        run('INSERT INTO reading_codes VALUES (?,?,?,?)',hash(code),owner,id,Date.now()+300000);
        return code;
      });
    },
    inspectReading(owner,code){
      const {bookId,title,mark}=lookup(code);
      const old=one('SELECT chapter FROM pass_books WHERE owner=? AND bookId=?',owner,bookId);
      return {title,chapter:mark.chapter,block:mark.block,previous:old?.chapter||0};
    },
    joinReading(owner,code){
      return atomic(()=>{
        const {owner:source,bookId,mark}=lookup(code);
        run('DELETE FROM reading_codes WHERE digest=?',hash(code));
        if(owner!==source){
          disconnect(source,bookId);
          disconnect(owner,bookId);
          run('INSERT INTO reading_pairs VALUES (?,?,?)',bookId,source,owner);
          writeMark(owner,bookId,mark);
        }
        return {bookId};
      });
    },
    stopReading(owner,id){
      return atomic(()=>disconnect(owner,id));
    },
    cancelReading(owner,code){
      if(credential(code)) run('DELETE FROM reading_codes WHERE owner=? AND digest=?',owner,hash(code));
    },
    profile(owner) {
      const {id,recovery} = pass(owner);
      const books = all(`SELECT b.id,b.title,b.author,b.cover,
        (SELECT count(*) FROM submissions c WHERE c.bookId=b.id AND c.status='published') AS count,
        EXISTS (SELECT 1 FROM completed_books WHERE bookId=b.id) AS complete,
        EXISTS (SELECT 1 FROM followed_books f WHERE f.owner=p.owner AND f.bookId=b.id) AS following,
        p.saved,p.chapter,p.block,p.fraction,p.finished,p.seenCount,p.updatedAt,p.readOrder AS revision
        FROM pass_books p JOIN submissions b ON b.id=p.bookId
        WHERE p.owner=? AND b.chapterNumber=1 AND b.status='published'
        ORDER BY p.readOrder DESC,p.updatedAt DESC,p.rowid DESC`,owner)
        .map(row => ({...row,following:!!row.following,complete:!!row.complete,saved:!!row.saved,finished:!!row.finished}));
      return {id,secured:!!recovery,hasRecords:!!hasHistory(owner),
        submissions:one('SELECT count(*) AS count FROM submissions WHERE owner=?',owner).count,books};
    },
    issue(owner,confirm,raw) {
      return atomic(() => {
        const current = pass(owner);
        ensure(typeof confirm==='boolean','请确认是否重新领取接续码。');
        ensure(!current.recovery || confirm,'已有接续码，重新领取会使旧码失效。',409);
        const keep = session(raw);
        ensure(raw===undefined || (keep && !keep.revoked && keep.owner===owner),
          '车票已变化，请刷新后重试。',409);
        const code = secret();
        run('UPDATE personal_passes SET recovery=? WHERE owner=?',hash(code),owner);
        if (current.recovery) {
          run('DELETE FROM reading_codes WHERE owner=?',owner);
          run('DELETE FROM reading_pairs WHERE a=? OR b=?',owner,owner);
          run('UPDATE pass_sessions SET revoked=1 WHERE owner=? AND digest<>?',owner,credential(raw)?hash(raw):'');
        }
        return {code};
      });
    },
    restore(raw,code) {
      return atomic(() => {
        ensure(credential(code),'接续码无效，请检查后重试。',403);
        const target = one('SELECT owner FROM personal_passes WHERE recovery=?',hash(code));
        ensure(target,'接续码无效，请检查后重试。',403);
        const current = session(raw);
        const oldOwner = current && !current.revoked ? current.owner : credential(raw) && !current ? hash(raw) : null;
        if (oldOwner && oldOwner!==target.owner) {
          const oldPass = one('SELECT recovery FROM personal_passes WHERE owner=?',oldOwner);
          ensure(oldPass?.recovery || !hasHistory(oldOwner),
            '请先为当前车票领取接续码，再切换车票。',409);
        }
        // 未迁移的旧投稿 Cookie 也留下墓碑，切换后不能重新领取原投稿。
        if (credential(raw) && !current) identify(raw);
        if (credential(raw)) run('UPDATE pass_sessions SET revoked=1 WHERE digest=?',hash(raw));
        return attach(target.owner);
      });
    },
    logout(raw) {
      return atomic(() => {
        const current = session(raw);
        ensure(current && !current.revoked && pass(current.owner).recovery,
          '请先领取接续码，再退出车票。',409);
        run('UPDATE pass_sessions SET revoked=1 WHERE digest=?',hash(raw));
      });
    },
    follow(owner,id,following) {
      return atomic(() => {
        book(owner,id);
        ensure(typeof following==='boolean','请检查追更状态。');
        if (following) {
          run('INSERT OR IGNORE INTO followed_books VALUES (?,?)',owner,id);
          run('INSERT OR IGNORE INTO pass_books(owner,bookId,updatedAt) VALUES (?,?,?)',owner,id,now());
        } else {
          run('DELETE FROM followed_books WHERE owner=? AND bookId=?',owner,id);
          prune(owner,id);
        }
      });
    },
    save(owner,id,saved) {
      return atomic(() => {
        book(owner,id);
        ensure(typeof saved==='boolean','请检查收藏状态。');
        // 读过的书用书签时间和本机阅读记录合并排序，收藏操作不能抢占续读。
        if (saved) run(`INSERT INTO pass_books(owner,bookId,saved,updatedAt) VALUES (?,?,1,?)
          ON CONFLICT(owner,bookId) DO UPDATE SET saved=1,
          updatedAt=CASE WHEN chapter>0 THEN updatedAt ELSE excluded.updatedAt END`,owner,id,now());
        else {
          run('UPDATE pass_books SET saved=0 WHERE owner=? AND bookId=?',owner,id);
          prune(owner,id);
        }
      });
    },
    progress(owner,id,data) {
      return atomic(() => {
        const count = book(owner,id);
        ensure(data && typeof data==='object' && !Array.isArray(data),'请检查阅读位置。');
        const {chapter,block,fraction,finished,seenCount} = data;
        ensure(Number.isSafeInteger(seenCount) && seenCount>=1 && seenCount<=count
          && Number.isSafeInteger(chapter) && chapter>=1 && chapter<=seenCount,'请检查阅读章号。');
        const lines = chapterOf(id,chapter);
        checkText(id,chapter,data.textVersion);
        ensure(Number.isSafeInteger(block) && block>=0 && block<=lines.length,'请检查阅读段落。');
        ensure(typeof fraction==='number' && Number.isFinite(fraction) && fraction>=0 && fraction<=1
          && typeof finished==='boolean','请检查阅读进度。');
        const previous = one('SELECT chapter,block,fraction,seenCount,finished,readOrder FROM pass_books WHERE owner=? AND bookId=?',owner,id);
        // 刷新与 pagehide 可能并发。完全相同的旧请求无需再次移动书签。
        if (previous && Number.isSafeInteger(data.revision) && data.revision>=0 && data.revision<previous.readOrder
          && previous.chapter===chapter && previous.block===block && previous.fraction===fraction
          && previous.seenCount===seenCount && !!previous.finished===finished) return previous.readOrder;
        ensure(data.revision===undefined || data.revision===(previous?.readOrder ?? 0),
          '其他页面已更新阅读位置，请刷新后继续。',409);
        ensure(!previous || previous.seenCount<=seenCount,'已有新的阅读记录，请刷新后继续。',409);
        const rereading = previous?.finished && previous.seenCount===seenCount;
        ensure(!finished || rereading || (chapter===seenCount && block===lines.length && fraction===1),
          '请读完已加载的章节后再标记读完。');
        const order=writeMark(owner,id,data);
        const peer=partner(owner,id);
        if(peer) writeMark(peer,id,data);
        return order;
      });
    },
  };
}
