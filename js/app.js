/* 翡翠種水色・互動圖鑑：頁面邏輯 */
(function(){
'use strict';
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x)), mix=(a,b,t)=>a+(b-a)*t;
const {camera,project,pick,ray,raycast,flawGeom,flawAnchor,defaultTorch,V,hsl2rgb}=Jade;

/* ================= 資料 ================= */
const LIGHTS={
  natural:{name:'自然光',
    tip:'最接近翡翠真實顏色的光源。建議在白天靠窗、避開陽光直射的柔和光下觀察。',
    watch:'判斷「濃、陽、正、勻」請以自然光為準。'},
  dim:{name:'弱光',
    tip:'光線不足時，顏色會變暗、偏灰，水頭也顯得較差；人眼在暗處本就對顏色較不敏感。',
    watch:'若在弱光下仍看得出鮮明的顏色，代表顏色底子夠濃、夠陽。'},
  torch:{name:'強光打燈',
    tip:'白光手電筒貼著玉身打光，觀察光暈擴散的範圍、顆粒、棉與紋裂。',
    watch:'燈下顏色會變淺、變透，看起來比實際好——「燈下不觀色」。'},
  warm:{name:'店舖暖光',
    tip:'珠寶櫃台常用偏黃的射燈，會掩蓋灰、黃的底色，讓綠色顯得更濃、更鮮、更水潤。',
    watch:'店裡看到的顏色，請務必拿到自然光下、放在白紙上再確認。'}
};
const {ZHONG,ZHONG_ORDER,COLORS}=JadePresets;
const COLOR_BY_ID={};COLORS.forEach(c=>COLOR_BY_ID[c.id]=c);
const GRADES=[
  [.2,'豆種（粗豆）','晶粒粗大，肉眼可見一顆顆「豆粒」，幾乎不透光。'],
  [.32,'豆種（細豆）','顆粒仍看得見但較細，微透明，質地稍細。'],
  [.48,'糯種','顆粒細、肉眼難辨，半透明，質感柔潤如糯米。'],
  [.6,'冰糯種','介於糯種與冰種之間，透明度明顯提升，帶柔和膠感。'],
  [.75,'冰種','結構細密，清透如冰，可能帶少量棉絮。'],
  [.88,'高冰種','比冰種更透、更乾淨，光澤強，開始有起膠、起熒的感覺。'],
  [1.01,'玻璃種','晶粒極細，完全透明如玻璃，玻璃光澤強，可見起熒。']
];
const DEFAULT={grain:.75,water:.7,cotton:.2,hue:135,sat:.62,bright:.9,tone:0,even:.8,cover:.95,
  light:'natural',intensity:1,shape:0,bg:'text',crack:0,seed:.37,az:0,el:.86,zoom:1,focus:null,sun:[-2.45,.88],torch:null,drag:'rotate',zhongPreset:'ice',colorPreset:'yang'};
let state=JSON.parse(JSON.stringify(DEFAULT));

/* ================= 小工具 ================= */
const effHue=s=>s.hue+s.tone*.6;
function swatchCss(h,sat,bright){
  if(sat<.06)return '#eceee8';
  const S=Math.round(15+70*sat*(.35+.65*bright));
  const L=Math.round(88-sat*50-(1-bright)*30*Math.min(1,sat*2));
  return `hsl(${Math.round(h)} ${S}% ${Math.max(6,L)}%)`;
}
const waterEff=s=>s.water*mix(.6,1,s.grain);
function gradeOf(s){const sc=.55*s.water+.45*s.grain;for(const g of GRADES)if(sc<g[0])return {name:g[1],desc:g[2]};return {name:GRADES[6][1],desc:GRADES[6][2]};}
function hueFamily(h){h=((h%360)+360)%360;
  return h<25?'紅':h<68?'黃':h<100?'黃綠':h<168?'綠':h<205?'藍綠':h<250?'藍':h<335?'紫':'紅';}


