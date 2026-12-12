const get = selector => document.querySelector(selector);
const book = JSON.parse(get('#book-data').textContent);
const root = document.documentElement;
const tools = get('#tools');
const menu = get('dialog');
const contents = get('#contents');
const progress = get('#track');

history.scrollRestoration = 'manual';
document.title = book.title + ' · 新故事';
get('h1').textContent = book.title;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function paragraph(source) {
  const p = element('p');
  source.split('\n').forEach((line, index) => {
    if (index) p.append('\n');
    const item = line.startsWith('- ');
    const parent = item ? element('span', '', 'item') : p;
    if (item) p.append(parent);
    const parts = (item ? line.slice(2) : line).split(/\*\*(.+?)\*\*/g);
    parts.forEach((part, i) => parent.append(i % 2 ? element('strong', part) : part));
  });
  return p;
}

const articles = book.chapters.map((chapter, index) => {
  const entry = element('button');
  entry.append(element('span', chapter.heading), chapter.title);
  entry.onclick = () => jump(index);
  contents.append(entry);

  const article = element('article');
  const intro = element('div', '', 'chapter');
  const art = element('canvas');
  art.setAttribute('aria-hidden', 'true');
  const title = element('h2');
  for (const phrase of chapter.title.split(/(?<=[，。？！、：])/u)) {
    title.append(element('span', phrase));
  }
  title.id = 'chapter-' + (index + 1);
  article.setAttribute('aria-labelledby', title.id);
  intro.append(art, element('div', chapter.heading, 'number'), title);
  const body = element('div', '', 'text');
  body.append(...chapter.paragraphs.map(paragraph));
  article.append(intro, body);
  get('#novel').append(article);
  return article;
});
const blocksByChapter = articles.map(article => [article.firstChild, ...article.lastChild.children]);
const setWeather = mountLandscape(articles, book);

const defaults = { theme: 'night', font: 'song', spacing: 'normal', size: innerWidth < 600 ? 18 : 20 };
const oldKey = 'new-story:' + Array.from(book.title).reduce((hash, c) =>
  Math.imul(hash ^ c.codePointAt(0), 16777619), 2166136261);
const ticket = book.id && typeof book.ticket?.id === 'string' && book.ticket.id ? book.ticket : null;
const key = ticket ? 'new-story:ticket:' + ticket.id + ':book:' + book.id : book.id ? 'new-story:book:' + book.id : oldKey;
const endpoint = ticket ? '/api/books/' + encodeURIComponent(book.id) : null;
let hintTimer;
function hint(message) {
  clearTimeout(hintTimer);
  get('#hint').textContent = message;
  hintTimer = setTimeout(() => { get('#hint').textContent = ''; }, 2500);
}

let saved;
let storage;
try {
  storage = localStorage;
  saved = JSON.parse(storage.getItem(key) ?? (!ticket && book.id === 'reader' ? storage.getItem(oldKey) : null));
} catch {
  saved = null;
}
const prefs = { ...defaults };
if (Number.isInteger(saved?.size) && saved.size >= 15 && saved.size <= 30) prefs.size = saved.size;
const options = { theme: '#themes', font: '#fonts', spacing: '#spacing' };
for (const [property, selector] of Object.entries(options)) {
  for (const button of get(selector).querySelectorAll('button')) {
    const value = button.dataset.value;
    if (saved?.[property] === value) prefs[property] = value;
    button.onclick = () => change(property, value);
  }
}

function applyPreferences() {
  root.style.setProperty('--type', prefs.size + 'px');
  get('#size').textContent = prefs.size;
  get('#smaller').disabled = prefs.size <= 15;
  get('#larger').disabled = prefs.size >= 30;
  for (const [property, selector] of Object.entries(options)) {
    root.dataset[property] = prefs[property];
    for (const button of get(selector).querySelectorAll('button')) {
      button.setAttribute('aria-pressed', button.dataset.value === prefs[property]);
    }
  }
}

function chapterAt(y) {
  return articles.findLastIndex(article => article.offsetTop <= y + 1);
}

function position() {
  const chapter = Math.max(0, chapterAt(scrollY));
  const article = articles[chapter];
  const blocks = blocksByChapter[chapter];
  const block = Math.max(0, blocks.findLastIndex(node => node.offsetTop <= scrollY + 1));
  const here = blocks[block].offsetTop;
  const next = blocks[block + 1]?.offsetTop ?? article.offsetTop + article.offsetHeight;
  return { chapter, block, fraction: Math.min(1, Math.max(0, (scrollY - here) / Math.max(1, next - here))) };
}

