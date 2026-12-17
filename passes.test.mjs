import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore, hash, secret } from './store.mjs';

const draft = { title:'借灯的人', author:'舟', intro:'虚构测试故事', cover:'tide',
  chapterTitle:'渡口', text:'这是为测试编写的渡口故事。\n\n灯光照见空船。', consent:true };
function setup(t) {
  const path = mkdtempSync(join(tmpdir(),'story-passes-'));
  let db = openStore(path);
  t.after(() => { db.close(); rmSync(path,{recursive:true,force:true}); });
  return { get db() { return db; }, path, restart(beforeOpen) {
    db.close(); beforeOpen?.(path); return db = openStore(path);
  } };
}
function publish(db, owner, data = {}) {
  const book = db.submit(owner,{...draft,...data});
  db.review('submissions',book.id,{action:'approve'});
  return book.id;
}
const end = {chapter:1,block:2,fraction:1,finished:true,seenCount:1};

test('收藏或取消收藏旧书不会改写阅读时间和最近在读的顺序', t => {
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2027,0,1)});
  const {db}=setup(t);
  const {owner}=db.passes.identify(secret());
  const old=publish(db,'one');
  const latest=publish(db,'two',{title:'又见潮水'});
  const mark={chapter:1,block:1,fraction:0,finished:false,seenCount:1};
  db.passes.progress(owner,old,mark);
  const first=db.passes.profile(owner).books[0];
  t.mock.timers.tick(1000);
  db.passes.progress(owner,latest,mark);
  for(const saved of [true,false]){
    t.mock.timers.tick(1000);
    db.passes.save(owner,old,saved);
    const [current,previous]=db.passes.profile(owner).books;
    assert.equal(current.id,latest);
    assert.deepEqual(previous,{...first,saved});
  }
});

test('车票接管旧投稿，身份和书架重开仍在，前端 ID 不含凭证或摘要', t => {
  const f = setup(t), raw = secret();
  const book = publish(f.db,hash(raw));
  f.restart(path => {
    const legacy = new DatabaseSync(join(path,'station.sqlite'));
    legacy.exec('DROP TABLE pass_books; DROP TABLE pass_sessions; DROP TABLE personal_passes;');
    legacy.close();
  });
  const identity = f.db.passes.identify(raw);
  assert.equal(identity.cookie,raw);
  assert.equal(identity.owner,hash(raw));
  assert.notEqual(identity.id,identity.owner);
  assert.notEqual(identity.id,raw);
  f.db.passes.save(identity.owner,book,true);
  f.db.passes.progress(identity.owner,book,end);
  const profile = f.db.passes.profile(identity.owner);
  assert.equal(profile.submissions,1);
  assert.equal(profile.secured,false);
  assert.deepEqual(Object.keys(profile).sort(),['books','hasRecords','id','secured','submissions']);
  assert.equal(profile.books[0].chapter,1);
  assert.equal(profile.books[0].saved,true);
  assert.equal(profile.books[0].finished,true);
  assert.ok(!JSON.stringify(profile).includes(identity.owner));
  assert.ok(!JSON.stringify(profile).includes(raw));
  assert.deepEqual(f.restart().passes.identify(raw),identity);
  assert.deepEqual(f.db.passes.profile(identity.owner),profile);
});

