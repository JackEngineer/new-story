import files, { lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readChapter, readerAssets, readTemplate, renderBook, scriptJSON, within } from './build.mjs';
import { planScenes } from './cues.mjs';

const file = fileURLToPath(import.meta.url);
const root = dirname(file);
const asset = name => readFile(join(root, name), 'utf8');
const marker = '<!-- new-story:library -->';

async function readJSON(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new Error('请检查书架或短篇文件的路径和 JSON 格式。');
  }
}

async function chapterFile(dir, file, index) {
  if (!file.includes('*')) return resolve(dir, file);
  const match = /^([^*]+_v)\*\.md$/u.exec(basename(file));
  if (!match || dirname(file).includes('*')) throw new Error('只支持在文件名末尾用 _v*.md 匹配版本。');
  const folder = resolve(dir, dirname(file));
  const entries = await files.readdir(folder, { withFileTypes: true });
  const versions = entries.filter(entry => entry.isFile() && entry.name.startsWith(match[1])
    && /^\d+(?:\.\d+)*\.md$/u.test(entry.name.slice(match[1].length)));
  if (!versions.length) throw new Error(`第 ${index + 1} 章找不到正式版本。`);
  if (versions.length > 1) throw new Error(`第 ${index + 1} 章有多个版本，请指定完整文件名。`);
  return join(folder, versions[0].name);
}

async function prepareBook(dir, spec) {
  const { id, title, world = 'mountain', fallback, chapters: input } = spec;
  if (typeof title !== 'string' || !title.trim()) throw new Error('请填写书名。');
  if (!['mountain', 'harbor', 'city'].includes(world)) throw new Error('未知的书籍景观。');
  if (!Array.isArray(input) || !input.length) throw new Error('每本书至少需要一章。');
  const chapters = [];
  const headings = new Set();
  for (const [index, entry] of input.entries()) {
    const part = typeof entry === 'string' ? { file: entry } : entry;
    if (typeof part?.file !== 'string' || Object.keys(part).some(k => !['file', 'scene', 'cues'].includes(k))) {
      throw new Error(`请检查第 ${index + 1} 章的文件和情境配置。`);
    }
    const chapter = await readChapter(await chapterFile(dir, part.file, index), index);
    const heading = chapter.heading.replace(/^第0+/, '第');
    if (headings.has(heading)) throw new Error(`第 ${index + 1} 个文件的章序重复。`);
    headings.add(heading);
    try {
      const options = {};
      if (fallback !== undefined) options.fallback = fallback;
      if (part.scene !== undefined) options.scene = part.scene;
      if (part.cues !== undefined) options.cues = part.cues;
      chapters.push({ ...chapter, ...planScenes(chapter, options) });
    } catch (error) {
      throw new Error(`第 ${index + 1} 章：${error.message}`);
    }
  }
  return { id, title: title.trim(), world, chapters };
}

function validateExtras({ stories, openings }) {
  const strings = values => Array.isArray(values) && values.length && values.every(v => typeof v === 'string');
  const validIndex = (i, list) => Number.isInteger(i) && i >= 0 && i < list.length;
  if (!Array.isArray(stories) || !Array.isArray(openings) || stories.length !== openings.length) {
    throw new Error('短篇与开场须一一对应。');
  }
  for (const [i, story] of stories.entries()) {
    const start = openings[i];
    if (!story || !start || !strings(story.text) || !strings(story.quote) || !strings(start.title)
      || !strings([story.title, story.agent, story.note, story.mark, story.hint, start.place, start.time, start.detail])
      || !validIndex(story.line, story.text) || !validIndex(story.next, stories)
      || !Array.isArray(start.choices) || !start.choices.length
      || !start.choices.every(pair => Array.isArray(pair) && typeof pair[0] === 'string' && validIndex(pair[1], stories))) {
      throw new Error(`请检查第 ${i + 1} 个短篇及其开场选项。`);
    }
  }
}

export async function homepage(books, extras, community, measure='') {
  const [template, home, motion, station, covers, gallery, styles] = await Promise.all([
    readTemplate('home.html'),
    ...['home.js', 'motion.js', 'station.js', 'covers.js', 'gallery.js', 'gallery.css'].map(asset),
  ]);
  const data = { books, stories: extras.stories ?? [], openings: extras.openings ?? [], community };
  validateExtras(data);
  const coversAllowed = new Set(['mountain', 'harbor', 'city', 'train', 'clock', 'tide']);
  for (const item of [...books, ...data.stories]) {
    if (item.cover !== undefined && !coversAllowed.has(item.cover)) throw new Error('未知的书籍封面。');
  }
  const [css, script, letterCss, letter] = community
    ? await Promise.all(['club.css','club.js','letter.css','letter.js'].map(asset)) : ['', '', '', ''];
  return template.replace('/*GALLERY*/', () => styles + css + letterCss)
    .replace('/*HOME*/', () => [covers, gallery, home, measure, script, letter].join('\n'))
    .replace('/*SCENE*/', () => motion + '\n' + station)
    .replace('<!--SHELF-->', () => scriptJSON(data));
}

