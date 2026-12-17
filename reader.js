const get = selector => document.querySelector(selector);
const book = JSON.parse(get('#book-data').textContent);
const root = document.documentElement;
const tools = get('#tools');
const menu = get('dialog');
const contents = get('#contents');
const progress = get('#track');
const chaptersBar = get('#chaptersBar');
const previousChapter = get('#previousChapter');
const nextChapter = get('#nextChapter');
const chapterQuery = get('#chapterQuery');
const chapterIndicator = get('#chapterIndicator');
const percent = get('#percent');

history.scrollRestoration = 'manual';
document.title = book.title + ' · 新故事';
get('h1').textContent = get('h1').title = book.title;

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
  entry.append(element('span', chapter.heading));
  if (chapter.volume) {
    const label = element('span');
    label.append(element('small', chapter.volume, 'volume'), chapter.title);
    entry.append(label);
  } else entry.append(chapter.title);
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
  intro.append(art);
  if (chapter.volume) intro.append(element('div', chapter.volume, 'volume'));
  intro.append(element('div', chapter.heading, 'number'), title);
  const body = element('div', '', 'text');
  body.append(...chapter.paragraphs.map(paragraph));
  article.append(intro, body);
  get('#novel').append(article);
  return article;
});
const blocksByChapter = articles.map(article => [article.firstChild, ...article.lastChild.children]);
chaptersBar.hidden = articles.length < 2;
const setWeather = mountLandscape(articles, book);

const defaults = { theme: 'night', font: 'song', spacing: 'normal', size: innerWidth < 600 ? 18 : 20 };
const oldKey = 'new-story:' + Array.from(book.title).reduce((hash, c) =>
  Math.imul(hash ^ c.codePointAt(0), 16777619), 2166136261);
const ticket = book.id && typeof book.ticket?.id === 'string' && book.ticket.id ? book.ticket : null;
const key = ticket ? 'new-story:ticket:' + ticket.id + ':book:' + book.id : book.id ? 'new-story:book:' + book.id : oldKey;
const endpoint = ticket ? '/api/books/' + encodeURIComponent(book.id) : null;
// 段号、天气切换和纸条只跟正文走。取得段落引用后再安放插画。
if (endpoint) book.chapters.forEach(({images},index)=>{
  for (const image of images || []) {
    const node=element('img','','illustration');
    node.width=image.width;
    node.height=image.height;
    node.alt=image.alt;
    node.loading='lazy';
    node.decoding='async';
    const original=endpoint+'/illustrations/'+image.hash;
    const widths=[480,800,1120].filter(w=>w<image.width);
    if(widths.length){
      node.sizes='auto, (max-width: 780px) 90vw, 700px';
      node.srcset=widths.map(w=>original+'?w='+w+' '+w+'w').join(', ');
      node.addEventListener('error',()=>node.removeAttribute('srcset'),{once:true});
    }
    node.src=original;
    articles[index].lastChild.insertBefore(node,blocksByChapter[index][image.after+1] ?? null);
  }
});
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

// 短章或高屏无法把目标滚到顶端时，记住明确选择的落点，直到再次滚动。
let anchor;
function currentChapter() {
  return anchor?.chapter ?? Math.max(0, chapterAt(scrollY + innerHeight * .25));
}
function blockEnd(article,blocks,index) {
  const next=blocks[index+1];
  const sibling=index===0 ? blocks[1]?.parentElement.firstElementChild : blocks[index]?.nextElementSibling;
  if (sibling?.classList.contains('illustration')) return sibling.offsetTop;
  return next?.offsetTop ?? article.offsetTop + article.offsetHeight;
}
function position() {
  if (anchor) return anchor;
  const chapter = Math.max(0, chapterAt(scrollY));
  const article = articles[chapter];
  const blocks = blocksByChapter[chapter];
  const block = Math.max(0, blocks.findLastIndex(node => node.offsetTop <= scrollY + 1));
  const here = blocks[block].offsetTop;
  const next = blockEnd(article,blocks,block);
  return { chapter, block, fraction: Math.min(1, Math.max(0, (scrollY - here) / Math.max(1, next - here))) };
}

