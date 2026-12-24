/* 翡翠路徑追蹤器（WebGL2）
 * 光線真的射進玉石：在晶粒間散射、被致色元素吸收、碰到裂面反射，再折射出來。
 * 逐格累積取樣，畫面靜止時會越來越細緻。
 */
(function(global){
'use strict';
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x)), mix=(a,b,t)=>a+(b-a)*t;
const sstep=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const V={
  add:(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],sub:(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],
  mul:(a,k)=>[a[0]*k,a[1]*k,a[2]*k],dot:(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
  cross:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
  len:a=>Math.hypot(a[0],a[1],a[2]),norm:a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/l,a[1]/l,a[2]/l];}
};

/* ================= 幾何（JS 與 GLSL 共用同一組尺寸） ================= */
const CAB={a:.88,b:.66,top:.45,bot:.22};
const TOR={R:.725,r:.152};
const KOU={mid:.54,hw:.32,hh:.165,rr:.155,bh:.2,rc:.75,k:.04}; // rc：正反兩面微微鼓起的弧度

const VS=`#version 300 es
layout(location=0) in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;

/* ---------- 雜訊體積：色根、色帶、棉絮（每塊玉一組） ---------- */
const NOISE=`
vec3 h33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
float gn(vec3 x){vec3 i=floor(x),f=fract(x),u=f*f*f*(f*(f*6.-15.)+10.);
#define GC(o) dot(h33(i+o)*2.-1.,f-o)
 return mix(mix(mix(GC(vec3(0,0,0)),GC(vec3(1,0,0)),u.x),mix(GC(vec3(0,1,0)),GC(vec3(1,1,0)),u.x),u.y),
            mix(mix(GC(vec3(0,0,1)),GC(vec3(1,0,1)),u.x),mix(GC(vec3(0,1,1)),GC(vec3(1,1,1)),u.x),u.y),u.z);}
const mat3 RM=mat3(0.,1.6,1.2,-1.6,.72,-.96,-1.2,-.96,1.28);
float fbm(vec3 p,int o){float s=0.,a=.5;for(int i=0;i<o;i++){s+=a*gn(p);p=RM*p+vec3(3.1,1.7,5.3);a*=.5;}return s;}
`;
const FS_VOL=`#version 300 es
precision highp float;precision highp int;
layout(location=0) out vec4 o;uniform float uZ,uN;uniform vec3 uOff;uniform vec3 uDir;
${NOISE}
void main(){
 vec3 p=vec3(gl_FragCoord.xy/uN,uZ)*2.-1.;vec3 q=p+uOff;
 vec3 w=vec3(fbm(q*1.3,3),fbm(q*1.3+17.,3),fbm(q*1.3+41.,3));
 float base=clamp(.5+1.15*fbm(q*1.25+w*1.8+7.,5),0.,1.);
 /* 色帶：沿一個方向拉長、彎曲的絲絮 */
 vec3 d=normalize(uDir);vec3 qs=q-d*dot(q,d)*.72;
 float r1=abs(fbm(qs*2.1+w*2.4+3.,5)),r2=abs(fbm(qs*4.6+w*3.2+29.,4));
 float ridge=pow(clamp(1.-r1*5.2,0.,1.),1.5)*.8+pow(clamp(1.-r2*6.,0.,1.),2.)*.35;
 ridge*=smoothstep(-.18,.16,fbm(q*1.5+61.,3));
 /* 棉：雲絮 ＋ 細碎的點、絲 */
 float cl=clamp(.5+1.25*fbm(q*2.7+w*1.4+13.,5),0.,1.);
 vec3 c=q*8.5+w*5.;vec3 ci=floor(c),cf=fract(c);float pf=0.;
 for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
  vec3 g=vec3(x,y,z);vec3 h=h33(ci+g);vec3 r=g+h-cf;float k=h33(ci+g+9.7).x;
  float R=.16+.34*k*k;pf=max(pf,step(k,.42)*(1.-smoothstep(R*.25,R,length(r))));}
 float fib=pow(clamp(1.-abs(fbm(qs*6.5+w*4.+83.,3))*7.,0.,1.),2.);
 o=vec4(base,clamp(ridge,0.,1.),cl,clamp(pf*.8+fib*.35*smoothstep(.45,.7,cl),0.,1.));
}`;
/* ---------- 晶粒：互相交錯、略拉長的柱狀晶體（可無縫重複） ---------- */
const FS_GR=`#version 300 es
precision highp float;precision highp int;
layout(location=0) out vec4 o;uniform float uZ,uN,uC;
${NOISE}
void main(){
 vec3 x=vec3(gl_FragCoord.xy/uN,uZ)*uC;vec3 n=floor(x),f=fract(x);float f1=9.,f2=9.;vec3 id=vec3(0.);
 for(int c=-2;c<=2;c++)for(int b=-2;b<=2;b++)for(int a=-2;a<=2;a++){
  vec3 g=vec3(a,b,c);vec3 cell=mod(n+g,uC);vec3 h=h33(cell+.5);vec3 r=g+h-f;
  vec3 ax=normalize(h33(cell+31.7)*2.-1.+1e-3);float al=dot(r,ax);
  float sz=.75+.6*h33(cell+77.1).x;float d=(dot(r,r)-.62*al*al)*sz;
  if(d<f1){f2=f1;f1=d;id=cell;}else if(d<f2){f2=d;}}
 o=vec4(h33(id*1.37+3.3),1.-smoothstep(0.,.16,sqrt(f2)-sqrt(f1)));
}`;

/* ---------- 主著色器 ---------- */
const FS_TRACE=shape=>`#version 300 es
precision highp float;precision highp int;precision highp sampler2D;precision highp sampler3D;
#define SHAPE ${shape}
#define INF 1e8
#define IOR 1.66
#define MAXI 110
layout(location=0) out vec4 outC;
uniform sampler2D uPrev,uBg;uniform sampler3D uVol,uGr;
uniform vec2 uRes;uniform uint uFrame;uniform float uBlend;
uniform vec3 uCam,uCR,uCU,uCF;uniform float uTan,uLens,uFocus;uniform vec2 uShift;
uniform float uSs,uMaj,uG,uCotS,uCotA,uCotB,uGrS,uGrV,uRough,uHaze;
uniform vec3 uSa,uSa0;uniform float uEven,uCover;
vec3 lim(vec3 c,float m){return c*min(1.,m/max(max(c.r,max(c.g,c.b)),1e-4));} /* 壓低過亮的取樣但保留色相 */
uniform int uFlaw;uniform vec3 uCkC[2],uCkN[2],uCkU[2];uniform vec4 uCkP[2];
uniform vec3 uVnC,uVnN;uniform float uVnP;
uniform int uNK;uniform vec3 uK[4],uKU[4],uKV[4],uKC[4];uniform vec4 uKS[4];
uniform vec3 uSky,uHor;
uniform float uTorch,uTR;uniform vec3 uTP,uTN,uTA,uTU,uTV,uTC;uniform float uClampI;uniform vec3 uTail;

uint st;
uint hsh(uint x){x=x*747796405u+2891336453u;uint w=((x>>((x>>28u)+4u))^x)*277803737u;return (w>>22u)^w;}
float rnd(){st=st*747796405u+2891336453u;uint w=((st>>((st>>28u)+4u))^st)*277803737u;w=(w>>22u)^w;return float(w>>8u)*5.9604645e-8;}
vec3 rsph(){float z=rnd()*2.-1.,a=6.2831853*rnd(),r=sqrt(max(0.,1.-z*z));return vec3(r*cos(a),r*sin(a),z);}
void basis(vec3 n,out vec3 t,out vec3 b){float s=n.z>=0.?1.:-1.;float a=-1./(s+n.z),c=n.x*n.y*a;t=vec3(1.+s*n.x*n.x*a,s*c,-s*n.x);b=vec3(c,s+n.y*n.y*a,-n.y);}

