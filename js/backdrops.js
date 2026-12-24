/* 襯底材質：白紙文字、白紙、黑絨布、木桌（全部以 canvas 即時繪製） */
(function(global){
'use strict';
const cache={};
function noise(g,S,amt){const id=g.getImageData(0,0,S,S),d=id.data;for(let i=0;i<d.length;i+=4){const n=(Math.random()-.5)*amt;d[i]+=n;d[i+1]+=n;d[i+2]+=n;}g.putImageData(id,0,0);}
function fibres(g,S,n,col,a,l0,l1,w){g.strokeStyle=col;g.lineWidth=w;g.lineCap='round';g.globalAlpha=a;
  for(let k=0;k<n;k++){const x=Math.random()*S,y=Math.random()*S,t=Math.random()*6.28,l=l0+Math.random()*(l1-l0),b=(Math.random()-.5)*l*.6;
    g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+Math.cos(t)*l*.5-Math.sin(t)*b,y+Math.sin(t)*l*.5+Math.cos(t)*b,x+Math.cos(t)*l,y+Math.sin(t)*l);g.stroke();}g.globalAlpha=1;}
function get(kind){
  if(cache[kind])return cache[kind];
  const S=Math.min(screen.width,screen.height)>600?2048:1024,k=S/2048,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d',{willReadFrequently:true});
  if(kind==='text'||kind==='paper'){
    g.fillStyle='#e9e5db';g.fillRect(0,0,S,S);
    fibres(g,S,2600,'#cfc8b8',.28,14*k,46*k,1.1*k);fibres(g,S,1500,'#fffdf6',.4,12*k,40*k,1.1*k);noise(g,S,9);
    if(kind==='text'){
      g.fillStyle='#2b2925';g.textBaseline='top';g.font=`600 ${Math.round(45*k)}px "Noto Serif TC","Songti TC","PMingLiU","MingLiU",serif`;
      const L=['翡翠種水透字測試・玻璃種可清楚看見字跡','冰種字跡朦朧・糯種只見陰影・豆種不透光','一分水約透光三毫米・三分水通透見底','自然光看色・打燈看種水・燈下不觀色'];
      let i=0;for(let y=20*k;y<S;y+=80*k,i++)g.fillText((L[i%L.length]+'　').repeat(4),(i%2?-70:14)*k,y);
    }
  }else if(kind==='velvet'){
    g.fillStyle='#26262b';g.fillRect(0,0,S,S);
    fibres(g,S,16000,'#6a6a75',.2,5*k,15*k,1.2*k);fibres(g,S,12000,'#000',.3,5*k,14*k,1.4*k);noise(g,S,12);
  }else{
    // 胡桃木桌面
    const W=S/3;
    for(let b=0;b<3;b++){
      const t=[[84,66,52],[74,58,46],[91,72,57]][b];g.fillStyle=`rgb(${t})`;g.fillRect(0,b*W,S,W+1);
      g.save();g.beginPath();g.rect(0,b*W,S,W);g.clip();
      const ph=Math.random()*9,am=(18+Math.random()*26)*k;
      for(let y=-60*k;y<W+60*k;y+=2.4*k){const dk=Math.pow(Math.random(),2.2);g.strokeStyle=dk>.35?'#2a1f17':'#7b6450';g.globalAlpha=.10+.22*Math.random();g.lineWidth=(.8+Math.random()*2.2)*k;
        g.beginPath();for(let x=0;x<=S;x+=S/24){const yy=b*W+y+am*Math.sin(x/S*4.2+ph+y/W*1.6)*Math.exp(-Math.pow((y/W-.5)*2.2,2))+4*k*Math.sin(x/S*19+y*.05);x?g.lineTo(x,yy):g.moveTo(x,yy);}g.stroke();}
      g.globalAlpha=.5;g.strokeStyle='#1c100a';g.lineWidth=1.2*k;
      for(let q=0;q<900;q++){const x=Math.random()*S,y=b*W+Math.random()*W,l=(8+Math.random()*30)*k;g.globalAlpha=.12+.2*Math.random();g.beginPath();g.moveTo(x,y);g.lineTo(x+l,y+(Math.random()-.5)*2*k);g.stroke();}
      g.restore();g.globalAlpha=1;g.fillStyle='rgba(12,6,3,.75)';g.fillRect(0,b*W-1.5*k,S,3*k);
    }
    noise(g,S,8);
  }
  return cache[kind]=c;
}
global.JadeBackdrops={get,drop:k=>{delete cache[k];}};
})(window);
