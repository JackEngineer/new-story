// 书架顺序独立于每日精选，保留离线短篇原有的分岔。
;(() => {
  if (openings.length || !gallery.items.length) return
  const catalog = new Map(gallery.items.filter(item=>item.book && !item.book.private).map(item=>[item.key,item]))
  const mail = (community.letters || []).filter(letter=>catalog.has(letter.id) && letter.opening)
  const encounter = $('#encounter')
  encounter.hidden = community.variant === 'A' || !mail.length
  encounter.textContent = '今晚来信'
  $('#long').before(encounter)
  $('#long').textContent = '选故事'
  encounter.onclick = () => showLetter(0)

  function event(event,bookId) {
    window.dispatchEvent(new CustomEvent('storyevent',{detail:{event,bookId}}))
  }
  function impression(section,id) {
    if (!section.isConnected) return
    // 从回信打开的页面、后台标签页，在读者实际看到来信时再计入。
    if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>impression(section,id),{once:true})
    else if (document.hidden) document.addEventListener('visibilitychange',()=>impression(section,id),{once:true})
    else if (dialog.open) dialog.addEventListener('close',()=>impression(section,id),{once:true})
    else event('letter',id)
  }
  showLetter = at => {
    const swap = view==='letter' && index!==at && mail.length>1
    selectTab('letter', at, mail.length)
    encounter.setAttribute('aria-pressed','true')
    const letter = mail[index], item = catalog.get(letter.id), book = item.book
    const sentence = letter.opening
    const station = $('#stage')
    const active = station.contains(document.activeElement)
    document.body.dataset.cover = item.cover
    $('footer').hidden = mail.length === 1
    $('#guest').hidden = true
    $('#prev').setAttribute('aria-label','上一封信')
    $('#next').setAttribute('aria-label','下一封信')
    const section = document.createElement('section')
    section.id = 'intro'
    section.innerHTML = `<div class="description" aria-live="polite" aria-atomic="true">
        <div class="kicker">寄给今晚的你</div><h1></h1><p class="lede" hidden></p>
      </div><div class="choices"><button class="choice" id="unseal">拆开来信`+icon('right')+`</button></div>`
    const envelope = document.createElement('button')
    envelope.className = 'mail'
    envelope.setAttribute('aria-expanded','false')
    envelope.setAttribute('aria-label','拆开来信')
    envelope.innerHTML = `<span class="envelope" aria-hidden="true">
      <span class="hidden-book"><canvas></canvas><strong></strong></span>
      <span class="pocket"></span>
      <span class="flap"><span class="stamp-print"><canvas></canvas></span></span>
      <span class="seal">`+icon('book')+`</span>
      <span class="mail-no"></span></span>`
    envelope.querySelector('.mail-no').textContent = '夜车邮局　·　' + String(index+1).padStart(2,'0')
    for (const canvas of envelope.querySelectorAll('canvas')) gallery.draw(canvas,item)
    station.replaceChildren(section,envelope)
    const action = $('#unseal')
    const title = $('h1')
    if (book.mark?.finished) $('.kicker').textContent = '重温读过的故事'
    title.textContent = sentence
    if ([...sentence].length > 23) title.className = 'long-line'
    function unseal() {
      if (envelope.getAttribute('aria-expanded')==='true') {
        return openBook(book)
      }
      envelope.setAttribute('aria-expanded','true')
      envelope.setAttribute('aria-label','读《'+item.title+'》')
      const coverTitle = envelope.querySelector('strong')
      coverTitle.textContent = item.title
      if (Array.from(item.title).length>20) coverTitle.className = 'extended'
      title.textContent = item.title
      title.classList.toggle('long-line',[...item.title].length>12)
      $('.kicker').textContent = chapterCount(book)
      const continuation = letter.continuation && letter.continuation!==sentence ? letter.continuation : ''
      $('.lede').textContent = continuation || letter.reason
      $('.lede').hidden = false
      if (continuation && letter.editorial && letter.reason!==continuation) {
        const editorial = document.createElement('details')
        editorial.innerHTML = '<summary>编辑推荐语</summary><p></p>'
        editorial.querySelector('p').textContent = letter.reason
        section.append(editorial)
      }
      action.innerHTML = readLabel(book)+icon('right')
      section.classList.add('opened')
      section.classList.toggle('extended',Array.from(item.title+book.author+$('.lede').textContent).length>68)
      event('unseal',book.id)
      if (window.scenery?.active) window.dispatchEvent(new Event('storyturn'))
    }
    action.onclick = envelope.onclick = unseal
    if (mail.length>1) {
      const next = document.createElement('button')
      next.id = 'another-letter'
      next.className = 'choice'
      next.textContent = '换一封'
      next.onclick = () => showLetter(index+1)
      $('.choices').append(next)
    }
    if (active) (document.getElementById('another-letter') || action).focus({preventScroll:true})
    if (swap) event('swap',book.id)
    impression(section,book.id)
  }

  function tonight() {
    const history = Array.from(catalog.values()).filter(item=>item.book.mark?.chapter)
      .sort((a,b)=>b.book.mark.revision-a.book.mark.revision)
    const updates = history.filter(item=>unreadChapter(item.book))
    const current = updates.find(item=>item.book.mark.following) || updates[0] || history.find(item=>!item.book.mark.finished)
    if (current) return feature(gallery.items.indexOf(current))
    if (!encounter.hidden) return showLetter(0)
    feature(mail.length ? gallery.items.indexOf(catalog.get(mail[0].id)) : gallery.last())
  }
  $('.brand').onclick = tonight
  tonight()
})()