function restore(mark) {
  const article = articles[mark?.chapter];
  if (!article || !Number.isInteger(mark.block)) return;
  const blocks = blocksByChapter[mark.chapter];
  const here = blocks[mark.block]?.offsetTop ?? article.offsetTop;
  const next = blockEnd(article,blocks,mark.block);
  const fraction = Number.isFinite(mark.fraction) ? Math.min(1, Math.max(0, mark.fraction)) : 0;
  anchor = { chapter: mark.chapter, block: mark.block, fraction };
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
    if (local?.revision === revision && articles[local.mark?.chapter] &&
        local.mark.textVersion===book.chapters[local.mark.chapter].textVersion) pending = local.mark;
    else if (local) storage.removeItem(pendingKey);
  } catch {}
}
// 车票只信任服务器和同一修订号下的离线记录。偏好缓存不充当书签。
const initialMark = !ticket ? saved : pending ?? (Number.isInteger(stationMark?.chapter) && stationMark.chapter > 0 && stationMark.chapter <= articles.length
  ? { ...stationMark, chapter: stationMark.chapter - 1 } : null);
let recordedMark = initialMark;
let browsingDirectory = location.hash === '#station-toc';
const previewBar = get('#previewBar');
const finishBook = get('#finishBook');
const caughtUp = () => !!recordedMark?.finished && recordedMark.seenCount === articles.length;
window.readingState = {
  get preview() { return !previewBar.hidden; },
  get mark() { return recordedMark ? { ...recordedMark, chapter: recordedMark.chapter + 1 } : null; },
};
let dirtyProgress = false;
let progressTimer;
let postingProgress = null;
let leaving = false;
let observedY = 0;
let failedSync = false;

function renderEnd() {
  if (!ticket) return;
  get('#bookEnd').textContent = book.complete ? '全文完' : '连载中';
  finishBook.hidden = !previewBar.hidden;
  finishBook.disabled = caughtUp();
  finishBook.textContent = caughtUp() ? (book.complete ? '已读完' : '已追平') : '标记读完';
  get('#afterRead').hidden = !previewBar.hidden || !caughtUp();
}

function queueProgress(finish = false) {
  if (!ticket || !previewBar.hidden || caughtUp()) return;
  const mark = finish
    ? { chapter: articles.length - 1, block: blocksByChapter.at(-1).length - 1, fraction: 1 }
    : position();
  recordedMark = { ...mark, finished: finish, seenCount: articles.length, textVersion:book.chapters[mark.chapter].textVersion };
  if (finish) renderEnd();
  dirtyProgress = true;
  remember();
  clearTimeout(progressTimer);
  progressTimer = setTimeout(() => flushProgress(), 450);
}
finishBook.onclick = () => { queueProgress(true); update(); };

function flushProgress(keepalive = false) {
  clearTimeout(progressTimer);
  if (!ticket) return;
  if (postingProgress || !dirtyProgress) return postingProgress;
  dirtyProgress = false;
  postingProgress = saveProgress(recordedMark,keepalive).finally(() => {
    postingProgress = null;
    if (dirtyProgress) return flushProgress(leaving);
  });
  return postingProgress;
}
async function saveProgress(mark,keepalive) {
  // 退出时页面可能早于网络响应被销毁。已写到服务端的记录会凭新修订号自动失效。
  if (keepalive) {
    try { storage?.setItem(pendingKey, JSON.stringify({ revision, mark })); } catch {}
  }
  try {
    const response = await fetch(endpoint + '/progress', {
      method: 'POST', credentials: 'same-origin', keepalive,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket: ticket.id, revision, chapter: mark.chapter + 1, block: mark.block, fraction: mark.fraction,
        finished: mark.finished, seenCount: mark.seenCount, textVersion:mark.textVersion }),
    });
    const result = await response.json();
    if (!response.ok || result?.ok !== true) {
      if (response.status>=500) throw new Error();
      hint(result.error || '阅读进度未同步，请刷新后重试');
      return;
    }
    revision = result.revision;
    failedSync = false;
    try {
      if (dirtyProgress) storage?.setItem(pendingKey,JSON.stringify({revision,mark:recordedMark}));
      else storage?.removeItem(pendingKey);
    } catch {}
  } catch {
    failedSync = true;
    try { storage?.setItem(pendingKey,JSON.stringify({revision,mark})); } catch {}
    hint('暂时无法同步阅读进度');
  }
}