test('收藏和阅读独立保存，无进度的取消收藏会清除条目，下架内容不泄露', t => {
  const {db} = setup(t), a = db.passes.identify(''), b = db.passes.identify('');
  const book = publish(db,a.owner);
  const pending = db.submit(a.owner,{...draft,title:'尚未上架'});
  assert.equal(a.cookie.length,43);
  assert.notEqual(a.id,b.id);
  db.passes.save(a.owner,book,true);
  let row = db.passes.profile(a.owner).books[0];
  assert.equal(row.chapter,0);
  assert.equal(row.block,0);
  db.passes.save(a.owner,book,false);
  assert.deepEqual(db.passes.profile(a.owner).books,[]);
  db.passes.progress(a.owner,book,{...end,block:1,fraction:0.3,finished:false});
  db.passes.save(a.owner,book,true);
  db.passes.save(a.owner,book,false);
  row = db.passes.profile(a.owner).books[0];
  assert.equal(row.chapter,1);
  assert.equal(row.fraction,0.3);
  assert.equal(row.saved,false);
  assert.deepEqual(db.passes.profile(b.owner).books,[]);
  for (const id of [pending.id,'private-book','']) assert.throws(() => db.passes.save(a.owner,id,true));
  db.review('submissions',book,{action:'hide'});
  assert.deepEqual(db.passes.profile(a.owner).books,[]);
  assert.throws(() => db.passes.progress(a.owner,book,end));
  assert.throws(() => db.passes.save(a.owner,book,false));
  db.review('submissions',book,{action:'restore'});
  assert.equal(db.passes.profile(a.owner).books[0].fraction,0.3);
});

test('接续码只存摘要，可在多个浏览器恢复，退出的旧 cookie 无法重获投稿', t => {
  const f = setup(t), db = f.db, a = db.passes.identify('');
  publish(db,a.owner);
  assert.throws(() => db.passes.logout(a.cookie));
  const {code} = db.passes.issue(a.owner,false,a.cookie);
  assert.match(code,/^[A-Za-z0-9_-]{43}$/);
  assert.throws(() => db.passes.issue(a.owner,false,a.cookie));
  assert.ok(!readFileSync(join(f.path,'station.sqlite')).includes(Buffer.from(code)));
  const browserB = db.passes.identify('');
  const restored = db.passes.restore(browserB.cookie,code);
  const b = db.passes.identify(restored.cookie);
  assert.equal(b.id,a.id);
  assert.equal(db.passes.identify(a.cookie).id,a.id);
  assert.notEqual(db.passes.identify(browserB.cookie).id,browserB.id);
  db.passes.logout(a.cookie);
  const afterLogout = db.passes.identify(a.cookie);
  assert.notEqual(afterLogout.owner,a.owner);
  assert.equal(db.mine(afterLogout.owner).length,0);
  assert.equal(db.passes.identify(b.cookie).owner,a.owner);
  assert.equal(f.restart().passes.identify(a.cookie).owner===a.owner,false);
  assert.equal(f.db.passes.identify(b.cookie).owner,a.owner);
});

test('恢复不能覆盖未领取码的投稿、收藏或阅读记录，已有接续码可以切换', t => {
  const {db} = setup(t), target = db.passes.identify('');
  const {code} = db.passes.issue(target.owner,false,target.cookie);
  const book = publish(db,target.owner);
  for (const kind of ['submission','save','read']) {
    const guest = db.passes.identify('');
    if (kind==='submission') db.submit(guest.owner,{...draft,title:'新的投稿'});
    if (kind==='save') db.passes.save(guest.owner,book,true);
    if (kind==='read') db.passes.progress(guest.owner,book,end);
    assert.throws(() => db.passes.restore(guest.cookie,code));
    assert.equal(db.passes.identify(guest.cookie).id,guest.id);
    db.passes.issue(guest.owner,false,guest.cookie);
    const switched = db.passes.restore(guest.cookie,code);
    assert.equal(db.passes.identify(switched.cookie).id,target.id);
    assert.notEqual(db.passes.identify(guest.cookie).id,guest.id);
  }
});

test('重置码撤销其他会话与旧码，保留当前会话且重开后不能旧票接管', t => {
  const f = setup(t), a = f.db.passes.identify('');
  const old = f.db.passes.issue(a.owner,false,a.cookie).code;
  const b = f.db.passes.identify(f.db.passes.restore('',old).cookie);
  const fresh = f.db.passes.issue(a.owner,true,a.cookie).code;
  assert.notEqual(fresh,old);
  assert.equal(f.db.passes.identify(a.cookie).id,a.id);
  assert.notEqual(f.db.passes.identify(b.cookie).id,a.id);
  assert.throws(() => f.db.passes.restore('',old));
  assert.throws(() => f.db.passes.restore('',fresh+'x'));
  assert.equal(f.restart().passes.identify(a.cookie).id,a.id);
  assert.notEqual(f.db.passes.identify(b.cookie).id,a.id);
  assert.equal(f.db.passes.identify(f.db.passes.restore('',fresh).cookie).id,a.id);
});

