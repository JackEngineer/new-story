import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, closeSync, lstatSync, mkdirSync, openSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { within } from './build.mjs';
import { planScenes } from './cues.mjs';
import { createMetrics } from './metrics.mjs';
import { createSharing } from './sharing.mjs';
import { createTravellers, tastes } from './travellers.mjs';
import { createSelections } from './selections.mjs';
import { createPasses } from './passes.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const worlds = new Map([['city','city'], ['mountain','mountain'], ['harbor','harbor'],
  ['train','city'], ['tide','harbor'], ['clock','city']]);
const transitions = {
  approve: ['pending','published'], return: ['pending','returned'],
  hide: ['published','hidden'], restore: ['hidden','published'],
};
export const secret = () => randomBytes(32).toString('base64url');
export const hash = value => createHash('sha256').update(value).digest('hex');
export class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function ensure(ok, message, status = 400) {
  if (!ok) throw new Problem(status, message);
}
function field(value, label, max, min = 1, multiline = false) {
  ensure(typeof value === 'string', '请检查' + label + '。');
  const text = value.replace(/\r\n?/g, '\n').trim();
  const length = [...text].length;
  ensure(length >= min && length <= max && !/[\x00-\x08\x0b-\x1f\x7f]/.test(text)
    && (multiline || !/[\n\t\u2028\u2029]/.test(text)), '请检查' + label + '，长度应为 ' + min + ' 到 ' + max + ' 字。');
  return text;
}
const paragraphs = text => text.split(/\n[ \t]*\n/).map(line => line.trim()).filter(Boolean);
const now = () => new Date().toISOString();
const bookFields = 'id,bookId,chapterNumber,title,author,intro,cover,chapterTitle,text,status,reason,createdAt,updatedAt';
const completeFlag = alias => `EXISTS (SELECT 1 FROM completed_books WHERE bookId=${alias}.id) AS complete`;
const allDrafts = `SELECT ` + bookFields + `, ${completeFlag('s')},
  EXISTS (SELECT 1 FROM excerpt_permissions WHERE bookId=s.id) AS allowShare,
  coalesce((SELECT opening FROM openings WHERE bookId=s.id),'') AS opening,
  (SELECT count(*) FROM submissions c WHERE c.bookId=s.bookId AND c.status IN ('published','hidden')) AS chapterCount
  FROM submissions s`;
const noteJoins = ` FROM notes n JOIN submissions b ON b.id=n.bookId
  LEFT JOIN correspondence c ON c.id=n.id LEFT JOIN notes p ON p.id=c.replyTo`;
const noteContext = `, b.title AS bookTitle, p.id AS replyTo, p.kind AS parentKind,
  p.author AS parentAuthor, p.text AS parentText`+noteJoins;
// 每一层回复都依赖上游纸条仍然公开。作者也不能通过私人列表绕过下架。
const visibleThread = `b.status='published' AND NOT EXISTS (
  WITH RECURSIVE chain(id) AS (
    SELECT c.replyTo UNION ALL
    SELECT previous.replyTo FROM correspondence previous JOIN chain ON previous.id=chain.id
  ) SELECT 1 FROM chain JOIN notes parent ON parent.id=chain.id WHERE parent.status<>'published'
)`;
const visibleNotes = ` WHERE n.status='published' AND ` + visibleThread;
const quietFilter = ` AND n.kind<>'agent' AND NOT EXISTS (
  WITH RECURSIVE chain(id) AS (
    SELECT c.replyTo UNION ALL
    SELECT previous.replyTo FROM correspondence previous JOIN chain ON previous.id=chain.id
  ) SELECT 1 FROM chain JOIN notes parent ON parent.id=chain.id WHERE parent.kind='agent'
)`;
// 本机站只共享旅伴开场纸条。来信归发信车票，旅伴回信归被回复的来信人。
// owner 为 NULL 时用等号比较，不能把没有车票的访客视为所有旅伴纸条的作者。
const localAudience = ` AND ((n.kind='agent' AND c.replyTo IS NULL) OR c.owner=?
  OR (n.kind='agent' AND c.replyTo IN (SELECT id FROM correspondence WHERE owner=?)))`;
