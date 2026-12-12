import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { defaultData } from './access.mjs';
import { report } from './metrics.mjs';

const args=process.argv.slice(2);
function options() {
  const result={};
  for (let i=0;i<args.length;i++) {
    const key=args[i];
    if (key==='--json') continue;
    if (!['--from','--to'].includes(key) || !args[i+1]) throw new Error('用法为 node stats.mjs [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--json]');
    result[key.slice(2)]=args[++i];
  }
  return result;
}
const ratio=({numerator:n,denominator:d})=>d?n+' / '+d+'（'+(100*n/d).toFixed(1)+'%）':'0 / 0（暂无样本）';
function show(result) {
  console.log('北京时间 '+result.from+' 至 '+result.to+'，观察至 '+result.asOf);
  const rows = Object.entries({真人合计:result.overall,A组:result.groups.A,B组:result.groups.B});
  const labels={home:'首页访客',letter:'来信曝光',unseal:'拆信',swap:'换信',enter:'进入正文',effective:'有效阅读',
    chapter:'完成章节',save:'收藏',follow:'追更',note:'提交纸条',replied:'收到回信',replyReturn:'收信后再访',
    share:'创建分享',arrival:'打开分享页',newFromShare:'分享带来新读者',homeToRead:'首页进入正文',readToEffective:'正文有效阅读',
    engaged:'有效读者留言或分享',nextDay:'次日回访',crossAuthor:'七日跨作者回访'};
  console.table(Object.entries(labels).map(([key,name])=>({指标:name,...Object.fromEntries(rows.map(([label,group])=>
    [label,typeof group[key]==='number'?group[key]:ratio(group[key])]))})));
  console.log('已验证身份的 AI 旅伴单列，读书 '+result.agents.enter+' 位，提交纸条 '+result.agents.note+' 位。');
  if (result.overall.chapters.length) console.table(result.overall.chapters.map(c=>({作品编号:c.bookId,章:c.chapter,完成人数:c.readers})));
}
let db;
try {
  const period=options();
  db=new DatabaseSync(join(process.env.STORY_DATA||defaultData,'station.sqlite'),{readOnly:true});
  const result=report(db,period);
  if (args.includes('--json')) console.log(JSON.stringify(result,null,2));
  else show(result);
} catch (error) {
  console.error(error.code?'找不到统计数据，请核对 STORY_DATA，并先启动新版车站。':error.message);
  process.exitCode=1;
} finally {db?.close();}