test('严格检查阅读位置，旧页面完读仅标记旧章，新章仍可辨认', t => {
  const {db} = setup(t), a = db.passes.identify(''), book = publish(db,a.owner);
  for (const data of [null,[],{}, {...end,chapter:'1'}, {...end,chapter:0}, {...end,chapter:2},
    {...end,block:-1},{...end,block:3},{...end,block:1.5},{...end,fraction:NaN},
    {...end,fraction:Infinity},{...end,fraction:1.1},{...end,finished:'true'},
    {...end,seenCount:0},{...end,seenCount:2},{...end,seenCount:1.1},{...end,fraction:0.9}]) {
    assert.throws(() => db.passes.progress(a.owner,book,data));
  }
  assert.throws(() => db.passes.save(a.owner,book,'true'));
  assert.throws(() => db.passes.save('no-owner',book,true));
  publish(db,a.owner,{bookId:book,chapterTitle:'新的一页'});
  db.passes.progress(a.owner,book,end);
  const row = db.passes.profile(a.owner).books[0];
  assert.equal(row.finished,true);
  assert.equal(row.seenCount,1);
  assert.equal(row.count,2);
  assert.equal(row.chapter,1);
  assert.throws(() => db.passes.progress(a.owner,book,{...end,chapter:2}));
  assert.throws(() => db.passes.progress(a.owner,book,{...end,seenCount:2}));
  db.passes.progress(a.owner,book,{...end,chapter:2,seenCount:2});
  assert.equal(db.passes.profile(a.owner).books[0].seenCount,2);
  assert.throws(() => db.passes.progress(a.owner,book,end));
  db.passes.progress(a.owner,book,{...end,block:1,fraction:0.5,seenCount:2});
  assert.equal(db.passes.profile(a.owner).books[0].finished,true);
});

test('最近阅读优先，收藏其他作品不改变阅读顺序', t => {
  const {db} = setup(t), a = db.passes.identify('');
  const first = publish(db,a.owner), second = publish(db,a.owner,{title:'第二本测试作品'});
  db.passes.progress(a.owner,first,end);
  db.passes.progress(a.owner,second,end);
  db.passes.save(a.owner,first,true);
  assert.deepEqual(db.passes.profile(a.owner).books.map(x=>x.id),[second,first]);
  db.passes.progress(a.owner,first,end);
  assert.deepEqual(db.passes.profile(a.owner).books.map(x=>x.id),[first,second]);
});

test('旧投稿尚未迁移也不能被切换丢弃，跨车票重置不能改变接续码或会话', t => {
  const {db} = setup(t), a = db.passes.identify(''), b = db.passes.identify('');
  const code = db.passes.issue(a.owner,false,a.cookie).code;
  const legacy = secret();
  db.submit(hash(legacy),draft);
  assert.throws(() => db.passes.restore(legacy,code));
  const migrated = db.passes.identify(legacy);
  assert.equal(migrated.owner,hash(legacy));
  assert.equal(db.mine(migrated.owner).length,1);
  assert.throws(() => db.passes.issue(b.owner,false,a.cookie));
  assert.equal(db.passes.profile(b.owner).secured,false);
  assert.throws(() => db.passes.issue(a.owner,true,b.cookie));
  assert.equal(db.passes.identify(a.cookie).id,a.id);
  assert.equal(db.passes.identify(b.cookie).id,b.id);
  assert.equal(db.passes.identify(db.passes.restore('',code).cookie).id,a.id);
  for (const raw of ['',null,'invalid',{},'a'.repeat(200)]) {
    assert.throws(() => db.passes.logout(raw));
    const fresh = db.passes.identify(raw);
    assert.match(fresh.cookie,/^[A-Za-z0-9_-]{43}$/);
  }
});

