const {books, stories, openings} = JSON.parse(document.querySelector('#catalog').textContent)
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
const chapterCount = book => '长篇连载　·　已更新 '+book.count+' 章'
const openBook = (book,toc=false) => location.assign('./'+book.id+'.html'+(toc?'#station-toc':'#station'))
function selectTab(mode,at,length){
  view=mode
  index=(at+length)%length
  for(const [id,key] of [['long','novel'],['encounter','story'],['companions','note']]){
    $('#'+id).setAttribute('aria-pressed',mode===key)
  }
  $('footer').hidden=length<2 && mode==='novel'
  $('#guest').hidden=mode==='novel'
  $('#counter').textContent=String(index+1).padStart(2,'0')
  $('.count em').textContent=String(length).padStart(2,'0')
}
function feature(at){
  selectTab('novel',at,books.length)
  const book=books[index]
  $('#stage').innerHTML='<section id="intro" class="full"><div class="kicker"></div><h1></h1><p class="lede"></p><div class="choices"><button class="choice" id="start">读这本书'+icon('right')+'</button><button class="choice" id="chapters">章节目录'+icon('shelf')+'</button></div></section>'
  $('.kicker').textContent=chapterCount(book)
  $('h1').textContent=book.title
  $('.lede').textContent=book.intro
  $('#start').onclick=()=>openBook(book)
  $('#chapters').onclick=()=>openBook(book,true)
}
function home(mode,at){
  if(mode==='novel')return feature(at)
  selectTab(mode,at,openings.length)
  const o=openings[index], s=stories[index], isStory=mode==='story'
  const section=document.createElement('section')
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
  present('<h2 id="pageTitle">全部故事</h2><div class="shelf"></div>','回到车站',()=>dialog.close())
  for(const book of books){
    const entry=document.createElement('button')
    entry.className='entry'
    entry.innerHTML='<em></em><span><b></b><small></small></span>'+icon('right')
    const [mark,tint]={mountain:['山','#203551'],harbor:['潮','#275768'],city:['城','#4c425e']}[book.world]
    entry.querySelector('em').style.background=tint
    entry.querySelector('em').textContent=mark
    entry.querySelector('b').textContent=book.title
    entry.querySelector('small').textContent=chapterCount(book)
    entry.onclick=()=>openBook(book)
    $('.shelf').append(entry)
  }
  stories.forEach((s,i)=>{
    const b=document.createElement('button')
    b.className='entry'
    b.innerHTML='<em style="background:'+color(s.color)+'">'+escapeText(s.mark)+'</em><span><b>'+escapeText(s.title)+'</b><small>'+escapeText(s.hint)+'</small></span>'+icon('right')
    b.onclick=()=>read(i,false,true)
    $('.shelf').append(b)
  })
}
function read(id,anchor=false,fromShelf=false){
  const s=stories[id]
  present('<article><h2 id="pageTitle">'+escapeText(s.title)+'</h2></article><div id="mine" aria-live="polite"></div><form><label for="thought">留一张纸条</label><textarea id="thought" placeholder="你在哪一句停了下来？" maxlength="280" required></textarea><div class="row"><small>仅当前页面可见，刷新后清空</small><button disabled>留下纸条</button></div></form>',fromShelf?'全部故事':view==='story'?'回到车站':'回到 AI 旅伴',fromShelf?shelf:()=>dialog.close())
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
$('.brand').onclick=$('#long').onclick=()=>feature(0)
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
  if(dialog.open||(view==='novel' && books.length<2)||e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key==='ArrowLeft')home(view,index-1)
  if(e.key==='ArrowRight')home(view,index+1)
})
feature(0)