/* ----- 形狀 ----- */
#if SHAPE==0
const vec3 RT=vec3(${CAB.a},${CAB.top},${CAB.b});const vec3 RB=vec3(${CAB.a},${CAB.bot},${CAB.b});
const float Y0=${CAB.bot}+.001;
float hitS(vec3 ro,vec3 rd,float tm,bool ins){
 ro.y-=Y0;float best=INF;
 {vec3 o=ro/RT,d=rd/RT;float a=dot(d,d),b=dot(o,d),c=dot(o,o)-1.,h=b*b-a*c;
  if(h>0.){h=sqrt(h);float t=(-b-h)/a;if(t>tm&&ro.y+t*rd.y>=0.)best=t;t=(-b+h)/a;if(t>tm&&t<best&&ro.y+t*rd.y>=0.)best=t;}}
 {vec3 o=ro/RB,d=rd/RB;float a=dot(d,d),b=dot(o,d),c=dot(o,o)-1.,h=b*b-a*c;
  if(h>0.){h=sqrt(h);float t=(-b-h)/a;if(t>tm&&t<best&&ro.y+t*rd.y<=0.)best=t;t=(-b+h)/a;if(t>tm&&t<best&&ro.y+t*rd.y<=0.)best=t;}}
 return best;}
vec3 nrm(vec3 p){p.y-=Y0;vec3 r=p.y>0.?RT:RB;return normalize(p/(r*r));}
float sdS(vec3 p){p.y-=Y0;vec3 r=p.y>0.?RT:RB;float k0=length(p/r),k1=length(p/(r*r));return k0*(k0-1.)/max(k1,1e-4);}
#else
#if SHAPE==1
const float HY=${TOR.r};const float RMAX=${(TOR.R+TOR.r).toFixed(4)};
float sdS(vec3 p){p.y-=HY+.001;return length(vec2(length(p.xz)-${TOR.R},p.y))-${TOR.r};}
vec3 nrm(vec3 p){p.y-=HY+.001;float l=length(p.xz);vec2 e=p.xz/max(l,1e-5);float x=l-${TOR.R};return normalize(vec3(e.x*x,p.y,e.y*x));}
#else
const float HY=${KOU.hh};const float RMAX=${(KOU.mid+KOU.hw).toFixed(4)};
float sdS(vec3 p){p.y-=HY+.001;float x=length(p.xz)-${KOU.mid};vec2 q=abs(vec2(x,p.y))-vec2(${(KOU.hw-KOU.rr).toFixed(4)},${(KOU.bh-KOU.rr).toFixed(4)});
 float a=length(max(q,0.))+min(max(q.x,q.y),0.)-${KOU.rr},b=length(vec2(x,abs(p.y)+${(KOU.rc-KOU.hh).toFixed(4)}))-${KOU.rc},h=clamp(.5+.5*(a-b)/${KOU.k},0.,1.);
 return mix(b,a,h)+${KOU.k}*h*(1.-h);}
vec3 nrm(vec3 p){vec2 e=vec2(.0008,-.0008);return normalize(e.xyy*sdS(p+e.xyy)+e.yyx*sdS(p+e.yyx)+e.yxy*sdS(p+e.yxy)+e.xxx*sdS(p+e.xxx));}
#endif
float hitS(vec3 ro,vec3 rd,float tm,bool ins){
 float t=tm,te=INF;float sg=ins?-1.:1.;
 if(!ins){ /* 先用外包圓柱縮小範圍 */
  float H=2.*HY+.004;float a=rd.y>=0.?1.:-1.;float ry=abs(rd.y)<1e-6?1e-6*a:rd.y;
  float t0=(0.-ro.y)/ry,t1=(H-ro.y)/ry;float ta=min(t0,t1),tb=max(t0,t1);
  float A=dot(rd.xz,rd.xz),B=dot(ro.xz,rd.xz),C=dot(ro.xz,ro.xz)-RMAX*RMAX*1.002;
  if(A>1e-8){float h=B*B-A*C;if(h<0.)return INF;h=sqrt(h);ta=max(ta,(-B-h)/A);tb=min(tb,(-B+h)/A);}else if(C>0.)return INF;
  if(tb<ta||tb<tm)return INF;t=max(t,ta);te=tb+.01;}
 float d=1.;
 for(int i=0;i<56;i++){d=sg*sdS(ro+rd*t);if(d<.00035){if(t>tm+.0006)return t;d=.0008;}t+=d;if(t>te)return INF;}
 return ins?t:(d<.004?t:INF);}
#endif

/* ----- 介質：顏色、棉、晶粒 ----- */
void medium(vec3 p,out float ss,out float fc,out vec3 sa){
 vec4 v=textureLod(uVol,vec3(p.x,p.y-.3,p.z)*.5+.5,0.);
 float un=1.-uEven;
 float stk=smoothstep(.3,.9,un);float fld=mix(v.r,v.g*.85+v.r*.15,stk);
 float th=(1.-uCover)*mix(1.,.52,stk),sf=mix(.07,.32,uEven);
 float m=smoothstep(th-sf,th+sf,fld);m=mix(m,1.,smoothstep(.9,1.,uCover)*smoothstep(.2,.8,uEven));
 float den=m*mix(.55+3.*v.g+.9*(v.r-.4),.86+.28*v.r,smoothstep(0.,1.,uEven));
 den=max(den,0.);
 float cot=smoothstep(uCotA,uCotB,v.b)*.8+v.a*smoothstep(uCotA-.3,uCotB-.1,v.b+.12)*.9;
 cot=min(cot,1.);
 ss=uSs*(1.+uHaze*(v.b-.5)*1.6);sa=uSa*den+uSa0;
 if(uGrV>.01){
  vec3 q=p+(v.rgb-.5)*.05;vec4 g=textureLod(uGr,vec3(q.x*.94+q.z*.34,q.y+q.x*.17,q.z*.94-q.x*.34)*uGrS,0.);
  ss*=1.+uGrV*((g.r-.5)*1.9+g.a*.8);sa*=1.+uGrV*((g.g-.5)*1.8-g.a*.6);sa+=vec3(.95,.74,1.)*uGrV*g.b*g.b*2.2*(1.-g.a);
 }
 float c=uCotS*cot;ss=max(ss,.02)+c;fc=c/ss;
}
/* ----- 環境光 ----- */
vec3 keyLe(int i,vec2 q){
 vec4 s=uKS[i];float m;
 if(s.z>.5){float r=length(q)/s.x;m=1.-smoothstep(.8,1.,r);m*=1.15-.4*r*r;}
 else{vec2 a=abs(q)/s.xy;m=(1.-smoothstep(.96,1.,a.x))*(1.-smoothstep(.96,1.,a.y));
  if(s.w>.5){vec2 b=abs(vec2(q.x,q.y-.18*s.y));m*=smoothstep(.008,.014,b.x);}
  m*=.86+.3*(q.y/s.y*.5+.5);}
 return uKC[i]*m;}
vec3 env(vec3 d,bool key){
 float y=d.y;vec3 c=mix(uHor,uSky,smoothstep(-.05,.9,y));
 /* 房間：靠窗一側亮、背窗一側暗，帶一點牆面與天花板的層次 */
 float s=dot(normalize(d.xz+1e-4),normalize(uK[0].xz+1e-4));c*=.62+.46*s*(1.-.6*abs(y));
 c*=1.-.28*(1.-smoothstep(0.,.02,abs(y-.52)))*step(abs(s),.3);
 if(y<0.)c*=.55;
 if(key)for(int i=0;i<uNK;i++){float k=dot(d,uK[i]);if(k>.05){vec2 q=vec2(dot(d,uKU[i]),dot(d,uKV[i]))/k;c+=keyLe(i,q);}}
 return c;}
