// 仅共读站装载。只发离散事件，不上传阅读时长、滚动位置、页面 URL 或正文。
;(() => {
  const home=document.querySelector('#catalog');
  const pass=home?community?.ticket:book.ticket?.id;
  if (!pass) return;
  const sent=new Set();
  const visible=()=>document.visibilityState==='visible';
  function send(event,bookId='',chapter=0) {
    const key=[event,bookId,chapter].join('/');
    if (sent.has(key) || !visible()) return;
    sent.add(key);
    fetch('/api/events',{method:'POST',keepalive:true,credentials:'same-origin',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:pass,event,bookId,chapter})})
      .then(r=>{ if (!r.ok) sent.delete(key); }).catch(()=>sent.delete(key));
  }
  if (home) {
    const show=()=>send('home');
    show();
    addEventListener('visibilitychange',show);
    addEventListener('storyevent',({detail})=>{
      if (detail && ['letter','unseal','swap'].includes(detail.event)) send(detail.event,detail.bookId);
    });
    return;
  }
  const rule=book.readingRule;
  if (!rule) return;
  const id=book.id;
  const now=()=>performance.now();
  const clear=()=>visible() && !document.querySelector('dialog[open]') && !window.readingState.preview;
  let started=false, elapsed=0, last=now(), activeUntil=0, intentUntil=0, acted=false, wasClear=false;
  let previousY=scrollY;
  function tick() {
    const time=now(), interval=time-last, available=clear();
    last=time;
    if (!available) {
      wasClear=false;
      intentUntil=0;
      return;
    }
    if (!started) {
      started=true;
      activeUntil=time+75000;
      send('enter',id);
    }
    // 暂停计时跨越的区间全部舍弃，也避免设备唤醒、挂起后一次补算。
    if (wasClear && interval>=0 && interval<=1800 && time<=activeUntil) elapsed+=interval;
    wasClear=true;
    if (acted && elapsed>=rule.normal) send('effective',id);
  }
  function act() {
    tick();
    acted=true;
    activeUntil=now()+75000;
    tick();
  }
  function intent(event) {
    if (!event.isTrusted || !clear()) return;
    if (event.type==='keydown') {
      if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('input,textarea,select,button,a')) return;
      if (event.key==='ArrowRight' || event.key==='ArrowLeft') {
        const next=currentChapter()+(event.key==='ArrowRight'?1:-1);
        if (articles[next]) act();
        return;
      }
      if (!['PageDown','PageUp','ArrowDown','ArrowUp','Home','End',' '].includes(event.key)) return;
    }
    intentUntil=now()+1300;
  }
  for (const name of ['wheel','touchmove','keydown']) addEventListener(name,intent,{passive:true,capture:true});
  addEventListener('scroll',()=>{
    const before=previousY;
    previousY=scrollY;
    if (now()>intentUntil || !clear() || Math.abs(scrollY-before)<2) return;
    act();
    if (scrollY>before) {
      articles.forEach((node,i)=>{
        const bottom=node.getBoundingClientRect().bottom;
        if (bottom>=0 && bottom<=innerHeight+2) send('chapter',id,i+1);
      });
    }
  },{passive:true});
  get('#finishBook').addEventListener('click',event=>{
    if (!event.isTrusted || !clear()) return;
    tick();
    send('chapter',id,articles.length);
    if (get('#novel').offsetHeight<=innerHeight && elapsed>=rule.short) send('effective',id);
  },true);
  // 目录浏览、纸条、引用预览、寄信与后台期间均不累计。
  new MutationObserver(tick).observe(get('#previewBar'),{attributes:true,attributeFilter:['hidden']});
  new MutationObserver(tick).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
  addEventListener('visibilitychange',tick);
  addEventListener('pageshow',tick);
  queueMicrotask(tick);
  setInterval(tick,500);
})();
