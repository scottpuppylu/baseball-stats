/* LiquidGlass · 零相依即時折射核心
   LiquidGlass.attach(element,{shape:'capsule'|'lens'|'vertical'|'card'|'circle',source:'#content'})
   保留前景 DOM，不改字體、文字、版面與事件。詳細用法見 README.md。 */
(() => {
'use strict';
const D=document, NS='http://www.w3.org/2000/svg';
const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x)), bell=x=>Math.exp(-x*x);
const create=(name,parent)=>{const e=D.createElement(name);parent?.append(e);return e};
const canvas=(w,h)=>{const e=create('canvas');e.width=w;e.height=h;return e};
function tag(parent,name,attrs={}){
  const e=D.createElementNS(NS,name);
  for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);
  parent.append(e);return e;
}
const chromium=/Chrome\/|Chromium\//.test(navigator.userAgent)&&!/iPhone|iPad|iPod/.test(navigator.userAgent)
  && CSS.supports('backdrop-filter','url("#lg")');
const media=['prefers-reduced-transparency:reduce','prefers-contrast:more','forced-colors:active','prefers-reduced-motion:reduce'].map(q=>matchMedia('('+q+')'));
// 航太系壘 PO-300（總監唯一改動）：Windows 的「透明效果」外觀開關會被 Chrome 報成降低透明度，只有蘋果系統跟隨這個設定。
const winOS=/Windows/i.test(navigator.userAgent);
const solid=()=>media.slice(winOS?1:0,3).some(m=>m.matches), still=()=>media[3].matches;
const handles=new Map(),maps=new Map(),scenes=new Map();
let defs,serial=0,ticket=0;
function path(w,h,r,p,pad){
  const pts=[];
  for(let i=0;i<4;i++)for(let j=0;j<=24;j++){
    const a=(i+j/24)*Math.PI/2, co=Math.cos(a),si=Math.sin(a);
    const f=v=>Math.sign(v)*Math.pow(Math.abs(v)<1e-8?0:Math.abs(v),2/p);
    pts.push([(pad+([0,3].includes(i)?w-r:r)+r*f(co)).toFixed(2),(pad+(i<2?h-r:r)+r*f(si)).toFixed(2)].join(' '));
  }
  return 'path("M'+pts.join(' L')+' Z")';
}
// 建立局部位移場。卡片中間完全透明，亮邊是獨立圖層，沒有全域霧化或加白。
// 圓形使用獨立的旋轉對稱光學曲面，四周只反射現場顏色，不描黑框。
function radialScale(depth,radius,edge,ior,magnification,photo){
  const q=clamp((depth-(photo?edge*.94:0))/(radius*.31));
  const sine=(1-q)**1.55;
  const turn=Math.asin(sine)-Math.asin(sine/ior);
  // 入射光接近掠射時，取樣點收向光軸。讓亮底仍透亮，暗底才出現深色內緣。
  const refraction=clamp(Math.tan(turn)/Math.sqrt(1.48**2-1));
  // 小字與細線縮短光程，避免把同一筆畫繞著外緣複製一整圈。
  return (1-refraction*(photo?1:.42))/magnification;
}
function optics(w,h,opt,native,ratio){
  const {shape,ior,strength,magnification,radius,photo}=opt;
  const round=shape==='circle',compact=shape==='capsule'&&w<3.3*h;
  const lens=shape==='lens'||shape==='vertical',vertical=shape==='vertical',card=shape==='card';
  const r=Math.min(w/2,h/2,card?radius:Infinity),m=card?2.95:2;
  const key=[w,h,r,shape,ior,strength,magnification,native,ratio,photo].join(':');
  if(maps.has(key)){idle.delete(key);return maps.get(key)}
  const R=(vertical?w:h)/2,half=(vertical?h:w)/2,s=R/62;
  const edgeWidth=clamp(r*3/132,.84,3.2);
  const shapePath=pad=>round?'path("M'+(pad+w/2-r)+' '+(pad+h/2)+'a'+r+' '+r+' 0 1 1 '+(2*r)+' 0a'+r+' '+r+' 0 1 1 '+(-2*r)+' 0Z")':path(w,h,r,m,pad);
  const inner=42.5*s,outer=58.5*s,corner=4*s;
  const arcX=Math.max(0,half-R-3*s),tipY=inner+corner;
  const tangent=Math.sqrt((outer-corner)**2-tipY**2),tipX=arcX+tangent;
  const pad=lens?Math.ceil(Math.max(R*.34,half*.10)*strength+2):0;
  const W=w+pad*2,H=h+pad*2;
  const res=ratio, hi=card?res:2;
  const overlay=canvas(w*hi,h*hi),c=overlay.getContext('2d');
  const lights=c.createImageData(overlay.width,overlay.height);
  const texture=native?canvas(W*res,H*res):null,q=texture?.getContext('2d'),map=q?.createImageData(W*res,H*res);
  const span=round?2*Math.ceil(Math.max(1,r*strength*(photo?1:1-.58/magnification))):2*Math.ceil(Math.max(16,(lens?R*.60+half*(1-1/magnification):
    compact?R*.42+w*.5*(1-1/magnification):card&&photo?Math.min(38,r*.60)+.075*Math.max(w,h):16)*strength));
  if(native)new Uint32Array(map.data.buffer).fill(0xff008080);
  const bevel=card?Math.min(28,r*.62):lens?Math.min(R*.38,22):compact?R*.58:Math.min(R*.52,18);
  const field=native?null:new Int32Array(w*h*ratio*ratio*2);
  let used=0;const secondary=[];
  for(let j=0;j<h*hi;j++)for(let i=0;i<w*hi;i++){
    const px=(i+.5)/hi,py=(j+.5)/hi,x=px-w/2,y=py-h/2;
    if(card&&!photo&&Math.min(px,py,w-px,h-py)>r+1)continue;
    const dx=round?Math.abs(x):Math.max(0,Math.abs(x)-w/2+r),dy=round?Math.abs(y):Math.max(0,Math.abs(y)-h/2+r);
    const d=r-(m===2?Math.hypot(dx,dy):Math.pow(dx**m+dy**m,1/m));
    if(d<(round&&photo?-edgeWidth*2:-.5)||card&&!photo&&d>bevel+1)continue;
    const gx=dx**(m-1)*Math.sign(x),gy=dy**(m-1)*Math.sign(y),len=Math.hypot(gx,gy)||1;
    const nx=gx/len,ny=gy/len;
    let u=0,v=0,band=-100;
    if(round){
      const scale=radialScale(d,r,edgeWidth,ior,magnification,photo);
      u=x*(scale-1);v=y*(scale-1);
      // 以角度與徑向剖面調節掠射高光。兩個斜向低谷不另鋪亮線。
      const axis=clamp(Math.abs(nx+ny)*Math.SQRT1_2);
      const grazing=.025+.975*Math.pow(axis,1.15);
      const t=clamp(d/edgeWidth);
      const falloff=(.83-.55*Math.pow(t,1.42))*clamp(.5+(edgeWidth-d)*hi);
      const glint=grazing*falloff;
      const k=(j*overlay.width+i)*4;
      lights.data[k]=lights.data[k+1]=lights.data[k+2]=255;
      lights.data[k+3]=Math.round(255*clamp(glint*clamp(.5+d*hi)));
    }else{
      // 空氣 → 玻璃。以曲面法線入射角和折射角之差求取樣偏移。
      const theta=Math.asin(.997*clamp(1-d/bevel)), beta=Math.asin(Math.sin(theta)/ior);
      const shift=Math.tan(theta-beta)*(lens?R*.245:card?Math.min(r*.43,18):compact?R*.41:Math.min(R*.39,14));
      // 較內側的緩坡將採樣位置向外拉回，讓細線在進入圓角時被拉長。
      const shoulder=bevel*.15*bell((d/bevel-.51)/.26);
      u=nx*(shoulder-shift);v=ny*(shoulder-shift);let reflection=0,halo=0;
      if(!card){
        const z=1-1/magnification;
        u-=lens||compact?x*z:Math.sin(x*Math.PI/(w/2))*Math.min(8,w*z/5);
        v-=y*z;
        if(compact){
          const arc=bell((d-.19*bevel)/(.57*bevel));
          u-=arc*ny*ny*x*.21;
          v-=arc*nx*nx*y*.11;
        }
        // 膠囊兩側的切向拉伸，避免長直邊只產生垂直平移。
        if(!lens){
          u-=clamp(x/(.32*w),-1,1)*ny*ny*bell((d-3)/(.82*bevel))*Math.min(13,h*.145);
          v-=y*.15*nx*nx*bell((d-3)/(.88*bevel));
        }
      }else{
        const edge=bell((d-2)/(.81*bevel));
        if(photo){u-=x*.085;v-=y*.085}
        u-=edge*ny*ny*x*.066;
        v-=edge*nx*nx*y*.066;
      }
      if(lens){
        const a=vertical?y:x,b=vertical?x:y,ax=Math.abs(a),ay=Math.abs(b);
        const ex=Math.max(0,ax-arcX);
        // 新月的平邊、弧面與兩端圓角相切。反射區獨立取樣，不跨兩條光路插值。
        band=ax>tipX&&ex*tipY>ay*tangent ? corner-Math.hypot(ax-tipX,ay-tipY)
          :Math.min(ay-inner,outer-Math.hypot(ex,ay));
        const flip=clamp((ay-inner)/(outer-inner)),across=Math.sign(b)*s*(76-(b<0?23:17)*flip)-b;
        if(band>0){u=vertical?across:a*.065;v=vertical?a*.065:across}
        reflection=bell(band/Math.max(.52,s*1.06));halo=bell(band/Math.max(1.25,s*2.9));
      }
      // 雙向掠射光：左上與右下最亮，兩側的交接自然衰減。
      const axis=Math.abs(nx+ny)*Math.SQRT1_2;
      const glint=card?.045+.94*Math.pow(Math.abs(ny),3):.035+.965*Math.pow(axis,.73);
      const spec=lens?clamp(.06+.78*ny+.58*nx+.18*nx*ny):glint;
      const width=compact?clamp(r*.028,1,2.4):1;
      const rim=compact?clamp(1.06-.53*d/width)*clamp((width-d)*3+.5):bell((d-.60)/(lens?.76:card?.55:.67));
      const glow=bell((d-1.7)/(lens?2.6:2.2));
      const shine=rim*(lens?.16+.86*spec:card?.035+.69*glint:compact?.12+.61*glint:.07+.45*glint)
         +glow*(lens?.08:.040)+reflection*.30+halo*.057
         +(photo&&compact?.22*bell((d-4.3)/6.2)*(.48+.52*spec):0)
         +(photo&&lens?.075*bell((d-6)/8):0);
      const shade=bell((d-2.1)/2.15)*(compact?.11:.087)*(1.1-.72*spec);
      const alpha=clamp((shine+shade)*clamp(.5+d*hi));
      const transmission=shine/(shine+shade+.00001);
      const k=(j*overlay.width+i)*4;
      // 僅調整明暗。三個通道共用同一條光路，沒有固定色或色散。
      lights.data[k]=lights.data[k+1]=lights.data[k+2]=255*transmission;
      lights.data[k+3]=Math.round(alpha*255);
    }
    if((d<0&&!(round&&photo))||i%(hi/res)||j%(hi/res))continue;
    const ix=i*res/hi,iy=j*res/hi;
    u*=strength;v*=strength;
    if(native){
      const p=((iy+pad*res)*W*res+ix+pad*res)*4;
      map.data[p]=Math.round(127.5+255*u/span);
      map.data[p+1]=Math.round(127.5+255*v/span);
      map.data[p+2]=band>0?255:0;
    }else if(photo||!card||Math.abs(u)+Math.abs(v)>.15){
      if(photo&&band>0)secondary.push(iy*w*ratio+ix,(Math.round(iy+v*ratio)<<16)|(Math.round(ix+u*ratio)&65535));
      field[used++]=iy*w*ratio+ix;
      field[used++]=(Math.round(iy+v*ratio)<<16)|(Math.round(ix+u*ratio)&65535);
    }
  }
  c.putImageData(lights,0,0);
  let id='',url='';
  if(native){
    if(!defs)defs=tag(tag(D.body,'svg',{'aria-hidden':true,width:0,height:0,style:'position:absolute;left:0;top:0;pointer-events:none'}),'defs');
    q.putImageData(map,0,0);
    id='lg-refraction-'+(++serial);
    const f=tag(defs,'filter',{id,filterUnits:'userSpaceOnUse',x:0,y:0,width:W,height:H,'color-interpolation-filters':'sRGB'});
    tag(f,'feImage',{x:0,y:0,width:W,height:H,href:(url=(d=>{const b=atob(d.slice(d.indexOf(',')+1)),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return URL.createObjectURL(new Blob([u],{type:'image/png'}))})(texture.toDataURL())),preserveAspectRatio:'none',result:'offset'});
    // 照片材質依尺寸柔化光源，文字與圖表保留原本解析度。
    if(photo)tag(f,'feGaussianBlur',{in:'SourceGraphic',stdDeviation:Math.max(.65,Math.min(4.15,r*(card?.052:round?.017:.076))),edgeMode:'duplicate',result:'incident'});
    tag(f,'feDisplacementMap',{in:photo?'incident':'SourceGraphic',in2:'offset',
      xChannelSelector:'R',yChannelSelector:'G',scale:span,result:'base'});
    if(round&&photo){
      tag(f,'feGaussianBlur',{in:'base',stdDeviation:clamp(r*.0105,.4,1.55),edgeMode:'duplicate'});
    }else if(photo&&lens){
        tag(f,'feColorMatrix',{in:'offset',values:'0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0',result:'crescent'});
        tag(f,'feDisplacementMap',{in:'SourceGraphic',in2:'offset',xChannelSelector:'R',yChannelSelector:'G',scale:span,result:'reflected'});
        tag(f,'feComposite',{in:'reflected',in2:'crescent',operator:'in',result:'strip'});
        tag(f,'feComposite',{in:'strip',in2:'base',operator:'over'});
    }
  }
  // 卡片密集且正在捲動時，每 2×2 裝置像素取一次，停止後恢復。
  let coarse=null;
  if(!native&&card&&!photo&&ratio===2){
    const temp=new Int32Array(used);let n=0;
    for(let j=0;j<used;j+=2){
      const y=Math.floor(field[j]/(w*ratio)),x=field[j]%(w*ratio);
      if((x|y)&1)continue;
      temp[n++]=(y>>1)*w+(x>>1);temp[n++]=field[j+1];
    }
    coarse=temp.slice(0,n);
  }
  const spec={w,h,pad,id,url,key,refs:0,coarse,secondary:Int32Array.from(secondary),field:field?.slice(0,used),overlay,clip:shapePath(pad),outline:shapePath(0)};
  maps.set(key,spec);return spec;
}
// Site integration (G3 CI fix): a map no surface uses is kept for a while instead of thrown away at once. Switching pages
// dropped every chosen-item lens and card map and rebuilt the same sizes on the way back (the PNG encode of each map was
// the largest cost of a page switch). The newest 48 unused maps stay; older ones are freed. The optics are unchanged.
const idle=new Set();
function release(a){
  if(!a||--a.refs!==0)return;
  idle.delete(a.key);idle.add(a.key);
  for(const key of idle){
    if(idle.size<=48)break;
    idle.delete(key);const m=maps.get(key);if(!m||m.refs>0)continue;
    if(m.id)D.getElementById(m.id)?.remove();if(m.url)URL.revokeObjectURL(m.url);maps.delete(key);
  }
  if(defs&&!defs.childElementCount){defs.parentNode.remove();defs=null}
}