float fr(float ci,float e){float s2=e*e*(1.-ci*ci);if(s2>=1.)return 1.;float ct=sqrt(1.-s2);float a=(e*ci-ct)/(e*ci+ct),b=(ci-e*ct)/(ci+e*ct);return .5*(a*a+b*b);}
float hg(float c,float g){float k=1.+g*g-2.*g*c;return .0795775*(1.-g*g)/(k*sqrt(k));}
vec3 hgS(vec3 d,float g){float u=rnd(),c;if(abs(g)<.02)c=2.*u-1.;else{float q=(1.-g*g)/(1.-g+2.*g*u);c=(1.+g*g-q*q)/(2.*g);}
 float s=sqrt(max(0.,1.-c*c)),a=6.2831853*rnd();vec3 t,b;basis(d,t,b);return normalize(t*(s*cos(a))+b*(s*sin(a))+d*c);}

/* ----- 裂：彎曲的空氣薄層；石紋：已癒合的薄面 ----- */
float ckF(vec3 p,int i){vec3 q=p-uCkC[i];float h=uCkP[i].y;
 return dot(q,uCkN[i])+.020*(sin(dot(q,vec3(4.7,3.1,-4.2))+h)-sin(h))+.008*sin(dot(q,vec3(-13.,15.,9.))+h*1.7)+.0028*sin(dot(q,vec3(43.,-37.,31.))+h*3.1);}
float ckM(vec3 p,int i){vec3 q=p-uCkC[i];float al=dot(q,uCkU[i]),la=dot(q,cross(uCkN[i],uCkU[i])),h=uCkP[i].y;
 float e=uCkP[i].x*(.84+.13*sin(la*8.+h)+.06*sin(la*23.+h*2.)+.03*sin(la*61.));return step(al,e)*step(uCkP[i].z,al);}
float vnF(vec3 p){vec3 q=p-uVnC;return dot(q,uVnN)+.030*sin(dot(q,vec3(2.9,4.1,3.3))+uVnP)+.009*sin(dot(q,vec3(-9.,12.,11.))+uVnP*2.3)+.003*sin(dot(q,vec3(31.,23.,-27.)));}
const float VSP=.085;
int sheet(vec3 ro,vec3 rd,float t,out float tc,out vec3 n,out float w){
 tc=INF;n=vec3(0.);w=0.;int kd=0;
 if(uFlaw==2){for(int i=0;i<2;i++){float a=ckF(ro,i),b=ckF(ro+rd*t,i);
   if(a*b<0.){float s=t*a/(a-b);float m=ckF(ro+rd*s,i);if(a*m<0.)s=s*a/(a-m);else s=s+(t-s)*m/(m-b);
    if(s<tc&&ckM(ro+rd*s,i)>.5){tc=s;n=uCkN[i];w=dot(ro+rd*s-uCkC[i],uCkU[i])/uCkP[i].x+(i==1?.45:0.);kd=2;}}}
  if(kd==2){vec3 q=ro+rd*tc;n=normalize(n+.09*cos(dot(q,vec3(4.7,3.1,-4.2)))*vec3(.6,.4,-.5)+.07*sin(q.yzx*31.)+.05*sin(q.zxy*83.));}}
 else if(uFlaw==1){float a=vnF(ro)/VSP,b=vnF(ro+rd*t)/VSP;float fa=floor(a),fb=floor(b);
   if(fa!=fb){float k=b>a?fa+1.:fa;float s=t*(k-a)/(b-a);
    if(abs(k)<3.5){vec3 q=ro+rd*s;vec4 v=textureLod(uVol,vec3(q.x,q.y-.3,q.z)*.9+.5+k*.13,0.);
     float m=smoothstep(.30,.52,v.r)*(.5+.5*smoothstep(.3,.6,v.b))*exp(-k*k*.07)*fract(k*.618+.77);
     tc=s;n=uVnN;w=clamp(m,0.,1.);kd=1;}}}
 return kd;}
const vec3 RUST=vec3(.80,.55,.30);

/* ----- 手電筒 ----- */
float hitT(vec3 ro,vec3 rd,out vec3 n,out float s){
 vec3 B=uTP+uTA*.012;vec3 o=ro-B;float da=dot(rd,uTA),oa=dot(o,uTA);vec3 d=rd-uTA*da,q=o-uTA*oa;float best=INF;n=uTA;s=0.;
 float a=dot(d,d),b=dot(q,d);
 for(int i=0;i<2;i++){float R=uTR*(i==0?1.34:1.16),lo=i==0?0.:.42,hi=i==0?.42:3.2;
  float h=b*b-a*(dot(q,q)-R*R);
  if(h>0.&&a>1e-6){float t=(-b-sqrt(h))/a;float z=oa+t*da;if(t>1e-3&&t<best&&z>lo&&z<hi){best=t;n=normalize(q+d*t);s=z;}}
  if(abs(da)>1e-5){for(int k=0;k<2;k++){float z=k==0?lo:hi;float t=(z-oa)/da;vec3 e=q+d*t;if(t>1e-3&&t<best&&dot(e,e)<R*R){best=t;n=k==0?-uTA:uTA;s=(k==0&&i==0&&dot(e,e)<uTR*uTR)?-1.:z;}}}}
 return best;}
vec3 torchNEE(vec3 x,vec3 rd,float g,float ssl,vec3 sal){
 float r=uTR*sqrt(rnd()),a=6.2831853*rnd();vec3 y=uTP+(uTU*cos(a)+uTV*sin(a))*r;y-=uTN*sdS(y);y-=uTN*.002;
 vec3 v=y-x;float d2=dot(v,v),d=sqrt(d2);v/=d;float c=dot(v,normalize(uTN+uTA*.6));if(c<=0.)return vec3(0.);
 if(uSs*d>10.)return vec3(0.);
#if SHAPE!=0
 if(hitS(x,v,.0005,true)<d-.03)return vec3(0.);
#endif
 vec3 T=vec3(1.);float s1,fc;vec3 a1;float u=rnd();
 medium(x+v*d*(.33+.33*u),s1,fc,a1);vec3 od=(vec3(s1)+a1);
 medium(x+v*d*(.66+.33*u),s1,fc,a1);od=(od+vec3(s1)+a1+vec3(ssl)+sal)/3.*d;
 T=exp(-od);
 if(uFlaw>0){float tc,w;vec3 n;int k=sheet(x,v,d,tc,n,w);if(k==2){float f=fr(abs(dot(v,n)),IOR);T*=(1.-2.*f/(1.+f))*mix(RUST,vec3(1.),smoothstep(.0,.7,w));}else if(k==1)T*=1.-.4*w;}
 return uTC*(c*c)*3.14159*uTR*uTR*T/max(d2,.0025)*hg(dot(rd,v),g);}

