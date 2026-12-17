// 本机定稿目录。章节按章号识别，文件名、章名和版本可以变。
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { parseChapter, within } from './build.mjs';

export const digest = value => createHash('sha256').update(value).digest('hex');

function ordinal(n) {
  const digits = '零一二三四五六七八九';
  let name = '', zero = false;
  for (let i = 3; i >= 0; i--) {
    const d = Math.floor(n / 10 ** i) % 10;
    if (!d) { zero = !!name; continue; }
    if (zero) name += '零';
    if (!(i === 1 && d === 1 && !name)) name += digits[d];
    name += ['', '十', '百', '千'][i];
    zero = false;
  }
  return name;
}

function validNumber(text, number) {
  const s = text.normalize('NFKC').replaceAll('两', '二').replaceAll('〇', '零');
  return (/^\d+$/.test(s) && Number(s) === number) || s === ordinal(number);
}

// 只读取目录内的常规文件，拒绝软链接和写入未完成的文件。
export async function stableRead(file, limit) {
  if (await realpath(file) !== file || !(await lstat(file)).isFile()) throw Error('文件路径或类型有误');
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const a = await handle.stat();
    if (!a.isFile() || a.nlink !== 1 || a.size < 1 || a.size > limit) throw Error('文件为空、过大或有多个链接');
    const bytes = await handle.readFile();
    const b = await lstat(file);
    if (a.ino !== b.ino || a.ctimeMs !== b.ctimeMs || bytes.length !== a.size) throw Error('文件仍在写入');
    return {bytes, mtime:a.mtimeMs, hash:digest(bytes)};
  } finally { await handle.close(); }
}

// 保留原图，预读尺寸让浏览器在延迟加载时也能先留出准确高度。
function dimensions(bytes, ext) {
  if (ext === '.png' && bytes.length >= 45 && bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a' &&
      bytes.toString('ascii',12,16) === 'IHDR' && bytes.subarray(-8,-4).toString('ascii') === 'IEND') {
    return {width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),type:'png'};
  }
  if (['.jpg','.jpeg'].includes(ext) && bytes.length > 12 && bytes.readUInt16BE() === 0xffd8 &&
      bytes.readUInt16BE(bytes.length-2) === 0xffd9) {
    for (let i=2; i+9<bytes.length && bytes[i]===0xff;) {
      const marker=bytes[i+1], size=bytes.readUInt16BE(i+2);
      if (size<2 || i+2+size>bytes.length || marker===0xda) break;
      if ([0xc0,0xc1,0xc2].includes(marker) && size>=8) {
        return {width:bytes.readUInt16BE(i+7),height:bytes.readUInt16BE(i+5),type:'jpeg'};
      }
      i+=size+2;
    }
  }
  throw Error('插画格式有误，请使用完整的 JPEG 或 PNG');
}

