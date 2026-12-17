// 只在定稿机上编码，读者请求不执行转码。
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {hash} from './store.mjs';

const run=promisify(execFile);
export async function previews(encoder,file,width){
  const results=[];
  for(const size of [480,800,1120]){
    if(size>=width) continue;
    const {stdout}=await run(encoder,['-quiet','-q','80','-resize',String(size),'0','-metadata','none','-o','-','--',file],
      {encoding:'buffer',maxBuffer:8388608,timeout:60000});
    results.push({size,digest:hash(stdout),data:stdout});
  }
  return results;
}