vec4 trace(vec3 ro,vec3 rd){
 vec3 L=vec3(0.),T=vec3(1.);bool ins=false,key=true,prim=true,nee=false;int gb=0,sc=0;float mask=0.;
 int i=0;
 for(i=0;i<MAXI;i++){
  if(!ins){
   float tS=hitS(ro,rd,1e-4,false),tG=rd.y<-1e-4?-ro.y/rd.y:INF,tT=INF,sT;vec3 nT;
   if(uTorch>.5)tT=hitT(ro,rd,nT,sT);
   float t=min(tS,min(tG,tT));
   if(t>1e7){vec3 c=T*env(rd,key);L+=prim?c:lim(c,uClampI);break;}
   ro+=rd*t;
   if(t==tT){
    if(sT<0.){if(dot(rd,nT)<0.)L+=lim(T*uTC*.5,prim?24.:uClampI);break;}
    float gv=smoothstep(.35,.5,abs(fract(sT*9.)-.5)*2.)*step(.46,sT)*step(sT,1.1);
    vec3 n=normalize(nT+rsph()*.16+uTA*gv*.35);if(dot(n,rd)>0.)n=nT;
    rd=reflect(rd,n);if(dot(rd,nT)<0.)rd=nT;T*=mix(vec3(.62,.63,.66),vec3(.2),gv);ro+=nT*.001;key=true;prim=false;if(max(T.r,T.g)<.02)break;continue;
   }
   if(t==tG){
    vec3 alb=pow(textureLod(uBg,vec2(ro.x,-ro.z)*.25+.5,0.).rgb,vec3(2.2));
    float wv=1.;
    vec3 E=vec3(0.);
    if(uNK>0){int k=int(rnd()*float(uNK));k=min(k,uNK-1);vec4 s=uKS[k];vec2 q=(vec2(rnd(),rnd())*2.-1.)*vec2(s.x,s.z>.5?s.x:s.y);
     vec3 l=uK[k]+uKU[k]*q.x+uKV[k]*q.y;float l2=dot(l,l);l/=sqrt(l2);
     if(l.y>0.){vec3 p2=ro+vec3(0.,.0006,0.);vec3 nn;float ss;
      if(hitS(p2,l,1e-4,false)>1e7&&(uTorch<.5||hitT(p2,l,nn,ss)>1e7))
       E=keyLe(k,q)*l.y*4.*s.x*(s.z>.5?s.x:s.y)/(l2*sqrt(l2))*float(uNK)*.31831;}}
    L+=T*alb*E;T*=alb;if(++gb>2){L+=T*uSky*.6;break;}
    float u=rnd(),a=6.2831853*rnd(),r=sqrt(u);rd=vec3(r*cos(a),sqrt(1.-u),r*sin(a));ro.y=.0006;key=false;prim=false;continue;
   }
   /* 玉的表面 */
   vec3 n=nrm(ro);if(prim)mask=1.;key=true;
   vec3 ns=n;
   if(uGrV>.01){vec4 g=textureLod(uGr,vec3(ro.x*.94+ro.z*.34,ro.y+ro.x*.17,ro.z*.94-ro.x*.34)*uGrS,0.);ns=n+(g.rgb-.5)*uGrV*.055;
    /* 翠性：淺層晶體解理面像小鏡片一樣閃光 */
    if(prim&&g.b>.66&&g.a<.02&&rnd()<.12*uGrV){vec3 nf=normalize(n+(vec3(g.g,g.r,fract(g.b*7.3))-.5)*1.1);vec3 r=reflect(rd,nf);if(dot(r,n)>0.){L+=T*env(r,true)*.55;T*=.9;}}}
   ns=normalize(ns+rsph()*uRough);if(dot(ns,rd)>-.01)ns=n;
   if(uFlaw==2)for(int k=0;k<2;k++){float f=abs(ckF(ro,k));if(f<.0045&&ckM(ro,k)>.5)T*=mix(vec3(.30,.20,.12),vec3(1.),smoothstep(.001,.0045,f));}
   float ci=max(-dot(rd,ns),1e-3),F=fr(ci,1./IOR);vec3 r=reflect(rd,ns);
   if(prim){vec3 p2=ro+n*.001;vec3 nn;float s2;
    if(r.y>.0&&hitS(p2,r,1e-3,false)>1e7&&(uTorch<.5||hitT(p2,r,nn,s2)>1e7)){L+=T*F*env(r,true);T*=1.-F;F=0.;}}
   prim=false;
   if(rnd()<F){if(dot(r,n)<0.)r=reflect(rd,n);rd=r;ro+=n*.0008;}
   else{rd=normalize(refract(rd,ns,1./IOR));ins=true;ro-=n*.0004;nee=false;}
  }else{
   float tE=hitS(ro,rd,.0004,true),tF=-log(1.-rnd())/uMaj;float t=min(tE,tF);if(t>4.)break;
   float tc=INF,w=0.;vec3 nC;int kd=0;if(uFlaw>0)kd=sheet(ro,rd,t,tc,nC,w);
   if(kd>0)t=tc;
   float ss,fc;vec3 sa;bool col=kd==0&&tF<tE;
   medium(ro+rd*t*(col?1.:.5),ss,fc,sa);T*=exp(-sa*t);ro+=rd*t;
   if(kd==2){
    /* 裂面＝空氣薄層：超過臨界角就全反射，光過不去 */
    float gap=.80+.20*sin(dot(ro,vec3(19.,27.,-23.)))*sin(dot(ro,vec3(-31.,17.,37.)));
    float f=fr(abs(dot(rd,nC)),IOR);f=min(1.,2.*f/(1.+f));T*=mix(RUST,vec3(1.),smoothstep(.02,.6,w));
    if(rnd()<gap&&rnd()<f){vec3 r=reflect(rd,nC);rd=normalize(r+rsph()*.05);key=true;}
    ro+=rd*.0025;continue;}
   if(kd==1){
    T*=1.-.10*w;if(rnd()<min(.92,1.25*w)){rd=hgS(rd,.1);key=true;nee=false;if(uTorch>.5){L+=lim(T*torchNEE(ro,rd,.0,ss,sa),uClampI);nee=true;}}
    ro+=rd*.0015;continue;}
   if(col){
    if(rnd()<ss/uMaj){
     float g=rnd()<fc?.15:uG;sc++;
     if(uTorch>.5){L+=lim(T*torchNEE(ro,rd,g,ss,sa),uClampI);nee=true;}
     rd=hgS(rd,g);
     if(sc>3){float q=clamp(max(T.r,max(T.g,T.b)),.03,.995);if(rnd()>q)break;T/=q;}
    }
   }else{
    vec3 n=nrm(ro);
    if(uTorch>.5){vec3 e=ro-uTP;if(dot(e,e)<uTR*uTR*1.05){if(!nee)L+=lim(T*uTC*.9,sc==0?24.:uClampI);break;}}
    vec3 ns=normalize(n+rsph()*uRough);float ci=dot(rd,ns);if(ci<=.001){ns=n;ci=max(dot(rd,n),.001);}
    float F=fr(ci,IOR);
    if(rnd()<F){rd=reflect(rd,ns);if(dot(rd,n)>0.)rd=reflect(rd,n);ro-=n*.0004;}
    else{rd=normalize(refract(rd,-ns,IOR));if(dot(rd,n)<0.)rd=n;ro+=n*.0008;ins=false;key=true;}
   }
  }
 }
 if(i>=MAXI)L+=T*uTail;
 return vec4(L,mask);}

