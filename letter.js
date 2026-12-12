// 已编排的短篇沿用原有分岔。站内上架作品只取读者已经能看到的首章试读。
;(() => {
  if (openings.length) return
  const mail = gallery.items.filter(item => item.book?.preview && !item.book.private)
  if (!mail.length) return
  for (let i = mail.length - 1; i > 0; i--) {
    const pick = Math.floor(Math.random() * (i + 1))
    ;[mail[i], mail[pick]] = [mail[pick], mail[i]]
  }
  const encounter = $('#encounter')
  encounter.hidden = false
  encounter.onclick = () => showLetter(view === 'letter' ? index + 1 : 0)

  function excerpt(item) {
    const text = item.sample.split('\n')[0].trim() || item.intro
    const line = text.match(/^.{10,}?[。！？!?][”」』]?/u)?.[0] ?? text
    return [...line].length <= 39 ? line : [...line].slice(0,38).join('') + '…'
  }
  showLetter = at => {
    selectTab('letter', at, mail.length)
    encounter.setAttribute('aria-pressed','true')
    const item = mail[index], book = item.book
    const sentence = excerpt(item)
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
    title.textContent = sentence
    if ([...sentence].length > 23) title.className = 'long-line'
    function unseal() {
      if (envelope.getAttribute('aria-expanded')==='true') {
        feature(gallery.items.indexOf(item))
        return openBook(book)
      }
      envelope.setAttribute('aria-expanded','true')
      envelope.setAttribute('aria-label','读《'+item.title+'》')
      envelope.querySelector('strong').textContent = item.title
      title.textContent = item.title
      title.classList.toggle('long-line',[...item.title].length>12)
      $('.kicker').textContent = chapterCount(book)
      $('.lede').textContent = sentence
      $('.lede').hidden = false
      action.innerHTML = '读这本书'+icon('right')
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
  }
})()