/* ================= 即時算圖 ================= */
const canvas=$('#gl'),prog=$('#prog');
const touch=window.matchMedia('(pointer:coarse)').matches;
let T=null,main=null,U=null,baseQ=touch?.65:1,quality=baseQ,lowered=false,passes=1,slow=0,fast=0,warm=0,fence=null,raf=0,stageVisible=true,cmpVisible=false,shown=false;
const jobs=[];
const maxN=()=>state.light==='torch'?1100:700;
const aspect=()=>{const r=canvas.getBoundingClientRect();return r.width&&r.height?r.width/r.height:4/3;};
function schedule(){if(!raf&&T)raf=requestAnimationFrame(frame);}
/* 參數改變：保留幾次舊取樣當過渡；換角度、換燈則整個重來 */
function invalidate(hard){U=null;if(main)main.n=hard?0:Math.min(main.n,3);schedule();}
function fail(msg){T=null;$('#tools').hidden=true;$('#hint').hidden=true;canvas.classList.remove('on');const n=$('#nogl');n.textContent=msg;n.hidden=false;}
function fit(){
  if(!T)return;const r=canvas.getBoundingClientRect();if(!r.width)return;
  const dpr=Math.min(window.devicePixelRatio||1,2);let w=r.width*dpr,h=r.height*dpr;
  const k=Math.min(1,Math.sqrt(1.15e6/(w*h)))*quality;w=Math.max(160,Math.round(w*k));h=Math.max(120,Math.round(h*k));
  if(!main||main.w!==w||main.h!==h){T.free(main);main=T.target(w,h);canvas.width=w;canvas.height=h;}
  invalidate(true);updateAnnot();
}
/* 等顯示卡算完再排下一格，並依實際花費調整每格取樣數；太慢就降解析度，維持操作流暢 */
function waitGpu(){
  if(!fence||!T)return;const gl=T.gl;
  if(gl.clientWaitSync(fence.f,0,0)===gl.TIMEOUT_EXPIRED){setTimeout(waitGpu,1);return;}
  gl.deleteSync(fence.f);const ms=performance.now()-fence.t;fence=null;
  if(++warm>4){ // 前幾格包含編譯與上傳，不列入判斷
    if(ms<9)passes=Math.min(12,Math.ceil(passes*1.4));else if(ms>22)passes=Math.max(1,Math.floor(passes*.7));
    if(passes===1&&ms>70)slow++;else slow=0;
    if(lowered&&ms/passes<38&&main&&main.n<80)fast++;else fast=0;
    if(slow>4&&quality>.45){slow=0;warm=2;lowered=true;quality*=.78;fit();}
    else if(fast>10){fast=0;warm=2;quality=Math.min(baseQ,quality/.78);if(quality>baseQ*.99){quality=baseQ;lowered=false;}fit();} // 負擔變輕（例如關掉手電筒）就升回原解析度
    else if(passes>=5&&quality<1&&!lowered){warm=2;passes=2;quality=Math.min(1,quality*1.3);fit();} // 手機夠快就提高解析度
  }
  if(more())schedule();
}
const more=()=>(stageVisible&&main&&main.n<maxN())||(jobs.length&&cmpVisible);
function frame(){
  raf=0;if(!T)return;const gl=T.gl;if(gl.isContextLost())return;
  if(fence)return;
  if(!T.ready(T.tracer(state.shape))){setTimeout(schedule,40);return;}
  let worked=false;
  try{
    const needMain=stageVisible&&main&&main.n<maxN();
    if(needMain&&(main.n<160||!jobs.length)){
      if(!U)U=T.uniforms(state,main.w/main.h);
      if(T.accumulate(main,state,U,Math.min(passes,maxN()-main.n))){
        T.present(main,U,null,main.w,main.h);worked=true;
        if(!shown){shown=true;canvas.classList.add('on');$('#tools').hidden=false;updateAnnot();}
        prog.style.width=(main.n/maxN()*100)+'%';prog.style.opacity=main.n>=maxN()?0:.85;
      }
    }else if(jobs.length&&cmpVisible){
      const j=jobs[0];if(!j.tg){j.tg=T.target(j.w,j.h);j.U=T.uniforms(j.s,j.w/j.h);j.next=12;}
      const c=main?clamp(Math.round(passes*main.w*main.h/(j.w*j.h)),1,14):2;
      if(T.accumulate(j.tg,j.s,j.U,Math.min(c,j.spp-j.tg.n))){worked=true;
        if(j.tg.n>=j.next||j.tg.n>=j.spp){T.read(j.tg,j.U,j.cv);j.next=j.tg.n*2.5;}
        if(j.tg.n>=j.spp){T.free(j.tg);jobs.shift();}}
    }
  }catch(e){console.error(e);fail('即時模擬啟動失敗，以上為預先算好的圖片；下方的圖文說明仍可閱讀。');return;}
  if(worked){fence={f:gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0),t:performance.now()};gl.flush();setTimeout(waitGpu,1);}
  else if(more())setTimeout(schedule,20);
}
function start(){
  try{T=new Jade.JadeTracer(canvas,JadeBackdrops.get);T.tracer(state.shape);}
  catch(e){console.warn(e);fail('你的瀏覽器不支援即時模擬（需要 WebGL2），以上為預先算好的圖片；下方的圖文說明仍可閱讀。');return;}
  main=null;fence=null;passes=1;warm=0;$('#nogl').hidden=true;fit();
}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();T=null;fence=null;jobs.length=0;canvas.classList.remove('on');shown=false;});
canvas.addEventListener('webglcontextrestored',()=>{start();if(cmpVisible)scheduleCompare();});