// WebKit / Firefox：由同一個文件的排版與實際畫布建立共用圖塊。
// 每塊高度 256 CSS px；捲動只轉換座標，不逐幀重排所有文字。
const TILE=256;
function color(el){
  for(let n=el;n;n=n.parentElement){
    const bg=getComputedStyle(n).backgroundColor;
    if(bg!=='rgba(0, 0, 0, 0)'&&bg!=='transparent')return bg;
  }
  return '#090909';
}
function sourceScene(node,ratio,photo,round,focus=0){
  let scene=[...scenes.values()].find(s=>s.node===node&&s.photo===photo&&s.ratio===ratio&&s.round===round&&(!focus||s.focus===focus));
  if(scene){scene.refs++;return scene}
  scene={node,ratio,photo,round,focus,refs:1,tiles:new Map(),dirty:true,ops:[],bad:new WeakSet()};
  scenes.set(scene,scene);
  const resize=new ResizeObserver(()=>{scene.dirty=true;schedule()});
  resize.observe(node);
  const observer=new MutationObserver(changes=>{
    if(changes.some(c=>!(c.target.parentElement?.closest('[data-lg-host],[data-lg-ignore]')||
      c.target.closest?.('[data-lg-host],[data-lg-ignore]')))){
      scene.dirty=true;schedule();
    }
  });
  observer.observe(node,{subtree:true,attributes:true,childList:true,characterData:true,
    attributeFilter:['class','style','hidden','open','src','width','height','value']});
  scene.close=()=>{observer.disconnect();resize.disconnect();scenes.delete(scene)};
  return scene;
}
function record(scene){
  const {node,ops}=scene;ops.length=0;scene.tiles.clear();scene.dirty=false;
  scene.bg=color(node);scene.width=Math.ceil(innerWidth+128);scene.origin=scrollX-64;
  scene.locked=false;
  const left=scrollX,top=scrollY,range=D.createRange();
  function add(r,details){
    if(r.width&&r.height)ops.push({x:left+r.x,y:top+r.y,w:r.width,h:r.height,...details});
  }
  function text(n,st,alpha){
    if(!n.data.trim())return;
    range.selectNodeContents(n);
    const parts=range.getClientRects();
    if(!parts.length)return;
    const spec={font:st.fontStyle+' '+st.fontWeight+' '+st.fontSize+' '+st.fontFamily,
      spacing:st.letterSpacing==='normal'?'0px':st.letterSpacing,fill:st.color,alpha};
    if(parts.length===1){
      const t=st.whiteSpace.startsWith('pre')?n.data:n.data.replace(/\s+/g,' ');
      add(parts[0],{...spec,text:t});return;
    }
    // 折行文字按瀏覽器實際行框斷行，只有版面異動才重算。
    let row=null,t='';
    const flush=()=>{if(row&&t.trim())add(row,{...spec,text:t})};
    for(let i=0;i<n.length;){
      const ch=String.fromCodePoint(n.data.codePointAt(i));
      range.setStart(n,i);i+=ch.length;range.setEnd(n,i);
      const box=range.getBoundingClientRect();if(!box.width)continue;
      if(!row||Math.abs(row.y-box.y)>1){flush();row={x:box.x,y:box.y,width:0,height:box.height};t=''}
      row.width=box.right-row.x;t+=ch;
    }
    flush();
  }
  function walk(n,opacity){
    if(n.matches('[data-lg-host],[data-lg-ignore],script,style,template,noscript,svg,link,meta,iframe,[hidden]'))return;
    const st=getComputedStyle(n);
    if(st.display==='none'||st.visibility==='hidden'||st.opacity==='0')return;
    if(st.position==='fixed'||st.position==='sticky')scene.locked=true;
    const alpha=opacity*Number(st.opacity),r=n.getBoundingClientRect();
    if(st.backgroundColor!=='rgba(0, 0, 0, 0)'&&st.backgroundColor!=='transparent')
      add(r,{fill:st.backgroundColor,alpha});
    if(n.matches('canvas,img,video')){
      if(n instanceof HTMLCanvasElement||n instanceof HTMLVideoElement||n.complete)add(r,{media:n,alpha});
      return;
    }
    for(const child of n.childNodes){
      if(child.nodeType===3)text(child,st,alpha);
      else if(child.nodeType===1)walk(child,alpha);
    }
  }
  walk(node,1);
  scene.empty=!ops.some(op=>op.text||op.media&&!scene.bad.has(op.media)||op.fill&&op.fill!==scene.bg);
}
function share(scene,twin){
  scene.ops=twin.ops.slice();scene.tiles.clear();scene.dirty=false;
  scene.bg=twin.bg;scene.width=twin.width;scene.origin=twin.origin;scene.locked=twin.locked;
  scene.empty=!scene.ops.some(op=>op.text||op.media&&!scene.bad.has(op.media)||op.fill&&op.fill!==scene.bg);
}
// 僅照片模式。以沿行／列滑動的三次方框濾波近似高斯，避免縮圖造成細線斷續。
function soften(buf,w,h,r){
  const tmp=new Uint8ClampedArray(buf.length),n=r*2+1;
  function pass(src,dst,len,lines,step,row){
    for(let i=0;i<lines;i++){
      const base=i*row;
      let red=0,green=0,blue=0;
      for(let j=-r;j<=r;j++){
        const k=base+clamp(j,0,len-1)*step;
        red+=src[k];green+=src[k+1];blue+=src[k+2];
      }
      for(let j=0;j<len;j++){
        const k=base+j*step,add=base+Math.min(len-1,j+r+1)*step,drop=base+Math.max(j-r,0)*step;
        dst[k]=red/n;dst[k+1]=green/n;dst[k+2]=blue/n;dst[k+3]=255;
        red+=src[add]-src[drop];green+=src[add+1]-src[drop+1];blue+=src[add+2]-src[drop+2];
      }
    }
  }
  for(let i=0;i<3;i++){pass(buf,tmp,w,h,4,w*4);pass(tmp,buf,h,w,w*4,4)}
}
function buildTile(scene,index){
  const {ratio,origin,width}=scene,Y=index*TILE;
  const bleed=scene.photo?16:0;
  const buffer=canvas(width*ratio,(TILE+bleed*2)*ratio),c=buffer.getContext('2d',{alpha:false,willReadFrequently:true});
  c.setTransform(ratio,0,0,ratio,-origin*ratio,-(Y-bleed)*ratio);
  c.fillStyle=scene.bg;c.fillRect(origin,Y-bleed,width,TILE+bleed*2);c.textBaseline='middle';
  for(const op of scene.ops){
    if(op.y>Y+TILE+bleed+2||op.y+op.h<Y-bleed-2||op.x>origin+width||op.x+op.w<origin)continue;
    c.globalAlpha=op.alpha;
    if(op.media){
      if(scene.bad.has(op.media))continue;
      try{c.drawImage(op.media,op.x,op.y,op.w,op.h)}catch{}
    }else if(op.text){
      c.font=op.font;c.fillStyle=op.fill;
      if('letterSpacing' in c)c.letterSpacing=op.spacing;
      c.fillText(op.text,op.x,op.y+op.h*.5,op.w+.7);
    }else{c.fillStyle=op.fill;c.fillRect(op.x,op.y,op.w,op.h)}
  }
  try{
    let raw;
    if(scene.photo){
      raw=new Uint32Array(c.getImageData(0,bleed*ratio,buffer.width,TILE*ratio).data.buffer);
      const small=canvas(width,TILE+bleed*2),ctx=small.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(buffer,0,0,small.width,small.height);
      const img=ctx.getImageData(0,0,small.width,small.height);
      soften(img.data,small.width,small.height,scene.focus);
      ctx.putImageData(img,0,0);
      c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;
      c.drawImage(small,0,0,buffer.width,buffer.height);
    }
    const buf=new Uint32Array(c.getImageData(0,bleed*ratio,buffer.width,TILE*ratio).data.buffer);
    if(raw)buf.raw=raw;scene.tiles.set(index,buf);return buf;
  }catch(err){
    // 跨來源限制由瀏覽器執行，略過該媒體；保留同源文字與畫布。
    let changed=false;
    for(const {media} of scene.ops)if(media&&!scene.bad.has(media)){
      const t=canvas(1,1).getContext('2d');
      try{t.drawImage(media,0,0,1,1);t.getImageData(0,0,1,1)}
      catch{scene.bad.add(media);changed=true}
    }
    if(changed){scene.dirty=true;schedule();return buildTile(scene,index)}
    throw err;
  }
}
// 同一層、同一來源且互不重疊的固定卡片可在捲動中共用兩個顯示圖層。
// 只合併卡片背後的折射和亮邊，前景元素不動。
let scrolling=false,restTimer=0,batch;
function splitBatch(){
  if(!batch)return;
  batch.box.remove();for(const h of batch.members){h.layer.style.display='block';h.indices=null}
  batch=null;
}
function startBatch(active){
  const cards=active.filter(([h])=>h.fixedCard);
  if(!scrolling||cards.length<8||innerWidth*innerHeight>1700000){splitBatch();return}
  const first=cards[0][0];
  if(cards.some(([h,r],i)=>h.scene!==first.scene||h.z!==first.z||Math.abs(r.width-h.map.w)>.51||Math.abs(r.height-h.map.h)>.51||
    cards.slice(0,i).some(([,t])=>r.left<t.right&&t.left<r.right&&r.top<t.bottom&&t.top<r.bottom))){
      splitBatch();return;
  }
  if(batch&&batch.members.length===cards.length&&cards.every(([h,r],i)=>batch.members[i]===h&&h.bx===Math.round(r.x)&&h.by===Math.round(r.y)))return;
  splitBatch();
  const box=create('span');box.setAttribute('data-lg-ignore','');box.setAttribute('aria-hidden','true');
  box.style.cssText='position:fixed;inset:0;pointer-events:none;display:block;z-index:'+first.z;
  D.body.insertBefore(box,first.el);
  const color=canvas(innerWidth,innerHeight),edge=canvas(innerWidth*2,innerHeight*2);
  color.style.cssText=edge.style.cssText='position:absolute;inset:0;max-width:none;width:100%;height:100%;pointer-events:none';
  box.append(color,edge);
  const pen=edge.getContext('2d');batch={box,ctx:color.getContext('2d'),members:cards.map(([h])=>h)};
  batch.frame=batch.ctx.createImageData(color.width,color.height);
  batch.words=new Uint32Array(batch.frame.data.buffer);
  for(const [h,r] of cards){
    h.bx=Math.round(r.x);h.by=Math.round(r.y);h.layer.style.display='none';
    pen.drawImage(h.map.overlay,h.bx*2,h.by*2,h.map.w*2,h.map.h*2);
    h.indices=(h.map.coarse||h.map.field).slice();
    for(let i=0;i<h.indices.length;i+=2){
      const z=h.indices[i],x=z%h.map.w+h.bx,y=Math.floor(z/h.map.w)+h.by;
      h.indices[i]=x<0||x>=color.width?-1:y*color.width+x;
    }
  }
}
function paint(h,rect,cheap){
  const {map,scene}=h,{ratio,tiles}=scene;
  if(scene.empty){
    if(!h.indices)h.ctx.clearRect(0,0,h.fx.width,h.fx.height);
    return;
  }
  const quick=!!(cheap&&map.coarse);
  if(!h.indices&&quick!==h.quick){
    h.quick=quick;
    h.fx.width=map.w*(quick?1:ratio);h.fx.height=map.h*(quick?1:ratio);
    h.frame=h.ctx.createImageData(h.fx.width,h.fx.height);h.words=new Uint32Array(h.frame.data.buffer);
  }
  const {frame,ctx,words}=h.indices?batch:h;
  const X=Math.round((rect.left+h.insetX+scrollX-scene.origin)*ratio),Y=Math.round((rect.top+h.insetY+scrollY)*ratio);
  const stride=scene.width*ratio,height=TILE*ratio,field=h.indices||(quick?map.coarse:map.field);
  const start=Math.floor((Y-(map.pad+1)*ratio)/height);
  const end=Math.floor((Y+(map.h+map.pad+1)*ratio)/height);
  const blocks=[];
  for(let k=start;k<=end;k++)blocks.push(tiles.get(k)||buildTile(scene,k));
  const base=Y-start*height,mask=height-1,shift=ratio===2?9:8;
  if(blocks.length===1){
    const src=blocks[0],baseIndex=base*stride+X;
    for(let i=0;i<field.length;i+=2){
      const pair=field[i+1];
      words[field[i]]=src[baseIndex+(pair>>16)*stride+((pair<<16)>>16)];
    }
  }else for(let i=0;i<field.length;i+=2){
    const pair=field[i+1],x=X+((pair<<16)>>16),y=base+(pair>>16);
    words[field[i]]=blocks[y>>shift][(y&mask)*stride+x];
  }
  if(scene.photo){
    for(let i=0;i<map.secondary.length;i+=2){
      const pair=map.secondary[i+1],x=X+((pair<<16)>>16),y=base+(pair>>16);
      words[map.secondary[i]]=blocks[y>>shift].raw[(y&mask)*stride+x];
    }
  }
  if(!h.indices)ctx.putImageData(frame,0,0);
}
function invalidate(node){
  for(const scene of scenes.values()){
    if(!node){scene.dirty=true;continue}
    if(!scene.node.contains(node))continue;
    if(node.matches?.('canvas,video,img')){
      const box=node.getBoundingClientRect();
      for(let i=Math.floor((box.top+scrollY)/TILE);i<=Math.floor((box.bottom+scrollY)/TILE);i++)scene.tiles.delete(i);
    }else scene.dirty=true;
  }
  schedule();
}
function schedule(){if(!ticket&&handles.size)ticket=requestAnimationFrame(render)}
function render(){
  ticket=0;
  if(D.hidden||solid()){splitBatch();return}
  const active=[];
  for(const h of handles.values()){
    if(h.native||!h.map||!h.el.isConnected)continue;
    const r=h.el.getBoundingClientRect();
    if(!r.width||r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth)continue;
    active.push([h,r]);
  }
  startBatch(active);
  const seen=new Set(),walked=new Map();
  for(const [h,r] of active){
    const scene=h.scene;
    if(!seen.has(scene)){
      seen.add(scene);
      // Site integration (WO-20 CI4): the scenes of one source (photo, plain, round buttons) read the same page, so the page
      // is walked once per frame and the others take a copy of that list. The walk (a getComputedStyle and a box per element,
      // a box per letter of wrapped text) ran up to three times a frame; on WebKit's canvas engine it was the largest part of
      // a page switch after the refraction itself. Each scene still draws its own tiles; nothing optical changes.
      if(scene.dirty||Math.abs(scene.origin+64-scrollX)>32){
        const twin=walked.get(scene.node);
        if(twin)share(scene,twin);else{record(scene);walked.set(scene.node,scene)}
      }
      for(const i of scene.tiles.keys())if(i*TILE<scrollY-2*TILE||i*TILE>scrollY+innerHeight+TILE)scene.tiles.delete(i);
    }
    if(h.opt.live){
      for(const item of scene.ops)if(item.media&&item.y<r.bottom+scrollY+64&&item.y+item.h>r.top+scrollY-64){
        for(let i=Math.floor(item.y/TILE);i<=Math.floor((item.y+item.h)/TILE);i++)scene.tiles.delete(i);
      }
      schedule();
    }
  }
  for(const [h,r] of active){
    try{paint(h,r,scrolling&&active.length>9);if(h.failed){h.fx.style.visibility='visible';h.failed=false}}
    catch(err){h.fx.style.visibility='hidden';if(!h.failed){h.failed=true;console.warn('玻璃保留亮邊，無法取樣。',err)}}
  }
  if(batch)batch.ctx.putImageData(batch.frame,0,0);
}
// Site integration (PO-309 self-check): a host whose size animates (a card folding open) would rebuild its optics every frame
// (one 1.3 s frame measured). The first layout runs at once; a later size change lays out once the size has held for 140 ms.
const resizeWait=new Map();
const resize=new ResizeObserver(entries=>{for(const e of entries){const el=e.target,h=handles.get(el);if(!h)continue;
  if(!h.map){h.layout();continue}
  clearTimeout(resizeWait.get(el));resizeWait.set(el,setTimeout(()=>{resizeWait.delete(el);handles.get(el)?.layout()},140))}});
