;(()=>{
const canvas=document.querySelector('#night'), glints=document.querySelector('#glints')
if(!canvas || !glints || !window.scenery)return
const screen=canvas.getContext('2d'), g=glints.getContext('2d')
let c, w, h, stars=[], reflections=[], scene, clock=0
const layers=Object.fromEntries(['sky','clouds','land','train','front'].map(name=>[name,document.createElement('canvas')]))
const train={phase:'arriving',offset:-22,speed:10,age:0,boost:1}
const ripples=[], meteors=[]
let pointer=null, nextMeteor=3, bookTime=-10, breeze=0
const sparks=[]
const paintBook=document.querySelector('#deck')?.paintFrame
const selecting=()=>document.body.dataset.view==='novel'
const stacked=()=>getComputedStyle(document.body).getPropertyValue('--stacked').trim()==='1'
function useLayer(name){
  c=layers[name].getContext('2d')
  c.clearRect(0,0,w,h)
}

function draw(){
  let seed=1027
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const min=Math.min,max=Math.max,round=Math.round,abs=Math.abs
  const picking=selecting()
  const narrow=innerWidth<=640 || (picking && stacked())
  h=narrow?450:384
  w=round(h*canvas.clientWidth/Math.max(1,canvas.clientHeight))
  if(w>1080){h=round(h*1080/w);w=1080}
  canvas.width=glints.width=w
  canvas.height=glints.height=h
  stars=[]
  reflections=[]
  for(const layer of Object.values(layers)){layer.width=w;layer.height=h}
  useLayer('sky')
  const rect=(x,y,a,b,col)=>{c.fillStyle=col;c.fillRect(round(x),round(y),round(a),round(b))}
  const dot=(x,y,col)=>rect(x,y,1,1,col)
  function line(x,y,X,Y,col,thick=1){
    const n=max(1,Math.ceil(max(abs(X-x),abs(Y-y))))
    for(let i=0;i<=n;i++)rect(x+(X-x)*i/n,y+(Y-y)*i/n,thick,thick,col)
  }
  function orb(x,y,r,col){
    for(let i=-r;i<=r;i++){
      const d=round(Math.sqrt(r*r-i*i))
      rect(x-d,y+i,d*2+1,1,col)
    }
  }
  function glow(x,y,r,col){
    const light=c.createRadialGradient(x,y,0,x,y,r)
    light.addColorStop(0,col);light.addColorStop(1,'transparent')
    rect(x-r,y-r,r*2,r*2,light)
  }
  const sea=round(h*(narrow?.745:.635)), rail=round(h*(narrow?(picking?.868:.843):.80))
  const mx=round(w*(picking?(narrow?.89:.91):(narrow?.718:.758)))
  const rad=round(picking?min(w*.068,h*(narrow?.041:.067)):min(w*.112,h*.097))
  const header=document.querySelector('.shell header')
  const clear=picking && header ? (header.offsetHeight+10)*h/canvas.clientHeight+rad : 0
  const my=round(max(clear,h*(picking?.19:(narrow?.58:.365))))
  const sky=c.createLinearGradient(0,0,0,sea)
  for(const [pos,col] of [[0,'#061332'],[.32,'#122956'],[.58,'#254a77'],[.76,'#75679a'],[.89,'#e58385'],[1,'#ffc385']])sky.addColorStop(pos,col)
  rect(0,0,w,h,sky)
  glow(mx,my+rad*.6,rad*4.8,'#ff8e7060')
  for(let i=0;i<w*sea/193;i++){
    const x=rand()*w,y=rand()*sea*.92,a=rand()
    dot(x,y,'rgba(236,243,255,'+(a*.7+.12)+')')
    if(a>.91)stars.push({x,y,rate:.5+rand(),offset:rand()*7})
    if(a>.982){
      const r=rand()>.8?2:1
      glow(x,y,6,'#ffe69e59')
      rect(x-r,y,r*2+1,1,'#fff4c786');rect(x,y-r,1,2*r+1,'#fff4c786')
      dot(x,y,'#fffef2')
    }
  }
  glow(mx,my,rad*2.8,'#ffb87e88')
  glow(mx,my,rad*1.5,'#ffdc9088')
  const moon=c.createLinearGradient(0,my-rad,0,my+rad)
  moon.addColorStop(0,'#fff8d8');moon.addColorStop(.73,'#ffe8b4');moon.addColorStop(1,'#ffc391')
  orb(mx,my,rad,moon)
  for(let i=0;i<36;i++){
    const x=rand()*rad*1.6-rad*.8,y=rand()*rad*1.6-rad*.8
    if(Math.hypot(x,y)<rad*.85)orb(mx+x,my+y,round(rand()*rad*.115),'#fdc09025')
  }
  const noiseTable=Float32Array.from({length:65536},rand)
  const mix=(a,b,t)=>a+(b-a)*t
  function noise(x,y){
    const ix=Math.floor(x),iy=Math.floor(y)
    const f=x-ix,j=y-iy,k=ix+iy*256
    return mix(mix(noiseTable[k&65535],noiseTable[(k+1)&65535],f*f*(3-2*f)),mix(noiseTable[(k+256)&65535],noiseTable[(k+257)&65535],f*f*(3-2*f)),j*j*(3-2*j))
  }
  function cloud(x,y){
    return .5*noise(x/46,y/15)+.25*noise(x/22,y/9)+.14*noise(x/9,y/4)+.08*noise(x/5,y/3)+.03*noise(x/2,y)
  }
  useLayer('clouds')
  for(let y=round(sea*.18);y<sea;y++){
    const t=y/sea
    for(let x=0;x<w;x++){
      const d=Math.hypot(x-mx,y-my)/rad
      const v=cloud(x+100,y+17)+.155*t-.18*max(0,min(1,(1.35-d)*1.8))-.31*max(0,.76-t)
      if(v<.665)continue
      const light=min(1,max(0,(t-.44)*1.7+.2*(2-d)))
      const edge=cloud(x+100,y+19)-cloud(x+100,y+16)
      const keys=light<.16?['#182f60','#293d73','#47517f','#69608d']:light<.47?['#343f75','#574c83','#8e618f','#c07a97']:['#614d81','#995984','#fa9291','#ffc38f']
      const color=keys[edge<-.064?3:edge<-.01||v<.682?2:v<.74?1:0]
      dot(x,y,color)
    }
  }
  for(let i=0;i<65;i++){
    const x=rand()*w,y=sea-rand()**2*sea*.36
    rect(x,y,rand()**3*w*.15+1,1,rand()>.5?'#ffbc9566':'#76558477')
  }
  useLayer('land')
  for(let i=0;i<2;i++){
    const ink=i?'#23315b':'#624f7e'
    for(let x=0;x<w;x++){
      const t=abs(x-mx)/w
      const a=noise(x*.012,i*23.6)*.7+noise(x*.036,i*9.1)*.2+noise(x*.1,i*5.8)*.1
      const top=sea-h*(.012+(.115+min(t,.36)*.42)*a)*(i?.65:1)*min(1,.34+t*4.2)+rand()*1.7
      rect(x,top,1,sea-top,ink)
    }
  }
  for(let x=0;x<w;){
    let wid=2+round(rand()*7),ht=round((rand()**3*12+3)*min(1,.36+4*abs(x-mx)/w))
    if(rand()<.068)ht+=round(rand()*12)
    const base=sea-ht, ink=rand()>.65?'#162445':'#1c2c51'
    rect(x,base,wid,ht,ink)
    if(rand()>.78)rect(x+1,base-3,1,4,ink)
    for(let i=1;i<wid;i+=2)for(let j=2;j<ht;j+=3)if(rand()<.37)dot(x+i,base+j,rand()>.6?'#ffb66c':'#e2a792')
    x+=wid
  }
  const water=c.createLinearGradient(0,sea,0,rail+20)
  water.addColorStop(0,'#626193');water.addColorStop(.49,'#294274');water.addColorStop(1,'#16294e')
  rect(0,sea,w,h-sea,water)
  glow(mx,sea+5,rad*2,'#ffac895c')
  for(let i=0;i<w*1.6;i++){
    const x=rand()*w,y=sea+rand()*(rail-sea+18)
    rect(x,y,rand()**2*16+1,1,rand()>.56?'#cfabc436':'#101e402e')
  }
  for(let i=0;i<260;i++){
    const y=rand()**2*(rail-sea)
    const x=mx+(rand()+rand()-1)*(rad*1.6+y*.77)
    reflections.push({x,y:sea+y,width:rand()*9+1,phase:rand()*Math.PI*2,bright:rand()>.25})
  }
  for(let i=0;i<w*.24;i++){
    const x=rand()*w
    rect(x,sea-2,rand()*2+1,1,'#fec78b')
    rect(x,sea+rand()*6,1,rand()*2+1,'#ffb1717a')
    if(rand()>.84)glow(x,sea-2,6,'#ff9e5177')
  }
  const ink='#0a152b',railInk='#101a33'
  rect(0,rail-1,w,2,'#796488')
  rect(0,rail+1,w,6,ink)
  rect(0,rail+7,w,1,'#282544')
  rect(0,rail+8,w,3,ink)
  for(let x=0;x<w;x+=9)rect(x,rail+2,6,2,'#242743')
  for(let x=3;x<w;x+=68){
    rect(x,rail+10,10,65,ink)
    rect(x-3,rail+9,16,5,ink)
    line(x+5,rail+15,x+42,rail+36,ink,2)
    line(x+5,rail+15,x-32,rail+36,ink,2)
  }
  const trainEnd=round(w*(narrow?.72:.83)), carWidth=narrow?78:99
  const top=rail-(narrow?26:31)
  function car(x,engine){
    const u=carWidth
    rect(x-3,top+6,u+2,rail-top-10,'#141a31')
    rect(x+1,top,u-4,3,'#9f8e9d')
    rect(x+4,top-1,u-12,1,'#d2a896')
    rect(x+5,top-3,15,2,'#373b55');rect(x+6,top-4,13,1,'#7d7389')
    rect(x+u-31,top-3,15,2,'#373b55');rect(x+u-30,top-4,13,1,'#81718a')
    rect(x,top+2,u,rail-top-7,'#354463')
    rect(x,top+3,u,2,'#e38b62')
    rect(x,top+5,u,rail-top-17,'#1b2844')
    rect(x,rail-12,u,2,'#d76e46')
    rect(x,rail-10,u,1,'#f9b97d')
    rect(x,rail-8,u,1,'#405371')
    rect(x,rail-5,u,2,railInk)
    for(let a=8;a<u-10;a+=u-26){
      rect(x+a,rail-4,14,3,ink)
      for(let j=0;j<=9;j+=9)orb(x+a+j+1,rail-2,2,'#0c1328')
    }
    const count=7
    for(let j=0;j<count;j++){
      const ww=round((u-9)/count)
      const door=j===0||j===5
      const dx=x+4+j*ww, dy=top+7
      if(door){
        rect(dx-1,dy-1,ww-1,rail-4-dy,'#45506a')
        rect(dx,dy,ww-3,rail-6-dy,'#253450')
      }
      const light=rand()>.28?'#ffda87':'#ffb86e'
      rect(dx,dy,ww-3,rail-13-dy,light)
      rect(dx,dy,ww-3,1,'#fff6ca')
      if(door)rect(dx+round(ww/2)-2,dy,1,rail-5-dy,'#182641')
      else{
        if(rand()>.5)rect(dx,dy+1,ww-3,round(rand()*3),'#c98354')
        for(let a=0;a<2;a++){
          if(rand()>.58)continue
          const px=dx+2+a*3,py=rail-15-round(rand()*2)
          orb(px,py,1,'#494055')
          rect(px-2,py+2,4,rail-12-py-2,'#37304b')
        }
      }
      glow(dx+ww/2-2,dy+4,9,'#ffad5663')
    }
    if(engine){
      rect(x+u-12,top+2,11,rail-top-7,'#b54e3c')
      rect(x+u-11,top+6,11,rail-top-18,'#15243f')
      rect(x+u-10,top+7,7,rail-top-21,'#ef915a')
      rect(x+u-9,top+3,6,2,'#fff1bb')
      rect(x+u-4,rail-10,5,3,'#fff4bd')
      glow(x+u,rail-9,14,'#ffa04bcb')
      for(let k=0;k<33;k++)rect(x+u+k,rail-9-k*.12,1,1+k*.3,'rgba(255,204,127,'+(.52*(1-k/33))+')')
    }
  }
  layers.train.width=4*(carWidth+2)+44
  useLayer('train')
  c.translate(layers.train.width-34-trainEnd,0)
  for(let i=0;i<4;i++)car(trainEnd-carWidth-i*(carWidth+2),i===0)
  useLayer('front')
  const poleTop=rail-(narrow?70:86),poleX=round(w*(narrow?.905:.921)),span=narrow?155:226
  function sag(x,y,X,Y,dip,col){
    for(let i=0;i<=X-x;i++){
      const t=i/(X-x)
      dot(x+i,mix(y,Y,t)+4*dip*t*(1-t),col)
    }
  }
  for(let x=poleX+span;x>-span;x-=span){
    const y=poleTop+5
    sag(x-span,y,x,y,13,'#14213de6')
    sag(x-span,y+3,x,y+3,18,'#14213ddb')
    sag(x-span,y+14,x,y+14,7,'#14213dcf')
    if(x>w)continue
    rect(x,poleTop,3,rail-poleTop,ink)
    rect(x-3,y,12,2,ink)
    rect(x-14,y+14,21,2,ink)
    line(x+1,y+24,x-12,y+14,ink)
    rect(x-9,y+13,2,5,ink)
    if(x===poleX){
      rect(x-3,y-5,8,3,ink)
      rect(x-6,y+30,6,16,ink);rect(x-7,y+31,8,14,ink)
      orb(x-4,y+34,2,'#28354d')
      orb(x-4,y+41,2,'#28354d')
    }
  }
  function pine(x,ground,size,col){
    rect(x-1,ground-size,2,size,col)
    for(let j=0;j<size*.91;j++){
      const r=(j/size*.23+.016)*size*(.6+rand()*.46)
      rect(x-r,ground-size+j,r*2,2,col)
    }
  }
  for(let x=0;x<w;x++){
    const edge=max(0,(abs(x/w-.52)-.32)*5)
    const y=h*.955-16*noise(x*.03,19)-edge*edge*57-rand()*5
    rect(x,y,1,h-y+1,'#08142b')
    if(rand()<.085)pine(x,y+10,rand()*27+10+edge*55,'#08142b')
  }
  for(let x=0;x<w;x++){
    const edge=max(0,(abs(x/w-.4)-.275)*4)
    const y=h*.98-11*noise(x*.026,22)-edge*edge*38-rand()*6
    rect(x,y,1,h-y+1,'#050f22')
    if(rand()<.16)pine(x,y+10,rand()*20+edge*51,'#050f22')
  }
  for(let i=0;i<round(w*.056);i++){
    const x=rand()*w,y=rail-10+rand()*(h-rail)
    stars.push({x,y,rate:.4+rand()*.65,offset:rand()*8,fire:true})
  }
  scene={sea,rail,mx,my,rad,trainEnd,carWidth,top,poleX,poleTop,narrow,picking}
  train.offset=Math.max(-trainEnd-45,Math.min(train.offset,w+4*carWidth))
  render(clock)
}

const clamp=(value,low,high)=>Math.max(low,Math.min(high,value))
const phases={
  docked(dt){
    train.age+=dt
    if(train.age>14)depart()
  },
  departing(dt){
    train.speed=Math.min(105*train.boost,train.speed+15*train.boost*dt)
    train.offset+=train.speed*dt
    if(scene.trainEnd-4*(scene.carWidth+2)+train.offset>w+40){
      train.phase='away';train.age=0
    }
  },
  away(dt){
    train.age+=dt
    if(train.age>1.4){
      train.phase='arriving';train.offset=-scene.trainEnd-45;train.boost=1
    }
  },
  arriving(dt){
    train.speed=clamp(-train.offset*.3+6,6,72)*train.boost
    train.offset=Math.min(0,train.offset+train.speed*dt)
    if(train.offset===0){train.phase='docked';train.age=0;train.speed=0;train.boost=1}
  }
}
function depart(){train.phase='departing';train.speed=6;train.boost=1;train.age=0}
function pixel(context,x,y,width,height,color,alpha=1){
  context.globalAlpha=alpha
  context.fillStyle=color
  context.fillRect(Math.round(x),Math.round(y),Math.round(width),Math.round(height))
}
function light(x,y,r,color,alpha){
  const halo=g.createRadialGradient(x,y,0,x,y,r)
  halo.addColorStop(0,color);halo.addColorStop(1,'transparent')
  pixel(g,x-r,y-r,r*2,r*2,halo,alpha)
}
const constellation=[
  [[0,12],[-7,8],[-16,7],[-16,-10],[-8,-8],[0,-2],[8,-8],[16,-10],[16,7],[7,8],[0,12]],
  [[0,-2],[0,12]],
  ...[-1,1].flatMap(d=>[0,5].map(y=>[[d*11,y-4],[d*7,y-3],[d*4,y-1]]))
]
function starBook(age){
  const {mx,my,rad,narrow}=scene
  const size=Math.min(1.7,rad/16)
  const x=mx-rad*(narrow?2.35:1.72),y=scene.picking?my:my-rad*(narrow?1.26:.99)
  const fade=clamp((5-age)*1.3,0,1)
  let step=0
  for(const path of constellation){
    let prev
    for(const [dx,dy] of path){
      const on=clamp((age-step++*.045)*6,0,1)
      const a=x+dx*size,b=y+dy*size
      if(prev){
        const n=Math.ceil(Math.hypot(a-prev.x,b-prev.y))
        for(let i=0;i<n*on;i++){
          pixel(g,prev.x+(a-prev.x)*i/n,prev.y+(b-prev.y)*i/n,1,1,'#ffe1a0',fade*.46)
        }
      }
      light(a,b,4,'#ffb552',on*fade*.64)
      pixel(g,a,b,1,1,'#fff7c2',on*fade)
      prev={x:a,y:b}
    }
  }
  const tip=y-size*12
  const u=fade*clamp((age-.7)*3,0,1)
  const r=3+Math.sin(age*6)
  light(x,tip,13,'#ffba5c',u*.82)
  pixel(g,x-r,tip,r*2+1,1,'#fff7c2',u)
  pixel(g,x,tip-r-1,1,r*2+3,'#fff7c2',u)
  pixel(g,x-1,tip-1,3,3,'#fff7c2',u)
}
function render(time){
  if(!scene)return
  if(scene.picking)paintBook?.(time)
  const {sea,rail,trainEnd,poleX,poleTop}=scene
  screen.globalAlpha=1
  screen.drawImage(layers.sky,0,0)
  const drift=Math.floor(time*1.6+breeze+ w)%w
  screen.drawImage(layers.clouds,drift,0)
  screen.drawImage(layers.clouds,drift-w,0)
  screen.drawImage(layers.land,0,0)
  for(const reflection of reflections){
    const depth=(reflection.y-sea)/(rail-sea)
    const wave=Math.sin(time*1.7+reflection.phase+depth*6)
    pixel(screen,reflection.x+wave*(2+depth*5),reflection.y,reflection.width*(.75+.25*wave),1,reflection.bright?'#ffcf91':'#fff0d0',.3+.4*(wave+1)*.5)
  }
  for(const ripple of ripples){
    const age=time-ripple.born
    for(let ring=0;ring<3;ring++){
      const radius=(age-ring*.18)*21
      if(radius<0)continue
      for(let i=0;i<56;i++){
        const angle=i/56*Math.PI*2
        const y=ripple.y+Math.sin(angle)*radius*.25
        if(y>=sea)pixel(screen,ripple.x+Math.cos(angle)*radius,y,2,1,'#ffdcab',Math.max(0,(1-age/2.3)*.75))
      }
    }
  }
  screen.globalAlpha=1
  screen.drawImage(layers.train,Math.round(train.offset+trainEnd-layers.train.width+34),0)
  screen.drawImage(layers.front,0,0)
  g.clearRect(0,0,w,h)
  const moving=train.phase==='departing' || train.phase==='away'
  const signalY=poleTop+5+(moving?41:34)
  light(poleX-4,signalY,9,moving?'#83efa0':'#ff6240',.7)
  pixel(g,poleX-5,signalY-1,3,3,moving?'#a0ffc0':'#ff7751')
  for(const s of stars){
    const u=time*s.rate+s.offset
    const twinkle=.35+.65*(Math.sin(u*2)+1)*.5
    let x=s.x,y=s.y
    if(s.fire){
      x+=Math.sin(u*.85)*9;y+=Math.cos(u*.66)*8
      if(pointer){
        const distance=Math.hypot(pointer.x-x,pointer.y-y)
        const pull=Math.max(0,1-distance/60)*.24
        x+=(pointer.x-x)*pull;y+=(pointer.y-y)*pull
      }
      light(x,y,4,'#ffd56e',twinkle*.4)
    }
    pixel(g,x,y,1,1,s.fire?'#ffe3a2':'#fff4da',twinkle)
    if(!s.fire && twinkle>.94){pixel(g,x-1,y,3,1,'#fff6dd',.35);pixel(g,x,y-1,1,3,'#fff6dd',.35)}
  }
  for(const meteor of meteors){
    const age=time-meteor.born
    const direction=meteor.x>w*.68?-1:1
    const x=meteor.x+direction*age*78,y=meteor.y+age*34
    for(let i=0;i<36;i++)pixel(g,x-i*direction,y-i*.44,1,1,'#c8eaff',Math.max(0,Math.sin(Math.min(1,age/1.25)*Math.PI)*(1-i/36)))
    light(x,y,4,'#d7eeff',Math.max(0,Math.sin(age/1.25*Math.PI))*.6)
  }
  for(const spark of sparks){
    const age=time-spark.born
    const x=spark.x+Math.sin(age*6+spark.phase)*age*8
    const y=spark.y-age*(8+spark.phase*2)
    light(x,y,5,spark.color||'#ffe089',.54*(1-age))
    pixel(g,x,y,1,1,'#fff8cf',1-age)
  }
  if(time-bookTime<5)starBook(time-bookTime)
  g.globalAlpha=screen.globalAlpha=1
}
function tick(time,dt){
  clock=time
  const target=pointer?(pointer.x/w-.5)*16:0
  breeze+=(target-breeze)*dt*3
  phases[train.phase](Math.min(dt,.1))
  while(sparks.length && time-sparks[0].born>=1)sparks.shift()
  for(let i=ripples.length-1;i>=0;i--)if(time-ripples[i].born>2.3)ripples.splice(i,1)
  for(let i=meteors.length-1;i>=0;i--)if(time-meteors[i].born>1.25)meteors.splice(i,1)
  if(time>nextMeteor){
    meteors.push({x:w*(.55+Math.random()*.25),y:h*(.12+Math.random()*.15),born:time})
    nextMeteor=time+8+Math.random()*9
  }
  render(time)
}
function point(event){
  if(event.target.closest('button,a,input,textarea,select,dialog,main'))return null
  const bounds=canvas.getBoundingClientRect()
  if(event.clientY<bounds.top || event.clientY>bounds.bottom)return null
  return {x:(event.clientX-bounds.left)*w/bounds.width,y:(event.clientY-bounds.top)*h/bounds.height}
}
document.addEventListener('pointermove',event=>{
  if(!window.scenery.active){pointer=null;return}
  pointer=point(event)
  const last=sparks.at(-1)
  if(pointer && (!last || Math.hypot(last.x-pointer.x,last.y-pointer.y)>6)){
    sparks.push({...pointer,born:clock,phase:Math.random()*6})
    if(sparks.length>16)sparks.shift()
  }
},{passive:true})
document.addEventListener('pointerleave',()=>{pointer=null},{passive:true})
function region(at){
  const {sea,rail,top,trainEnd,carWidth,mx,my,rad}=scene
  const head=trainEnd+train.offset,tail=head-4*(carWidth+2)
  if(at.y>top-5 && at.y<rail+4 && at.x>tail && at.x<head+12)return 'train'
  if(Math.hypot(at.x-mx,at.y-my)<rad*1.18)return 'moon'
  if(at.y>sea && at.y<top-3)return 'lake'
  if(at.y<sea)return 'sky'
}
function respond(place,at){
  if(!window.scenery.active)return
  if(place==='train'){
    if(train.phase==='docked' || train.phase==='arriving')depart()
    else if(train.phase==='departing')train.boost=Math.min(2,train.boost+.5)
    else train.age=1.4
  }else if(place==='moon'){
    bookTime=clock
  }else if(place==='lake'){
    ripples.push({...at,born:clock})
    if(ripples.length>8)ripples.shift()
  }else if(place==='sky'){
    meteors.push({...at,born:clock})
    if(meteors.length>6)meteors.shift()
  }
}
document.addEventListener('click',event=>{
  const at=point(event)
  if(at && event.detail>0 && getSelection().isCollapsed)respond(region(at),at)
})
for(const button of document.querySelectorAll('[data-scene]')){
  button.onclick=()=>{
    const place=button.dataset.scene
    const y=place==='lake'?(scene.sea+scene.top)/2:h*.2
    respond(place,{x:w*.6,y})
  }
}
let resizeTimer
new MutationObserver(()=>{
  if(scene.picking!==selecting()){pointer=null;bookTime=-10;draw()}
}).observe(document.body,{attributes:true,attributeFilter:['data-view']})
addEventListener('storyturn',()=>{
  if(!window.scenery.active)return
  const x=w*(scene.narrow?.56:.66)
  respond('sky',{x,y:h*.1})
  respond('lake',{x:scene.mx,y:scene.sea+3})
  const colors={train:'#ff9d6b',clock:'#ffd893',tide:'#8ff5ef',harbor:'#aff6ff',city:'#f8c8ff'}
  const color=colors[document.body.dataset.cover]||'#ffe49b'
  for(let i=0;i<38;i++){
    const angle=i*2.4, radius=.25+Math.random()*.11
    sparks.push({x:w*(scene.narrow?.5:.71)+Math.cos(angle)*Math.min(h*.95,w*1.15)*radius,
      y:h*((scene.narrow?.34:.45)+Math.sin(angle)*radius*.69),phase:Math.random()*6,born:clock,color})
  }
  if(sparks.length>100)sparks.splice(0,sparks.length-100)
})
new ResizeObserver(()=>{
  clearTimeout(resizeTimer)
  resizeTimer=setTimeout(()=>{pointer=null;ripples.length=0;meteors.length=0;draw()},100)
}).observe(canvas)
draw()
window.scenery.animate(tick)
})()