/* ================= 視角、光源、手電筒 ================= */
const cam=()=>camera(state,aspect());
function setFocus(){state.focus=state.crack?flawAnchor(state):null;}
function placeTorch(){if(state.light==='torch')state.torch=defaultTorch(state);}
/* 讓反光剛好出現在手指／游標的位置 */
function aimLight(u,v){
  const c=cam(),h=pick(c,u,v,state.shape);
  if(state.light==='torch'){const p=h.p;if(p[1]<.05)p[1]=.05;state.torch=p;}
  else{const n=Jade.normal(h.p,state.shape),d=ray(c,u,v);let L=V.sub(d,V.mul(n,2*V.dot(d,n)));
    L=V.norm([L[0],Math.max(L[1],.22),L[2]]);state.sun=[Math.atan2(L[0],L[2]),Math.asin(L[1])];}
  invalidate(false);scheduleLightText();
}
function setZoom(z){state.zoom=clamp(z,1,4);setFocus();invalidate(true);updateAnnot();}
const pts=new Map();let last=null,pinch=0;
const rel=e=>{const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height,r.width];};
canvas.addEventListener('pointerdown',e=>{pts.set(e.pointerId,rel(e));try{canvas.setPointerCapture(e.pointerId);}catch(_){}canvas.classList.add('dragging');
  last=rel(e);if(pts.size===2){const [a,b]=[...pts.values()];pinch=Math.hypot(a[0]-b[0],a[1]-b[1])/state.zoom;}
  else if(state.drag==='light')aimLight(last[0],last[1]);});
canvas.addEventListener('pointermove',e=>{
  if(!pts.has(e.pointerId))return;const p=rel(e);pts.set(e.pointerId,p);
  if(pts.size===2){const [a,b]=[...pts.values()];if(pinch)setZoom(Math.hypot(a[0]-b[0],a[1]-b[1])/pinch);return;}
  if(state.drag==='light')aimLight(p[0],p[1]);else rotate((p[0]-last[0])*4.2,(p[1]-last[1])*2.6);
  last=p;});
