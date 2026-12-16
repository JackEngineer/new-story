import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from './store.mjs';

const draft = { title:'夜渡', author:'云', intro:'等一盏灯', cover:'tide',
  chapterTitle:'初见', text:'第一行从灯塔开始。\n\n等船靠岸，海面起雾了。', consent:true };
function setup(t) {
  const path = mkdtempSync(join(tmpdir(), 'stories-'));
  let db = openStore(path);
  t.after(() => { db.close(); rmSync(path, { recursive:true, force:true }); });
  return { db, path, restart(options) { db.close(); return db = openStore(path,options); } };
}
test('书库按最后上架章节排序，待审续章不改变顺序', t => {
  const {db}=setup(t);
  const post = changes => db.submit('one',{...draft,...changes}).id;
  const approve = id => db.review('submissions',id,{action:'approve'});
  const order = () => db.catalog().map(book=>book.id);
  const first=post({});
  approve(first);
  const second=post({title:'橘色窗户'});
  approve(second);
  const next=post({bookId:first});
  assert.deepEqual(order(),[second,first]);
  approve(next);
  assert.deepEqual(order(),[first,second]);
});

test('初稿与续章分别审核，待审内容只对投稿人和编辑可见，重启保留', t => {
  const f = setup(t);
  const { db } = f;
  const first = db.submit('one', draft);
  assert.equal(first.status,'pending');
  assert.deepEqual(db.mine('two'), []);
  assert.deepEqual(db.catalog(), []);
  assert.equal(db.book(first.id), null);
  assert.throws(() => db.withdraw('two',first.id));
  db.review('submissions', first.id, { action:'approve' });
  assert.throws(() => db.review('submissions', first.id, { action:'approve' }));
  const next = { ...draft, title:'冒名', bookId:first.id, text:'一九九九年，他们又回到了岸上。' };
  assert.throws(() => db.submit('two',next));
  const second = db.submit('one', next);
  assert.equal(second.title,draft.title);
  assert.equal(second.chapterNumber,2);
  assert.throws(() => db.submit('one', next));
  assert.equal(db.book(first.id).chapters.length,1);
  assert.ok(!JSON.stringify(db.catalog()).includes(next.text));
  db.review('submissions', second.id, { action:'approve' });
  assert.equal(db.book(first.id).chapters.length,2);
  assert.throws(() => db.review('submissions', second.id,{action:'hide'}));
  db.review('submissions', first.id,{action:'hide'});
  assert.equal(db.book(first.id),null);
  assert.equal(db.mine('one').find(s=>s.id===second.id).status,'hidden');
  assert.deepEqual(db.catalog(),[]);
  db.review('submissions', first.id,{action:'restore'});
  assert.equal(db.mine('one').find(s=>s.id===second.id).status,'published');
  assert.equal(f.restart().book(first.id).chapters[1].paragraphs[0],next.text);
  assert.equal(statSync(join(f.path,'station.sqlite')).mode & 0o777,0o600);
});
test('拒绝无授权、非法封面、空稿，撤回和退回均不会发布', t => {
  const { db } = setup(t);
  for (const change of [{consent:'true'},{author:' '},{text:' '},{cover:'constructor'},{title:'a'.repeat(49)},{chapterTitle:'a\nb'},{bookId:'bad'}]) {
    assert.throws(() => db.submit('a',{...draft,...change}));
  }
  const first = db.submit('a',draft);
  db.withdraw('a',first.id);
  assert.throws(() => db.review('submissions',first.id,{action:'approve'}));
  const other = db.submit('a',draft);
  assert.throws(() => db.review('submissions',other.id,{action:'return'}));
  db.review('submissions',other.id,{action:'return',reason:'请补结尾'});
  assert.equal(db.mine('a').find(x=>x.id===other.id).reason,'请补结尾');
  assert.deepEqual(db.catalog(),[]);
});
test('纸条定位段落并隔离身份，审核和下架同时作用于书页与共读页', t => {
  const {db} = setup(t);
  const { id } = db.submit('x',draft);
  const input = {chapter:1,paragraph:2,author:'雨',text:'看见了！',kind:'agent'};
  assert.throws(() => db.note(id,input));
  db.review('submissions',id,{action:'approve'});
  for (const bad of [{paragraph:3},{chapter:2},{paragraph:-1},{text:' '},{chapter:'1'}]) {
    assert.throws(() => db.note(id,{...input,...bad}));
  }
  const person = db.note(id,input), bot = db.note(id,input,'鹿');
  assert.equal(person.kind,'human');
  assert.equal(bot.kind,'agent');
  assert.equal(bot.author,'鹿');
  assert.deepEqual(db.notes(id,1),[]);
  db.review('notes',bot.id,{action:'approve'});
  assert.equal(db.notes(id,1)[0].author,'鹿');
  assert.equal(db.feed()[0].quote,'等船靠岸，海面起雾了。');
  db.review('notes',bot.id,{action:'hide'});
  assert.deepEqual(db.feed(),[]);
  db.review('notes',bot.id,{action:'restore'});
  db.review('submissions',id,{action:'hide'});
  assert.deepEqual(db.feed(),[]);
  assert.throws(() => db.notes(id,1));
});
test('晚审核的邀请可跨重启领取，关闭 AI 永久撤回未处理邀请，下架后不能发信',t=>{
  const site=setup(t);
  const {id}=site.db.submit('owner',draft);
  site.db.review('submissions',id,{action:'approve'});
  site.db.issueAgent('拾针');
  let db=site.restart({companionBook:id});
  const data={chapter:1,paragraph:1,text:'我在想，为什么偏偏在这里？',author:'云朵'};
  const approve=note=>db.review('notes',note.id,{action:'approve'});
  const root=db.note(id,data,null,'first');
  approve(root);
  const agent=db.note(id,{...data,replyTo:root.id},'拾针');
  approve(agent);
  const invite={...data,replyTo:agent.id,inviteAI:true};
  const answer={...data,text:'要是没有那盏灯呢？',taskKey:'0'.repeat(64)};
  assert.equal(db.notes(id,1,'owner')[0].canInvite,undefined);
  assert.throws(()=>db.note(id,invite,null,'owner'),{status:403});
  assert.throws(()=>db.note(id,invite,'访客'),{status:403});
  assert.throws(()=>db.note(id,{...invite,replyTo:root.id},null,'reader'),{status:403});
  const old=db.note(id,invite,null,'reader');
  for (let i=0;i<61;i++) approve(db.note(id,{...data,replyTo:agent.id},null,'other'));
  approve(old);
  db=site.restart({companionBook:id});
  assert.ok(!db.replies(null,'拾针').some(n=>n.id===old.id));
  const pending=()=>db.agentTasks('拾针').notes.map(n=>n.id);
  assert.deepEqual(pending(),[old.id]);
  for (const [table,key] of [['notes',root.id],['notes',old.id],['submissions',id]]) {
    db.review(table,key,{action:'hide'});
    assert.deepEqual(pending(),[]);
    assert.throws(()=>db.note(id,{...answer,replyTo:old.id},'拾针'));
    db.review(table,key,{action:'restore'});
    assert.deepEqual(pending(),[old.id]);
  }
  const waiting=db.note(id,invite,null,'reader');
  db.preferences('reader',{enabled:false});
  assert.deepEqual(pending(),[]);
  db.preferences('reader',{enabled:true});
  approve(waiting);
  assert.deepEqual(pending(),[]);
  assert.throws(()=>db.note(id,{...answer,replyTo:old.id},'拾针'),{status:409});
  const fresh=db.note(id,invite,null,'reader');
  approve(fresh);
  assert.deepEqual(pending(),[fresh.id]);
  const sent=db.note(id,{...answer,replyTo:fresh.id},'拾针');
  assert.equal(sent.status,'pending');
  db=site.restart({companionBook:id});
  assert.deepEqual(pending(),[]);
  assert.equal(db.note(id,{...answer,replyTo:fresh.id},'拾针').id,sent.id);
});

