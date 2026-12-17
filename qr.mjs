// 固定 QR Model 2，版本 5-L，字节模式，单个纠错块，掩码 0。
// 只编码本站 ASCII 短链接，无须向第三方传递一次性码。
export function qrRows(url) {
  const bytes=Buffer.from(url,'utf8');
  if(bytes.length>106) throw Error('扫码地址过长');
  const words=[0x40 | bytes.length>>4];
  let tail=bytes.length<<4;
  for(const byte of bytes){
    words.push((tail&255)|(byte>>4));
    tail=byte<<4;
  }
  words.push(tail&255);
  for(let n=0;words.length<108;n++) words.push(n%2?17:236);

  // GF(256) 上生成 26 个 Reed-Solomon 校验字。
  function mul(x,y){
    let v=0;
    for(;y;y>>=1){
      if(y&1) v^=x;
      x=(x<<1)^((x&128)?0x11d:0);
    }
    return v;
  }
  let poly=[1];
  for(let i=0,a=1;i<26;i++,a=mul(a,2)){
    poly=[...poly,0].map((v,j)=>v^mul(poly[j-1]??0,a));
  }
  const check=Array(26).fill(0);
  for(const word of words){
    const lead=word^check.shift();
    check.push(0);
    for(let i=0;i<26;i++) check[i]^=mul(lead,poly[i+1]);
  }
  words.push(...check);
  const grid=Array.from({length:37},()=>Array(37).fill(null));
  function square(cx,cy,r){
    for(let y=0;y<37;y++) for(let x=0;x<37;x++){
      const d=Math.max(Math.abs(x-cx),Math.abs(y-cy));
      if(d<=r) grid[y][x]=+(r===4 ? d!==4 && d!==2 : d!==1);
    }
  }
  for(let i=0;i<37;i++) grid[i][6]=grid[6][i]=1-i%2;
  square(3,3,4);square(33,3,4);square(3,33,4);square(30,30,2);
  for(let i=0;i<15;i++){
    const bit=(0x77c4>>i)&1;
    grid[i<6?i:i<8?i+1:22+i][8]=bit;
    grid[8][i<8?36-i:i===8?7:14-i]=bit;
  }
  grid[29][8]=1;
  let k=0,up=true;
  for(let right=36;right>0;right-=2,up=!up){
    if(right===6) right--;
    for(let j=0;j<37;j++){
      const y=up?36-j:j;
      for(const x of [right,right-1]){
        if(grid[y][x]!==null) continue;
        grid[y][x]=((words[k>>3]>>(7-k%8))&1) ^ (1-(x+y)%2);
        k++;
      }
    }
  }
  return grid.map(row=>row.join(''));
}
