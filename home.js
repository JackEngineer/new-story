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
const chapterCount = book => (book.private?'私人预览':book.author || '长篇连载')+(book.complete?'　·　已完结，共 ':'　·　已更新 ')+book.count+' 章'
const unreadChapter = book => book.mark?.finished && book.mark.seenCount<book.count ? book.mark.seenCount+1 : 0
const readLabel = book => unreadChapter(book) ? '读新章节' :
  book.mark?.chapter ? (book.mark.finished ? '再读一遍' : '继续阅读') : '读这本书'
function openBook(book,toc=false) {
  const hash = toc ? '#station-toc' : book.mark?.finished ? '#chapter-'+(unreadChapter(book)||1) : '#station'
  location.assign('./'+book.id+'.html'+hash)
}
const gallery=createGallery(books,stories,feature)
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
function shelf(){
  const search=gallery.items.length>5?'<input id="find" type="search" aria-label="搜索书名" placeholder="搜索书名" autocomplete="off">':''
  present('<h2 id="pageTitle">全部故事</h2>'+search+'<div class="shelf"></div><p id="empty" hidden>没找到这本书，换个词试试。</p>','回到车站',()=>dialog.close())
  const shelf=$('.shelf')
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting)continue
      gallery.draw(target,gallery.items[target.dataset.item])
      observer.unobserve(target)
    }
  },{root:dialog,rootMargin:'120px'})
  dialog.addEventListener('close',()=>observer.disconnect(),{once:true})
  for(const [i,item] of gallery.items.entries()){
    const entry=document.createElement('button')
    entry.className='entry'
    entry.innerHTML='<canvas aria-hidden="true"></canvas><span><b></b><small></small></span>'+icon('right')
    entry.querySelector('b').textContent=item.title
    entry.querySelector('small').textContent=item.book?chapterCount(item.book):item.intro
    entry.onclick=()=>item.book?openBook(item.book):read(item.short,false,true)
    const thumb=entry.querySelector('canvas')
    thumb.dataset.item=i
    shelf.append(entry)
    observer.observe(thumb)
  }
  if(search){
    const field=$('#find')
    field.oninput=()=>{
      const query=field.value.trim().toLowerCase()
      gallery.items.forEach((item,i)=>shelf.children[i].hidden=!item.title.toLowerCase().includes(query))
      $('#empty').hidden=!!shelf.querySelector('.entry:not([hidden])')
    }
  }
}
function read(id,anchor=false,fromShelf=false){
  const s=stories[id]
  present('<article><h2 id="pageTitle">'+escapeText(s.title)+'</h2></article><div id="mine" aria-live="polite"></div><form><label for="thought">留一张纸条</label><textarea id="thought" placeholder="你在哪一句停了下来？" maxlength="280" required></textarea><div class="row"><small>仅当前页面可见，刷新后清空</small><button disabled>留下纸条</button></div></form>',fromShelf?'全部故事':view==='note'?'回到 AI 旅伴':'回到车站',fromShelf?shelf:()=>dialog.close())
  const article=$('article')
  s.text.forEach((line,i)=>{
    const p=document.createElement('p')
    p.textContent=line
    article.append(p)
    if(i!==s.line)return
    p.dataset.annotated=''
    const note=document.createElement('aside')
    note.innerHTML=byline(s)+'<p>'+escapeText(s.note)+'</p><button class="return">顺着它去读《'+escapeText(stories[s.next].title)+'》'+icon('right')+'</button>'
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
$('nav').hidden=!openings.length
$('.brand').onclick=()=>feature(0)
$('#long').onclick=()=>feature(gallery.last())
$('#encounter').onclick=()=>home('story',0)
$('#companions').onclick=()=>home('note',0)
$('#next').onclick=()=>home(view,index+1)
$('#prev').onclick=()=>home(view,index-1)
$('.books').onclick=shelf
$('.close').onclick=()=>dialog.close()
dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return
  const r=dialog.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()
})
document.addEventListener('keydown',e=>{
  if(!gallery.items.length||dialog.open||e.altKey||e.ctrlKey||e.metaKey)return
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
if(!community || openings.length)feature(gallery.last())
