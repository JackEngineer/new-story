import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { openStore, Problem } from './store.mjs';

export const defaultData = fileURLToPath(new URL('../.新故事/共读站', import.meta.url));
export const defaultPort = 4367;
const file = fileURLToPath(import.meta.url);

export function stationOrigin(origin,shelf) {
  if (origin===undefined) return undefined;
  let parsed;
  try { parsed = new URL(origin); } catch {}
  if (!parsed || parsed.protocol!=='https:' || parsed.origin!==origin) {
    throw new Problem(400,'STORY_ORIGIN 必须是单一 HTTPS 来源，不含路径、凭证、查询或片段。');
  }
  if (shelf!==undefined) throw new Problem(400,'公开站点不能配置 STORY_SHELF。');
  return origin;
}

if (resolve(process.argv[1] || '') === file) {
  const [command, name] = process.argv.slice(2);
  let db;
  try {
    const port = Number(process.env.STORY_PORT || defaultPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Problem(400,'请检查端口。');
    const origin = stationOrigin(process.env.STORY_ORIGIN,process.env.STORY_SHELF);
    db = openStore(process.env.STORY_DATA || defaultData);
    if (command === 'editor') {
      const link = (origin || 'http://127.0.0.1:' + port) + '/enter#' + db.ticket();
      if (name === '--open' && process.platform === 'darwin') execFileSync('/usr/bin/open', [link]);
      else console.log('请打开以下一次性链接，五分钟内有效。\n' + link);
    } else if (command === 'issue' && name) {
      console.log('请仅交给对应的 AI 旅伴，此通行证只显示一次。\n' + db.issueAgent(name));
    } else if (command === 'revoke' && name) {
      console.log(db.revokeAgent(name) ? '通行证已撤销。' : '未找到该旅伴。');
    } else throw new Problem(400,'用法  node access.mjs editor | issue 名字 | revoke 名字');
  } catch (e) {
    console.error(e instanceof Problem ? e.message : '操作失败，请检查本机数据目录。');
    process.exitCode = 1;
  } finally { db?.close(); }
}
