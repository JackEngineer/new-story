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
  title.id = 'chapter-' + index;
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
const key = book.id ? 'new-story:book:' + book.id : oldKey;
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
  saved = JSON.parse(storage.getItem(key) ?? (book.id === 'reader' ? storage.getItem(oldKey) : null));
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
  return { chapter, block, fraction: Math.max(0, (scrollY - here) / Math.max(1, next - here)) };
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
    storage.setItem(key, JSON.stringify({ ...prefs, ...position() }));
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
    link.addEventListener('click', remember);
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

applyPreferences();
restore(saved);
update();
if (readingMark.block > 0) showTools(false);
if (fromDirectory) {
  history.replaceState(null, '', '#station');
  panel(true);
}
if (!storage) hint('浏览器无法保存进度，本次仍可阅读');
addEventListener('scroll', update, { passive: true });
addEventListener('pagehide', remember);
addEventListener('resize', () => {
  restore(readingMark);
  update();
});