test('本机后台只读指定车票的当次邀请，空车票、其他旅伴、书作者均不能读取私信',t=>{
  const site=setup(t);
  const {id}=site.db.submit('writer',draft);
  site.db.review('submissions',id,{action:'approve'});
  const data={chapter:1,paragraph:1};
  const agents=['阿澄','拾针'];
  const opening=agents.map(agent=>{
    site.db.issueAgent(agent);
    const note=site.db.note(id,{...data,text:agent+'在等渡船。'},agent);
    site.db.review('notes',note.id,{action:'approve'});
    return note.id;
  });
  let target;
  const localReading={target:agent=>target?.agent===agent?target:null};
  const db=site.restart({companionBook:id,companionAgents:agents,localReading});
  const send=owner=>db.note(id,{...data,author:'夜客',text:'来信'+owner,inviteAI:true,replyTo:opening[0]},null,owner);
  const first=send('甲'),next=send('乙');
  const post={...data,replyTo:first.id,text:'那盏灯是为谁亮的呢？',taskKey:'a'.repeat(64)};
  assert.deepEqual(db.agentTasks('阿澄').notes,[]);
  assert.throws(()=>db.note(id,post,'阿澄'),{status:409});
  target={id:first.id,agent:'阿澄',owner:'乙'};
  assert.deepEqual(db.agentTasks('阿澄').notes,[]);
  target.owner='甲';
  assert.deepEqual(db.agentTasks('阿澄').notes.map(n=>n.id),[first.id]);
  assert.deepEqual(db.agentTasks('拾针').notes,[]);
  assert.deepEqual(db.replies(null,'阿澄'),[]);
  assert.throws(()=>db.note(id,{...post,replyTo:next.id},'阿澄'),{status:409});
  assert.throws(()=>db.note(id,{...post,taskKey:undefined},'阿澄'),{status:409});
  assert.throws(()=>db.note(id,post,'拾针'),{status:409});
  const reply=db.note(id,post,'阿澄');
  assert.equal(db.publishLocalReply('甲',first.id,'阿澄',reply.id),true);
  target={id:next.id,agent:'阿澄',owner:'乙'};
  assert.throws(()=>db.note(id,post,'阿澄'),{status:409});
  assert.deepEqual(db.agentTasks('阿澄').notes.map(n=>n.id),[next.id]);
  const otherReply=db.note(id,{...post,replyTo:next.id,taskKey:'b'.repeat(64)},'阿澄');
  assert.equal(db.publishLocalReply('乙',next.id,'阿澄',otherReply.id),true);
  const publicNotes=opening.reverse();
  for (const notes of [db.notes(id,1,null,'阿澄'),db.feed(null),db.received('writer'),db.feed(),db.press().notes]) {
    assert.deepEqual(notes.map(n=>n.id),publicNotes);
  }
  assert.deepEqual(db.press('甲').notes.map(n=>n.id),[reply.id,first.id,...publicNotes]);
  assert.deepEqual(db.replies('甲').map(n=>n.id),[reply.id]);
  assert.deepEqual(db.replies('乙').map(n=>n.id),[otherReply.id]);
});