function restore(mark) {
  const article = articles[mark?.chapter];
  if (!article || !Number.isInteger(mark.block)) return;
  const blocks = blocksByChapter[mark.chapter];
  const here = blocks[mark.block]?.offsetTop ?? article.offsetTop;
  const next = blocks[mark.block + 1]?.offsetTop ?? article.offsetTop + article.offsetHeight;
  const fraction = Number.isFinite(mark.fraction) ? Math.min(1, Math.max(0, mark.fraction)) : 0;
  scrollTo(0, here + (next - here) * fraction);
  lastY = scrollY;
  observedY = scrollY;
}

// Local positions use zero-based chapters; station records use one-based chapters.
const stationMark = ticket?.mark;
let revision = stationMark?.revision ?? 0;
const pendingKey = key + ':pending';
let pending;
if (ticket && storage) {
  try {
    const local = JSON.parse(storage.getItem(pendingKey));
    if (local?.revision === revision && articles[local.mark?.chapter]) pending = local.mark;
    else if (local) storage.removeItem(pendingKey);
  } catch {}
}
const initialMark = pending ?? (Number.isInteger(stationMark?.chapter) && stationMark.chapter > 0 && stationMark.chapter <= articles.length
  ? { ...stationMark, chapter: stationMark.chapter - 1 } : saved);
let recordedMark = initialMark;
let dirtyProgress = false;
let progressTimer;
let postingProgress = false;
let leaving = false;
let observedY = 0;
let failedSync = false;

function stationPosition() {
  const mark = position();
  const last = blocksByChapter.at(-1).at(-1);
  const atEnd = last.getBoundingClientRect().bottom <= innerHeight + 2;
  const alreadyFinished = recordedMark?.finished && recordedMark.seenCount === articles.length;
  return {
    ...(atEnd ? { chapter: articles.length - 1, block: blocksByChapter.at(-1).length - 1, fraction: 1 }
      : { ...mark, fraction: Math.min(mark.fraction,1) }),
    finished: atEnd || Boolean(alreadyFinished),
    seenCount: articles.length,
  };
}

function queueProgress() {
  if (!ticket) return;
  recordedMark = stationPosition();
  dirtyProgress = true;
  remember();
  clearTimeout(progressTimer);
  progressTimer = setTimeout(() => flushProgress(), 450);
}

async function flushProgress(keepalive = false) {
  clearTimeout(progressTimer);
  if (!ticket || !dirtyProgress || (postingProgress && !keepalive)) return;
  const mark = recordedMark;
  dirtyProgress = false;
  postingProgress = true;
  try {
    const response = await fetch(endpoint + '/progress', {
      method: 'POST', credentials: 'same-origin', keepalive,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket: ticket.id, chapter: mark.chapter + 1, block: mark.block, fraction: mark.fraction, finished: mark.finished, seenCount: mark.seenCount }),
    });
    const result = await response.json();
    if (!response.ok || result?.ok !== true) {
      if (response.status>=500) throw new Error();
      hint(result.error || '阅读进度未同步，请刷新后重试');
      return;
    }
    revision = result.revision;
    failedSync = false;
    try { storage?.removeItem(pendingKey); } catch {}
  } catch {
    failedSync = true;
    try { storage?.setItem(pendingKey,JSON.stringify({revision,mark})); } catch {}
    hint('暂时无法同步阅读进度');
  } finally {
    postingProgress = false;
    if (recordedMark !== mark && dirtyProgress) flushProgress(leaving);
  }
}

function leaveReader() {
  leaving = true;
  remember();
  flushProgress(true);
}

if (ticket) {
  const shelf = element('button');
  shelf.id = 'saveBook';
  shelf.type = 'button';
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M6 4h12v17l-6-4-6 4Z');
  icon.append(path);
  shelf.append(icon);
  let isSaved = stationMark?.saved === true;
  function renderShelf() {
    shelf.setAttribute('aria-pressed', isSaved);
    shelf.setAttribute('aria-label', isSaved ? '取消收藏' : '收藏本书');
    shelf.title = isSaved ? '取消收藏' : '收藏本书';
  }
  renderShelf();
  shelf.onclick = async () => {
    shelf.disabled = true;
    const next = !isSaved;
    let failure = '暂时无法保存收藏，请稍后再试';
    try {
      const response = await fetch(endpoint + '/shelf', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket: ticket.id, saved: next }),
      });
      const result = await response.json();
      if (!response.ok || result?.ok !== true) {
        if (typeof result?.error === 'string') failure = result.error;
        throw new Error(failure);
      }
      isSaved = next;
      renderShelf();
      hint(isSaved ? '已收藏' : '已取消收藏');
    } catch {
      hint(failure);
    } finally {
      shelf.disabled = false;
    }
  };
  get('.actions').prepend(shelf);
}

function change(property, value) {
  const mark = position();
  prefs[property] = value;
  applyPreferences();
  restore(mark);
  update();
  remember();
}

function remember() {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify({ ...prefs, ...position(), finished: recordedMark?.finished, seenCount: recordedMark?.seenCount }));
  } catch {
    storage = null;
    hint('浏览器无法保存进度，本次仍可阅读');
  }
}