function attach(target,options={}){
  const el=typeof target==='string'?D.querySelector(target):target;
  if(!el)throw Error('找不到玻璃容器');
  if(el.matches('img,input,canvas,video,textarea,select,br,hr,svg'))throw Error('請將玻璃套在可容納子元素的外層容器');
  if(handles.has(el))handles.get(el).api.destroy();
  const opt={shape:'capsule',radius:0,ior:1.48,strength:1,engine:'auto',source:D.body,live:false,...options};
  if(!['capsule','lens','vertical','card','circle'].includes(opt.shape))throw Error('未知的 shape');
  if(!['auto','canvas','svg'].includes(opt.engine))throw Error('未知的 engine');
  const lens=opt.shape==='lens'||opt.shape==='vertical';
  opt.magnification??=lens?1.165:opt.shape==='card'?1:opt.shape==='circle'?1.23:1.065;
  for(const [k,min,max] of [['radius',0,512],['ior',1,1.9],['strength',0,1.5],['magnification',1,1.4]]){
    if(!Number.isFinite(opt[k]))throw Error(k+' 必須為數值');opt[k]=clamp(opt[k],min,max)
  }
  const source=typeof opt.source==='string'?D.querySelector(opt.source):opt.source;
  if(!source||source===el)throw Error('請指定玻璃背後的內容容器');
  // 控制元件與照片對照採用同一材質。資料卡片預設保留透明中央。
  opt.photo??=opt.shape!=='card'||source.matches('img,video');
  const native=chromium&&opt.engine!=='canvas';
  const ratio=devicePixelRatio>=1.4?2:1;
  const saved={position:el.style.position,zIndex:el.style.zIndex,translate:el.style.translate};
  const style=getComputedStyle(el);
  if(style.position==='static')el.style.position='relative';
  if(style.zIndex==='auto')el.style.zIndex='0';
  el.setAttribute('data-lg-host','');
  const layer=create('span'),fx=create(native?'span':'canvas',layer),light=create('canvas',layer);
  // Site integration (PO-309 self-check): the layer goes LAST, not first. It paints at z-index -1 either way, but as the first child it
  // shifted every :first-child / :nth-child / space-y rule of the host (headings pushed down, a folded card's title hidden).
  el.append(layer);layer.setAttribute('aria-hidden','true');layer.setAttribute('data-lg-layer','');
  layer.style.cssText='position:absolute;display:block;inset:0;margin:0;border:0;padding:0;pointer-events:none;z-index:-1;user-select:none;overflow:visible';
  fx.style.cssText=light.style.cssText='display:block;position:absolute;inset:0;pointer-events:none;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:none;background:none';
  const fixedCard=!native&&!opt.photo&&opt.shape==='card'&&el.parentElement===D.body&&style.position==='fixed'&&style.transform==='none'&&style.opacity==='1';
  const h={el,opt,native,layer,fx,light,map:null,fixedCard,z:style.zIndex,scene:native?null:sourceScene(source,ratio,opt.photo,opt.shape==='circle'&&opt.photo)};
  handles.set(el,h);
  function layout(){
    const w=el.clientWidth,hgt=el.clientHeight;
    if(!w||!hgt)return;
    if(!h.map||h.map.w!==w||h.map.h!==hgt){
      if(batch?.members.includes(h))splitBatch();
      release(h.map);
      h.insetX=el.clientLeft;h.insetY=el.clientTop;h.quick=false;
      const a=h.map=optics(w,hgt,{...opt,radius:opt.radius||Math.min(96,Math.min(w,hgt)*.235)},native,ratio);
      a.refs++;light.width=a.overlay.width;light.height=a.overlay.height;
      if(h.scene?.photo){
        const radius=opt.shape==='card'?opt.radius||Math.min(w,hgt)*.235:Math.min(w,hgt)/2;
        const focus=clamp(Math.round(radius*(opt.shape==='card'?.052:opt.shape==='circle'?.014:.076)),1,4);
        if(h.scene.round && h.scene.focus && h.scene.focus!==focus){
          // 尺寸差距大的圓鈕不要共用同一份失焦材質。
          if(!--h.scene.refs)h.scene.close();
          h.scene=sourceScene(source,ratio,true,true,focus);
        }
        if(focus>h.scene.focus){h.scene.focus=focus;h.scene.tiles.clear()}
      }
      light.getContext('2d').drawImage(a.overlay,0,0);
      if(native){
        Object.assign(fx.style,{width:'auto',height:'auto',inset:-a.pad+'px',clipPath:a.clip,backdropFilter:'url("#'+a.id+'")'});
      }else{
        fx.width=w*ratio;fx.height=hgt*ratio;
        if(opt.shape==='circle'){
          fx.style.clipPath=a.outline;
          if(opt.photo)fx.style.filter='blur('+clamp(Math.min(w,hgt)*.00525,.4,1.55)+'px)';
        }
        h.ctx=fx.getContext('2d');h.frame=h.ctx.createImageData(fx.width,fx.height);
        h.words=new Uint32Array(h.frame.data.buffer);
      }
    }
    const opaque=solid();
    fx.style.display=light.style.display=opaque?'none':'block';
    layer.style.clipPath=opaque?h.map.outline:'none';
    layer.style.background=opaque?(lens?'#363636':'#161616'):'transparent';
    if(opaque){
      light.style.display='block';const c=light.getContext('2d');c.clearRect(0,0,light.width,light.height);
      const k=light.width/w;c.save();c.scale(k,k);c.strokeStyle='#ededed';c.lineWidth=3;
      c.stroke(new Path2D(h.map.outline.slice(6,-2)));c.restore();
    }else{
      const c=light.getContext('2d');c.clearRect(0,0,light.width,light.height);c.drawImage(h.map.overlay,0,0);
    }
    schedule();
  }
  h.layout=layout;
  let frame=0,x=0,y=0,tx=0,ty=0;
  const put=(a,b)=>{x=a;y=b;el.style.translate=x+'px '+y+'px';if(!native)schedule()};
  function moveTo(a,b=0,animate=true){
    cancelAnimationFrame(frame);tx=a;ty=b;
    if(!animate||still()){put(a,b);return}
    const start=performance.now(),sx=x,sy=y;
    const step=t=>{
      const dt=Math.max(0,(t-start)/1000),k=Math.exp(-21*dt)*(Math.cos(11*dt)+21/11*Math.sin(11*dt));
      if(dt>=.34||still()){put(a,b);return}
      put(a+(sx-a)*k,b+(sy-b)*k);frame=requestAnimationFrame(step);
    };frame=requestAnimationFrame(step);
  }
  function destroy(){
    if(handles.get(el)!==h)return;
    splitBatch();cancelAnimationFrame(frame);resize.unobserve(el);release(h.map);
    if(h.scene&&!--h.scene.refs)h.scene.close();
    handles.delete(el);layer.remove();el.removeAttribute('data-lg-host');
    Object.assign(el.style,saved);
  }
  h.api={moveTo,destroy,refresh:()=>{layout();invalidate()},get engine(){return solid()?'solid':native?'svg':'canvas'}};
  h.prefs=()=>{splitBatch();layout();if(still()&&frame){cancelAnimationFrame(frame);put(tx,ty)}};
  resize.observe(el);layout();return h.api;
}
for(const q of media)q.addEventListener('change',()=>{for(const h of handles.values())h.prefs();invalidate()});
D.addEventListener('scroll',e=>{
  if(!scenes.size)return;
  scrolling=true;clearTimeout(restTimer);restTimer=setTimeout(()=>{scrolling=false;schedule()},85);
  for(const s of scenes.values())if(s.locked||e.target!==D)s.dirty=true;
  schedule()
},{passive:true,capture:true});
window.addEventListener('resize',()=>invalidate(),{passive:true});
D.addEventListener('load',e=>{if(e.target instanceof HTMLImageElement)invalidate()},true);
D.addEventListener('visibilitychange',()=>invalidate());
D.fonts?.addEventListener('loadingdone',()=>invalidate());
window.LiquidGlass={attach,invalidate,get reducedMotion(){return still()},get solid(){return solid()}};
})();


