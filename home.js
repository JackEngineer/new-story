const {books, stories, openings, community} = JSON.parse(document.querySelector('#catalog').textContent)
const escapeText = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const color = value => /^#[a-f0-9]{6}$/i.test(value) ? value : '#354c6b'
const notes = stories.map(()=>[])
const $=sel=>document.querySelector(sel)
const icon=id=>'<svg aria-hidden="true"><use href="#'+id+'"/></svg>'
const robot=s=>'<svg class="robot" aria-hidden="true" style="--bot:'+color(s.bot)+'"><use href="#bot"/></svg>'
const byline=s=>'<div class="byline">'+robot(s)+'<span>'+escapeText(s.agent)+'<small>AI 旅伴 · 示例纸条</small></span></div>'
const lines=a=>a.map(t=>'<span>'+escapeText(t)+'</span>').join('')
const dialog=$('dialog'), page=$('.page')
let view='novel', index=0
let showLetter
const chapterCount = book => (book.private?'仅本机可见':book.author || '本地书架')+'  ·  '+(book.complete?'全 ':'已更新 ')+book.count+' 章'
const unreadChapter = book => book.mark?.finished && book.mark.seenCount<book.count ? book.mark.seenCount+1 : 0
const readLabel = book => unreadChapter(book) ? '读新章节' :
  book.mark?.chapter ? (book.mark.finished ? '再读一遍' : '继续阅读') : '开始阅读'
const lastRead = book => {
  const mark=book.mark
  const next=unreadChapter(book)
  if(next)return '更新 '+(book.count-next+1)+' 章  ·  从第 '+next+' 章读起'
  if(!mark?.chapter)return ''
  if(mark.finished)return book.complete?'已读完':'已追平'
  return '上次读到第 '+mark.chapter+' 章'+(mark.block?' · 第 '+mark.block+' 段':'')
}
// 本机书签以 0 为第一章，公开作品使用车票，两个来源不能相互覆盖。
for(const book of books){
  if(community && !book.private)continue
  try {
    const mark=JSON.parse(localStorage.getItem('new-story:book:'+book.id))
    if(Number.isInteger(mark?.chapter) && mark.chapter>=0 && mark.chapter<book.count && Number.isInteger(mark.block) && mark.block>=0){
      book.mark={chapter:mark.chapter+1,block:mark.block,updatedAt:mark.updatedAt || 0}
    }
  }catch{}
}
function openBook(book,toc=false) {
  const hash = toc ? '#station-toc' : book.mark?.finished ? '#chapter-'+(unreadChapter(book)||1) : '#station'
  location.assign('./'+book.id+'.html'+hash)
}
const gallery=createGallery(books,stories,feature)
const bookItems=gallery.items.filter(item=>item.book)
const onShelf=bookItems.filter(({book})=>book.private || !community || book.mark)
const readTime=({book})=>Number(new Date(book.mark?.updatedAt||0))
onShelf.sort((a,b)=>{
  const first=a.book.mark, second=b.book.mark
  if(first?.revision && second?.revision)return second.revision-first.revision
  return readTime(b)-readTime(a) || (second?.revision||0)-(first?.revision||0)
})
const updates=onShelf.filter(({book})=>unreadChapter(book))
const latest=onShelf.find(({book})=>book.mark?.chapter && !book.mark.finished)
const pick=community?.letters?.[0]
const featured=bookItems.find(item=>item.key===pick?.id)
const lead=latest || updates.find(item=>item.book.mark.following) || updates[0] ||
  bookItems.find(item=>item.book.private) || featured