function shelfEntry(book,spec) {
  const { id, title, chapters, world } = book;
  const intro = spec.intro ?? chapters[0].paragraphs[0].replaceAll('**', '');
  if (typeof intro !== 'string') throw new Error('书籍简介应为文本。');
  const entry = { id, title, world, cover: spec.cover, count: chapters.length,
    intro: intro.length > 78 ? intro.slice(0, 77) + '…' : intro };
  if (spec.preview === true) {
    const first = chapters[0];
    const text = first.paragraphs.slice(0, 2).join('\n').replaceAll('**', '');
    const chars = Array.from(text);
    entry.preview = {
      heading: [first.heading, first.title].filter(Boolean).join(' '),
      text: chars.length > 120 ? chars.slice(0, 119).join('') + '…' : text,
    };
  }
  return entry;
}

export async function privateShelf(config) {
  const dir = dirname(resolve(config));
  const {books,extras} = await readJSON(config);
  const novels = new Map();
  const entries = [];
  for (const spec of books) {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(spec.id) || spec.id === 'index' || spec.id.startsWith('ns-') || novels.has(spec.id)) {
      throw new Error('私人书架标识无效、重复或使用了站内保留的 ns- 前缀。');
    }
    const book = await prepareBook(dir,spec);
    novels.set(book.id,book);
    entries.push({ ...shelfEntry(book,spec), private:true });
  }
  return { novels, entries, extras:extras ? await readJSON(resolve(dir,extras)) : {} };
}

async function checkTarget(path) {
  try {
    if ((await lstat(path)).isFile() && (await readFile(path, 'utf8')).endsWith(marker)) return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  throw new Error('目标位置已有其他文件，请另选输出目录或书籍标识。');
}

export async function updateLibrary(config) {
  if (!config) throw new Error('用法：node library.mjs 书架.json');
  const dir = dirname(resolve(config));
  const { output, books, extras } = await readJSON(config);
  if (typeof output !== 'string' || !output || !Array.isArray(books) || !books.length) {
    throw new Error('请指定输出目录并列出书籍。');
  }
  const dest = await realpath(resolve(dir, output));
  if (within(await realpath(root), dest)) throw new Error('请将成品放在项目目录外。');
  const ids = new Set(['index']);
  for (const book of books) {
    if (typeof book?.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(book.id) || ids.has(book.id)) {
      throw new Error('书籍标识应以小写字母开头，只含小写字母、数字和连字符。不能使用 index 或重复标识。');
    }
    ids.add(book.id);
  }
  const pages = [...ids].map(id => id + '.html');
  const assets = await readerAssets();
  const staging = await mkdtemp(join(dest, '.new-story-'));
  const write = (id, html) => writeFile(join(staging, id + '.html'), html + marker, { mode: 0o600, flag: 'wx' });
  const shelf = [];
  const replaced = [];
  let keepBackups = false;
  try {
    for (const [index, spec] of books.entries()) {
      let book;
      try {
        book = await prepareBook(dir, spec);
      } catch (error) {
        throw new Error(`第 ${index + 1} 本书：${error.message}`);
      }
      await write(book.id, renderBook(book, assets));
      shelf.push(shelfEntry(book,spec));
    }
    await write('index', await homepage(shelf, extras ? await readJSON(resolve(dir, extras)) : {}));
    const backups = new Map();
    for (const name of pages) {
      const path = join(dest, name);
      if (await checkTarget(path)) {
        const backup = join(staging, name + '.previous');
        await files.link(path, backup);
        backups.set(path, backup);
      }
    }
    for (const name of pages.reverse()) {
      const path = join(dest, name);
      await files.rename(join(staging, name), path);
      replaced.push({ path, backup: backups.get(path) });
    }
  } catch (error) {
    for (const { path, backup } of replaced.reverse()) {
      try {
        if (backup) await files.rename(backup, path);
        else await files.unlink(path);
      } catch {
        keepBackups = true;
      }
    }
    if (keepBackups) throw new Error('恢复未完成，请保留输出目录中 .new-story- 开头的备份。');
    throw error;
  } finally {
    if (!keepBackups) await rm(staging, { recursive: true, force: true });
  }
  return shelf.map(book => book.count);
}

if (process.argv[1] && await realpath(process.argv[1]) === file) {
  updateLibrary(process.argv[2]).then(counts => {
    console.log(`书架已更新，共 ${counts.length} 本，${counts.reduce((a, b) => a + b, 0)} 章。`);
  }).catch(error => {
    console.error(error.code || error instanceof TypeError ? '请检查书架配置、文件路径和输出权限。' : error.message);
    process.exitCode = 1;
  });
}
