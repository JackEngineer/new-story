function createGallery(books, stories, choose) {
  const items = [
    ...books.map(book => ({
      book, key:book.id, title:book.title, intro:book.intro, cover:book.cover ?? book.world,
      heading:book.preview?.heading || book.title, sample:book.preview?.text || book.intro,
    })),
    ...stories.map((s, short) => ({
      short, key:'short:' + s.title, title:s.title, intro:s.hint,
      cover:s.cover ?? ['train','clock','tide'][short % 3], heading:s.title,
      sample:s.text.slice(0,2).join('\n'),
    })),
  ]
  const size = items.length
  const key = 'new-story:selection:' + location.pathname.replace(/\/$/, '/index.html')
  const stage = $('#stage'), route = $('#route')
  const intro = document.createElement('section')
  intro.id = 'intro'
  intro.className = 'full'
  intro.innerHTML = '<div class="description" aria-live="polite" aria-atomic="true"><div class="kicker"></div><h1></h1><p class="lede"></p></div><div class="choices"><button class="choice" id="start"></button><button class="choice" id="chapters"></button></div>'
  const deck = document.createElement('div')
  deck.id = 'deck'
  deck.setAttribute('role','group')
  deck.setAttribute('aria-label',size > 1 ? '选择故事，左右滑动换书' : '故事封面')
  const visible = new Map()
  const animations = new WeakMap()
  deck.paintFrame = time => animations.get(visible.get(current))?.(time)
  const wrap = n => (n + size) % size
  let current = -1, drag, lastWheel = 0

  function last() {
    if (current !== -1) return current
    try {
      const saved = sessionStorage.getItem(key)
      return Math.max(0,items.findIndex(item => item.key === saved))
    } catch { return 0 }
  }

  function draw(canvas,item) {
    let seed = 5381
    for (const ch of item.key) seed = Math.imul(seed,33) ^ ch.codePointAt(0)
    paintCover(canvas,item.cover,seed >>> 0)
  }

  function createVolume(i) {
    const item = items[i]
    const node = document.createElement('button')
    node.className = 'volume'
    node.dataset.style = item.cover
    node.innerHTML = '<span class="binding"><span class="leaf"><canvas aria-hidden="true"></canvas></span>' +
      '<span class="sample"><b></b><span></span><small>合上书页</small></span>' +
      '<span class="jacket"><canvas aria-hidden="true"></canvas><span class="gilt"></span><strong></strong>' +
      '<span class="stamp">' + icon('book') + (item.book && !item.book.preview ? '翻看简介' : '翻开试读') +
      '</span><span class="foil"></span></span></span>'
    const art = node.querySelector('.jacket canvas')
    draw(art,item)
    const leaf = node.querySelector('.leaf canvas')
    animations.set(node,coverAnimator(art,leaf,item.cover))
    animations.get(node)(0)
    const title = node.querySelector('strong')
    const chars = Array.from(item.title)
    const length = chars.length
    if (length > 6 && length <= 10) chars.splice(length === 7 ? 4 : 5,0,'\n')
    title.textContent = chars.join('')
    title.style.fontSize = (length > 36 ? 5.6 : length > 24 ? 6.6 : length > 14 ? 8 : length > 10 ? 10 : length === 6 ? 11.6 : length > 5 ? 13.4 : 14.5) + 'cqw'
    node.querySelector('.sample b').textContent = item.heading
    node.querySelector('.sample').id = 'excerpt-' + i
    node.querySelector('.sample span').textContent = item.sample
    node.onclick = e => {
      if (e.detail && node.dataset.swiped) return
      if (current === i) flip()
      else choose(i)
    }
    node.onpointermove = e => {
      if (current !== i || !window.scenery.active || e.pointerType !== 'mouse' || drag || deck.classList.contains('reading')) return
      const box = node.getBoundingClientRect()
      const x = (e.clientX - box.left) / box.width - .5, y = (e.clientY - box.top) / box.height - .5
      node.style.setProperty('--yaw',x * 21 + 'deg')
      node.style.setProperty('--pitch',-y * 13 + 'deg')
      node.style.setProperty('--shine',50 + x * 110 + '%')
    }
    node.onpointerleave = () => resetTilt(node)
    node.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0) return
      delete node.dataset.swiped
      if (size === 1) return
      drag = { node, id:e.pointerId, x:e.clientX, y:e.clientY, width:node.offsetWidth }
      node.setPointerCapture(e.pointerId)
    }
    deck.append(node)
    return node
  }

  function resetTilt(node) {
    for (const prop of ['--yaw','--pitch','--shine']) node.style.removeProperty(prop)
  }

  deck.onpointermove = e => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x
    if (Math.abs(dx) < 6 && !drag.node.dataset.swiped) return
    if (!drag.node.dataset.swiped && Math.abs(dx) < Math.abs(e.clientY - drag.y)) return
    drag.node.dataset.swiped = 'true'
    deck.classList.add('dragging')
    const shift = Math.max(-1,Math.min(1,dx / drag.width))
    for (const node of visible.values()) {
      node.style.setProperty('--pull',shift * 63 + '%')
      node.style.setProperty('--roll',shift * 9 + 'deg')
    }
  }
  function release(e) {
    if (!drag || (e && drag.id !== e.pointerId)) return
    const { x, width, node } = drag
    drag = null
    deck.classList.remove('dragging')
    for (const card of visible.values()) {
      card.style.removeProperty('--pull')
      card.style.removeProperty('--roll')
    }
    if (node.dataset.swiped && e?.type === 'pointerup' && Math.abs(e.clientX - x) > Math.min(52,width * .22)) {
      choose(current + Math.sign(x - e.clientX))
    }
  }
  deck.onpointerup = deck.onpointercancel = deck.onlostpointercapture = release
  deck.addEventListener('wheel',e => {
    if (size === 1 || e.ctrlKey || e.metaKey || drag) return
    if (!e.shiftKey && Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return
    const delta = e.deltaX || e.deltaY
    if (Math.abs(delta) < (e.deltaMode ? 1 : 8)) return
    e.preventDefault()
    if (e.timeStamp - lastWheel > 420 || !lastWheel) choose(current + Math.sign(delta))
    lastWheel = e.timeStamp
  },{passive:false})

  function setOpen(value) {
    const node = visible.get(current)
    node.setAttribute('aria-expanded',value)
    const item = items[current]
    const label = item.book && !item.book.preview ? '翻看简介' : '翻开试读'
    node.setAttribute('aria-label',(value ? '合上书页' : label) + '《' + item.title + '》')
    node.querySelector('.sample').setAttribute('aria-hidden',!value)
    if (value) node.setAttribute('aria-describedby','excerpt-' + current)
    else node.removeAttribute('aria-describedby')
    deck.classList.toggle('reading',value)
  }
  function flip() { setOpen(!deck.classList.contains('reading')) }
  function close() { setOpen(false) }

  function arrange() {
    const positions = size === 1 ? [0] : size === 2 ? [0,1] : [-1,0,1]
    const keep = positions.map(side => wrap(current + side))
    const focused = deck.contains(document.activeElement)
    for (const [i,node] of visible) {
      if (keep.includes(i)) continue
      visible.delete(i)
      node.remove()
    }
    for (const side of positions) {
      const i = wrap(current + side)
      if (!visible.has(i)) visible.set(i,createVolume(i))
      const node = visible.get(i)
      resetTilt(node)
      node.dataset.side = side
      node.tabIndex = side ? -1 : 0
      if (side) {
        node.setAttribute('aria-label','选择《' + items[i].title + '》')
        node.removeAttribute('aria-expanded')
        node.removeAttribute('aria-describedby')
        node.querySelector('.sample').setAttribute('aria-hidden',true)
      }
    }
    close()
    if (focused) visible.get(current).focus({preventScroll:true})
  }

  // 长书架只在站线上显示相邻五站，完整清单可搜索。
  function stops() {
    if (size === 1) return
    const start = Math.max(0,Math.min(size - 5,current - 2))
    const focused = route.contains(document.activeElement)
    if (route.dataset.start !== String(start)) {
      route.dataset.start = start
      route.replaceChildren()
      items.slice(start,start + 5).forEach((item,n) => {
        const b = document.createElement('button')
        b.className = 'stop'
        b.innerHTML = '<span></span>'
        b.firstChild.textContent = item.title
        b.title = item.title
        b.onclick = () => choose(start + n)
        route.append(b)
      })
    }
    Array.from(route.children).forEach((b,n) => b.setAttribute('aria-current',n === current - start))
    route.style.setProperty('--at',100 * (current - start + .5) / route.children.length + '%')
    if (focused) route.children[current - start].focus({preventScroll:true})
  }

  function show(i) {
    release()
    if (!deck.isConnected) stage.replaceChildren(intro,deck)
    const changed = current !== -1 && current !== i
    current = i
    const item = items[i]
    try { sessionStorage.setItem(key,item.key) } catch {}
    document.body.dataset.cover = item.cover
    const title = $('h1')
    title.textContent = item.title
    const length = Array.from(item.title).length
    title.classList.toggle('lengthy',length > 10)
    title.classList.toggle('extended',length > 24)
    $('.lede').textContent = item.intro
    const start = $('#start'), alt = $('#chapters')
    const mark = item.book?.mark
    const next = item.book && unreadChapter(item.book)
    $('.kicker').textContent = item.book ? chapterCount(item.book) :
      '短篇　·　约 ' + Math.max(1,Math.ceil(stories[item.short].text.join('').length / 400)) + ' 分钟'
    const position = item.book && lastRead(item.book)
    if (position && (next || !mark.finished)) {
      const resume = document.createElement('span')
      resume.className = 'resume'
      resume.textContent = position
      $('.kicker').append(resume)
    }
    start.innerHTML = (item.book ? readLabel(item.book) : '读这篇故事') + icon('right')
    alt.innerHTML = item.book ? icon('shelf') + '章节目录' : '旅伴纸条' + icon('book')
    start.onclick = () => item.book ? openBook(item.book) : read(item.short)
    alt.onclick = () => item.book ? openBook(item.book,true) : read(item.short,true)
    arrange()
    stops()
    if (changed && window.scenery?.active) {
      $('.description').animate([{opacity:.32,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:330,easing:'ease-out'})
      window.dispatchEvent(new Event('storyturn'))
    }
  }
  return {items,show,last,close,flip,draw}
}