let lastY = 0;
let saveTimer;
let readingMark;
function update() {
  readingMark = position();
  const max = root.scrollHeight - innerHeight;
  const ratio = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 1;
  progress.style.transform = 'scaleX(' + ratio + ')';
  progress.setAttribute('aria-valuenow', Math.round(ratio * 100));
  const chapter = Math.max(0, chapterAt(scrollY + innerHeight * .25));
  const readingLine = scrollY + innerHeight * .4;
  setWeather(chapter, scrollY >= max - 1 ? scrollY + innerHeight : readingLine);
  for (let i = 0; i < contents.children.length; i++) {
    if (i === chapter) contents.children[i].setAttribute('aria-current', 'location');
    else contents.children[i].removeAttribute('aria-current');
  }
  if (!menu.open && Math.abs(scrollY - lastY) > 12) {
    showTools(scrollY < lastY || scrollY < 60 || scrollY >= max - 1);
    lastY = scrollY;
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(remember, 200);
}

function showTools(visible) {
  if (!visible && tools.contains(document.activeElement)) document.activeElement.blur();
  tools.classList.toggle('away', !visible);
}

function jump(index) {
  if (!articles[index]) return;
  menu.close();
  scrollTo(0, articles[index].offsetTop);
  lastY = scrollY;
  showTools(true);
  update();
  remember();
  queueProgress();
}

function panel(toc) {
  showTools(true);
  get('#panelName').textContent = toc ? '目录' : '排版';
  contents.hidden = !toc;
  get('#prefs').hidden = toc;
  menu.showModal();
  if (toc) get('#contents [aria-current]')?.scrollIntoView({ block: 'nearest' });
}

get('#toc').onclick = get('#lastToc').onclick = () => panel(true);
get('#brand').onclick = () => panel(true);
const fromDirectory = location.hash === '#station-toc';
if (book.id || location.hash === '#station' || fromDirectory) {
  get('#brand').hidden = true;
  for (const link of document.querySelectorAll('.home')) {
    link.hidden = false;
    link.addEventListener('click', leaveReader);
  }
}
get('#layout').onclick = () => panel(false);
get('#close').onclick = () => menu.close();
get('#focus').onclick = () => {
  showTools(false);
  hint('轻点正文，唤回工具栏');
};
get('#smaller').onclick = () => change('size', prefs.size - 1);
get('#larger').onclick = () => change('size', prefs.size + 1);
menu.addEventListener('click', event => {
  if (event.target !== menu) return;
  const r = menu.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) menu.close();
});

get('main').onclick = event => {
  if (event.target.closest('button') || event.detail > 1 || !getSelection().isCollapsed) return;
  showTools(tools.classList.contains('away'));
};
addEventListener('keydown', event => {
  if (menu.open || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (event.key === 'Escape' || event.key === 'Tab') showTools(true);
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    const index = chapterAt(scrollY + innerHeight * .25);
    jump(index + (event.key === 'ArrowRight' ? 1 : -1));
  }
});

function linkedChapter() {
  const linked = /^#chapter-([1-9]\d*)$/.exec(location.hash);
  const index = linked ? Number(linked[1]) - 1 : -1;
  return articles[index] ? index : -1;
}

applyPreferences();
const linked = linkedChapter();
if (linked >= 0) {
  history.replaceState(null, '', '#station');
  recordedMark = null;
}
restore(linked >= 0 ? { chapter: linked, block: 0, fraction: 0 } : initialMark);
observedY = scrollY;
update();
if (ticket && (linked >= 0 || !initialMark || stationMark?.chapter === 0)) queueProgress();
else if (pending) {
  dirtyProgress = true;
  flushProgress();
}
if (readingMark.block > 0) showTools(false);
if (fromDirectory) {
  history.replaceState(null, '', '#station');
  panel(true);
}
if (!storage) hint('浏览器无法保存进度，本次仍可阅读');
addEventListener('scroll', () => {
  if (Math.abs(scrollY - observedY) > 1) queueProgress();
  observedY = scrollY;
  update();
}, { passive: true });
addEventListener('hashchange', () => {
  const index = linkedChapter();
  if (index >= 0) jump(index);
});
addEventListener('pagehide', leaveReader);
addEventListener('online', async () => {
  if (!failedSync || !ticket || postingProgress) return;
  try {
    const current = await (await fetch('/api/ticket')).json();
    if (current.id !== ticket.id || (current.books.find(b=>b.id===book.id)?.revision ?? 0) !== revision) return;
    dirtyProgress = true;
    flushProgress();
  } catch {}
});
addEventListener('pageshow', () => { leaving = false; });
addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    remember();
    flushProgress(true);
  }
});
addEventListener('resize', () => {
  restore(readingMark);
  update();
});