function firstPage(){
  feature(lead ? gallery.items.indexOf(lead) : gallery.last())
  scrollTo(0,0)
}
function selectTab(mode,at,length){
  view=mode
  document.body.dataset.view=mode
  index=(at+length)%length
  for(const [id,key] of [['long','novel'],['encounter','story'],['companions','note']]){
    $('#'+id).setAttribute('aria-pressed',mode===key)
  }
  $('footer').hidden=length<2 && mode==='novel'
  $('#guest').hidden=mode==='novel'
  $('#route').hidden=mode!=='novel'
  $('#prev').setAttribute('aria-label',mode==='novel'?'上一本':'上一个')
  $('#next').setAttribute('aria-label',mode==='novel'?'下一本':'下一个')
  $('#counter').textContent=String(index+1).padStart(2,'0')
  $('.count em').textContent=String(length).padStart(2,'0')
}
function feature(at){
  if(!gallery.items.length)return
  selectTab('novel',at,gallery.items.length)
  gallery.show(index)
}
function home(mode,at){
  if(mode==='novel')return feature(at)
  if(mode==='letter')return showLetter(at)
  selectTab(mode,at,openings.length)
  const o=openings[index], s=stories[index], isStory=mode==='story'
  const section=document.createElement('section')
  section.setAttribute('aria-live','polite')
  section.id='intro'
  if(isStory){
    section.innerHTML='<div class="kicker">'+escapeText(o.place)+'　'+escapeText(o.time)+'</div><h1>'+lines(o.title)+'</h1><p class="lede">'+escapeText(o.detail)+'</p>'
  }else{
    section.className='note'
    section.innerHTML=byline(s)+'<h1>'+lines(s.quote)+'</h1><p class="lede">写在《'+escapeText(s.title)+'》第 '+escapeText(s.line+1)+' 段旁</p>'
  }
  const choices=document.createElement('div')
  choices.className='choices'
  const links=isStory?o.choices:[['读这一段',index],['下一张纸条',null]]
  for(const [label,id] of links){
    const b=document.createElement('button')
    b.className='choice'
    b.innerHTML=escapeText(label)+icon('right')
    b.onclick=()=>id===null?home('note',index+1):read(id,!isStory)
    choices.append(b)
  }
  section.append(choices)
  const active=document.activeElement
  const keepFocus=$('#stage').contains(active)
  $('#stage').replaceChildren(section)
  if(keepFocus)choices.lastChild.focus({preventScroll:true})
  $('#guest').innerHTML=robot(s)+'<span><small>'+escapeText(s.agent)+' · AI 旅伴</small>'+(isStory?'翻开它的纸条':'看它推荐的下一篇')+'</span>'+icon('right')
  $('#guest').onclick=()=>isStory?home('note',index):read(s.next)
}
function present(content,backText,action){
  page.innerHTML=content
  $('#back').innerHTML=icon('left')+backText
  $('#back').onclick=action
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
  $('#back').focus({preventScroll:true})
}
function findBooks(items,value){
  const normal=text=>text.normalize('NFKC').toLowerCase().replace(/[\s《》]/gu,'')
  const query=normal(value)
  return items.filter(item=>normal(item.title).includes(query) || normal(item.book?.author || '').includes(query))
}
function entryFor(item,style,back){
  const entry=document.createElement('button')
  entry.className=style
  entry.innerHTML='<canvas aria-hidden="true"></canvas><span><b></b><small></small><em></em></span>'+icon('right')
  entry.querySelector('b').textContent=item.title
  const tags=[]
  if(item.book?.mark?.saved)tags.push('已收藏')
  if(item.book?.mark?.following)tags.push('追更中')
  entry.querySelector('small').textContent=item.book ? [chapterCount(item.book),...tags].join(' · ') : item.intro
  entry.querySelector('em').textContent=item.book ? lastRead(item.book) || '开始阅读' : '读短篇'
  entry.onclick=()=>item.book ? openBook(item.book) : read(item.short,false,back)
  return entry
}
function shelf(mine=false){
  const items=mine ? onShelf : gallery.items
  const title=mine?'我的书架':'书库'
  const manage=mine && community && !items.every(item=>item.book.private) ? '<a class="manage-books" href="/ticket">管理收藏、追更与接续码'+icon('right')+'</a>' : ''
  const search=items.length && (!mine || items.length>1) ? '<input id="find" type="search" aria-label="搜索书名或作者" placeholder="搜索书名、作者" autocomplete="off">' : ''
  const empty=items.length?'没找到这本书，换个词试试。':mine?'开始阅读后，在这里接着读。':'还没有上架作品。'
  present('<h2 id="pageTitle">'+title+'</h2>'+manage+search+'<div class="shelf"></div><p id="empty" role="status">'+empty+'</p>','返回首页',()=>dialog.close())
  const list=$('.shelf')
  if(!items.length){
    if(mine && gallery.items.length){
      const browse=document.createElement('button')
      browse.className='return'
      browse.textContent='去书库找书'
      browse.onclick=()=>shelf()
      list.after(browse)
    }
    return
  }
  $('#empty').hidden=true
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting)continue
      gallery.draw(target,items[target.dataset.item])
      observer.unobserve(target)
    }
  },{root:dialog,rootMargin:'120px'})
  dialog.addEventListener('close',()=>observer.disconnect(),{once:true})
  for(const [i,item] of items.entries()){
    const entry=entryFor(item,'entry',true)
    const thumb=entry.querySelector('canvas')
    thumb.dataset.item=i
    const row=document.createElement('div')
    row.className='shelf-row'
    row.append(entry)
    if(item.book?.count>1){
      const toc=document.createElement('button')
      toc.className='open-directory'
      toc.textContent='目录'
      toc.setAttribute('aria-label','《'+item.title+'》目录')
      toc.onclick=()=>openBook(item.book,true)
      entry.lastChild.remove()
      row.append(toc)
    }
    list.append(row)
    observer.observe(thumb)
  }
  const field=$('#find')
  if(!field)return
  let filter=()=>true
  field.oninput=()=>{
    const matches=new Set(findBooks(items,field.value).filter(filter))
    items.forEach((item,i)=>list.children[i].hidden=!matches.has(item))
    $('#empty').hidden=!!matches.size
    dialog.scrollTop=0
  }
  field.onkeydown=e=>{
    if(!e.isComposing && e.key==='Enter'){
      e.preventDefault()
      list.querySelector('.shelf-row:not([hidden]) .entry')?.click()
    }
  }
  if(mine){
    const filters=document.createElement('div')
    filters.className='shelf-filters'
    const choices=[
      ['全部',()=>true],
      ['在读',({book})=>book.mark?.chapter && !book.mark.finished],
      ['收藏',({book})=>book.mark?.saved],
      ['追更',({book})=>book.mark?.following],
    ]
    for(const [label,test] of choices){
      const matching=items.filter(test).length
      if(!matching || (label!=='全部' && matching===items.length))continue
      const tab=document.createElement('button')
      tab.textContent=label+' '+matching
      tab.setAttribute('aria-pressed',label==='全部')
      tab.onclick=()=>{
        for(const node of filters.children)node.setAttribute('aria-pressed',node===tab)
        filter=test
        field.oninput()
      }
      filters.append(tab)
    }
    if(filters.children.length>1)list.before(filters)
  }
}
function browseRow(name,items){
  if(!items.length)return
  const row=document.createElement('section')
  row.innerHTML='<div class="row-heading"><h2></h2><button>查看书库'+icon('right')+'</button></div><div class="book-row"></div>'
  row.querySelector('h2').textContent=name
  row.querySelector('button').onclick=()=>shelf()
  for(const item of items.slice(0,3)){
    const card=entryFor(item,'book-card')
    gallery.draw(card.querySelector('canvas'),item)
    row.lastChild.append(card)
  }
  $('#browse').append(row)
}
function browseBooks(){
  const shorts=gallery.items.filter(item=>!item.book)
  const books=bookItems.filter(item=>!updates.includes(item))
  browseRow('连载更新',updates)
  if(books.length>1 || (books.length && books[0]!==lead)){
    browseRow(community && !books.some(item=>item.book.private) ? '最近更新' : '书库',books)
  }
  const selection=community?.letters?.find(letter=>letter.editorial)
  const item=bookItems.find(item=>item.key===selection?.id)
  if(item){
    const section=document.createElement('section')
    section.className='editor-pick'
    section.innerHTML='<h2>编辑推荐</h2><button><span><b></b><small></small></span>'+icon('right')+'</button>'
    section.querySelector('b').textContent=item.title
    section.querySelector('small').textContent=selection.reason
    section.querySelector('button').onclick=()=>openBook(item.book)
    $('#browse').append(section)
  }
  browseRow('短篇故事',shorts)
}
const searchBooks=$('#searchBooks')
const results=$('#searchResults')
function searchCatalog(){
  results.replaceChildren()
  results.hidden=!searchBooks.value.trim()
  if(results.hidden)return
  const matches=findBooks(gallery.items,searchBooks.value)
  for(const item of matches.slice(0,6)){
    const button=entryFor(item,'match')
    gallery.draw(button.querySelector('canvas'),item)
    results.append(button)
  }
  if(!matches.length)results.innerHTML='<p role="status">没有匹配的书名或作者</p>'
  if(matches.length>6){
    const all=document.createElement('button')
    all.textContent='查看全部 '+matches.length+' 个结果'
    all.onclick=()=>{
      shelf()
      $('#find').value=searchBooks.value
      $('#find').oninput()
    }
    results.append(all)
  }
}
searchBooks.oninput=searchBooks.onfocus=searchCatalog
$('.lookup').addEventListener('focusout',e=>{
  if(!e.currentTarget.contains(e.relatedTarget))results.hidden=true
})
results.addEventListener('mousedown',e=>e.preventDefault())
$('.lookup').onkeydown=e=>{
  if(e.isComposing)return
  const row=e.target.closest('button')
  if(e.key==='Escape'){
    searchBooks.focus()
    results.hidden=true
  }else if(e.key==='Enter' && !row && !results.hidden){
    e.preventDefault()
    results.querySelector('button')?.click()
  }else if(e.key==='ArrowDown' || e.key==='ArrowUp'){
    e.preventDefault()
    const next=e.key==='ArrowDown'?row?.nextElementSibling || results.firstElementChild : row?.previousElementSibling || searchBooks
    next?.focus()
  }
}
function read(id,anchor=false,fromShelf=false){
  const s=stories[id]
  present('<article><h2 id="pageTitle">'+escapeText(s.title)+'</h2></article><div id="mine" aria-live="polite"></div><form><label for="thought">留一张纸条</label><textarea id="thought" placeholder="你在哪一句停了下来？" maxlength="280" required></textarea><div class="row"><small>仅当前页面可见，刷新后清空</small><button disabled>留下纸条</button></div></form>',fromShelf?'返回书库':view==='note'?'回到 AI 旅伴':'返回首页',fromShelf?()=>shelf():()=>dialog.close())
  const article=$('article')
  s.text.forEach((line,i)=>{
    const p=document.createElement('p')
    p.textContent=line
    article.append(p)
    if(i!==s.line)return
    p.dataset.annotated=''
    const note=document.createElement('details')
    note.open=anchor
    note.className='short-note'
    note.innerHTML='<summary>旅伴纸条</summary><aside>'+byline(s)+'<p>'+escapeText(s.note)+'</p><button class="return">顺着它去读《'+escapeText(stories[s.next].title)+'》'+icon('right')+'</button></aside>'
    note.querySelector('button').onclick=()=>read(s.next,false,fromShelf)
    article.append(note)
  })
  function addNote(value){
    const entry=document.createElement('div')
    entry.className='mine'
    entry.innerHTML='<small>我的纸条</small><p></p>'
    entry.querySelector('p').textContent=value
    $('#mine').append(entry)
  }
  notes[id].forEach(addNote)
  const field=$('#thought'), submit=$('form button')
  field.oninput=()=>submit.disabled=!field.value.trim()
  $('form').onsubmit=e=>{
    e.preventDefault()
    const value=field.value.trim()
    if(!value)return
    notes[id].push(value)
    addNote(value)
    field.value=''
    submit.disabled=true
    $('#mine').lastChild.scrollIntoView({block:'center'})
    field.focus({preventScroll:true})
  }
  if(anchor)requestAnimationFrame(()=>{if(dialog.open&&article.isConnected)article.querySelector('[data-annotated]').scrollIntoView({block:'start'})})
}
$('#companions').hidden=!community && !openings.length
$('#encounter').hidden=!openings.length
$('.brand').onclick=$('#long').onclick=firstPage
$('#encounter').onclick=()=>{
  home('story',0)
  $('.choices button').focus({preventScroll:true})
  scrollTo(0,0)
}
$('#companions').onclick=()=>home('note',0)
$('#next').onclick=()=>home(view,index+1)
$('#prev').onclick=()=>home(view,index-1)
$('.books').onclick=()=>shelf()
$('#myShelf').onclick=()=>shelf(true)
$('.close').onclick=()=>dialog.close()
dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return
  const r=dialog.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()
})
document.addEventListener('keydown',e=>{
  if(!gallery.items.length||dialog.open||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.target.closest('.lookup'))return
  if(e.key==='/'){
    e.preventDefault()
    return searchBooks.focus()
  }
  if(view==='letter'){
    if(e.key==='Escape')return feature(gallery.last())
    if(e.target===document.body && (e.key==='Enter'||e.code==='Space')){
      e.preventDefault()
      return $('#unseal').click()
    }
    if($('#another-letter')===null)return
  }
  if(view==='novel'){
    if(e.key==='Escape')gallery.close()
    if(e.target===document.body && e.key==='Enter')$('#start').click()
    if(e.target===document.body && e.code==='Space'){e.preventDefault();gallery.flip()}
    if(gallery.items.length<2)return
  }
  if(e.key==='ArrowLeft')home(view,index-1)
  if(e.key==='ArrowRight')home(view,index+1)
})
addEventListener('pageshow',event=>{if(event.persisted)location.reload()})
browseBooks()
firstPage()