function leaveReader(event) {
  const link = event?.type === 'click' && event.currentTarget;
  if (link && (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
  leaving = true;
  remember();
  const sync = flushProgress(true);
  // 先让刚写下的书签可被下一页读取。网络不通时保留本地记录，不能困住读者。
  if (sync && link) {
    event.preventDefault();
    Promise.race([sync, new Promise(resolve => setTimeout(resolve, 1400))])
      .then(() => location.assign(link.href));
  }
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
  get('.actions').prepend(shelf);
  function toggle(buttons, route, field, name) {
    let active = stationMark?.[field] === true;
    function render() {
      const label = active ? '取消' + name : name === '收藏' ? '收藏本书' : '追更';
      for (const button of buttons) {
        button.setAttribute('aria-pressed', active);
        button.setAttribute('aria-label', label);
        button.title = label;
        if (button !== shelf) button.textContent = active ? '已' + name : label;
      }
    }
    async function change() {
      for (const button of buttons) button.disabled = true;
      let failure = '暂时无法保存' + name + '，请稍后再试';
      try {
        const response = await fetch(endpoint + route, {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ticket: ticket.id, [field]: !active }),
        });
        const result = await response.json();
        if (!response.ok || result?.ok !== true) {
          if (typeof result?.error === 'string') failure = result.error;
          throw new Error(failure);
        }
        active = !active;
        render();
        hint((active ? '已' : '已取消') + name);
      } catch {
        hint(failure);
      } finally {
        for (const button of buttons) button.disabled = false;
      }
    }
    for (const button of buttons) button.onclick = change;
    render();
  }
  toggle([shelf, get('#endSave')], '/shelf', 'saved', '收藏');
  if (!book.complete) {
    get('#followBook').hidden = false;
    toggle([get('#followBook')], '/follow', 'following', '追更');
  } else if (book.nextStory) {
    const next = get('#nextStory');
    next.href = './' + encodeURIComponent(book.nextStory.id) + '.html#station';
    next.firstElementChild.after(element('strong', '《' + book.nextStory.title + '》 · ' + book.nextStory.author));
    if (book.nextStory.opening) next.firstElementChild.textContent += ' · ' + book.nextStory.reason;
    next.querySelector('span').textContent = book.nextStory.opening || book.nextStory.reason;
    next.addEventListener('click', leaveReader);
    next.hidden = false;
  }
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
  if (!storage || browsingDirectory) return;
  try {
    if (!ticket && previewBar.hidden) recordedMark = { ...position(), updatedAt: Date.now() };
    storage.setItem(key, JSON.stringify(ticket ? prefs : { ...prefs, ...recordedMark }));
  } catch {
    storage = null;
    hint('浏览器无法保存进度，本次仍可阅读');
  }
}

