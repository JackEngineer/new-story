import { planScenes } from './cues.mjs';
import { open, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleFile = fileURLToPath(import.meta.url);
const projectDir = dirname(moduleFile);
const usage = '用法：node build.mjs --title 书名 --out 外部路径/reader.html 文件1.md 文件2.md';

export function parseChapter(markdown) {
  const lines = markdown.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').split('\n');
  const volume = /^#[\t ]+(第[0-9零〇一二三四五六七八九十百千万两]+卷(?:(?:[\t ]*[：:][\t ]*|[\t ]+)\S.*)?)$/u.exec(lines[0].trimEnd());
  const start = volume ? lines.findIndex((line, i) => i > 0 && line.trim()) : 0;
  const match = /^#[\t ]+(第[0-9零〇一二三四五六七八九十百千万两]+章)(?:[\t ]*[：:][\t ]*|[\t ]+)(.+)$/u.exec(lines[start]);
  if (!match) throw new Error('章节首行需要包含章序和章名。');
  const title = match[2].replace(/\s*(?:（v\d+(?:\.\d+)*）|\(v\d+(?:\.\d+)*\))\s*$/iu, '').trim();
  const paragraphs = lines.slice(start + 1).join('\n').split(/\n[\t ]*\n/gu).map(text => text.trim()).filter(Boolean);
  if (!title) throw new Error('章节缺少章名。');
  if (!paragraphs.length) throw new Error('章节正文不能为空。');
  const chapter = { heading: match[1], title, paragraphs };
  if (volume) chapter.volume = volume[1];
  return chapter;
}

export function scriptJSON(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/gu, character => ({
    '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029',
  })[character]);
}

export function renderBook(book, { template, style, scene, reader }) {
  const json = scriptJSON(book);
  const values = new Map([
    ['<!--BOOK-->', json], ['<!--STYLE-->', style], ['<!--SCENE-->', scene], ['<!--READER-->', reader],
  ]);
  for (const marker of values.keys()) {
    if (template.split(marker).length !== 2) throw new Error('阅读器模板占位符缺失或重复。');
  }
  return template.replace(/<!--(?:BOOK|STYLE|SCENE|READER)-->/gu, marker => values.get(marker));
}

export function within(directory, target) {
  const path = relative(directory, target);
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

export async function readChapter(file, index) {
  if (typeof file !== 'string' || extname(file).toLowerCase() !== '.md') throw new Error('输入文件必须是 Markdown 文件。');
  let markdown;
  let handle;
  try {
    handle = await open(file, 'r');
    if (!(await handle.stat()).isFile()) throw new Error();
    markdown = new TextDecoder('utf-8', { fatal: true }).decode(await handle.readFile());
  } catch {
    throw new Error(`第 ${index + 1} 个章节无法作为 UTF-8 Markdown 文件读取。`);
  } finally {
    await handle?.close();
  }
  return parseChapter(markdown);
}

export async function readTemplate(name, root = projectDir) {
  const template = await readFile(resolve(root, name), 'utf8');
  if (!template.includes('<!--LOGO-->')) return template;
  const logo = await readFile(resolve(root, 'logo.svg'), 'utf8');
  return template.replace('<!--LOGO-->', () => logo.trim());
}

export async function readerAssets(root = projectDir) {
  const [template, style, motion, worlds, scene, reader] = await Promise.all([
    readTemplate('template.html', root),
    ...['reader.css', 'motion.js', 'worlds.js', 'scene.js', 'reader.js']
      .map(file => readFile(resolve(root, file), 'utf8')),
  ]);
  return { template, style, scene: [motion, worlds, scene].join('\n'), reader };
}

export async function buildBook({ title, out, files, assetsDir = projectDir }) {
  if (typeof title !== 'string' || !title.trim() || typeof out !== 'string' || !out || !Array.isArray(files) || !files.length) {
    throw new Error(usage);
  }
  const requested = resolve(out);
  const [project, assetRoot, outputParent] = await Promise.all(
    [projectDir, assetsDir, dirname(requested)].map(dir => realpath(dir)),
  ).catch(() => {
    throw new Error('输出目录或阅读器资源目录不可用。');
  });
  if ([project, assetRoot].some(root => within(root, requested) || within(root, outputParent))) {
    throw new Error('项目目录内不能保存成品，请选择仓库外的目录。');
  }
  const output = resolve(outputParent, basename(requested));

  const chapters = [];
  for (const [index, file] of files.entries()) {
    const chapter = await readChapter(file, index);
    chapters.push({ ...chapter, ...planScenes(chapter) });
  }

  let html;
  try {
    html = renderBook({ title: title.trim(), chapters }, await readerAssets(assetRoot));
  } catch {
    throw new Error('阅读器资源不可用或模板占位符不完整。');
  }
  try {
    await writeFile(output, html, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  } catch {
    throw new Error('无法创建成品，请确认输出文件不存在且目录可写。');
  }
  return { chapters: chapters.length };
}

export async function main(argv = process.argv.slice(2)) {
  const options = { files: [] };
  let positional = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!positional && arg === '--') {
      positional = true;
    } else if (!positional && (arg === '--title' || arg === '--out')) {
      const key = arg.slice(2);
      const value = argv[++index];
      if (options[key] !== undefined || !value || value.startsWith('--')) throw new Error(usage);
      options[key] = value;
    } else if (!positional && arg.startsWith('-')) {
      throw new Error(usage);
    } else {
      options.files.push(arg);
    }
  }
  return buildBook(options);
}

const invokedFile = process.argv[1] ? await realpath(resolve(process.argv[1])).catch(() => null) : null;
if (invokedFile === moduleFile) {
  main().then(result => {
    console.log(`已生成阅读器，共 ${result.chapters} 章。`);
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