['pointerup','pointercancel'].forEach(t=>canvas.addEventListener(t,e=>{pts.delete(e.pointerId);pinch=0;if(!pts.size)canvas.classList.remove('dragging');else last=[...pts.values()][0];
  if(!pts.size)scheduleCompare();}));
function rotate(dx,dy){state.az-=dx;state.el=clamp(state.el+dy,.24,1.48);invalidate(true);updateAnnot();}
canvas.addEventListener('keydown',e=>{
  if(e.key==='+'||e.key==='='){setZoom(state.zoom*1.35);return;}
  if(e.key==='-'){setZoom(state.zoom/1.35);return;}
  const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!d)return;e.preventDefault();
  if(state.drag==='rotate')rotate(d[0]*.12,d[1]*.08);
  else if(state.light==='torch'){const p=project(cam(),state.torch);aimLight(p[0]+d[0]*.03,p[1]+d[1]*.03);}
  else{state.sun=[state.sun[0]+d[0]*.12,clamp(state.sun[1]-d[1]*.08,.22,1.5)];invalidate(false);}
  scheduleCompare();
});
$('#z-in').onclick=()=>setZoom(state.zoom*1.4);$('#z-out').onclick=()=>setZoom(state.zoom/1.4);
$('#seg-drag').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;state.drag=b.dataset.v;syncUI();updateLightText();});
let ltTimer=0;function scheduleLightText(){clearTimeout(ltTimer);ltTimer=setTimeout(updateLightText,120);}

/* 在畫面上標示石紋／裂的位置 */
const annot=$('#annot'),alabel=$('#alabel');
function updateAnnot(){
  annot.innerHTML='';alabel.hidden=true;if(!state.crack||!shown)return;
  const r=canvas.getBoundingClientRect(),W=r.width,H=r.height;if(!W)return;
  const c=cam(),a=project(c,flawAnchor(state)),ax=a[0]*W,ay=a[1]*H;
  if(ax<0||ay<0||ax>W||ay>H)return;
  // 從標示點往玉的外側（下方優先）拉一條線，直到離開玉身
  const o=project(c,c.tgt);let dx=ax-o[0]*W,dy=ay-o[1]*H;const l=Math.hypot(dx,dy)||1;dx/=l;dy/=l;if(l<12){dx=-.6;dy=.8;}
  let k=0;for(;k<Math.max(W,H);k+=6){const u=(ax+dx*k)/W,v=(ay+dy*k)/H;if(u<.02||v<.12||u>.98||v>.84)break;if(!raycast(c.pos,ray(c,u,v),state.shape))break;}
  k+=16;const lx=clamp(ax+dx*k,14,W-14),ly=clamp(ay+dy*k,50,H-78);
  const NS='http://www.w3.org/2000/svg',mk=(t,at)=>{const e=document.createElementNS(NS,t);for(const q in at)e.setAttribute(q,at[q]);annot.appendChild(e);};
  const sx=ax+dx*9,sy=ay+dy*9;
  for(const [st,w] of [['rgba(0,0,0,.4)',3.2],['#fff',1.5]]){mk('line',{x1:sx,y1:sy,x2:lx,y2:ly,stroke:st,'stroke-width':w,'stroke-linecap':'round'});mk('circle',{cx:ax,cy:ay,r:9,fill:'none',stroke:st,'stroke-width':w});}
  alabel.textContent=state.crack===2?'裂：開放的裂隙，打燈時光線過不去':'石紋：已癒合的薄層，光線可以穿過';
  alabel.hidden=false;alabel.classList.remove('left');alabel.classList.add('center');
  const lw=alabel.offsetWidth;alabel.style.left=clamp(lx,lw/2+8,W-lw/2-8)+'px';alabel.style.top=clamp(ly+(dy>=0?15:-15),48,H-66)+'px';
}