async function illustration(config, path, assets) {
  if (!config.art || !path || /^(?:[a-z]+:|\/)|[\\?#\0]/i.test(path)) throw Error('插画须使用本机相对路径');
  const file=resolve(config.source,path);
  if (!within(config.art,file)) throw Error('插画超出指定目录');
  if (assets.has(file)) return assets.get(file);
  const {bytes,hash,mtime}=await stableRead(file,24*1024*1024);
  const {width,height,type}=dimensions(bytes,extname(file).toLowerCase());
  if (!width || !height || width*height>50_000_000) throw Error('插画尺寸有误');
  const info={file,mtime,image:{hash,width,height,type}};
  assets.set(file,info);
  return info;
}

async function readPart(config, entry, assets) {
  const {number,name,version}=entry;
  const {bytes,mtime,hash}=await stableRead(join(config.source,name),320000);
  const text=new TextDecoder('utf8',{fatal:true}).decode(bytes);
  const part=parseChapter(text);
  if (!validNumber(part.heading.slice(1,-1),number)) throw Error('文件名与正文的章号不符');
  const header=text.split(/\r?\n/).find(line=>/^#\s+第.+章/.test(line));
  const declared=/[（(]v(\d+(?:\.\d+)*)[）)]\s*$/i.exec(header)?.[1];
  if (declared && declared!==version) throw Error('文件名与正文的版本不符');
  if ([...part.title].length>56 || /[\t\u2028\u2029]/.test(part.title)) throw Error('章名格式有误或超过 56 字');
  const paragraphs=[], images=[];
  let latest=mtime;
  for (const [i,p] of part.paragraphs.entries()) {
    // 仅可排除已人工核对过的重复章名，正文有一字变化就停止匹配。
    if (i===0 && /^#\s+第\S+章/.test(p) && config.omitHeading?.[number]===digest(p)) continue;
    const ref=/^!\[([^\]\n]*)\]\(([^\n]+)\)$/u.exec(p);
    if (ref) {
      if (ref[1].length>200 || /\/Users\/|file:\/\/|https?:\/\/|<!--|[\u0000-\u001f]/i.test(ref[1]))
        throw Error('请为插画填写简短的描述，去掉路径和内部标记');
      const {image,mtime}=await illustration(config,ref[2],assets);
      latest=Math.max(latest,mtime);
      images.push({...image,after:paragraphs.length,alt:ref[1].trim() || '章节插图'});
      continue;
    }
    if (/^#{1,6}\s|^---|<!--|!\[|<img\b|\/Users\/|file:\/\/|\[\[|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/imu.test(p))
      throw Error('有重复标题、内部标记或未识别的图片，请检查第 '+(i+1)+' 段');
    paragraphs.push(p);
  }
  const body=paragraphs.join('\n\n');
  if ([...body].length<10 || [...body].length>50000) throw Error('正文应为 10 至 50000 字');
  const stamp=digest(JSON.stringify([name,hash,images]));
  return {number,version,title:part.title,volume:part.volume,paragraphs,images,latest,stamp};
}

export async function scanManuscript(config) {
  const list=await readdir(config.source,{withFileTypes:true});
  const entries=[], assets=new Map();
  for (const f of list) {
    if (f.name.startsWith('.') || !/\.md$/i.test(f.name)) continue;
    const match=/^第(\d{1,4})章_.+_v(\d+(?:\.\d+)*)\.md$/u.exec(f.name);
    if (!f.isFile() || !match || !Number(match[1])) throw Error('正式稿目录内有无法识别的 Markdown 文件或链接');
    entries.push({name:f.name,number:Number(match[1]),version:match[2]});
  }
  entries.sort((a,b)=>a.number-b.number);
  if (!entries.length) throw Error('找不到正式稿，保留现有章节');
  const chapters=[];
  for (const [i,entry] of entries.entries()) {
    if (entry.number<=i) throw Error('第 '+entry.number+' 章存在多个版本，请先归档旧版');
    if (entry.number!==i+1) throw Error('缺少第 '+(i+1)+' 章，保留现有章节');
    try { chapters.push(await readPart(config,entry,assets)); }
    catch (e) { throw Error('第 '+entry.number+' 章无法同步，'+(e.code || e.message)); }
  }
  return {chapters,assets};
}

// 进度以一开始的段号为准，0 为章首。纸条只允许回到能精确识别的段落。
export function positions(before, after) {
  const index = lines => {
    const result=new Map();
    lines.forEach((text,i)=>result.set(text,result.has(text) ? 0 : i+1));
    return result;
  };
  const old=index(before), current=index(after);
  function exact(n) {
    const text=before[n-1];
    return old.get(text)===n ? current.get(text) || 0 : 0;
  }
  function bookmark(n) {
    if (n===0 || exact(n)) return n===0 ? 0 : exact(n);
    const text=before[n-1];
    const candidates=[];
    // 拆段、并段或小幅润色时，优先找仍保留原段首尾的唯一候选。
    const prefix=text.slice(0,14), suffix=text.slice(-14);
    after.forEach((line,i)=>{
      if (line===text || (text.length>=14 && (line.includes(prefix) || line.includes(suffix)))) candidates.push(i+1);
    });
    if (candidates.length===1) return candidates[0];
    let a=n-1, b=n+1;
    while (a>0 && !exact(a)) a--;
    while (b<=before.length && !exact(b)) b++;
    const start=exact(a), end=exact(b) || (after.length+1);
    const target=start<end ? start+(n-a)*(end-start)/(b-a) : n;
    if (candidates.length) return candidates.reduce((x,y)=>Math.abs(x-target)<=Math.abs(y-target) ? x : y);
    return Math.max(1,Math.min(after.length,Math.round(target)));
  }
  return {exact,bookmark};
}
