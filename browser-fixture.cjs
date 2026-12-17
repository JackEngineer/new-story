// 所有账号、投稿和阅读记录均来自当前用例的临时站。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm, mkdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { chromium, webkit } = require('playwright');

const sizes = [[320,568],[390,844],[768,1024],[1440,900]];
const story = {
  title:'寄往春天的末班车', author:'山岚', intro:'一封信在两座城市间走了十年。',
  cover:'train', chapterTitle:'没有邮戳的信', consent:true,
  text:'我在旧车站捡到一封信。\n\n收信人写的是我十年后的名字。\n\n那年的最后一班车，停在雪里。',
};

function matrix(title, run, { viewports=sizes, engines=[chromium,webkit], options } = {}) {
  for (const engine of engines) {
    test(engine.name()+' '+title, { timeout:150000 }, async t=>{
      const {createStation} = await import('./server.mjs');
      const {openStore} = await import('./store.mjs');
      // 验收密钥只供后台进程使用，不传给浏览器子进程。
      const {OPENAI_API_KEY,STORY_COMPANION_PASS,...env}=process.env;
      const browser = await engine.launch({env});
      t.after(async ()=>browser.close());
      for (const [width,height] of viewports) {
        await t.test(width+'×'+height, async t=>{
          const folder = await mkdtemp(join(tmpdir(),'new-story-browser-'));
          const dir = join(folder,'书库');
          const db = openStore(dir);
          const config = typeof options === 'function' ? options({db,publish}) : options;
          const server = await createStation({...config,dir});
          const errors = [], contexts = [];
          t.after(async ()=>{
            for (const context of contexts) await context.close();
            await new Promise(done=>{ server.close(done); server.closeAllConnections(); });
            db.close();
            await rm(folder,{recursive:true,force:true});
            assert.deepEqual(errors,[]);
          });
          await new Promise(done=>server.listen(0,'127.0.0.1',done));
          const base = 'http://127.0.0.1:'+server.address().port;
          async function page(overrides={}) {
            const context = await browser.newContext({
              baseURL:base,viewport:{width,height},hasTouch:width<=768,reducedMotion:'reduce',...overrides,
            });
            contexts.push(context);
            context.setDefaultTimeout(7000);
            context.on('page',p=>{
              p.on('pageerror',e=>errors.push(e.message));
              p.on('console',m=>{
                if (['warning','error'].includes(m.type())) errors.push(m.text());
              });
              p.on('request',req=>{
                if (/^https?:/.test(req.url()) && new URL(req.url()).origin!==base) errors.push('站外请求');
              });
            });
            return context.newPage();
          }
          async function capture(p, name, path) {
            const url = new URL(p.url());
            assert.equal(url.origin,base);
            if (path) assert.equal(url.pathname,path);
            assert.ok((await p.title()).includes('新故事'));
            assert.ok((await p.locator('body').innerText()).trim());
            assert.ok(await p.evaluate(()=>!document.querySelector('vite-error-overlay,nextjs-portal')
              && document.documentElement.scrollWidth<=innerWidth),name+' 页面溢出或报错');
            if (!process.env.STORY_EVIDENCE) return;
            const out = resolve(process.env.STORY_EVIDENCE,engine.name()+'-'+width);
            await mkdir(out,{recursive:true});
            await p.screenshot({path:join(out,name+'.png'),animations:'disabled'});
          }
          function publish(author, changes={}) {
            const item=db.submit(author,{...story,...changes});
            db.review('submissions',item.id,{action:'approve'});
            return item.bookId;
          }
          const post = (p,path,data)=>p.request.post(path,{data,headers:{origin:base}});
          await run({db,page,base,dir,publish,capture,post,engine,width,height,t});
        });
      }
    });
  }
}
module.exports={matrix,story,sizes};
