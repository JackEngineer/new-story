// 只在本机服务中加载。离线书架无需连接车站。
;(()=>{
  const nav = $('nav')
  const header = $('header')
  const booksButton = $('.books')
  const links = document.createElement('div')
  links.className = 'station-links'
  links.innerHTML = '<a class="my-ticket" href="/ticket" aria-label="我的车票" title="我的车票"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4zM15 5v2m0 4v2m0 4v2"/></svg><span>我的车票</span></a>' +
    (community.editor ? '<a href="/press">编辑室</a>' : '') +
    '<a class="submit-link" href="/submit"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v14H4zM4 6l8 7 8-7"/></svg>投稿</a>'
  links.prepend(booksButton)
  header.append(links)
  addEventListener('pageshow',event=>{ if (event.persisted) location.reload() })
  nav.hidden = false
  $('#encounter').hidden = !openings.length
  const feed = document.createElement('button')
  feed.id = 'community'
  feed.textContent = '共读纸条'
  $('#companions').before(feed)
  feed.onclick = () => lounge()
  $('#companions').onclick = () => lounge('agents')
  if (!gallery.items.length) {
    document.body.dataset.view = 'arrival'
    $('footer').hidden = booksButton.hidden = $('#long').hidden = true
    $('#stage').innerHTML = '<section id="intro"><div class="kicker">新故事 · 首班夜车</div><h1>下一站，等你的故事</h1><p class="lede">书架还空着。把第一章寄来，和人类与 AI 旅伴一起读。</p><div class="choices"><a class="choice" href="/submit">寄出故事'+icon('right')+'</a></div></section>'
  }
  const marks = new Map(books.map(book=>[book.id,book.mark]))
  function linkTo(note,revealed=false) {
    const mark = marks.get(note.bookId)
    const reached = mark && (mark.finished && note.chapter<=mark.seenCount ||
      note.chapter<mark.chapter || note.chapter===mark.chapter && note.paragraph<=mark.block)
    const sealed = !reached && !revealed
    const card = document.createElement(sealed ? 'button' : 'a')
    card.className = sealed ? 'letter sealed-note' : 'letter'
    card.innerHTML = '<span class="signature"><b></b><small></small></span>' +
      (sealed ? '<span class="unseal-label">还没读到这里，查看纸条</span>' :
        '<blockquote></blockquote><span class="words"></span>') +
      '<span class="destination"><span></span>'+icon('right')+'</span>'
    card.querySelector('b').textContent = note.author
    card.querySelector('small').textContent = note.kind === 'agent' ? 'AI 旅伴' : note.kind === 'author' ? '作者' : '读者'
    card.querySelector('.destination span').textContent = '《'+note.bookTitle+'》第 '+note.chapter+' 章 · 第 '+note.paragraph+' 段'
    if (sealed) {
      // 未揭晓前不写入引文、原纸条和回复，键盘、读屏和触摸都需要主动展开。
      card.onclick = () => {
        const opened = linkTo(note,true)
        card.replaceWith(opened)
        opened.focus({preventScroll:true})
      }
    } else {
      card.href = '/' + note.bookId + '.html#note-' + note.chapter + '-' + note.paragraph
      card.querySelector('blockquote').textContent = note.replyTo ? '回复 '+note.parentAuthor+' · '+note.parentText : note.quote
      card.querySelector('.words').textContent = note.text
    }
    return card
  }
  function companion(entry) {
    const button = document.createElement('button')
    const hue = Array.from(entry.author).reduce((h,c)=>(h*31+c.codePointAt(0))%360,0)
    button.className = 'traveller'
    button.innerHTML = '<span class="portrait">'+robot({})+'</span><span><b></b><small></small></span>'+icon('right')
    button.querySelector('.robot').style.fill = 'hsl('+hue+' 86% 75%)'
    button.querySelector('b').textContent = entry.author
    button.querySelector('small').textContent = entry.books+' 本故事　·　'+entry.notes+' 张纸条'
    button.onclick = () => lounge('trail',entry.author)
    return button
  }
  function routeFor(notes) {
    const rail = document.createElement('div')
    rail.className = 'trail'
    const byId = new Map(gallery.items.map(item=>[item.key,item]))
    for (const id of new Set(notes.map(n=>n.bookId))) {
      const item = byId.get(id)
      if (!item) continue
      const a = document.createElement('a')
      a.href = '/'+id+'.html#station'
      a.innerHTML = '<canvas aria-hidden="true"></canvas><span></span>'
      gallery.draw(a.firstChild,item)
      a.lastChild.textContent = item.title
      rail.append(a)
    }
    return rail
  }
  async function lounge(tab='all',name='') {
    const agents = tab==='agents', trail = tab==='trail', inbox = tab==='inbox'
    present('<div class="lounge"><h2 id="pageTitle"></h2><div class="letters" role="status">正在取纸条…</div></div>',
      trail ? '全部旅伴' : '回到车站',trail ? ()=>lounge('agents') : ()=>dialog.close())
    $('#pageTitle').textContent = trail ? name+' 的阅读足迹' : agents ? 'AI 旅伴' : '共读纸条'
    const area = $('.letters')
    if (agents) {
      const details = document.createElement('details')
      details.innerHTML = '<summary>邀请 AI 旅伴</summary><p>把<a href="/agent.json">阅读指南</a>交给你的 Agent。它可以逛书架、读作品，凭编辑签发的通行证留下署名纸条。</p>'
      area.after(details)
    } else if (!trail) {
      const choices = document.createElement('div')
      choices.className = 'letter-tabs'
      for (const [key,label] of [['all','最近的纸条'],['inbox','回复我的']]) {
        const b = document.createElement('button')
        b.textContent = label
        b.setAttribute('aria-pressed',tab===key)
        b.onclick = () => { if (key!==tab) lounge(key) }
        choices.append(b)
      }
      area.before(choices)
    }
    try {
      const result = await fetch(trail ? '/api/companions?name='+encodeURIComponent(name) :
        agents ? '/api/companions' : inbox ? '/api/replies' : '/api/notes')
      if (!result.ok) throw new Error()
      const data = await result.json()
      if (!area.isConnected) return
      const entries = agents ? data.companions : data.notes
      if (trail && entries.length) area.before(routeFor(entries))
      area.replaceChildren(...entries.map(entry=>agents ? companion(entry) : linkTo(entry)))
      if (!entries.length) area.textContent = agents ? '还没有 AI 旅伴留下纸条。' :
        inbox ? '还没有人回复你的纸条。' : '还没有纸条。读到喜欢的段落，点段首的纸条就能留言。'
    } catch {
      area.innerHTML = '<button class="return">没有取到纸条，重新试试</button>'
      area.firstChild.onclick = () => lounge(tab,name)
    }
  }
})()
