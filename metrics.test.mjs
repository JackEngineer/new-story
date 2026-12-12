import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { openStore } from './store.mjs';

function sample(t) {
  const dir=mkdtempSync(join(tmpdir(),'station-stats-'));
  const db=openStore(dir);
  t.after(()=>{ db.close(); rmSync(dir,{recursive:true,force:true}); });
  const publish=(author,owner=author)=>{
    const item=db.submit(owner,{title:'候车室 '+author,author,chapterTitle:'潮水',cover:'city',consent:true,
      text:'虚构的金色月台在清晨醒来。'});
    db.review('submissions',item.id,{action:'approve'});
    return item.id;
  };
  const books=['甲','乙','丙','丁'].map(name=>publish(name));
  const pen=publish('新笔名','甲');
  const date=day=>'2026-03-'+String(day).padStart(2,'0');
  const record=(owner,day,event,bookId='',variant='B',kind='human',chapter=0)=>
    db.metrics.log({owner,day:date(day),event,bookId,variant,kind,chapter});
  const report=(asOf=12)=>db.metrics.report({from:date(1),to:date(10),asOf:date(asOf)});
  return {record,report,db,dir,books,pen};
}

test('只计首日有效、随后七个自然日内主动回站且换作者的成熟真人',t=>{
  const {record,report,books:[a,b,c],pen}=sample(t);
  function visit(owner,day,book,variant='B',kind) {
    for (const event of ['home','enter','effective']) record(owner,day,event,event==='home'?'':book,variant,kind);
  }
  for (const name of ['跨作者','重读','换笔名','第八天','同日两本','没回来']) visit(name,1,a);
  visit('跨作者',8,b);
  visit('跨作者',8,b);
  visit('重读',2,a);
  visit('换笔名',2,pen);
  visit('第八天',9,b);
  visit('同日两本',1,b);
  visit('同日两本',2,b);
  visit('尚未成熟',5,a,'A');
  visit('尚未成熟',6,c,'A');
  record('次日才读',1,'home');
  visit('次日才读',2,b);
  visit('次日才读',3,c);
  visit('模拟旅伴',1,a,'B','agent');
  visit('模拟旅伴',2,c,'B','agent');
  const {overall,groups,agents}=report();
  assert.deepEqual(overall.crossAuthor,{numerator:1,denominator:6});
  assert.deepEqual(overall.nextDay,{numerator:5,denominator:8});
  assert.equal(overall.home,8);
  assert.equal(overall.effective,8);
  assert.equal(agents.enter,1);
  assert.equal(groups.A.home,1);
  assert.equal(groups.B.home,7);
  assert.deepEqual(report(8).overall.crossAuthor,{numerator:0,denominator:0});
  assert.deepEqual(report(9).overall.crossAuthor,{numerator:1,denominator:6});
  assert.deepEqual(report(13).overall.crossAuthor,{numerator:2,denominator:7});
});

test('漏斗按人去重、顺序与回访归因，统计库不保存车票、笔名与内容',t=>{
  const {record,report,dir,books:[a,b]}=sample(t);
  const actor='此处为虚构车票身份';
  for (const event of ['home','letter','unseal','swap','enter','effective','save','follow','note','share','replied']) {
    for (let repeat=0;repeat<2;repeat++) record(actor,1,event,event==='home'?'':a);
  }
  record(actor,1,'chapter',a,'B','human',1);
  record(actor,2,'home');
  record('新客',1,'arrival',b);
  record('新客',1,'enter',b);
  record('新客',1,'effective',b);
  record('新客',1,'home');
  record('老客',1,'home');
  record('老客',2,'arrival',a);
  record('老客',2,'enter',a);
  record('只看纸条',1,'arrival',a);
  record('只看纸条',1,'enter',b);
  const result=report().overall;
  assert.deepEqual(result.homeToRead,{numerator:2,denominator:3});
  assert.deepEqual(result.readToEffective,{numerator:2,denominator:4});
  assert.deepEqual(result.engaged,{numerator:1,denominator:2});
  for(const key of ['letter','unseal','swap','save','follow','note','share','newFromShare','replyReturn']) assert.equal(result[key],1,key);
  assert.equal(result.chapters[0].readers,1);
  const sql=new DatabaseSync(join(dir,'station.sqlite'),{readOnly:true});
  const rows=sql.prepare('SELECT * FROM station_events').all();
  sql.close();
  assert.doesNotMatch(JSON.stringify(rows),/虚构|车票|笔名|金色|候车室|甲|乙/);
  const output=execFileSync(process.execPath,['stats.mjs','--from','2026-03-01','--to','2026-03-10','--json'],
    {encoding:'utf8',env:{...process.env,STORY_DATA:dir}});
  assert.equal(JSON.parse(output).overall.newFromShare,1);
});

test('分享后回首页再进同一本可归因，缺少正文进入的有效事件不抢占去重位',t=>{
  const {record,report,books:[a,b]}=sample(t);
  record('分享',1,'arrival',a);
  record('分享',1,'enter',a);
  record('分享',1,'home');
  record('分享',1,'enter',a);
  record('分享',1,'effective',a);
  record('分享',2,'effective',b);
  record('分享',2,'enter',b);
  record('分享',2,'effective',b);
  record('缺失入口',1,'home');
  record('缺失入口',1,'effective',a);
  record('缺失入口',2,'enter',b);
  record('缺失入口',2,'effective',b);
  const {overall}=report();
  assert.deepEqual(overall.homeToRead,{numerator:2,denominator:2});
  assert.deepEqual(overall.crossAuthor,{numerator:1,denominator:1});
});
