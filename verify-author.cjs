const assert = require('node:assert/strict');
const {matrix,story} = require('./browser-fixture.cjs');

matrix('作者在投稿记录中切换连载与完结，车票区分追平与完结', async ({page,db,post,capture})=>{
  const author=await page(), reader=await page();
  const reply=await post(author,'/api/submissions',story);
  assert.equal(reply.status(),201);
  const {submission:{id}} = await reply.json();
  db.review('submissions',id,{action:'approve'});
  await author.goto('/submit#mine');
  const button = name=>author.getByRole('button',{name,exact:true});
  await button('标记完结').click();
  await button('恢复连载').waitFor();
  assert.equal(await button('续写下一章').count(),0);
  await capture(author,'author-completed','/submit');
  const {id:ticket}=await (await reader.request.get('/api/ticket')).json();
  const mark={ticket,chapter:1,block:3,fraction:1,finished:true,seenCount:1};
  assert.ok((await post(reader,'/api/books/'+id+'/progress',mark)).ok());
  await reader.goto('/ticket');
  await reader.locator('.position').filter({hasText:'已完结'}).waitFor();
  await capture(reader,'ticket-completed','/ticket');
  await author.reload();
  await button('恢复连载').click();
  await button('续写下一章').waitFor();
  await reader.reload();
  await reader.locator('.position').filter({hasText:'已追平'}).waitFor();
  await capture(reader,'ticket-serial','/ticket');
});
