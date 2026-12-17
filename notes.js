;(() => {
  const data = document.querySelector('#book-data');
  const modal = document.querySelector('dialog');
  const novel = document.querySelector('#novel');
  if (!data || !modal || !novel) return;
  let book;
  try { book = JSON.parse(data.textContent); } catch { return; }
  if (!book.id || !Array.isArray(book.chapters)) return;

  // Shared notes use one-based chapter and paragraph numbers. Drafts stay in this page.
  const chapters = [...novel.querySelectorAll('article')].map(article =>
    [...article.querySelectorAll('.text > p')].map(node => ({ node, text: node.textContent })));
  const endpoint = '/api/books/' + encodeURIComponent(book.id) + '/notes';
  const title = modal.querySelector('#panelName');
  const contents = modal.querySelector('#contents');
  const prefs = modal.querySelector('#prefs');
  if (!title || !contents || !prefs || !chapters.length) return;
  const make = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const button = (text, className) => {
    const node = make('button', text, className);
    node.type = 'button';
    return node;
  };
  // 共读站独有的阅读偏好，只影响段首图标，章末的讨论入口仍可使用。
  const marksKey = 'new-story:ticket:' + book.ticket.id + ':paragraph-icons';
  const markOptions = make('div', '', 'group');
  markOptions.id = 'paragraphIcons';
  markOptions.setAttribute('role', 'group');
  markOptions.setAttribute('aria-label', '段落纸条');
  markOptions.append(make('span', '段落纸条'));
  const visible = button('显示'), hidden = button('隐藏');
  markOptions.append(visible, hidden);
  prefs.append(markOptions);
  function showMarks(show) {
    novel.classList.toggle('hide-note-icons', !show);
    visible.setAttribute('aria-pressed', show);
    hidden.setAttribute('aria-pressed', !show);
  }
  function saveMarks(show) {
    showMarks(show);
    try { localStorage.setItem(marksKey, show ? 'on' : 'off'); } catch {}
  }
  visible.onclick = () => saveMarks(true);
  hidden.onclick = () => saveMarks(false);
  try { showMarks(localStorage.getItem(marksKey) !== 'off'); } catch { showMarks(true); }
  const field = (label, control) => {
    const node = make('label', '', 'notes-field');
    node.append(make('span', label), control);
    return node;
  };
  const panel = make('section', '', 'notes-panel');
  panel.hidden = true;
  const filters = make('div', '', 'notes-filters');
  const chapterSelect = make('select');
  chapterSelect.setAttribute('aria-label', '留言章节');
  book.chapters.forEach((chapter, index) => {
    const option = make('option', chapter.heading || '第' + (index + 1) + '章');
    option.value = index + 1;
    chapterSelect.append(option);
  });
  const paragraphSelect = make('select');
  paragraphSelect.setAttribute('aria-label', '留言段落');
  filters.append(chapterSelect, paragraphSelect);
  const quote = button('', 'notes-quote');
  const quoteLabel = make('span', '回到原文', 'notes-quote-label');
  const quoteText = make('span', '', 'notes-quote-text');
  quote.append(quoteLabel, quoteText);
  const tabs = make('div', '', 'notes-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', '查看留言');
  const selectedTab = button('这段');
  const chapterTab = button('全章');
  tabs.append(selectedTab, chapterTab);
  const loading = make('p', '', 'notes-status');
  loading.setAttribute('role', 'status');
  const retry = button('重新加载', 'notes-retry');
  retry.hidden = true;
  const list = make('ol', '', 'notes-list');
  list.setAttribute('aria-label', '共享留言');
  const form = make('form', '', 'notes-form');
  const composeTitle = make('h3', '写下这一段的想法');
  const respondingTo = make('blockquote', '', 'notes-context');
  const author = make('input');
  author.name = 'author';
  author.required = true;
  author.maxLength = 24;
  author.autocomplete = 'nickname';
  if (book.isAuthor) {
    author.value = book.author;
    author.readOnly = true;
  }
  const text = make('textarea');
  text.name = 'text';
  text.required = true;
  text.maxLength = 400;
  text.rows = 3;
  const counter = make('span', '0 / 400', 'notes-counter');
  counter.setAttribute('aria-hidden', 'true');
  const localReading = book.localReading === true;
  const instruction = make('p', localReading ? '普通留言只在本机保存待审，不会自动公开。' : '留言经审核后共享给其他读者。', 'notes-instruction');
  instruction.id = 'notes-instruction';
  const inviteWarning = make('p', '', 'notes-error');
  inviteWarning.id = 'notes-invite-warning';
  inviteWarning.setAttribute('role', 'alert');
  text.setAttribute('aria-describedby', localReading ? instruction.id + ' ' + inviteWarning.id : instruction.id);
  const invitation = make('label', '', 'notes-invite');
  const invite = make('input');
  invite.type = 'checkbox';
  invite.autocomplete = 'off';
  const inviteTitle = make('span');
  inviteTitle.id = 'notes-invite-title';
  const inviteDetails = make('small', '勾选后，你的留言、旅伴的纸条和相关原文会交给 OpenAI 处理。不勾选仅参与公开讨论。');
  if (localReading) {
    inviteDetails.textContent = '本机试读。勾选并发送后，这次留言、你所回复的旅伴原话和已读的两段原文会发给 OpenAI。请勿填写隐私信息。';
  }
  inviteDetails.id = 'notes-invite-details';
  invite.setAttribute('aria-labelledby', inviteTitle.id);
  invite.setAttribute('aria-describedby', inviteDetails.id);
  invitation.append(invite, inviteTitle, inviteDetails);
  const send = make('button', '', 'notes-send');
  send.type = 'submit';
  const feedback = make('p', '', 'notes-feedback');
  feedback.setAttribute('role', 'status');
  const failure = make('p', '', 'notes-error');
  failure.setAttribute('role', 'alert');
  const cancelReply = button('取消回复', 'notes-source');
  cancelReply.hidden = true;
  const byline = book.isAuthor ? make('p', '作者 · ' + book.author, 'notes-byline') : field('笔名', author);
  form.append(composeTitle, respondingTo, cancelReply, byline, field('留言', text), counter, instruction, send, feedback, failure);
  if (localReading) counter.after(inviteWarning);
  panel.append(filters, quote, tabs, loading, retry, list, form);
  modal.append(panel);

  const notices = make('div', '', 'notes-replies');
  notices.setAttribute('aria-live', 'polite');

  let chapter = 1;
  let paragraph = 1;
  let scope = 'paragraph';
  let notes = [];
  let loadingNotes = false;
  let loadFailed = false;
  let sending = false;
  let replying;
  let targetId;
  let unread;
  let previous;
  let request;
  let requestNumber = 0;
  const markers = [];
  const drafts = new Map();
  // 主动点过的段落仅在当前页面揭晓。预览不会解锁之前的章节或写入书签。
  const revealed = new Set();
  let entryChapter;
  let entryParagraph;
  function canRead(number, block) {
    const mark = window.readingState?.mark ?? book.ticket?.mark;
    return (mark && ((mark.finished && number <= mark.seenCount) || number < mark.chapter ||
        (number === mark.chapter && block <= mark.block))) ||
      (number === entryChapter && block <= entryParagraph) || revealed.has(number + ':' + block);
  }
  const draftKey = () => chapter + ':' + paragraph + ':' + (replying?.id || '');
  const saveDraft = () => drafts.set(draftKey(), { author: author.value, text: text.value });
  const canInvite = note => !book.isAuthor && note?.kind === 'agent' && note.canInvite === true;
  const invitee = () => canInvite(replying) && invite.checked ? replying.author : null;
  function updateSend() {
    const name = localReading && invitee();
    send.textContent = name ? '发给' + name : '送出留言';
    inviteWarning.textContent = '';
  }
  invite.addEventListener('change', updateSend);
  function restoreDraft() {
    composeTitle.textContent = replying ? '回复 ' + replying.author : '写给第 ' + paragraph + ' 段';
    respondingTo.hidden = !replying;
    respondingTo.textContent = replying?.text || '';
    cancelReply.hidden = !replying;
    // 邀请只对这一次回信有效，不随草稿恢复。
    invite.checked = false;
    updateSend();
    if (canInvite(replying)) {
      inviteTitle.textContent = '邀请' + replying.author + '回信';
      send.before(invitation);
    } else {
      invitation.remove();
    }
    const draft = drafts.get(draftKey());
    if (draft) author.value = draft.author;
    text.value = draft?.text ?? '';
    counter.textContent = text.value.length + ' / 400';
    feedback.textContent = '';
    failure.textContent = '';
  }
  function reply(note) {
    if (sending) return;
    saveDraft();
    replying = note;
    if (note && paragraph !== note.paragraph) {
      paragraph = note.paragraph;
      chooseParagraph();
    }
    restoreDraft();
    (author.value ? text : author).focus();
  }
  cancelReply.onclick = () => reply(null);
  function chooseParagraph() {
    paragraphSelect.replaceChildren();
    chapters[chapter - 1].forEach((entry, index) => {
      const preview = canRead(chapter,index + 1) ? entry.text.replace(/\s+/g, ' ').slice(0, 28) : '未读';
      const option = make('option', '第' + (index + 1) + '段 ' + preview);
      option.value = index + 1;
      paragraphSelect.append(option);
    });
    paragraphSelect.value = paragraph;
    const reached = canRead(chapter,paragraph);
    quote.dataset.reached = String(reached);
    quoteLabel.textContent = reached ? '回到原文' : '还没读到这里';
    quoteText.textContent = reached ? chapters[chapter - 1][paragraph - 1].text : '查看第 ' + paragraph + ' 段原文';
    quote.setAttribute('aria-label', (reached ? '回到' : '查看') + '第' + paragraph + '段原文');
  }
  function locate(chapterNumber, paragraphNumber) {
    const node = chapters[chapterNumber - 1]?.[paragraphNumber - 1]?.node;
    if (!node) return;
    modal.close();
    window.readerPreview(node);
    node.setAttribute('tabindex', '-1');
    node.focus({ preventScroll: true });
    node.classList.add('notes-located');
    node.addEventListener('blur', () => {
      node.removeAttribute('tabindex');
      node.classList.remove('notes-located');
    }, { once: true });
  }
  function render() {
    selectedTab.setAttribute('aria-pressed', scope === 'paragraph');
    chapterTab.setAttribute('aria-pressed', scope === 'chapter');
    quote.hidden = scope === 'chapter';
    list.replaceChildren();
    if (loadingNotes || loadFailed) return;
    const visible = notes.filter(note => scope === 'chapter' || note.paragraph === paragraph);
    if (!visible.length) {
      list.append(make('li', scope === 'chapter' ? '这一章还没有共享留言。' : '这一段还没有共享留言。', 'notes-empty'));
      return;
    }
    const locked = new Set();
    visible.forEach(note => {
      if (!canRead(note.chapter,note.paragraph)) {
        if (locked.has(note.paragraph)) return;
        locked.add(note.paragraph);
        const row = make('li', '', 'notes-unread');
        const show = button('第 ' + note.paragraph + ' 段尚未读到，查看讨论', 'notes-reveal');
        show.onclick = () => {
          revealed.add(note.chapter + ':' + note.paragraph);
          chooseParagraph();
          render();
          list.querySelector('[data-paragraph="' + note.paragraph + '"]').focus();
        };
        row.append(show);
        list.append(row);
        return;
      }
      const item = make('li', '', 'notes-entry');
      item.tabIndex = -1;
      if (targetId && note.id === targetId) item.classList.add('notes-target');
      item.dataset.paragraph = note.paragraph;
      const meta = make('div', '', 'notes-meta');
      const name = make('strong', note.author);
      const kind = make('span', note.kind === 'agent' ? 'AI' : note.kind === 'author' ? '作者' : '读者', 'notes-kind');
      if (note.kind === 'agent') kind.classList.add('notes-agent');
      if (note.kind === 'author') kind.classList.add('notes-author');
      const time = make('time', new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(note.createdAt)));
      time.dateTime = note.createdAt;
      meta.append(name, kind, time);
      const body = make('p', note.text, 'notes-body');
      const source = button('第' + note.paragraph + '段原文', 'notes-source');
      source.addEventListener('click', () => locate(note.chapter, note.paragraph));
      item.append(meta);
      if (note.replyTo) {
        const role = note.parentKind === 'agent' ? 'AI 旅伴' : note.parentKind === 'author' ? '作者' : '读者';
        const citation = make('blockquote',role + ' · ','notes-citation');
        citation.append(make('span',note.parentAuthor + ' · ' + note.parentText,'notes-parent'));
        item.append(citation);
      }
      const label = '回复 ' + note.author;
      const respond = button(localReading && canInvite(note) ? label : '回复','notes-respond');
      respond.setAttribute('aria-label',label);
      respond.onclick = () => reply(note);
      item.append(body, source, respond);
      list.append(item);
    });
  }
  async function markRead(item) {
    if (!unread || !book.ticket || !modal.open || !item.isConnected) return;
    const id = targetId;
    unread = false;
    try {
      const value = await readResponse(await fetch('/api/replies/read', {
        method:'POST', credentials:'same-origin', keepalive:true,
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({ticket:book.ticket.id,id}),
      }));
      if (!value?.ok) throw new Error();
      if (targetId === id && location.hash.endsWith('-inbox')) {
        history.replaceState(null, '', location.hash.replace(/-inbox$/, ''));
      }
    } catch {
      if (id !== targetId || !item.isConnected) return;
      unread = true;
      const again = button('未能标为已读，重新尝试', 'notes-read-retry');
      again.onclick = () => { again.remove(); markRead(item); };
      item.append(again);
    }
  }
  function showLinkedNote() {
    if (!modal.open || !targetId) return;
    const item = list.querySelector('.notes-target');
    if (!item) {
      loading.textContent = '这张纸条已不在这里。';
      return;
    }
    if (document.hidden) {
      document.addEventListener('visibilitychange', showLinkedNote, {once:true, signal:request.signal});
      return;
    }
    item.focus({preventScroll:true});
    const bounds = item.getBoundingClientRect();
    const top = modal.querySelector('.panel-top').getBoundingClientRect().bottom;
    if (bounds.top < top || bounds.bottom > modal.getBoundingClientRect().bottom) {
      modal.scrollTop += bounds.top - top;
    }
    markRead(item);
  }
  function parseNotes(value) {
    if (!value || !Array.isArray(value.notes)) throw new Error('留言暂时无法读取，请稍后再试。');
    return value.notes.filter(note => note && note.chapter === chapter &&
      Number.isInteger(note.paragraph) && note.paragraph >= 1 && note.paragraph <= chapters[chapter - 1].length &&
      ['human','agent','author'].includes(note.kind) && typeof note.author === 'string' &&
      typeof note.text === 'string' && typeof note.createdAt === 'string' && Number.isFinite(Date.parse(note.createdAt)));
  }
  async function readResponse(response) {
    let value;
    try { value = await response.json(); } catch { throw new Error('留言暂时无法读取，请稍后再试。'); }
    if (!response.ok) throw new Error(typeof value?.error === 'string' ? value.error : '暂时无法连接，请稍后再试。');
    return value;
  }
  async function load() {
    request?.abort();
    request = new AbortController();
    const number = ++requestNumber;
    loadingNotes = true;
    loadFailed = false;
    notes = [];
    loading.textContent = '正在读留言…';
    retry.hidden = true;
    render();
    try {
      const version=book.chapters[chapter-1].textVersion;
      const query='?chapter='+chapter+(version ? '&version='+encodeURIComponent(version) : '');
      const response = await fetch(endpoint + query, { signal: request.signal, credentials: 'same-origin' });
      const value = await readResponse(response);
      if (number !== requestNumber || panel.hidden) return;
      notes = parseNotes(value);
      loading.textContent = '';
      const totals = new Map();
      for (const note of notes) totals.set(note.paragraph, (totals.get(note.paragraph) || 0) + 1);
      markers[chapter - 1].forEach((marker, index) => markCount(marker,index + 1,totals.get(index + 1)));
    } catch (error) {
      if (error.name === 'AbortError' || number !== requestNumber || panel.hidden) return;
      loadFailed = true;
      loading.textContent = error.message || '暂时无法连接，请稍后再试。';
      retry.hidden = false;
    } finally {
      if (number === requestNumber) {
        loadingNotes = false;
        render();
        if (!loadFailed) showLinkedNote();
      }
    }
  }
  function open(chapterNumber, paragraphNumber, view = 'paragraph', id, inbox = false) {
    if (modal.open || sending) return;
    restorePanel();
    replying = null;
    chapter = chapterNumber;
    paragraph = paragraphNumber;
    scope = view;
    targetId = id;
    unread = inbox;
    revealed.add(chapter + ':' + paragraph);
    entryChapter = window.readingState?.preview ? null : chapter;
    entryParagraph = paragraph;
    previous = { title: title.textContent, contents: contents.hidden, prefs: prefs.hidden };
    contents.hidden = true;
    prefs.hidden = true;
    title.textContent = '共读留言';
    panel.hidden = false;
    modal.classList.add('notes-open');
    if (localReading) title.after(notices);
    chapterSelect.value = chapter;
    chooseParagraph();
    restoreDraft();
    modal.showModal();
    modal.scrollTop = 0;
    load();
  }
  chapters.forEach((entries, chapterIndex) => {
    markers.push(entries.map((entry, paragraphIndex) => {
      const marker = button('', 'notes-mark');
      marker.setAttribute('aria-label', '第' + (paragraphIndex + 1) + '段留言');
      marker.title = '共读留言';
      marker.append(make('span'));
      marker.firstChild.setAttribute('aria-hidden', 'true');
      marker.addEventListener('click', () => open(chapterIndex + 1, paragraphIndex + 1));
      entry.node.classList.add('notes-paragraph');
      entry.node.append(marker);
      return marker;
    }));
    if (chapterIndex < chapters.length - 1) {
      const rail = make('div', '', 'notes-rail');
      const discuss = button('本章讨论', 'notes-chapter-end');
      discuss.setAttribute('aria-label', '第' + (chapterIndex + 1) + '章讨论');
      discuss.onclick = () => open(chapterIndex + 1,entries.length,'chapter');
      rail.append(discuss);
      entries[0].node.closest('article').append(rail);
    }
  });
  function markCount(marker, number, count) {
    marker.dataset.count = count || '';
    marker.setAttribute('aria-label', '第' + number + '段留言' + (count ? '，' + count + '条' : ''));
  }
  for (const row of book.noteCounts || []) {
    const marker = markers[row.chapter-1]?.[row.paragraph-1];
    if (marker) markCount(marker,row.paragraph,row.total);
  }
  const footer = document.querySelector('.end-actions');
  if (footer) {
    const entry = button('共读留言', 'notes-end');
    entry.addEventListener('click', () => open(chapters.length, chapters.at(-1).length, 'chapter'));
    footer.append(entry);
  }
  chapterSelect.addEventListener('change', () => {
    saveDraft();
    targetId = null;
    replying = null;
    chapter = Number(chapterSelect.value);
    paragraph = 1;
    chooseParagraph();
    restoreDraft();
    load();
  });
  paragraphSelect.addEventListener('change', () => {
    saveDraft();
    if (targetId && !loadingNotes && !loadFailed) loading.textContent = '';
    targetId = null;
    replying = null;
    paragraph = Number(paragraphSelect.value);
    chooseParagraph();
    restoreDraft();
    render();
  });
  selectedTab.addEventListener('click', () => { scope = 'paragraph'; render(); });
  chapterTab.addEventListener('click', () => { scope = 'chapter'; render(); });
  quote.addEventListener('click', () => {
    if (canRead(chapter,paragraph)) return locate(chapter,paragraph);
    revealed.add(chapter + ':' + paragraph);
    chooseParagraph();
    render();
  });
  retry.addEventListener('click', load);
  text.addEventListener('input', () => {
    counter.textContent = text.value.length + ' / 400';
    inviteWarning.textContent = '';
  });
  function restorePanel() {
    if (panel.hidden) return;
    saveDraft();
    request?.abort();
    ++requestNumber;
    panel.hidden = true;
    modal.classList.remove('notes-open');
    if (localReading) document.body.append(notices);
    title.textContent = previous.title;
    contents.hidden = previous.contents;
    prefs.hidden = previous.prefs;
  }
  modal.addEventListener('close', () => {
    if (!modal.open) restorePanel();
  });
  async function watchReply(id, name, number, block) {
    const notice = button('等' + name + '回信', 'notes-reply');
    notice.disabled = true;
    notices.append(notice);
    const messages = {
      skipped: name + '这次没有回信',
      budget: '本次试读剩余额度不足以回信',
      cancelled: '这次邀请已取消',
      error: '回信出错了，请稍后再试',
      waiting: '还没收到回信，稍后可去首页查看',
    };
    let result;
    const deadline = Date.now() + 120000;
    try {
      do {
        await new Promise(resolve => setTimeout(resolve, 1500));
        const response = await fetch('/api/local-replies/' + encodeURIComponent(id), {
          cache: 'no-store', signal: AbortSignal.timeout(10000),
        });
        result = await readResponse(response);
      } while (result.status === 'waiting' && Date.now() < deadline);
    } catch {
      result = null;
    }
    notices.prepend(notice);
    notice.disabled = false;
    if (result?.status === 'ready' && result.replyId) {
      notice.textContent = '读' + name + '的回信';
      notice.onclick = () => {
        if (sending) return;
        notice.remove();
        history.replaceState(null, '', '#note-' + number + '-' + block + '-' + result.replyId + '-inbox');
        openLinkedNote();
      };
    } else {
      notice.textContent = (messages[result?.status] || '暂时查不到回信，请稍后去首页查看') + ' ×';
      notice.onclick = () => notice.remove();
    }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    const payload = { chapter, paragraph, author: author.value.trim(), text: text.value.trim() };
    if (book.chapters[chapter-1].textVersion) payload.textVersion=book.chapters[chapter-1].textVersion;
    if (book.ticket) payload.ticket = book.ticket.id;
    if (replying) payload.replyTo = replying.id;
    const invited = invitee();
    if (invited) payload.inviteAI = true;
    if (!payload.author || payload.author.length > 24 || !payload.text || payload.text.length > 400) {
      failure.textContent = '请填写 1 到 24 字的笔名和 1 到 400 字的留言。';
      (!payload.author ? author : text).focus();
      return;
    }
    if (localReading && invited && ([...payload.text].length < 2 || !/[\p{L}\p{N}]/u.test(payload.text))) {
      inviteWarning.textContent = '请再多写几个字，方便' + invited + '读懂你的想法。';
      text.focus();
      return;
    }
    sending = true;
    send.disabled = invite.disabled = true;
    chapterSelect.disabled = paragraphSelect.disabled = author.disabled = text.disabled = true;
    send.textContent = '正在送出…';
    feedback.textContent = '';
    failure.textContent = '';
    try {
      const response = await fetch(endpoint, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const value = await readResponse(response);
      const expectedStatus = localReading && invited ? 'published' : 'pending';
      if (value.note?.status !== expectedStatus) throw new Error('未能确认留言已送达，请稍后查看。');
      drafts.delete(draftKey());
      text.value = '';
      counter.textContent = '0 / 400';
      if (replying) {
        replying = null;
        restoreDraft();
      }
      if (localReading) {
        feedback.textContent = invited ? '已邀请' + invited + '回信。若有回信，首页也能看到。' : '留言已保存在本机待审。';
        if (invited) watchReply(value.note.id, invited, payload.chapter, payload.paragraph);
        return;
      }
      feedback.textContent = invited
        ? '留言和给' + invited + '的邀请正在等待审核。若有回信，可在首页「回复我的」查看。'
        : '留言已送达，审核通过后会与大家共享。';
    } catch (error) {
      failure.textContent = error.message || '暂时无法送出，请保留留言后重试。';
    } finally {
      sending = false;
      send.disabled = invite.disabled = false;
      chapterSelect.disabled = paragraphSelect.disabled = author.disabled = text.disabled = false;
      updateSend();
    }
  });
  function openLinkedNote() {
    const linked = /^#note-(\d+)-(\d+)(?:-([a-f0-9-]{36})(-inbox)?)?$/.exec(location.hash);
    if (!linked) return;
    const linkedChapter = Number(linked[1]);
    const linkedParagraph = Number(linked[2]);
    const target = chapters[linkedChapter - 1]?.[linkedParagraph - 1];
    if (!target || sending) return;
    if (modal.open) modal.close();
    window.readerPreview(target.node);
    open(linkedChapter, linkedParagraph, 'paragraph', linked[3], !!linked[4]);
  }
  openLinkedNote();
  addEventListener('hashchange', openLinkedNote);
})();