let lastY = 0;
let saveTimer;
let readingMark;
let displayedChapter = -1;
function update() {
  readingMark = position();
  const max = root.scrollHeight - innerHeight;
  const ratio = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : ticket && !caughtUp() ? 0 : 1;
  progress.style.transform = 'scaleX(' + ratio + ')';
  const value = ratio >= 1 ? 100 : Math.min(99, Math.round(ratio * 100));
  if (percent.textContent !== value + '%') {
    progress.setAttribute('aria-valuenow', value);
    percent.textContent = value + '%';
  }
  const chapter = currentChapter();
  const readingLine = scrollY + innerHeight * .4;
  setWeather(chapter, scrollY >= max - 1 ? scrollY + innerHeight : readingLine);
  if (displayedChapter !== chapter) {
    contents.children[displayedChapter]?.removeAttribute('aria-current');
    contents.children[chapter].setAttribute('aria-current', 'location');
    displayedChapter = chapter;
    previousChapter.disabled = chapter === 0;
    nextChapter.disabled = chapter === articles.length - 1;
    const label = '第 ' + (chapter + 1) + ' / ' + articles.length + ' 章';
    get('#currentNumber').textContent = label;
    get('#currentTitle').textContent = book.chapters[chapter].title;
    chapterIndicator.setAttribute('aria-label', label + '，打开章节目录');
  }
  if (!menu.open && Math.abs(scrollY - lastY) > 12) {
    showTools(scrollY < lastY || scrollY < 60 || scrollY >= max - 1);
    lastY = scrollY;
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(remember, 200);
}

function showTools(visible) {
  if (!visible && (tools.contains(document.activeElement) || chaptersBar.contains(document.activeElement))) document.activeElement.blur();
  tools.classList.toggle('away', !visible);
}

// 纸条和分享只改变视野。主动选章或选择「从这里读」才更换书签。
window.readerPreview = (node, block = 'center') => {
  const chapter = articles.indexOf(node.closest('article'));
  if (chapter < 0) return;
  get('[data-previewed]')?.removeAttribute('data-previewed');
  if (node.matches('p')) node.setAttribute('data-previewed', '');
  anchor = { chapter, block: Math.max(0, blocksByChapter[chapter].indexOf(node)), fraction: 0 };
  previewBar.hidden = false;
  get('#backToMark').textContent = recordedMark ? '回到书签' : '从头读';
  renderEnd();
  node.scrollIntoView({ block, behavior: 'instant' });
  lastY = observedY = scrollY;
  showTools(true);
  update();
};
function endPreview(here) {
  get('[data-previewed]')?.removeAttribute('data-previewed');
  previewBar.hidden = true;
  history.replaceState(null, '', '#station');
  if (here) recordedMark = null;
  renderEnd();
  if (!here) restore(recordedMark ?? { chapter: 0, block: 0, fraction: 0 });
  else if (anchor?.block === 0) restore(anchor);
  lastY = observedY = scrollY;
  update();
  if (!recordedMark) queueProgress();
}
get('#readHere').onclick = () => endPreview(true);
get('#backToMark').onclick = () => endPreview(false);

function jump(index) {
  if (!articles[index]) return;
  browsingDirectory = false;
  menu.close();
  if (!previewBar.hidden || linkedChapter() >= 0) {
    get('[data-previewed]')?.removeAttribute('data-previewed');
    previewBar.hidden = true;
    history.replaceState(null, '', '#station');
  }
  recordedMark = null;
  renderEnd();
  restore({ chapter: index, block: 0, fraction: 0 });
  showTools(true);
  update();
  remember();
  queueProgress();
}

function filterChapters() {
  const query = chapterQuery.value.trim().toLowerCase();
  const number = /^第?\s*(\d+)\s*章?$/.exec(query);
  let matches = 0;
  for (const [i, entry] of Array.from(contents.children).entries()) {
    entry.hidden = number ? i + 1 !== Number(number[1]) : !entry.textContent.toLowerCase().includes(query);
    if (!entry.hidden) matches++;
  }
  get('#noChapter').hidden = matches > 0;
  menu.scrollTop = 0;
}
function locateChapter() {
  chapterQuery.value = '';
  filterChapters();
  get('#contents [aria-current]')?.scrollIntoView({ block: 'center' });
}
chapterQuery.oninput = filterChapters;
chapterQuery.onkeydown = event => {
  if (event.isComposing || event.key !== 'Enter') return;
  event.preventDefault();
  contents.querySelector('button:not([hidden])')?.click();
};
get('#locateChapter').onclick = locateChapter;
get('#latestChapter').onclick = () => jump(articles.length - 1);
previousChapter.onclick = () => jump(currentChapter() - 1);
nextChapter.onclick = () => jump(currentChapter() + 1);

function panel(toc) {
  showTools(true);
  get('#panelName').textContent = toc ? '目录 · ' + articles.length + ' 章' : '阅读设置';
  contents.hidden = !toc;
  get('#chapterSearch').hidden = !toc || articles.length < 6;
  get('#noChapter').hidden = true;
  get('#prefs').hidden = toc;
  menu.showModal();
  if (toc) locateChapter();
  else menu.scrollTop = 0;
}

chapterIndicator.onclick = get('#toc').onclick = get('#lastToc').onclick = () => panel(true);
get('#brand').onclick = () => panel(true);
if (book.id || location.hash === '#station' || browsingDirectory) {
  get('#brand').hidden = true;
  for (const link of document.querySelectorAll('.home')) {
    link.hidden = false;
    link.addEventListener('click', leaveReader);
  }
}
get('#layout').onclick = () => panel(false);
get('#close').onclick = () => menu.close();
const fullscreen = get('#focus');
function fullscreenLabel() {
  const label = document.fullscreenElement ? '退出全屏' : document.fullscreenEnabled ? '全屏阅读' : '隐藏工具栏';
  fullscreen.title = label;
  fullscreen.setAttribute('aria-label', label);
}
fullscreenLabel();
document.addEventListener('fullscreenchange', () => {
  fullscreenLabel();
  showTools(!document.fullscreenElement);
});
fullscreen.onclick = async () => {
  if (document.fullscreenElement) return document.exitFullscreen().catch(() => hint('请用系统按键退出全屏'));
  if (document.fullscreenEnabled) {
    try { await root.requestFullscreen(); return; } catch {}
  }
  showTools(false);
  hint('轻点正文，唤回工具栏');
};
menu.addEventListener('close', () => {
  if (!browsingDirectory) return;
  browsingDirectory = false;
  if (!initialMark) queueProgress();
  remember();
});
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
    jump(currentChapter() + (event.key === 'ArrowRight' ? 1 : -1));
  }
});