void main(){
 uvec2 ip=uvec2(gl_FragCoord.xy);st=hsh(ip.x+hsh(ip.y+hsh(uFrame)));
 /* 三角濾波抗鋸齒 */
 vec2 j=vec2(rnd()+rnd(),rnd()+rnd())-1.;
 vec2 q=((gl_FragCoord.xy+j*.75)/uRes*2.-1.)*vec2(uRes.x/uRes.y,1.)*uTan+uShift;
 vec3 d=normalize(uCF+uCR*q.x+uCU*q.y);
 vec3 fp=uCam+d*(uFocus/dot(d,uCF));float a=6.2831853*rnd(),r=sqrt(rnd())*uLens;
 vec3 o=uCam+(uCR*cos(a)+uCU*sin(a))*r;
 vec4 c=trace(o,normalize(fp-o));
 if(any(isnan(c))||any(isinf(c)))c=vec4(0.);
 vec4 pv=texelFetch(uPrev,ivec2(gl_FragCoord.xy),0);
 outC=mix(pv,c,uBlend);
}`;

/* ---------- 顯示：去雜訊、光暈、色調 ---------- */
const FS_DOWN=`#version 300 es
precision highp float;layout(location=0) out vec4 o;uniform sampler2D uT;uniform vec2 uPx;uniform vec2 uDir;uniform vec2 uOut;
void main(){vec2 uv=gl_FragCoord.xy/uOut;vec3 s=vec3(0.);float w=0.;
 for(int i=-6;i<=6;i++){float g=exp(-float(i*i)/14.);s+=g*min(texture(uT,uv+uDir*float(i)*uPx).rgb,vec3(30.));w+=g;}o=vec4(s/w,1.);}`;
const FS_SHOW=`#version 300 es
precision highp float;layout(location=0) out vec4 o;
uniform sampler2D uT,uBl;uniform vec2 uOut;uniform float uN,uExp,uSatP,uBloom,uFlip,uDen,uDenG;uniform vec3 uWB;
vec3 tm(vec3 x){ /* ACES（Hill 近似） */
 const mat3 A=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777);
 const mat3 B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
 x=A*x;x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081);return clamp(B*x,0.,1.);}