const toOwner = ` AND p.id IN (SELECT id FROM correspondence WHERE owner=?) AND c.owner IS NOT ?`;
const activeNotes = `SELECT n.id,n.bookId,n.chapter,n.paragraph,n.author,n.kind,n.text,n.createdAt,n.quote`
  + noteContext + visibleNotes;

export function openPrivate(dir, fileName='station.sqlite') {
  ensure(['station.sqlite','companion.sqlite'].includes(fileName),'请使用独立的数据库文件。');
  const target = resolve(dir);
  ensure(!within(root, target), '数据目录必须在仓库外。');
  mkdirSync(target, { recursive:true, mode:0o700 });
  ensure(!within(realpathSync(root), realpathSync(target)), '数据目录必须在仓库外。');
  const file = join(target, fileName);
  try { closeSync(openSync(file, 'wx', 0o600)); }
  catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const stat = lstatSync(file);
    ensure(stat.isFile() && stat.nlink === 1, '请使用独立的数据库文件。');
    chmodSync(file, 0o600);
  }
  return new DatabaseSync(file);
}

export function openStore(dir,{companionBook,companionAgents=['拾针'],localReading,localBookId}={}) {
  ensure(Array.isArray(companionAgents) && companionAgents.length>0 && companionAgents.length<=tastes.length &&
    new Set(companionAgents).size===companionAgents.length && [...companionAgents].every(name=>tastes.some(t=>t.name===name)),
    '请用英文逗号分隔 STORY_COMPANION_AGENTS 中不重复的内置旅伴名。');
  const db = openPrivate(dir);
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY, bookId TEXT NOT NULL REFERENCES submissions(id), chapterNumber INTEGER NOT NULL,
      owner TEXT NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL, intro TEXT NOT NULL,
      cover TEXT NOT NULL, chapterTitle TEXT NOT NULL, text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', reason TEXT NOT NULL DEFAULT '',
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS current_chapter ON submissions(bookId,chapterNumber)
      WHERE status IN ('pending','published','hidden');
    CREATE INDEX IF NOT EXISTS by_owner ON submissions(owner);
    CREATE INDEX IF NOT EXISTS by_book ON submissions(bookId,status,chapterNumber);
    CREATE TABLE IF NOT EXISTS completed_books (
      bookId TEXT PRIMARY KEY REFERENCES submissions(id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY, bookId TEXT NOT NULL REFERENCES submissions(id), chapter INTEGER NOT NULL,
      paragraph INTEGER NOT NULL, quote TEXT NOT NULL, author TEXT NOT NULL, kind TEXT NOT NULL,
      text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', createdAt TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS by_chapter ON notes(bookId,chapter,status);
    CREATE TABLE IF NOT EXISTS correspondence (
      id TEXT PRIMARY KEY REFERENCES notes(id),
      owner TEXT, replyTo TEXT REFERENCES notes(id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS on_note ON correspondence(replyTo);
    CREATE INDEX IF NOT EXISTS by_recipient ON correspondence(owner);
    CREATE TABLE IF NOT EXISTS reply_receipts (id TEXT PRIMARY KEY REFERENCES notes(id)) STRICT;
    CREATE TABLE IF NOT EXISTS tickets (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS editors (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS agents (name TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL) STRICT;
  `);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  function active(id) {
    const book = one(`SELECT id,title,author,intro,cover,${completeFlag('s')}
      FROM submissions s WHERE id=? AND chapterNumber=1 AND status='published'`,id);
    if (book) {
      book.world = worlds.get(book.cover);
      book.complete = !!book.complete;
    }
    return book;
  }
  function owns(owner,id) {
    return typeof owner==='string' && typeof id==='string' && !!one(
      "SELECT 1 FROM submissions WHERE id=? AND chapterNumber=1 AND owner=? AND status='published'",id,owner);
  }
  function chapterOf(id, number) {
    ensure(Number.isSafeInteger(number) && number >= 1, '请检查章号。');
    const row = active(id) && one("SELECT text FROM submissions WHERE bookId=? AND chapterNumber=? AND status='published'", id, number);
    ensure(row,'该章节尚未上架。',404);
    return paragraphs(row.text);
  }
  db.exec('CREATE TABLE IF NOT EXISTS published_editions (bookId TEXT PRIMARY KEY REFERENCES submissions(id),info TEXT NOT NULL) STRICT');
  function edition(id) {
    const published=one('SELECT info FROM published_editions WHERE bookId=?',id);
    if (published) return JSON.parse(published.info).chapters;
    if (!localBookId || id!==localBookId || !one("SELECT 1 FROM sqlite_master WHERE name='local_editions' AND type='table'")) return;
    const row=one('SELECT info FROM local_editions WHERE bookId=?',id);
    return row && JSON.parse(row.info).chapters;
  }
  function checkText(id,number,version) {
    const current=edition(id)?.[number-1]?.textVersion;
    ensure(!current || current===version,'本章已修订，请刷新后再试。',409);
  }
  // 站外同步进程可能同时提交，目录、正文、插画和书签须读自同一版本。
  function readEdition(id,fn) {
    if (db.isTransaction) return fn();
    db.exec('BEGIN');
    try { const result=fn(); db.exec('COMMIT'); return result; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  const sharing = createSharing({db,one,run,atomic,ensure,field,chapterOf,owns,active,secret,hash});
  const travellers = createTravellers({db,one,all,run,ensure,active,companionBook,companionAgents,localReading,noteJoins,visibleNotes});
  const filter = owner=>travellers.enabled(owner)?'':quietFilter;
  function readNotes(query,owner,source,tail='',...args) {
    const audience=localReading?localAudience:'';
    const params=localReading?[owner??null,owner??null]:[];
    return query(source+filter(owner)+audience+tail,...params,...args);
  }
  const selections = createSelections({db,one,all,run,atomic,field,ensure,paragraphs,active});
  function submit(owner, data) {
    ensure(data.consent === true, '请先确认原创与阅读授权。');
    const text = field(data.text,'正文',50000,10,true);
    const chapterTitle = field(data.chapterTitle,'章名',56);
    const id = 'ns-' + randomUUID();
    const bookId = data.bookId ?? id;
    const date = now();
    let title, author, intro, cover, number = 1;
    if (data.bookId !== undefined) {
      ensure(owns(owner,bookId),'未找到可以续写的作品。',404);
      const root = active(bookId);
      ensure(!root.complete,'请先在「我的投稿」中恢复连载。',409);
      ({ title,author,intro,cover } = root);
      ensure(!one("SELECT 1 FROM submissions WHERE bookId=? AND status='pending'",bookId), '这本书还有章节待审。',409);
      number += one("SELECT max(chapterNumber) AS last FROM submissions WHERE bookId=? AND status='published'",bookId).last;
    } else {
      title = field(data.title,'书名',48);
      author = field(data.author,'笔名',24);
      intro = field(data.intro ?? '','简介',78,0);
      cover = data.cover;
      ensure(worlds.has(cover),'请选择封面。');
      ensure(!one(`SELECT 1 FROM submissions WHERE owner=? AND title=? AND chapterNumber=1
        AND status IN ('pending','published','hidden')`,owner,title),'已经投过同名作品，请到「我的投稿」查看。',409);
    }
    run(`INSERT INTO submissions (id,bookId,chapterNumber,owner,title,author,intro,cover,chapterTitle,text,createdAt,updatedAt)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, id,bookId,number,owner,title,author,intro,cover,chapterTitle,text,date,date);
    if (number===1) selections.submit(id,text,data.opening);
    return one(allDrafts+' WHERE s.id=?',id);
  }
  function review(table,id,{action,reason}) {
    ensure(['submissions','notes'].includes(table) && typeof action==='string' && Object.hasOwn(transitions, action), '不支持此操作。');
    const [from,to] = transitions[action];
    const item = one('SELECT * FROM '+table+' WHERE id=?',id);
    ensure(item,'内容不存在。',404);
    ensure(item.status === from,'状态已变化，请刷新。',409);
    if (table==='submissions' && item.chapterNumber>1) {
      ensure(from==='pending','请在首章管理整本书。',409);
    }
    if ((table==='notes' || item.chapterNumber>1) && to==='published') {
      ensure(active(item.bookId),'请先恢复原书。',409);
      if (table==='notes') {
        const parent = one('SELECT replyTo FROM correspondence WHERE id=?',id);
        ensure(!parent?.replyTo || one(activeNotes+' AND n.id=?',parent.replyTo),'请先恢复被回复的纸条。',409);
      }
    }
    if (table==='notes') run('UPDATE notes SET status=? WHERE id=?',to,id);
    else if (action==='hide' || action==='restore') {
      if (action==='hide') sharing.revoke(id);
      run('UPDATE submissions SET status=?,updatedAt=? WHERE bookId=? AND status=?',to,now(),id,from);
    } else {
      const feedback = action==='return' ? field(reason,'退回原因',300,1,true) : '';
      run('UPDATE submissions SET status=?,reason=?,updatedAt=? WHERE id=?',to,feedback,now(),id);
    }
  }
  return {
    close: () => db.close(),
    hasLocalEdition:()=>!!one("SELECT 1 FROM sqlite_master WHERE name='local_editions' AND type='table'"),
    owns,selections,sharing,readEdition,checkText,
    listed:id=>!!active(id),
    illustration(id,hash) {
      return readEdition(id,()=>active(id) && edition(id)?.flatMap(c=>c.images).find(image=>image.hash===hash));
    },
    metrics:createMetrics({db,one,run,secret,hash,ensure}),
    recipient(id) {
      const result=one(`SELECT recipient.owner,n.bookId FROM correspondence reply
        JOIN correspondence recipient ON recipient.id=reply.replyTo JOIN notes n ON n.id=reply.id
        WHERE reply.id=? AND recipient.owner IS NOT NULL AND reply.owner IS NOT recipient.owner`,id);
      return result && readNotes(one,result.owner,activeNotes,' AND n.id=?',id)?result:null;
    },
    allowShare:sharing.permission,
    aiEnabled:travellers.enabled,
    agentTasks:travellers.tasks,
    travellerProfiles:travellers.featured,
    roster(owner) { return travellers.roster(owner,this.companions(owner),name=>this.trail(name,owner)); },
    preferences(owner,data) {
      atomic(()=>travellers.set(owner,data,this.companions(owner)));
      return this.roster(owner);
    },
    setComplete(owner,id,value) {
      return atomic(() => {
        ensure(owns(owner,id),'只有作品作者可以调整连载状态。',403);
        ensure(typeof value==='boolean','请确认连载状态。');
        if (value) {
          ensure(!one("SELECT 1 FROM submissions WHERE bookId=? AND status='pending'",id),
            '还有章节待审，请等审核结束再标记完结。',409);
          run('INSERT OR IGNORE INTO completed_books VALUES (?)',id);
        } else run('DELETE FROM completed_books WHERE bookId=?',id);
      });
    },
    passes: createPasses({db,one,all,run,atomic,active,chapterOf,checkText,ensure,now,hash,secret}),
    submit: (owner,data) => atomic(() => submit(owner,data)),
    mine: owner => all(allDrafts + ' WHERE s.owner=? ORDER BY s.rowid DESC', owner),
    withdraw(owner,id) {
      const result = run("UPDATE submissions SET status='withdrawn',updatedAt=? WHERE id=? AND owner=? AND status='pending'", now(),id,owner);
      ensure(result.changes===1, '该稿件已处理或不存在。',409);
      return one(allDrafts+' WHERE s.id=?',id);
    },
    press: owner => ({
      submissions: all(allDrafts+' ORDER BY s.rowid DESC'),
      notes: localReading
        ? readNotes(all,owner,'SELECT n.*'+noteContext+' WHERE '+visibleThread,' ORDER BY n.rowid DESC')
        : all('SELECT n.*'+noteContext+" WHERE n.status<>'detached' ORDER BY n.rowid DESC"),
    }),
    review: (table,id,data) => atomic(() => review(table,id,data)),
    catalog() {
      return all(`SELECT s.id,s.title,s.author,s.cover,s.intro,${completeFlag('s')},substr(s.text,1,180) AS sample,s.chapterTitle,
          (SELECT count(*) FROM submissions c WHERE c.bookId=s.id AND c.status='published') AS count
          FROM submissions s WHERE s.chapterNumber=1 AND s.status='published'
          ORDER BY (SELECT max(updatedAt) FROM submissions c WHERE c.bookId=s.id AND c.status='published') DESC,
            (SELECT max(rowid) FROM submissions c WHERE c.bookId=s.id AND c.status='published') DESC`)
        .map(({sample,chapterTitle,...row}) => {
          const excerpt = paragraphs(sample).slice(0,2).join('\n').replaceAll('**','');
          return { ...row, complete:!!row.complete, world:worlds.get(row.cover), intro:row.intro || [...excerpt.split('\n')[0]].slice(0,75).join(''),
            preview:{ heading:'第一章 ' + chapterTitle, text:[...excerpt].slice(0,120).join('') } };
        });
    },
    book(id) {
      return readEdition(id,()=>{
        const book = active(id);
        if (!book) return null;
        const rows = all("SELECT chapterTitle,chapterNumber,text FROM submissions WHERE bookId=? AND status='published' ORDER BY chapterNumber",id);
        const metadata=edition(id);
        book.chapters = rows.map(row => {
          const chapter = { title:row.chapterTitle, heading:'第'+row.chapterNumber+'章', paragraphs:paragraphs(row.text) };
          const meta=metadata?.[row.chapterNumber-1];
          if (meta?.volume) chapter.volume=meta.volume;
          if (meta?.images.length) chapter.images=meta.images;
          if (meta?.textVersion) chapter.textVersion=meta.textVersion;
          return { ...chapter, ...planScenes(chapter) };
        });
        return book;
      });
    },
    localInvitation(owner,id,{statusOnly=false}={}) {
      // 撤邀后仍可向来信人确认取消，停用期间不读取信件正文。
      const fields=statusOnly?'':'p.author AS agent,n.text,';
      return one(`SELECT ${fields}EXISTS(SELECT 1 FROM agent_invitations WHERE id=n.id) AS invited`+
        noteJoins+visibleNotes+(statusOnly?'':filter(owner))+
        ` AND c.owner=? AND n.id=? AND n.kind='human' AND p.kind='agent'`,owner,id);
    },
    publishLocalReply(owner,id,agent,replyId) {
      return atomic(()=>{
        const target=localReading?.target(agent);
        if (!target || target.id!==id || target.owner!==owner || !this.localInvitation(owner,id)?.invited ||
            !travellers.available(companionBook,agent)) return false;
        ensure(one(`SELECT 1 FROM notes n JOIN correspondence c ON c.id=n.id JOIN agent_posts a ON a.id=n.id
          WHERE n.id=? AND c.replyTo=? AND a.agent=? AND n.bookId=?`,replyId,id,agent,companionBook),'回信与邀请不符。',409);
        review('notes',replyId,{action:'approve'});
        return true;
      });
    },
    note(bookId,input,agent,owner) {
      const { chapter,paragraph,taskKey } = input;
      ensure(active(bookId),'该作品尚未上架。',404);
      const byWriter = !agent && owns(owner,bookId);
      const pen = active(bookId).author;
      const author = agent || (byWriter ? pen : field(input.author,'笔名',24));
      const normalized = name => name.normalize('NFKC').replace(/[\s\p{Cf}]/gu,'').toLowerCase();
      ensure(agent || byWriter || normalized(author)!==normalized(pen),'请换一个与本书作者不同的笔名。');
      const kind = agent ? 'agent' : byWriter ? 'author' : 'human';
      const text = field(input.text,'纸条',400,1,true);
      const id = randomUUID();
      return atomic(() => {
        const lines = chapterOf(bookId,chapter);
        checkText(bookId,chapter,input.textVersion);
        ensure(Number.isInteger(paragraph) && paragraph>=1 && paragraph<=lines.length,'请检查段落位置。');
        const quote = [...lines[paragraph-1]].slice(0,120).join('');
        const replyTo = input.replyTo ?? null;
        const target=localReading && agent ? localReading.target(agent) : null;
        if (localReading && agent) ensure(target && target.id===replyTo && taskKey!==undefined,
          '旅伴只能回复正在处理的来信。',409);
        if (taskKey!==undefined) {
          ensure(active(bookId),'该作品尚未上架。',404);
          const previous=travellers.checkTask(agent,bookId,chapter,paragraph,replyTo,taskKey,text);
          if (previous) return {...previous,replayed:true};
        }
        let parent;
        if (replyTo !== null) {
          parent=typeof replyTo==='string' && readNotes(one,target?.owner??owner,activeNotes,
            ' AND n.id=? AND n.bookId=? AND n.chapter=? AND n.paragraph=?',
            replyTo,bookId,chapter,paragraph);
          ensure(parent,'找不到这一段的原纸条。',404);
        }
        if (input.inviteAI===true) {
          ensure(owner && kind==='human' && parent?.kind==='agent' && travellers.available(bookId,parent.author),
            '暂时不能邀请这位旅伴回信。',403);
        }
        if (agent) {
          travellers.check(agent,bookId,chapter,paragraph,text,lines[paragraph-1],replyTo,target?.owner);
        }
        run('INSERT INTO notes (id,bookId,chapter,paragraph,quote,author,kind,text,createdAt) VALUES (?,?,?,?,?,?,?,?,?)',
          id,bookId,chapter,paragraph,quote,author,kind,text,now());
        run('INSERT INTO correspondence VALUES (?,?,?)',id,agent ? null : owner ?? null,replyTo);
        if (input.inviteAI===true) {
          run('INSERT INTO agent_invitations VALUES (?)',id);
          if (localReading) review('notes',id,{action:'approve'});
        }
        if (taskKey!==undefined) run('INSERT INTO agent_posts VALUES (?,?,?)',id,agent,taskKey);
        return one('SELECT * FROM notes WHERE id=?',id);
      });
    },
    notes(bookId,chapter,owner,agent) {
      chapterOf(bookId,chapter);
      const notes=readNotes(all,owner,activeNotes,' AND n.bookId=? AND n.chapter=? ORDER BY n.rowid DESC',bookId,chapter);
      if (!agent && bookId===companionBook && !owns(owner,bookId)) {
        for (const note of notes) {
          if (note.kind==='agent' && travellers.available(bookId,note.author)) note.canInvite=true;
        }
      }
      return notes;
    },
    feed: owner => readNotes(all,owner,activeNotes,' ORDER BY n.rowid DESC LIMIT 60'),
    noteCounts: (id,owner) => readNotes(all,owner,`SELECT chapter,paragraph,count(*) AS total FROM (`+activeNotes,
      ' AND n.bookId=?) GROUP BY chapter,paragraph',id),
    companions: owner => readNotes(all,owner,`SELECT author,count(*) AS notes,count(DISTINCT bookId) AS books FROM (`+
      activeNotes,` AND n.kind='agent') GROUP BY author ORDER BY max(createdAt) DESC,author`),
    trail: (name,owner) => readNotes(all,owner,activeNotes,` AND n.kind='agent' AND n.author=? ORDER BY n.rowid DESC`,name),
    written: owner => all('SELECT n.id,n.bookId,n.chapter,n.paragraph,n.author,n.kind,n.text,n.createdAt,n.quote,n.status'+
      noteContext+` WHERE c.owner=? AND n.status IN ('pending','returned','published') AND `+
      visibleThread+filter(owner)+' ORDER BY n.rowid DESC',owner),
    received: owner => readNotes(all,owner,`SELECT n.id,n.bookId,n.chapter,n.paragraph,n.author,n.kind,n.text,n.createdAt,n.quote,
      EXISTS (SELECT 1 FROM correspondence r JOIN notes a ON a.id=r.id
        WHERE r.replyTo=n.id AND a.kind='author' AND a.status='published') AS answered,
      EXISTS (SELECT 1 FROM correspondence r JOIN notes a ON a.id=r.id
        WHERE r.replyTo=n.id AND a.kind='author' AND a.status='pending') AS awaiting`+noteContext+visibleNotes,
      ` AND b.owner=? AND n.kind<>'author' AND c.owner IS NOT ? ORDER BY n.rowid DESC`,owner,owner)
      .map(n=>({...n,answered:!!n.answered,awaiting:!!n.awaiting})),
    acknowledge(owner,id) {
      ensure(typeof id==='string' && readNotes(one,owner,activeNotes,toOwner+' AND n.id=?',owner,owner,id),'找不到这封回信。',404);
      run('INSERT OR IGNORE INTO reply_receipts VALUES (?)',id);
    },
    unread: owner => readNotes(one,owner,'SELECT count(*) AS total'+noteContext+visibleNotes,toOwner+
      ' AND NOT EXISTS (SELECT 1 FROM reply_receipts WHERE id=n.id)',owner,owner).total,
    replies(owner,agent) {
      // 本机旅伴只通过任务接口读取当次来信，不开放按旅伴汇总的历史收件箱。
      if (agent) return localReading ? [] : all(activeNotes+` AND p.kind='agent' AND p.author=? ORDER BY n.rowid DESC LIMIT 60`,agent);
      return readNotes(all,owner,'SELECT messages.*, receipt.id IS NULL AS unread FROM ('+activeNotes,toOwner+
        ' ORDER BY n.rowid DESC) messages LEFT JOIN reply_receipts receipt ON receipt.id=messages.id ORDER BY messages.createdAt DESC',owner,owner)
        .map(n=>({...n,unread:!!n.unread}));
    },
    ticket() {
      const value = secret();
      run('DELETE FROM tickets WHERE expires<=?',Date.now());
      run('DELETE FROM editors WHERE expires<=?',Date.now());
      run('INSERT INTO tickets VALUES (?,?)',hash(value),Date.now()+300000);
      return value;
    },
    login(ticket) {
      return atomic(() => {
        ensure(typeof ticket==='string' && run('DELETE FROM tickets WHERE digest=? AND expires>?',hash(ticket),Date.now()).changes===1,
          '编辑链接无效或已过期，请重新打开编辑室。',403);
        const session = secret();
        run('INSERT INTO editors VALUES (?,?)',hash(session),Date.now()+12*3600000);
        return session;
      });
    },
    isEditor: token => !!token && !!one('SELECT 1 FROM editors WHERE digest=? AND expires>?',hash(token),Date.now()),
    logout: token => run('DELETE FROM editors WHERE digest=?',hash(token)),
    issueAgent(name) {
      const key = secret();
      const author = field(name,'旅伴名字',24);
      ensure(!one('SELECT 1 FROM agents WHERE name=?',author),'此旅伴已有通行证，请先撤销旧证。',409);
      run('INSERT INTO agents VALUES (?,?)',author,hash(key));
      return key;
    },
    revokeAgent: name => run('DELETE FROM agents WHERE name=?',name).changes,
    agentName: key => one('SELECT name FROM agents WHERE digest=?',hash(key))?.name ?? null,
  };
}