test('带旧版本的进度不能覆盖另一台设备的较新书签，完结与追平独立', t=>{
  const f = setup(t), {db} = f, a = db.passes.identify(''), id = publish(db,a.owner);
  const revision = db.passes.progress(a.owner,id,{...end,revision:0});
  assert.throws(()=>db.passes.progress(a.owner,id,{...end,finished:false,revision:0}),{status:409});
  assert.equal(db.passes.profile(a.owner).books[0].complete,false);
  db.setComplete(a.owner,id,true);
  assert.equal(f.restart().passes.profile(a.owner).books[0].complete,true);
  assert.equal(f.db.mine(a.owner)[0].complete,1);
  assert.ok(f.db.passes.progress(a.owner,id,{...end,finished:false,revision})>revision);
});

test('快速刷新重复提交同一位置时复用版本，旧页的不同位置继续拒绝', t=>{
  const {db}=setup(t);
  const id=publish(db,'writer');
  const {owner}=db.passes.identify();
  const start={chapter:1,block:0,fraction:0,finished:false,seenCount:1,revision:0};
  const first=db.passes.progress(owner,id,start);
  assert.equal(db.passes.progress(owner,id,start),first);
  assert.throws(()=>db.passes.progress(owner,id,{...start,block:1}),{status:409});
  const second=db.passes.progress(owner,id,{...end,revision:first});
  assert.equal(db.passes.progress(owner,id,{...end,revision:first}),second);
  assert.throws(()=>db.passes.progress(owner,id,start),{status:409});
});

test('扫码只同步指定书的进度，码单次使用、可取消，旧页面不能回写，解除后互不影响',t=>{
  const {db}=setup(t), p=db.passes;
  const a=p.identify().owner,b=p.identify().owner,c=p.identify().owner;
  const id=publish(db,'甲'), other=publish(db,'乙',{title:'另一条河'});
  p.save(a,id,true);p.save(a,other,true);
  const data={chapter:1,block:1,fraction:0.42,finished:false,seenCount:1};
  const rev=p.progress(a,id,data);
  const cancelled=p.startReading(a,id,rev);
  p.cancelReading(a,cancelled);
  assert.throws(()=>p.joinReading(b,cancelled),/失效/);
  const old=p.startReading(a,id,rev),code=p.startReading(a,id,rev);
  assert.throws(()=>p.joinReading(b,old),/失效/);
  assert.equal(p.inspectReading(b,code).block,1);
  assert.equal(p.profile(b).books.length,0);
  p.joinReading(b,code);
  assert.throws(()=>p.joinReading(c,code),/失效/);
  const profile=p.profile(b);
  assert.equal(profile.books.length,1);
  assert.equal(profile.books[0].saved,false);
  assert.equal(profile.books[0].fraction,0.42);
  p.progress(b,id,end);
  assert.equal(p.profile(a).books[0].finished,true);
  assert.throws(()=>p.progress(a,id,{...data,revision:rev}),/其他页面/);
  p.stopReading(b,id);
  p.progress(a,id,data);
  assert.equal(p.profile(b).books[0].finished,true);
  assert.equal(p.paired(a,id),false);
});

test('二维码过期拒绝接续，重新配对后旧手机不能影响电脑',t=>{
  const {db,path}=setup(t), p=db.passes;
  const a=p.identify().owner,b=p.identify().owner,c=p.identify().owner;
  const id=publish(db,'甲'),rev=p.progress(a,id,end);
  const expired=p.startReading(a,id,rev);
  const sql=new DatabaseSync(join(path,'station.sqlite'));
  sql.exec('UPDATE reading_codes SET expires=0');
  sql.close();
  assert.throws(()=>p.joinReading(b,expired),/失效/);
  p.joinReading(b,p.startReading(a,id,rev));
  p.joinReading(c,p.startReading(a,id,rev));
  assert.equal(p.paired(b,id),false);
  p.progress(b,id,{...end,block:1,finished:false});
  assert.equal(p.profile(a).books[0].block,2);
  assert.equal(p.profile(c).books[0].block,2);
});