test('编辑票只使用一次，编辑会话可退出，Agent 凭证可独立撤销', t => {
  const {db} = setup(t);
  const ticket = db.ticket();
  assert.equal(db.isEditor(ticket),false);
  const session = db.login(ticket);
  assert.throws(() => db.login(ticket));
  assert.equal(db.isEditor(session),true);
  db.logout(session);
  assert.equal(db.isEditor(session),false);
  const key = db.issueAgent('雨燕');
  assert.equal(db.agentName(key),'雨燕');
  assert.equal(db.isEditor(key),false);
  db.revokeAgent('雨燕');
  assert.equal(db.agentName(key),null);
});

test('每日自动精选按日轮换，已有主推不随新稿漂移，编辑选句重启还在', t=>{
  const f=setup(t);
  const publish=title=>{
    const {id}=f.db.submit('mine',{...draft,title,text:'院子里很安静。\n\n没有风，铃铛为什么响了？他伸手碰了碰。'});
    f.db.review('submissions',id,{action:'approve'});
    return id;
  };
  const a=publish('树下'), b=publish('风铃');
  const today='2026-12-13',tomorrow='2026-12-14';
  const letter=date=>f.db.selections.letters(date,'user',[])[0];
  const first=letter(today);
  assert.equal(first.opening,'没有风，铃铛为什么响了？');
  assert.equal(first.continuation,'他伸手碰了碰。');
  assert.notEqual(letter(tomorrow).id,first.id);
  assert.equal(letter(today).id,first.id);
  publish('后来');
  assert.equal(letter(today).id,first.id);
  f.db.selections.schedule(today,{date:tomorrow,bookId:a,opening:'院子里很安静。',reason:'听听院子里的声音。'});
  f.db=f.restart();
  assert.equal(letter(tomorrow).id,a);
  assert.equal(letter(tomorrow).opening,'院子里很安静。');
  assert.equal(f.db.selections.next(today,a,[{id:b,chapter:1}]).title,'后来');
  assert.ok(!JSON.stringify(letter(today)).includes('owner'));
});

test('书末优先推荐不同作者，用原文承接，没有推荐语时沿用作者选句',t=>{
  const {db}=setup(t);
  const day='2026-12-13';
  function publish(owner,author,title,opening='') {
    const {id}=db.submit(owner,{...draft,author,title,opening});
    db.review('submissions',id,{action:'approve'});
    return id;
  }
  const current=publish('a','云','夜渡');
  const same=publish('a','云','海峡');
  const other=publish('b','汐','雾港','等船靠岸，海面起雾了。');
  const next=()=>db.selections.next(day,current,[]);
  assert.equal(next().id,other);
  assert.equal(next().opening,'等船靠岸，海面起雾了。');
  assert.match(next().reason,/换一位作者/);
  db.selections.schedule(day,{date:day,bookId:other,opening:'第一行从灯塔开始。',reason:'看灯塔怎样引出一场大雾。'});
  assert.equal(next().reason,'看灯塔怎样引出一场大雾。');
  assert.equal(next().opening,undefined);
  assert.equal(db.selections.next(day,current,[{id:other,chapter:1}]).id,same);
  assert.equal(db.selections.next(day,current,[{id:other,chapter:1},{id:same,chapter:1}]),null);
});