float lu(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
void main(){
 ivec2 sz=textureSize(uT,0);vec2 uv=gl_FragCoord.xy/uOut;if(uFlip>.5)uv.y=1.-uv.y;vec2 px=1./vec2(sz);
 vec4 c=texture(uT,uv);
 if(uDen>0.){
  float s0=.02+uDen;vec3 s=vec3(0.);float w=0.;float lc=log(.02+lu(c.rgb));float acc=0.,aw=0.;
  /* 用 3x3 平均當參考，避免單一雜點主導 */
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec4 k=texture(uT,uv+vec2(x,y)*px);float m=abs(k.a-c.a)<.3?1.:0.;acc+=m*log(.02+lu(k.rgb));aw+=m;}lc=acc/aw;
  float R=uDen>.25?2.2:(uDen>.1?1.5:1.);
  for(int y=-3;y<=3;y++)for(int x=-3;x<=3;x++){vec2 e=vec2(x,y);vec4 k=texture(uT,uv+e*px*R);
   float dl=(log(.02+lu(k.rgb))-lc)/(s0*2.2);float g=exp(-dot(e,e)/9.-dl*dl)*(abs(k.a-c.a)<.3?1.:.0);s+=min(k.rgb,vec3(30.))*g;w+=g;}
  float am=max(smoothstep(.1,.9,c.a),uDenG);c.rgb=mix(c.rgb,s/max(w,1e-4),w>0.?mix(.35,1.,am):0.);
 }
 vec3 b=texture(uBl,uv).rgb;vec3 x=mix(c.rgb,b,uBloom);
 vec2 v=uv-.5;x*=1.-dot(v,v)*.42;
 x*=uExp*uWB;x=tm(x*1.25);x=mix(vec3(lu(x)),x,uSatP*1.05);x=clamp(x,0.,1.);x=mix(x,x*x*(3.-2.*x),.22);
 x=mix(x*12.92,1.055*pow(max(x,0.),vec3(1./2.4))-.055,step(.0031308,x));
 float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);x+=(n-.5)*.012;
 o=vec4(clamp(x,0.,1.),1.);}`;

/* ================= 燈光 ================= */
const LIGHTS={
  natural:{keys:'window',keyCol:[24,25,26.6],sky:[.50,.55,.62],hor:[.30,.30,.30],exp:1.22,satP:1,adapt:.7,bloom:.03},
  dim:{keys:'window',keyCol:[2.3,2.55,2.95],sky:[.085,.098,.12],hor:[.055,.06,.07],exp:1.4,satP:.62,adapt:.7,bloom:.02},
  torch:{keys:'window',keyCol:[.95,1.05,1.25],sky:[.034,.039,.05],hor:[.020,.022,.027],exp:1,satP:1,adapt:.2,torch:46,bloom:.09},
  warm:{keys:'spots',keyCol:[62,42,23.5],sky:[.40,.29,.18],hor:[.26,.185,.115],exp:1.0,satP:1.1,adapt:.55,bloom:.05}
};

/* ================= 顏色 → 吸收係數 ================= */
function hsl2rgb(h,s,l){h=((h%360)+360)%360;const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs((h/60)%2-1)),m=l-c/2;let r,g,b;
  if(h<60)[r,g,b]=[c,x,0];else if(h<120)[r,g,b]=[x,c,0];else if(h<180)[r,g,b]=[0,c,x];else if(h<240)[r,g,b]=[0,x,c];else if(h<300)[r,g,b]=[x,0,c];else [r,g,b]=[c,0,x];
  return [r+m,g+m,b+m];}
function hueSigma(h){
  h=((h%360)+360)%360;h-=8*Math.exp(-(((h-138)/24)**2)); // 鉻致色的翠綠：藍光也吸收得多，才不會發青
  const S=.76-.17*Math.exp(-(((h-135)/40)**2))-.38*Math.exp(-(((h-272)/42)**2));
  const c=hsl2rgb(h,S,.40).map(v=>Math.pow(v,2.2)),s=c.map(v=>-Math.log(Math.max(v,.006))),mx=Math.max(...s);
  return s.map(v=>v/mx);
}
/* 滑桿數值 → 物理參數 */
function material(s){
  const we=s.water*mix(.6,1,s.grain);
  const ssr=Math.exp(mix(Math.log(60),Math.log(.05),Math.pow(we,.8)));
  const g=mix(.12,.86,sstep(.12,.72,we)),ss=ssr/(1-g);
  const gv=Math.pow(clamp(1-s.grain,0,1),1.15)*sstep(.92,.55,s.grain);
  const cotS=s.cotton<.005?0:mix(3,15,Math.pow(s.cotton,.7))*mix(1.25,.75,we),cotA=mix(.80,.36,Math.pow(s.cotton,.6)),cotB=cotA+mix(.26,.34,s.cotton);
  const cell=mix(.15,.018,Math.pow(s.grain,.75));
  const br=clamp(s.bright,0,1),ink=sstep(.85,1,s.sat)*(1-br); // ink：墨翠，濃到發黑但強光仍透綠
  const k=5.4*Math.pow(s.sat,1.6)*(1+.85*ink);
  let sa=hueSigma(s.hue+s.tone*.6).map(v=>v*k);const av=(sa[0]+sa[1]+sa[2])/3;
  sa=sa.map(v=>mix(av,v,mix(.42+.55*ink,1,br))+(1-br)*(1-br)*8.5*(1-.88*ink)*Math.pow(s.sat,2.6)+(1-br)*.55*s.sat*(1-.7*ink));
  const b0=mix(.07,.008,Math.pow(we,.7));
  // 底色：一般翡翠帶極淡的綠；黃翡、紅翡的底子偏暖，否則會發橄欖綠
  const dh=((s.hue+s.tone*.6-22+540)%360)-180,wm=Math.exp(-((dh/36)**2))*sstep(.05,.3,s.sat);
  return {we,ink,ssr,g,ss,gv,cotS,cotA,cotB,cell,sa,sa0:[1.25,.8,1.15].map((v,i)=>b0*mix(v,[.6,1.1,2.2][i],wm)),rough:mix(.055,.004,Math.pow(s.grain,.7)),
    haze:.55,maj:Math.max(4.5,ss*(1+gv*1.75+.45)+cotS)};
}

/* ================= JS 端幾何：點選、投影、紋裂位置 ================= */
function sdf(p,shape){
  if(shape===0){const y=p[1]-CAB.bot-.001,h=y>0?CAB.top:CAB.bot,k0=Math.hypot(p[0]/CAB.a,y/h,p[2]/CAB.b),k1=Math.hypot(p[0]/CAB.a**2,y/h**2,p[2]/CAB.b**2);return k0*(k0-1)/Math.max(k1,1e-4);}
  const l=Math.hypot(p[0],p[2]);
  if(shape===1)return Math.hypot(l-TOR.R,p[1]-TOR.r-.001)-TOR.r;
  const x=l-KOU.mid,y=Math.abs(p[1]-KOU.hh-.001),qx=Math.abs(x)-(KOU.hw-KOU.rr),qy=y-(KOU.bh-KOU.rr);
  const a=Math.hypot(Math.max(qx,0),Math.max(qy,0))+Math.min(Math.max(qx,qy),0)-KOU.rr,b=Math.hypot(x,y+KOU.rc-KOU.hh)-KOU.rc,h=clamp(.5+.5*(a-b)/KOU.k,0,1);
  return mix(b,a,h)+KOU.k*h*(1-h);
}
function normal(p,shape){const e=1e-3,f=(a,b,c)=>sdf([p[0]+a,p[1]+b,p[2]+c],shape);
  return V.norm([f(e,0,0)-f(-e,0,0),f(0,e,0)-f(0,-e,0),f(0,0,e)-f(0,0,-e)]);}
function raycast(ro,rd,shape){let t=0;for(let i=0;i<160;i++){const p=V.add(ro,V.mul(rd,t)),d=sdf(p,shape);if(d<.0008)return p;t+=d*.85;if(t>20)break;}return null;}
const HEIGHT=[CAB.top+CAB.bot,TOR.r*2,KOU.hh*2];
function surfaceAt(x,z,shape){return raycast([x,3,z],[0,-1,0],shape);}
function camera(s,aspect){
  const el=clamp(s.el,.12,1.5),az=s.az,tgt=[0,[.21,.13,.12][s.shape],0],dist=5.2;
  const F=[-Math.sin(az)*Math.cos(el),-Math.sin(el),-Math.cos(az)*Math.cos(el)],pos=V.sub(tgt,V.mul(F,dist));
  const R=V.norm(V.cross(F,[0,1,0])),U=V.cross(R,F);
  // 讓整件玉在各種長寬比下都放得下
  const need=[.90,.93,.93][s.shape],fitW=need*1.16/dist/aspect,fitH=need*(.34+.66*Math.sin(el))*1.22/dist;
  const tan=Math.max(fitW,fitH,.12)/(s.zoom||1);
  const cam={pos,F,R,U,tan,dist,tgt,aspect,shift:[0,0],focus:dist-.42*Math.cos(el)};
  // 放大時把關注點（例如裂）移向畫面中央
  if(s.focus){const v=V.sub(s.focus,pos),z=V.dot(v,F),k=1-1/((s.zoom||1)**2);cam.shift=[V.dot(v,R)/z*k,V.dot(v,U)/z*k];cam.focus=mix(cam.focus,z,Math.min(1,k*2));}
  return cam;
}
function project(cam,p){const v=V.sub(p,cam.pos),z=V.dot(v,cam.F);
  return [((V.dot(v,cam.R)/z-cam.shift[0])/cam.tan/cam.aspect+1)/2,(1-(V.dot(v,cam.U)/z-cam.shift[1])/cam.tan)/2];}
function ray(cam,u,v){const x=(u*2-1)*cam.aspect*cam.tan+cam.shift[0],y=(1-v*2)*cam.tan+cam.shift[1];
  return V.norm(V.add(cam.F,V.add(V.mul(cam.R,x),V.mul(cam.U,y))));}
function rng(seed){let a=(Math.floor(seed*4294967295)^0x9e3779b9)>>>0;return()=>{a=(a+0x6D2B79F5)|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function flawGeom(seed,shape){
  const r=rng(seed*.731+.11);
  // 從靠近觀者的邊緣開始往內裂
  const th=Math.PI*(.18+.64*r()),dir=[Math.cos(th),0,Math.sin(th)];
  let c,len;
  if(shape===0){const k=1/Math.hypot(dir[0]/CAB.a,dir[2]/CAB.b);c=V.add(V.mul(dir,k),[0,CAB.bot,0]);len=k*(.72+.35*r());}
  else if(shape===1){c=[dir[0]*(TOR.R+TOR.r),TOR.r,dir[2]*(TOR.R+TOR.r)];len=TOR.r*2*(.78+.3*r());}
  else{c=[dir[0]*(KOU.mid+KOU.hw),KOU.hh,dir[2]*(KOU.mid+KOU.hw)];len=KOU.hw*2*(.55+.3*r());}
  const yaw=(r()-.5)*.7,ca=Math.cos(yaw),sa=Math.sin(yaw);
  const u=V.norm([-(dir[0]*ca-dir[2]*sa),0,-(dir[2]*ca+dir[0]*sa)]);
  const mk=(u,slant)=>{const side=V.cross([0,1,0],u);return V.norm(V.add(side,[0,slant,0]));};
  const sl=(r()<.5?-1:1)*(.55+.25*r()),n=mk(u,sl);
  const b=(r()<.5?-1:1)*(.6+.3*r()),cb=Math.cos(b),sb=Math.sin(b),uh=[u[0]*cb-u[2]*sb,0,u[2]*cb+u[0]*sb];
  // 分岔與主裂共用同一條交線，才不會看起來懸空
  const w=V.norm(V.cross(n,u)),c2=V.add(c,V.mul(u,len*.45)),u2=V.norm(V.sub(uh,V.mul(w,V.dot(uh,w)))),n2=V.norm(V.cross(w,u2));
  const vt=r()*Math.PI,vc=shape===0?[(r()-.5)*.35,.3,(r()-.5)*.2+.08]:[Math.cos(th)*(shape===1?TOR.R:KOU.mid),HEIGHT[shape]/2,Math.sin(th)*(shape===1?TOR.R:KOU.mid)];
  const va=shape===0?vt:th+Math.PI/2+(r()-.5)*.8;
  const vn=V.norm([Math.cos(va),(r()-.5)*.9,Math.sin(va)]);
  return {c,u,n,len,c2,u2,n2,len2:len*.36,ph:r()*6.28,vc,vn,vp:r()*6.28};
}
/* 螢幕座標 → 玉表面上最近的一點 */
function pick(cam,u,v,shape){
  const rd=ray(cam,u,v),h=raycast(cam.pos,rd,shape);if(h)return {p:h,hit:true};
  let best=1e9,p=null;for(let t=3;t<8;t+=.03){const q=V.add(cam.pos,V.mul(rd,t)),d=sdf(q,shape);if(d<best){best=d;p=q;}}
  for(let i=0;i<8;i++)p=V.sub(p,V.mul(normal(p,shape),sdf(p,shape)));
  return {p,hit:false};
}
/* 標示用：裂與石紋在表面上的位置 */
function flawAnchor(s){
  const g=flawGeom(s.seed,s.shape),two=s.crack===2,o=two?g.c:g.vc,n=two?g.n:g.vn;
  const h=V.norm([n[0],0,n[2]]);
  // 裂面是斜的：沿水平方向找出它真正露出表面的位置
  for(const k of two?[.42,.34,.26,.18,.1]:[0]){
    const q=two?V.add(o,V.mul(g.u,g.len*k)):o;let best=null,bd=1e9;
    for(let x=-.45;x<=.45;x+=.01){const p=surfaceAt(q[0]+h[0]*x,q[2]+h[2]*x,s.shape);if(!p||p[1]<.08)continue;const d=Math.abs(V.dot(V.sub(p,o),n));if(d<bd){bd=d;best=p;}}
    if(best&&bd<.02)return best;
  }
  return surfaceAt(o[0],o[2],s.shape)||o;
}

/* 預設把手電筒放在玉的右側；看裂時放在裂的旁邊，方便比較兩側明暗 */
function defaultTorch(s){
  if(s.crack===2){
    const g=flawGeom(s.seed,s.shape),R=camera(s,4/3).R,off=[.30,.22,.26][s.shape];let best=null;
    for(const k of [1,-1]){
      let p;
      if(s.shape===0){const q=flawAnchor(s);p=surfaceAt(q[0]-g.u[2]*off*k,q[2]+g.u[0]*off*k,0);}
      else{const m=s.shape===1?TOR.R:KOU.mid,a=Math.atan2(g.c[2],g.c[0])+k*off/m;p=surfaceAt(Math.cos(a)*m,Math.sin(a)*m,s.shape);}
      if(p&&(!best||V.dot(p,R)>V.dot(best,R)))best=p;
    }
    if(best)return best;
  }
  if(s.crack===1){ // 石紋：放在紋路旁邊
    const g=flawGeom(s.seed,s.shape),R=camera(s,4/3).R,k=V.dot(g.vn,R)<0?-1:1;let p;
    if(s.shape===0)p=surfaceAt(g.vc[0]+g.vn[0]*.42*k,g.vc[2]+g.vn[2]*.42*k,0);
    else{const m=s.shape===1?TOR.R:KOU.mid,a0=Math.atan2(g.vc[2],g.vc[0]),q=[1,-1].map(j=>surfaceAt(Math.cos(a0+j*.42)*m,Math.sin(a0+j*.42)*m,s.shape));p=V.dot(q[0],R)>V.dot(q[1],R)?q[0]:q[1];}
    if(p)return p;
  }
  return surfaceAt(...[[.42,-.12],[.56,-.46],[.42,-.30]][s.shape],s.shape);
}

/* ================= WebGL ================= */
class JadeTracer{
  constructor(canvas,getBg){
    this.c=canvas;this.getBg=getBg;
    const gl=canvas.getContext('webgl2',{antialias:false,alpha:false,depth:false,stencil:false,preserveDrawingBuffer:false,powerPreference:'high-performance'});
    if(!gl)throw new Error('WebGL2 unavailable');
    this.gl=gl;
    this.f32=!!gl.getExtension('EXT_color_buffer_float');
    if(!this.f32&&!gl.getExtension('EXT_color_buffer_half_float'))throw new Error('float targets unavailable');
    this.linF=!!gl.getExtension('OES_texture_float_linear');
    this.par=gl.getExtension('KHR_parallel_shader_compile');
    const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    this.fbo=gl.createFramebuffer();this.progs={};this.bg={};this.volSeed=null;this.frame=1;
    this.pVol=this.program(FS_VOL);this.pGr=this.program(FS_GR);this.pDown=this.program(FS_DOWN);this.pShow=this.program(FS_SHOW);
    this.VN=this.f32&&Math.min(screen.width,screen.height)>600?128:96;
    this.vol=this.tex3(this.VN,gl.CLAMP_TO_EDGE);this.GN=96;this.gr=this.tex3(this.GN,gl.REPEAT);
    this.bake(this.pGr,this.gr,this.GN,{uC:9});
  }
  program(fs){
    const gl=this.gl,p=gl.createProgram(),mk=(t,s)=>{const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);gl.attachShader(p,o);return o;};
    const o={p,v:mk(gl.VERTEX_SHADER,VS),f:mk(gl.FRAGMENT_SHADER,fs),u:null};gl.linkProgram(p);return o;
  }
  ready(o){ // 非同步編譯：還沒好就先回傳 false，不卡住頁面
    if(o.u)return true;const gl=this.gl;
    if(this.par&&!gl.getProgramParameter(o.p,this.par.COMPLETION_STATUS_KHR))return false;
    if(!gl.getProgramParameter(o.p,gl.LINK_STATUS))throw new Error((gl.getShaderInfoLog(o.f)||'')+(gl.getProgramInfoLog(o.p)||''));
    o.u={};const n=gl.getProgramParameter(o.p,gl.ACTIVE_UNIFORMS);
    for(let i=0;i<n;i++){const a=gl.getActiveUniform(o.p,i),nm=a.name.replace(/\[0\]$/,'');o.u[nm]={l:gl.getUniformLocation(o.p,a.name),t:a.type};}
    return true;
  }
  tracer(shape){return this.progs[shape]||(this.progs[shape]=this.program(FS_TRACE(shape)));}
  use(o,vals){
    const gl=this.gl;while(!this.ready(o)){/* 只有小程式會走到這裡 */if(gl.getProgramParameter(o.p,gl.LINK_STATUS)!==undefined&&this.ready(o))break;}
    gl.useProgram(o.p);
    for(const k in vals){const u=o.u[k];if(!u)continue;const v=vals[k];
      switch(u.t){case gl.FLOAT:gl.uniform1f(u.l,v);break;case gl.FLOAT_VEC2:gl.uniform2fv(u.l,v);break;case gl.FLOAT_VEC3:gl.uniform3fv(u.l,v);break;case gl.FLOAT_VEC4:gl.uniform4fv(u.l,v);break;
        case gl.UNSIGNED_INT:gl.uniform1ui(u.l,v);break;default:gl.uniform1i(u.l,v);}}
  }
  draw(w,h){const gl=this.gl;gl.viewport(0,0,w,h);gl.drawArrays(gl.TRIANGLES,0,3);}
  bind(unit,type,t){const gl=this.gl;gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(type,t);}
  tex3(n,wrap){const gl=this.gl,t=gl.createTexture();this.bind(7,gl.TEXTURE_3D,t);gl.texStorage3D(gl.TEXTURE_3D,1,gl.RGBA8,n,n,n);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])gl.texParameteri(gl.TEXTURE_3D,k,wrap);return t;}
  bake(prog,tex,n,vals){const gl=this.gl;gl.bindFramebuffer(gl.FRAMEBUFFER,this.fbo);
    for(let z=0;z<n;z++){gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,tex,0,z);this.use(prog,z?{uZ:(z+.5)/n}:Object.assign({uZ:.5/n,uN:n},vals));this.draw(n,n);}
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);}
  setSeed(seed){if(this.volSeed===seed)return;this.volSeed=seed;const r=rng(seed);
    this.bake(this.pVol,this.vol,this.VN,{uOff:[r()*40,r()*40,r()*40],uDir:[Math.cos(r()*6.28),(r()-.5)*.6,Math.sin(r()*6.28)]});}
  bindBg(name){const gl=this.gl;if(!this.bg[name]){const t=gl.createTexture();this.bind(1,gl.TEXTURE_2D,t);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,this.getBg(name));gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.MIRRORED_REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.MIRRORED_REPEAT);this.bg[name]=t;}
    this.bind(1,gl.TEXTURE_2D,this.bg[name]);}
  dropBg(name){if(this.bg[name]){this.gl.deleteTexture(this.bg[name]);delete this.bg[name];}}
  tex2(w,h,fmt){const gl=this.gl,t=gl.createTexture();this.bind(7,gl.TEXTURE_2D,t);gl.texStorage2D(gl.TEXTURE_2D,1,fmt,w,h);
    const f=fmt===gl.RGBA32F&&!this.linF?gl.NEAREST:gl.LINEAR;gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,f);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,f);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t;}
  target(w,h){const gl=this.gl,fmt=this.f32&&this.linF?gl.RGBA32F:gl.RGBA16F,bw=Math.max(8,w>>3),bh=Math.max(8,h>>3);
    return {w,h,bw,bh,n:0,cur:0,t:[this.tex2(w,h,fmt),this.tex2(w,h,fmt)],b:[this.tex2(bw,bh,gl.RGBA16F),this.tex2(bw,bh,gl.RGBA16F)]};}
  free(tg){if(tg)[...tg.t,...tg.b].forEach(t=>this.gl.deleteTexture(t));}
  into(tex){const gl=this.gl;gl.bindFramebuffer(gl.FRAMEBUFFER,this.fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);}

  uniforms(s,aspect){
    const Lt=LIGHTS[s.light],m=material(s),cam=camera(s,aspect),k=s.intensity;
    // 光源
    const K=[],KU=[],KV=[],KC=[],KS=[];
    const addK=(az,el,col,w,h,round,mull)=>{const d=[Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el)],u=V.norm(V.cross([0,1,0],d)),v=V.cross(d,u);
      K.push(...d);KU.push(...u);KV.push(...v);KC.push(...col.map(c=>c*k));KS.push(w,h,round?1:0,mull?1:0);};
    const [laz,lel]=s.sun;let nk;
    if(Lt.keys==='spots'){nk=4;const c=Lt.keyCol;addK(laz,lel,c,.13,.13,1,0);addK(laz+.75,lel+.12,c.map(v=>v*.7),.11,.11,1,0);addK(laz-.8,lel-.08,c.map(v=>v*.6),.11,.11,1,0);addK(laz+2.7,lel-.1,c.map(v=>v*.5),.11,.11,1,0);}
    else{nk=2;addK(laz,lel,Lt.keyCol,.21,.30,0,1);addK(laz+2.35,.42,Lt.keyCol.map(v=>v*.16),.10,.34,0,0);}
    const pad=(a,n)=>{while(a.length<n)a.push(0);return a;};
    const f=flawGeom(s.seed,s.shape);
    // 手電筒
    const torch=Lt.torch&&s.torch?1:0;let TP=[0,9,0],TN=[0,1,0],TA=[0,1,0];
    if(torch){TP=s.torch;TN=normal(TP,s.shape);
      const sx=Math.sign(V.dot(TP,cam.R)||1);
      TA=V.norm(V.add(V.mul(TN,.55),V.add(V.mul(cam.U,.42),V.add(V.mul(cam.R,.95*sx),V.mul(cam.F,.12)))));
      if(TA[1]<.25)TA=V.norm([TA[0],.25+Math.abs(TA[1])*.3,TA[2]]);
      if(V.dot(TA,TN)<.35)TA=V.norm(V.add(TA,V.mul(TN,.5)));}
    const TU=V.norm(V.cross(Math.abs(TN[1])<.9?[0,1,0]:[1,0,0],TN)),TV=V.cross(TN,TU);
    const tc=(Lt.torch||0)*k;
    const cl=Lt.keys==='spots'?[1,.70,.42]:[.96,.99,1.04],lum=.2126*cl[0]+.7152*cl[1]+.0722*cl[2];
    const wb=cl.map(v=>1/(1+(v/lum-1)*Lt.adapt));
    const amb=Lt.sky.map((v,i)=>k*(v*.55+Lt.hor[i]*.2+Lt.keyCol[i]*(Lt.keys==='spots'?.012:.02)));
    return {trace:{uCam:cam.pos,uCR:cam.R,uCU:cam.U,uCF:cam.F,uTan:cam.tan,uShift:cam.shift,uLens:.052/Math.sqrt(s.zoom||1),uFocus:cam.focus,
        uSs:m.ss,uMaj:m.maj,uG:m.g,uCotS:m.cotS,uCotA:m.cotA,uCotB:m.cotB,uGrS:1/(9*m.cell),uGrV:m.gv,uRough:m.rough,uHaze:m.haze,
        uSa:m.sa,uSa0:m.sa0,uEven:s.even,uCover:s.cover,uFlaw:s.crack,
        uCkC:[...f.c,...f.c2],uCkN:[...f.n,...f.n2],uCkU:[...f.u,...f.u2],uCkP:[f.len,f.ph,-.3,0,f.len2,f.ph+2.1,0,0],uVnC:f.vc,uVnN:f.vn,uVnP:f.vp,
        uNK:nk,uK:pad(K,12),uKU:pad(KU,12),uKV:pad(KV,12),uKC:pad(KC,12),uKS:pad(KS,16),uSky:Lt.sky.map(v=>v*k),uHor:Lt.hor.map(v=>v*k),
        uTorch:torch,uTR:[.125,.105,.115][s.shape],uTP:TP,uTN:TN,uTA:TA,uTU:TU,uTV:TV,uTC:[tc*.97,tc,tc*1.03],uClampI:torch?16:7,uTail:torch?[0,0,0]:amb},
      show:{uDenG:torch?1:0,uExp:Lt.exp*(torch?1+2.6*m.ink:1),uSatP:Lt.satP,uBloom:Lt.bloom,uWB:wb},cam};
  }
  /* 對一個目標再累積 count 次取樣 */
  accumulate(tg,s,U,count){
    const gl=this.gl,o=this.tracer(s.shape);if(!this.ready(o))return false;
    if(!this.ready(this.pVol)||!this.ready(this.pGr))return false;
    this.setSeed(s.seed);this.bindBg(s.bg);this.bind(2,gl.TEXTURE_3D,this.vol);this.bind(3,gl.TEXTURE_3D,this.gr);
    this.use(o,Object.assign({uPrev:0,uBg:1,uVol:2,uGr:3,uRes:[tg.w,tg.h]},U.trace));
    for(let i=0;i<count;i++){
      this.bind(0,gl.TEXTURE_2D,tg.t[tg.cur]);this.into(tg.t[1-tg.cur]);
      this.use(o,{uFrame:(this.frame++)>>>0,uBlend:1/(tg.n+1)});this.draw(tg.w,tg.h);tg.cur=1-tg.cur;tg.n++;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);return true;
  }
  present(tg,U,fb,w,h){
    const gl=this.gl;
    this.bind(0,gl.TEXTURE_2D,tg.t[tg.cur]);this.into(tg.b[0]);this.use(this.pDown,{uT:0,uPx:[1.6/tg.bw,1.6/tg.bh],uDir:[1,0],uOut:[tg.bw,tg.bh]});this.draw(tg.bw,tg.bh);
    this.bind(0,gl.TEXTURE_2D,tg.b[0]);this.into(tg.b[1]);this.use(this.pDown,{uDir:[0,1]});this.draw(tg.bw,tg.bh);
    if(fb)this.into(fb);else gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    this.bind(0,gl.TEXTURE_2D,tg.t[tg.cur]);this.bind(4,gl.TEXTURE_2D,tg.b[1]);
    this.use(this.pShow,Object.assign({uT:0,uBl:4,uOut:[w,h],uN:tg.n,uFlip:fb?1:0,uDen:Math.min(.9,1.5/Math.sqrt(tg.n+1))},U.show));this.draw(w,h);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }
  /* 畫到一張 2D canvas（比較圖、圖鑑圖用） */
  read(tg,U,cv){const gl=this.gl,{w,h}=tg,t=this.tex2(w,h,gl.RGBA8);this.present(tg,U,t,w,h);this.into(t);
    const px=new Uint8ClampedArray(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,px);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.deleteTexture(t);
    cv.width=w;cv.height=h;cv.getContext('2d').putImageData(new ImageData(px,w,h),0,0);}
}
global.Jade={JadeTracer,LIGHTS,material,camera,project,ray,raycast,pick,normal,sdf,surfaceAt,flawGeom,flawAnchor,defaultTorch,hsl2rgb,hueSigma,rng,V,HEIGHT};
})(window);