/* ================= 四種光的比較圖 ================= */
let cmpTimer=0,cmpDirty=true;
function scheduleCompare(){
  cmpDirty=true;clearTimeout(cmpTimer);if(!cmpVisible||!T)return;
  cmpTimer=setTimeout(()=>{cmpDirty=false;while(jobs.length){const j=jobs.pop();if(j.tg)T.free(j.tg);}
    ['natural','dim','torch','warm'].forEach(l=>{const s=Object.assign({},state,{light:l,zoom:1.12,focus:null});if(l==='torch'&&!s.torch)s.torch=defaultTorch(s);
      jobs.push({s,cv:$(`canvas[data-cmp="${l}"]`),w:360,h:270,spp:touch?90:280,tg:null});});
    schedule();},200);
}

/* ================= 介面 ================= */
// 種水 presets
const zp=$('#zhong-presets');
ZHONG_ORDER.forEach(k=>{const b=document.createElement('button');b.className='chip';b.dataset.z=k;b.textContent=ZHONG[k].name;zp.appendChild(b);});
// color presets
const cp=$('#color-presets');
COLORS.forEach(c=>{const b=document.createElement('button');b.className='chip';b.dataset.c=c.id;
  b.innerHTML=`<i class="sw" style="background:${swatchCss(c.hue,c.sat,c.bright)}"></i>${c.name}`;cp.appendChild(b);});
// color gallery
const cg=$('#colors');
COLORS.forEach(c=>{
  const b=document.createElement('button');const two=c.id==='black';b.className=two?'ccard two':'ccard';b.dataset.c=c.id;b.dataset.go='1';
  const im=(k,t)=>`<img src="img/c-${c.id}-${k}.jpg" loading="lazy" width="640" height="480" alt="${c.name}，${t}">`;
  b.innerHTML=`<div class="pics ${two?'':'one'}"><figure>${im('n','自然光')}${two?'<figcaption>自然光</figcaption>':''}</figure>${two?`<figure>${im('t','強光打燈')}<figcaption>打燈</figcaption></figure>`:''}</div><div class="t"><b>${c.name}</b><p>${c.desc}</p></div>`;
  cg.appendChild(b);
});
// move stage options into panel on small screens
const stageOpts=$('#stage-opts'),mobileOpts=$('#mobile-opts');
const mq=window.matchMedia('(max-width:1020px)');
function placeOpts(){
  if(mq.matches){if(stageOpts.parentElement!==mobileOpts){mobileOpts.appendChild(stageOpts);stageOpts.classList.add('mobile-show');}}
  else if(stageOpts.parentElement===mobileOpts){$('.stage').after(stageOpts);stageOpts.classList.remove('mobile-show');}
}
mq.addEventListener?mq.addEventListener('change',placeOpts):mq.addListener(placeOpts);placeOpts();

