// 只在作者允许公开摘录的阅读页装载。复用阅读器的对话框，暂停背景和阅读计时。
;(() => {
  if (!book.allowShare || !ticket) return;
  const selected = element('button', '寄给朋友');
  selected.id = 'shareSelected';
  selected.hidden = true;
  selected.onpointerdown = event => event.preventDefault();
  document.body.append(selected);

  const paragraphs = articles.map(article => [...article.querySelectorAll('.text > p')]);
  function selectQuote() {
    const selection = getSelection();
    selected.hidden = true;
    if (menu.open || !selection.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const parent = range.commonAncestorContainer;
    const p = (parent.nodeType===1 ? parent : parent.parentElement)?.closest('#novel .text > p');
    const words = range.toString().trim();
    if (!p || !words || !p.textContent.includes(words)) return;
    const chapter = articles.indexOf(p.closest('article'));
    const paragraph = paragraphs[chapter].indexOf(p);
    const rect = range.getBoundingClientRect();
    if (rect.bottom<0 || rect.top>innerHeight) return;
    selected.hidden = false;
    const left = (rect.left+rect.right-selected.offsetWidth)/2;
    const top = rect.bottom+82 < innerHeight-64 ? rect.bottom+38 : rect.top-84;
    selected.style.left = Math.max(8,Math.min(left,innerWidth-selected.offsetWidth-8))+'px';
    selected.style.top = Math.max(66,Math.min(top,innerHeight-116))+'px';
    selected.onclick = () => compose(chapter+1,paragraph+1,words);
  }
  document.addEventListener('selectionchange',selectQuote);
  window.addEventListener('scroll',()=>{ if (!selected.hidden) selectQuote(); },{passive:true});
  window.addEventListener('resize',selectQuote);

  const source = menu.querySelector('.notes-quote');
  if (source) {
    const byParagraph = element('button','寄给朋友');
    byParagraph.id = 'shareParagraph';
    byParagraph.onclick = () => {
      if (source.dataset.reached!=='true') return;
      const [chapter,paragraph] = [...menu.querySelectorAll('.notes-filters select')].map(field=>Number(field.value));
      compose(chapter,paragraph);
    };
    source.after(byParagraph);
  }
  const end = element('button','寄给朋友');
  end.id = 'shareEnd';
  end.onclick = () => compose(articles.length,paragraphs.at(-1).length);
  get('.end-actions').append(end);

  function compose(chapter,paragraph,words) {
    const original = paragraphs[chapter-1][paragraph-1].textContent;
    selected.hidden = true;
    getSelection().removeAllRanges();
    const fromNotes = menu.open;
    const scroll = menu.scrollTop;
    const page = element('section');
    page.id = 'sharePage';
    page.innerHTML = `
      <div class="panel-top"><h2 id="writeTitle">寄给一个人</h2>
        <button id="closeShare" type="button" aria-label="关闭来信">×</button></div>
      <form id="writeLetter">
        <div class="share-source"></div>
        <label for="shareQuote">原文摘录</label>
        <textarea id="shareQuote" rows="3" aria-describedby="quoteLength" spellcheck="false"></textarea>
        <div class="share-row"><button type="button" id="keepSelection">只留选中部分</button><button type="button" id="restoreQuote">整段</button><span id="quoteLength"></span></div>
        <label for="shareMessage">寄语 <small>选填</small></label>
        <textarea id="shareMessage" rows="2" aria-describedby="messageLength" placeholder="为什么想把这句话寄给对方？"></textarea>
        <div class="share-row"><span id="messageLength"></span></div>
        <p>拿到链接的人都能读到这封信。</p>
        <button id="createLetter" class="primary" type="submit">生成来信</button>
      </form>
      <div id="readyLetter" hidden>
        <canvas role="img" aria-label="故事来信图片"></canvas>
        <input id="letterLink" readonly aria-label="来信链接">
        <div class="share-row"><button type="button" class="primary" id="copyLetter">复制链接</button>
        <a id="saveLetter" download="新故事-寄给你的信.png">保存图片</a></div>
      </div>
      <p id="shareStatus" role="status"></p>`;
    const $ = selector => page.querySelector(selector);
    const quote = $('#shareQuote'), message = $('#shareMessage'), send = $('#createLetter');
    const status = $('#shareStatus');
    $('.share-source').textContent = '《'+book.title+'》 · '+book.author+' · 第 '+chapter+' 章';
    quote.value = words || original;
    menu.append(page);
    menu.classList.add('writing');
    menu.setAttribute('aria-labelledby','writeTitle');
    if (!menu.open) menu.showModal();
    menu.scrollTop = 0;
    $('#closeShare').focus({preventScroll:true});
    function clear() {
      menu.removeEventListener('close',clear);
      menu.removeEventListener('cancel',back);
      menu.classList.remove('writing');
      menu.setAttribute('aria-labelledby','panelName');
      page.remove();
      if (fromNotes && menu.open) {
        menu.scrollTop = scroll;
        get('#shareParagraph').focus({preventScroll:true});
      }
    }
    function back(event) {
      event.preventDefault();
      if (!fromNotes) menu.close();
      clear();
    }
    $('#closeShare').onclick = back;
    menu.addEventListener('cancel',back);
    menu.addEventListener('close',clear,{once:true});
    function check() {
      const text = quote.value.trim(), length = [...text].length, size = [...message.value.trim()].length;
      $('#quoteLength').textContent = length+' / 180';
      $('#messageLength').textContent = size+' / 80';
      const error = !length || !original.includes(text) ? '请保留同一段里连续的原文和标点。' :
        length>180 ? '请在原文中选中想寄出的文字，最多 180 字。' :
        size>80 ? '寄语最多 80 字。' : '';
      status.textContent = error;
      send.disabled = !!error;
      return !error;
    }
    quote.oninput = message.oninput = check;
    $('#restoreQuote').onclick = () => { quote.value = original; check(); };
    $('#keepSelection').onclick = () => {
      const text = quote.value.slice(quote.selectionStart,quote.selectionEnd);
      if (!text.trim()) {
        quote.focus();
        status.textContent = '请先在摘录里选中想寄出的文字。';
        return;
      }
      quote.value = text;
      check();
    };
    check();
    $('#writeLetter').onsubmit = async event => {
      event.preventDefault();
      if (send.disabled || !check()) return;
      const data = {chapter,paragraph,quote:quote.value.trim(),message:message.value.trim()};
      const controls = [...event.currentTarget.elements];
      for (const field of controls) field.disabled = true;
      status.textContent = '正在生成来信…';
      try {
        const response = await fetch(endpoint+'/share',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...data,ticket:ticket.id}),
        });
        const result = await response.json();
        if (!page.isConnected) return;
        if (!response.ok || !/^\/share\/[a-zA-Z0-9_-]{32}$/.test(result.path)) {
          status.textContent = result.error || '未能生成来信，请稍后重试。';
          return;
        }
        const url = new URL(result.path,location.origin).href;
        const link = $('#letterLink');
        link.value = url;
        link.onclick = () => link.select();
        $('#copyLetter').onclick = async () => {
          try {
            await navigator.clipboard.writeText(url);
            status.textContent = '链接已复制。';
          } catch {
            link.focus();
            link.select();
            status.textContent = '请手动复制已选中的链接。';
          }
        };
        $('#writeLetter').hidden = true;
        $('#readyLetter').hidden = false;
        $('#writeTitle').textContent = '来信已备好';
        menu.scrollTop = 0;
        status.textContent = '';
        try {
          const canvas = $('canvas');
          drawLetter(canvas,data);
          $('#saveLetter').href = canvas.toDataURL('image/png');
        } catch {
          $('canvas').hidden = $('#saveLetter').hidden = true;
          status.textContent = '暂时无法生成图片，仍可复制链接。';
        }
        $('#copyLetter').focus({preventScroll:true});
      } catch {
        status.textContent = '暂时无法连接车站，请稍后重试。';
      } finally {
        for (const field of controls) field.disabled = false;
        if (page.isConnected && status.textContent) status.scrollIntoView({block:'nearest'});
      }
    };
  }

  // 按实际字宽排版，不把书名、寄语或末句裁出分享图。图片中没有站内链接或用户标识。
  function drawLetter(canvas,{quote,message}) {
    const ctx = canvas.getContext('2d');
    const song = '"Songti SC",STSong,"Noto Serif CJK SC",serif';
    const sans = '"PingFang SC","Microsoft YaHei",sans-serif';
    const textFont = 'bold 50px '+song;
    const bylineFont = '34px '+sans;
    const messageFont = '40px '+song;
    const split = typeof Intl.Segmenter==='function' && new Intl.Segmenter('zh',{granularity:'grapheme'});
    function wrap(text,font) {
      ctx.font = font;
      const rows = [];
      let line = '';
      const chars = split ? Array.from(split.segment(text),part=>part.segment) : Array.from(text);
      for (const char of chars) {
        if (char==='\n' || ctx.measureText(line+char).width>814) {
          rows.push(line);
          line = '';
        }
        if (char!=='\n') line += char;
      }
      if (line) rows.push(line);
      return rows;
    }
    const excerpt = wrap(quote,textFont);
    const title = wrap('《'+book.title+'》  ·  '+book.author,bylineFont);
    const postscript = wrap(message,messageFont);
    const height = excerpt.length*80+title.length*56+(postscript.length ? 96+postscript.length*64 : 0);
    const available = Math.min(2340,Math.max(560,height));
    canvas.width = 1080;
    canvas.height = 790+available;
    const bottom = canvas.height;
    const rect = (x,y,w,h,color) => { ctx.fillStyle=color; ctx.fillRect(x,y,w,h); };
    const circle = (x,y,r,color) => {
      ctx.fillStyle=color; ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
    };
    const triangle = (x,y,a,b,c,d,color) => {
      ctx.fillStyle=color; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(a,b); ctx.lineTo(c,d); ctx.fill();
    };
    const sky = ctx.createLinearGradient(0,0,0,480);
    sky.addColorStop(0,'#0c1b36'); sky.addColorStop(.7,'#46436b'); sky.addColorStop(1,'#b66760');
    rect(0,0,1080,bottom,'#101f39');
    rect(0,0,1080,490,sky);
    for (let i=0; i<165; i++) {
      const size = i%7===0 ? 6 : 3;
      rect((i*3269+103)%1080,i*i*81%328,size,size,'#fff0bcba');
    }
    circle(831,182,91,'#fad39015');
    circle(831,182,80,'#fad39033');
    circle(831,182,66,'#ffe3b7');
    for (let x=0; x<1080; x+=10) {
      const ridge = Math.round(26+6*Math.sin(x/95)+2*Math.cos(x/21));
      rect(x,ridge*10,10,490-ridge*10,'#283251');
      const valley = 34+Math.floor(4*Math.sin(x/132+1)+Math.cos(x/36));
      rect(x,valley*10,10,490-valley*10,'#182745');
    }
    rect(0,388,1080,9,'#c7986f');
    rect(0,397,1080,18,'#0d1830');
    for (let i=0; i<4; i++) {
      const x=56+i*217;
      rect(x,308,210,74,'#0b1931');
      rect(x+7,316,196,52,'#51475f');
      rect(x+5,364,200,7,'#daa96e');
      for (let j=0; j<6; j++) {
        rect(x+13+31*j,324,23,27,'#ffe1a1');
        rect(x+13+31*j,324,23,6,'#e69b62');
      }
      circle(x+32,380,11,'#08132b');
      circle(x+176,380,11,'#08132b');
    }
    rect(910,326,44,56,'#0d1931');
    rect(917,335,30,13,'#fab56f');
    rect(950,359,23,13,'#ffe6aa');
    ctx.fillStyle='#fff0ca'; ctx.font='bold 48px '+song;
    ctx.fillText('新故事',76,98);
    ctx.font='32px '+sans;
    ctx.fillStyle='#ffcf8d'; ctx.fillText('夜车邮局',76,153);
    // 上半部保留窗景，纸张底部露出折口与火漆。
    rect(50,440,980,bottom-505,'#dfb380');
    rect(73,430,934,bottom-551,'#fff1d5');
    rect(93,453,894,3,'#c5894b');
    rect(93,464,894,2,'#c5894b');
    ctx.save();
    ctx.translate(540,536+Math.max(0,(available-height)/2));
    const scale = Math.min(1,available/height);
    ctx.scale(scale,scale);
    function write(rows,font,line,color) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = font;
      ctx.fillStyle = color;
      for (const row of rows) {
        ctx.fillText(row,0,line/2);
        ctx.translate(0,line);
      }
    }
    write(excerpt,textFont,80,'#182947');
    ctx.translate(0,35);
    write(title,bylineFont,56,'#765030');
    if (message) {
      rect(-55,42,110,3,'#bb8953');
      ctx.translate(0,96);
      write(postscript,messageFont,64,'#714131');
    }
    ctx.restore();
    triangle(50,bottom-65,50,bottom-270,562,bottom-81,'#dbab71');
    triangle(1030,bottom-65,1030,bottom-270,518,bottom-81,'#dfb77f');
    triangle(50,bottom-65,540,bottom-207,1030,bottom-65,'#f0cea1');
    circle(540,bottom-181,54,'#92382a');
    circle(540,bottom-186,50,'#b95037');
    circle(540,bottom-186,43,'#ffd293');
    circle(540,bottom-186,40,'#ab472e');
    ctx.fillStyle='#ffe0a8'; ctx.textAlign='center'; ctx.font='44px '+song;
    ctx.fillText('✦',540,bottom-170);
  }
})();