function linkedChapter() {
  const linked = /^#chapter-([1-9]\d*)$/.exec(location.hash);
  const index = linked ? Number(linked[1]) - 1 : -1;
  return articles[index] ? index : -1;
}
function previewQuote() {
  const linked = /^#quote-([1-9]\d*)-([1-9]\d*)$/.exec(location.hash);
  const node = linked && blocksByChapter[Number(linked[1]) - 1]?.[Number(linked[2])];
  if (ticket && node) window.readerPreview(node);
}

applyPreferences();
const linked = linkedChapter();
const viaNote = /^#note-/.test(location.hash);
const viaQuote = /^#quote-/.test(location.hash);
const openAtChapter = linked >= 0;
if (openAtChapter) {
  history.replaceState(null, '', '#station');
  recordedMark = null;
}
renderEnd();
// 章节末尾的讨论入口由同一脚本中的共读模块添加，等它排版后再恢复位置。
queueMicrotask(() => {
  if (viaQuote) previewQuote();
  if (!previewBar.hidden || viaNote || viaQuote) return;
  restore(openAtChapter ? { chapter: linked, block: 0, fraction: 0 } : initialMark);
  observedY = scrollY;
  update();
  if (ticket && !browsingDirectory && (openAtChapter || !initialMark)) queueProgress();
  else if (pending && !browsingDirectory) {
    dirtyProgress = true;
    flushProgress();
  }
  if (readingMark.block > 0) showTools(false);
  if (browsingDirectory) {
    history.replaceState(null, '', '#station');
    panel(true);
  }
});
if (!storage) hint('浏览器无法保存进度，本次仍可阅读');
addEventListener('scroll', () => {
  if (!menu.open && Math.abs(scrollY - observedY) > 1) {
    anchor = null;
    // 末段出现在屏内不等于读完。只有长文实际向下滚至书末，或按下完成键，才更新完成状态。
    const atEnd = scrollY > observedY && scrollY + innerHeight >= root.scrollHeight - 1;
    queueProgress(atEnd && get('#novel').offsetHeight > innerHeight);
  }
  observedY = scrollY;
  update();
}, { passive: true });
addEventListener('hashchange', () => {
  const index = linkedChapter();
  if (index >= 0) jump(index);
  previewQuote();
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

// 两张车票独立，只同步当前书签。另一端更新后提示接续，不强行打断正在读的段落。
if(ticket){
  const entry=get('#handoff'), box=get('#pairPanel'), canvas=box.querySelector('canvas');
  const status=box.querySelector('p'), renew=get('#newCode'), stop=get('#stopPair'), resume=get('#newMark');
  const manage=element('button','管理本书进度同步');
  manage.id='managePair';
  get('#prefs').append(manage);
  let paired=ticket.paired, code='', timer, expiry, generation=0;
  entry.hidden=false;
  manage.hidden=!paired;
  resume.onclick=()=>location.reload();
  async function call(action,extra={}){
    const response=await fetch('/api/continue',{method:'POST',keepalive:action==='cancel',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ticket:ticket.id,bookId:book.id,action,code,...extra})});
    const data=await response.json();
    if(!response.ok) throw Error(data.error||'暂时无法同步');
    return data;
  }
  function clearCode(){
    generation++;
    clearTimeout(expiry);
    if(code) void call('cancel').then(()=>check(true)).catch(()=>{});
    code='';
    canvas.hidden=true;
  }
  function schedule(){
    clearTimeout(timer);
    if(code || paired) timer=setTimeout(check,code?2000:15000);
  }
  async function check(force=false){
    const turn=generation;
    try{
      if(document.hidden || (!force && !paired && !code)) return;
      const state=await call('status');
      if(turn!==generation) return;
      paired=state.paired;
      manage.hidden=stop.hidden=!paired;
      if(code && !state.waiting){
        code='';
        clearCode();
        status.textContent=paired?'手机已接续，两端会自动保存本书进度。':'二维码已失效，请重新生成。';
        renew.hidden=false;
      }
      if(state.revision>revision && !postingProgress && state.chapter){
        resume.textContent='另一端读到第 '+state.chapter+' 章 · 接着读';
        resume.hidden=false;
      }
    }catch{} finally{schedule();}
  }
  async function generate(){
    clearCode();
    const turn=generation;
    renew.hidden=true;
    status.textContent='正在保存书签…';
    try{
      if(!previewBar.hidden) throw Error('正在预览，请先选择「从这里读」或回到书签。');
      if(!caughtUp() && !dirtyProgress && !postingProgress && (!recordedMark || failedSync)) queueProgress();
      await flushProgress();
      if(turn!==generation) return;
      if(failedSync) throw Error('书签尚未同步，请联网重试。');
      const data=await call('start',{revision});
      if(turn!==generation){void call('cancel',{code:data.code}).catch(()=>{});return;}
      code=data.code;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,270,270);ctx.fillStyle='#101b2a';
      data.rows.forEach((row,y)=>[...row].forEach((bit,x)=>{
        if(bit==='1') ctx.fillRect(24+x*6,24+y*6,6,6);
      }));
      canvas.hidden=false;
      status.textContent='用手机相机扫码，确认后双向同步本书进度。\n仅限本人使用，5 分钟内有效，关闭即失效。';
      expiry=setTimeout(()=>{clearCode();renew.hidden=false;status.textContent='二维码已过期，请重新生成。';},300000);
      schedule();
    }catch(e){
      if(turn===generation){status.textContent=e.message;renew.hidden=false;}
    }
  }
  function openPair(scan){
    contents.hidden=get('#prefs').hidden=get('#chapterSearch').hidden=get('#noChapter').hidden=true;
    box.hidden=false;
    get('#panelName').textContent=scan?'手机续读':'本书进度同步';
    box.querySelector('h3').textContent=book.title;
    const mark=recordedMark||position();
    get('#pairPosition').textContent='第 '+(mark.chapter+1)+' 章 · '+(mark.block?'第 '+mark.block+' 段':'章首');
    stop.hidden=!paired;
    renew.hidden=!scan;
    if(!menu.open) menu.showModal();
    menu.scrollTop=0;
    if(scan) void generate();
    else status.textContent='正在与另一台设备同步本书进度。停止后，两端保留各自的书签。';
  }
  entry.onclick=()=>openPair(true);
  manage.onclick=()=>openPair(false);
  renew.onclick=generate;
  stop.onclick=async()=>{
    code='';
    clearCode();
    try{
      await call('stop');
      paired=false;
      manage.hidden=stop.hidden=true;
      status.textContent='已停止同步，双方保留当前书签。';
    }catch(e){status.textContent=e.message;}
  };
  menu.addEventListener('close',()=>{if(!box.hidden){box.hidden=true;clearCode();schedule();}});
  addEventListener('pagehide',()=>{if(!box.hidden) menu.close();clearCode();});
  addEventListener('focus',()=>check());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) void check();});
  schedule();
}