/* sliders */
const SL={grain:'s-grain',water:'s-water',cotton:'s-cotton',sat:'s-sat',bright:'s-bright',tone:'s-tone',even:'s-even',cover:'s-cover',intensity:'s-intensity'};
const ZKEYS=['grain','water','cotton'],CKEYS=['sat','bright','tone','even','cover'];
function sliderToState(k,v){v=+v;return k==='tone'?v:v/100;}
function stateToSlider(k){return k==='tone'?state.tone:Math.round(state[k]*100);}
Object.entries(SL).forEach(([k,id])=>{
  const el=document.getElementById(id);
  el.addEventListener('input',()=>{
    state[k]=sliderToState(k,el.value);
    if(ZKEYS.includes(k))state.zhongPreset=null;
    if(CKEYS.includes(k))state.colorPreset=null;
    update();
  });
});
function syncUI(){
  Object.entries(SL).forEach(([k,id])=>{document.getElementById(id).value=stateToSlider(k);});
  $$('#seg-light button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===state.light)));
  $$('#seg-drag button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===state.drag)));
  $('#drag-light').textContent=state.light==='torch'?'移動手電筒':'移動光源';
  $$('.seg[data-key] button').forEach(b=>{const key=b.parentElement.dataset.key;b.setAttribute('aria-pressed',String(String(state[key])===b.dataset.v));});
  $$('#zhong-presets .chip').forEach(b=>b.classList.toggle('on',b.dataset.z===state.zhongPreset));
  $$('#color-presets .chip').forEach(b=>b.classList.toggle('on',b.dataset.c===state.colorPreset));
}
function applyZhong(k){const z=ZHONG[k];Object.assign(state,{grain:z.grain,water:z.water,cotton:z.cotton,zhongPreset:k});update();}
function applyColor(id){const c=COLOR_BY_ID[id];Object.assign(state,{hue:c.hue,sat:c.sat,bright:c.bright,even:c.even,cover:c.cover,tone:0,colorPreset:id});update();}
function setLight(l){
  if(l==='torch'&&state.light!=='torch'){state.light=l;placeTorch();state.drag='light';}
  else{if(l!=='torch'&&state.light==='torch')state.drag='rotate';state.light=l;}
  update(true);
}
function setCrack(v){state.crack=v;placeTorch();if(!v)state.zoom=1;setFocus();update(true);}
const goLab=()=>$('#lab').scrollIntoView({behavior:'smooth'});

document.addEventListener('click',e=>{
  const t=e.target.closest('button');if(!t)return;
  if(t.closest('#seg-light')){setLight(t.dataset.v);return;}
  const seg=t.closest('.seg[data-key]');
  if(seg){
    const key=seg.dataset.key;let v=t.dataset.v;if(key!=='bg')v=+v;
    if(key==='crack'){setCrack(v);return;}
    state[key]=v;if(key==='shape'){placeTorch();setFocus();}
    update(true);return;
  }
  if(t.dataset.z){applyZhong(t.dataset.z);if(!t.closest('.panel'))goLab();return;}
  if(t.dataset.c){applyColor(t.dataset.c);if(t.dataset.go)goLab();return;}
  if(t.dataset.light){setLight(t.dataset.light);goLab();return;}
  if(t.dataset.flaw){setCrack(+t.dataset.flaw);goLab();return;}
  if(t.id==='btn-seed'){state.seed=Math.random();placeTorch();setFocus();update(true);return;}
  if(t.id==='btn-reset'){state=JSON.parse(JSON.stringify(DEFAULT));update(true);return;}
});

/* ================= 判讀文字 ================= */
function colorName(s){
  if(s.colorPreset)return COLOR_BY_ID[s.colorPreset].name;
  if(s.sat<.08)return '無色';
  if(s.bright<.15&&s.sat>.75)return '墨翠';
  const fam=hueFamily(effHue(s));
  if(s.cover<.4)return `飄${fam}花`;
  const depth=s.sat<.3?'淡':s.sat<.55?'淺':s.sat<.8?'':'濃';
  const dark=s.bright<.35?'暗':'';
  if(fam==='紅'||fam==='黃')return depth+dark+fam+'翡';
  if(fam==='紫')return depth+dark+'紫';
  return (depth+dark+fam)||fam;
}
function toneSides(h){const f=hueFamily(h);
  if(f==='紫'||f==='藍')return ['偏藍','偏紅'];
  if(f==='紅'||f==='黃')return ['偏紅','偏黃'];
  return ['偏黃','偏藍'];}
function setMeter(id,v){$(id).style.width=Math.round(clamp(v,0,1)*100)+'%';}
function torchLevel(s){
  const rd=mix(.05,.95,Math.pow(waterEff(s),1.35))*(1-.45*s.cotton);
  return rd<.15?'集中一小團（光進不去）':rd<.35?'中等範圍':rd<.6?'擴散寬廣':'幾乎整件透亮';
}
function updateLightText(){
  const L=LIGHTS[state.light];
  $('#ro-light').textContent=L.name;
  let t=L.tip;
  if(state.light==='torch'){
    t+=` 目前光暈：${torchLevel(state)}。`;
    if(state.crack===2)t+=' 裂會截斷光線：靠燈的一側亮、另一側暗。把手電筒移到裂的兩側比較看看。';
    if(state.crack===1)t+=' 石紋在燈下會更清楚，但光線能穿過，兩側亮度差不多。';
    if(state.cotton>.35)t+=' 棉在燈下會更明顯。';
  }else{
    if(state.crack===2&&state.light!=='dim')t+=' 轉動玉石，裂面會在某些角度突然反光。';
    if(state.light==='natural'&&state.bg==='velvet')t+=' 黑絨布底會讓玉顯得更水潤，看色請改用白紙。';
  }
  $('#ro-light-desc').textContent=t;
  $('#ro-light-watch').textContent=L.watch;
  $('#hint').textContent=state.drag==='rotate'?'拖曳轉動玉石':state.light==='torch'?'拖曳手電筒，看光暈擴散':'拖曳移動光源，反光會跟著走';
}
function updateReadouts(){
  const s=state,g=gradeOf(s),we=waterEff(s),fen=we*3.4;
  $('#ro-zhong').textContent=g.name;
  $('#ro-fen').textContent=fen<.5?'不足半分水・光線幾乎透不進':`約 ${fen.toFixed(1)} 分水・光可透入約 ${(fen*3).toFixed(1)} mm`;
  let d=g.desc;
  if(s.water-s.grain>.45)d+=' ⚠ 顆粒粗卻很透明，現實中少見——種與水通常相伴。';
  else if(s.grain-s.water>.45)d+=' ⚠ 結構細卻不透，可能是棉多、顏色深或料子偏乾。';
  if(s.cotton>.55)d+=' 棉多，明顯降低透明度。';else if(s.cotton<.08)d+=' 幾乎無棉，非常乾淨。';
  $('#ro-zhong-desc').textContent=d;
  // depth bar
  const mm=Math.min(fen*3,10);
  $('#depth-fill').style.width=(mm*10)+'%';
  $('#depth-txt').textContent=`${g.name}・${fen<.5?'不足半分水':'約 '+fen.toFixed(1)+' 分水（'+(fen*3).toFixed(1)+' mm）'}`;
  // color
  const name=colorName(s);
  $('#ro-color').textContent=name;
  const h=effHue(s),[sl,sr]=toneSides(h);
  $('#tone-l').textContent=sl;$('#tone-r').textContent=sr;
  const none=s.sat<.08;
  const nong=none?'—':s.sat<.3?'淡':s.sat<.55?'中等':s.sat<.8?'濃':'極濃';
  const yang=none?'—':s.bright<.3?'陰暗發灰':s.bright<.6?'稍暗':s.bright<.8?'明亮':'鮮陽';
  const at=Math.abs(s.tone);
  const zheng=none?'—':at<12?'純正':(at<30?'略':'')+(s.tone<0?sl:sr);
  const yun=none?'—':s.even<.35?'不勻':s.even<.7?'尚勻':'均勻';
  $('#q-nong').textContent=nong;$('#q-yang').textContent=yang;$('#q-zheng').textContent=zheng;$('#q-yun').textContent=yun;
  setMeter('#qb-nong',none?0:s.sat);setMeter('#qb-yang',none?0:s.bright);setMeter('#qb-zheng',none?0:1-at/50);setMeter('#qb-yun',none?0:s.even);
  let cd;
  if(none)cd='無色翡翠的價值主要看種水，乾淨通透者依然珍貴。';
  else{
    const cov=s.cover<.4?'顏色呈飄花、點綴分布':s.cover<.8?'部分有色':'滿色';
    cd=`${cov}。`;
    if(s.sat>.75&&s.bright>.75&&at<12&&s.even>.75)cd+='濃陽正勻俱佳，屬高檔顏色。';
    else if(s.bright<.3)cd+='顏色偏陰暗，價值會大打折扣；注意在暖光下灰調容易被掩蓋。';
    else if(s.sat<.3)cd+='顏色偏淡，搭配好種水仍能清雅耐看。';
    else if(s.even<.35)cd+='可見色根、色團，分布不均。';
    if(s.sat>.7&&we<.35)cd+=' 色濃加上水短，整體會顯得沉悶。';
  }
  $('#ro-color-desc').textContent=cd;
  // slider tracks for colour
  const sw=(sat,br)=>swatchCss(h,sat,br);
  $('#s-sat').style.setProperty('--track',`linear-gradient(90deg,${sw(.04,.9)},${sw(.5,.9)},${sw(1,.9)})`);
  $('#s-bright').style.setProperty('--track',`linear-gradient(90deg,${sw(Math.max(s.sat,.4),0)},${sw(Math.max(s.sat,.4),1)})`);
  $('#s-tone').style.setProperty('--track',`linear-gradient(90deg,${swatchCss(s.hue-30,.7,.9)},${swatchCss(s.hue,.7,.9)},${swatchCss(s.hue+30,.7,.9)})`);
  $('#s-cover').style.setProperty('--track',`linear-gradient(90deg,#e6ebe7,${sw(Math.max(s.sat,.4),Math.max(s.bright,.5))})`);
  // outputs
  $('#o-grain').textContent=Math.round(s.grain*100);
  $('#o-water').textContent=Math.round(s.water*100);
  $('#o-cotton').textContent=Math.round(s.cotton*100);
  $('#o-sat').textContent=Math.round(s.sat*100);
  $('#o-bright').textContent=Math.round(s.bright*100);
  $('#o-tone').textContent=s.tone===0?'0':(s.tone>0?'+':'')+s.tone;
  $('#o-even').textContent=Math.round(s.even*100);
  $('#o-cover').textContent=Math.round(s.cover*100);
  // badge
  $('#badge').textContent=`${g.name} · ${name} · ${LIGHTS[s.light].name}`;
  updateLightText();
}
const FLAW_NOTES={
  1:'<b>石紋</b>是已經癒合的舊裂隙，像玉裡夾著一道道<b>薄紗</b>：常成組、近乎平行、斷斷續續，表面摸不到。切到「強光打燈」，會看到光線可以穿過它。按右下角 ＋ 可以放大看。',
  2:'<b>裂</b>是玉裡一片真正斷開的面：常<b>從邊緣往內延伸</b>、可能分岔，裂口積髒而泛黃褐色。拖曳轉動玉石，裂面會像鏡片一樣<b>忽然反光</b>；切到「強光打燈」，光會被裂擋住，另一側變暗。按右下角 ＋ 可以放大看。'
};
function updateFlawNote(){const el=$('#flaw-note');el.hidden=!state.crack;if(state.crack)el.innerHTML=FLAW_NOTES[state.crack];}
function update(hard){syncUI();invalidate(hard===true);updateReadouts();updateFlawNote();updateAnnot();scheduleCompare();}

syncUI();updateReadouts();
if('IntersectionObserver' in window){
  new IntersectionObserver(es=>{stageVisible=es[es.length-1].isIntersecting;schedule();}).observe(canvas);
  new IntersectionObserver(es=>{cmpVisible=es[es.length-1].isIntersecting;if(cmpVisible&&cmpDirty)scheduleCompare();else schedule();},{rootMargin:'120px'}).observe($('#cmp'));
}else cmpVisible=true;
start();
if(window.ResizeObserver)new ResizeObserver(()=>fit()).observe(canvas);else window.addEventListener('resize',fit);
if(document.fonts&&document.fonts.load)document.fonts.load('600 45px "Noto Serif TC"','翡翠種水').then(()=>{
  // 網頁字體載入後，重畫襯底上的文字
  JadeBackdrops.drop('text');if(T){T.dropBg('text');if(state.bg==='text')invalidate(true);}
}).catch(()=>{});
})();
