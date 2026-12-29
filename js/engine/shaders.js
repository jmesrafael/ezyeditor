// Image steps, in the order they run. Tones are edited in a gamma 2.2 space
// ("enc"), which is close to how the eye sees brightness.

export const VERT = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;

const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec4 uTile;   // x, y of this tile inside the finished photo; width, height of the whole photo (px)
float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
vec3 enc(vec3 c){ return pow(max(c,0.),vec3(1./2.2)); }
vec3 dec(vec3 c){ return pow(max(c,0.),vec3(2.2)); }
`;

const PRE = `
uniform vec3 uWB; uniform float uExposure, uShoulder, uLensVig;
vec3 pre(vec3 lin, vec2 uv){
  vec2 q=uv-.5; lin*=uWB*uExposure*(1.+uLensVig*dot(q,q)*2.);
  return enc(lin);
}
// Rolls bright areas off smoothly instead of clipping them when exposure is raised
float roll(float v){ const float k=.6; if(uShoulder<=1.||v<k) return v;
  float m=(uShoulder-k)/(1.-k), x=(v-k)/(uShoulder-k); return k+(1.-k)*m*x/(1.+(m-1.)*x); }
`;

/** 1. Crop, turn, perspective, lens distortion. Output: linear light. */
export const GEOMETRY = HEAD + `
uniform sampler2D uSrc; uniform mat3 uMap; uniform vec4 uCrop; uniform float uDist, uAspect, uLod; out vec4 o;
void main(){
  vec2 uv=(gl_FragCoord.xy+uTile.xy)/uTile.zw;
  vec3 p=uMap*vec3(uCrop.xy+uv*uCrop.zw,1.); vec2 s=p.xy/p.z;
  vec2 d=(s-.5)*vec2(uAspect,1.); float r2=dot(d,d)*4./(uAspect*uAspect+1.);
  s=.5+(s-.5)*(1.+uDist*(r2-(uDist>0.?1.:0.)));
  bool inside=p.z>0.&&all(greaterThanEqual(s,vec2(-.0005)))&&all(lessThanEqual(s,vec2(1.0005)));
  o=inside?vec4(textureLod(uSrc,s,uLod).rgb,1.):vec4(0.);
}`;

/** 2. Noise reduction: brightness and colour are smoothed separately. */
export const DENOISE = HEAD + `
uniform sampler2D uTex; uniform vec3 uN, uCN; uniform float uPx; out vec4 o;
vec3 at(ivec2 p,ivec2 m){ return enc(texelFetch(uTex,clamp(p,ivec2(0),m),0).rgb); }
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy), m=textureSize(uTex,0)-1; vec4 s=texelFetch(uTex,p,0); vec3 c=enc(s.rgb); float L=lum(c); vec3 ch=c-L;
  float sl=mix(.012,.16,uN.x)*mix(1.4,.5,uN.y), sc=mix(.03,.3,uCN.x)*mix(1.4,.6,uCN.y);
  float wl=0.,al=0.,wc=0.; vec3 ac=vec3(0.); int st=max(1,int(uPx+.5)), sk=st*(1+int(uCN.z*2.+.5));
  for(int y=-3;y<=3;y++)for(int x=-3;x<=3;x++){
    float g=exp(-float(x*x+y*y)/9.);
    float l=lum(at(p+ivec2(x,y)*st,m)); float w=g*exp(-(l-L)*(l-L)/(2.*sl*sl)); wl+=w; al+=w*l;
    vec3 k=at(p+ivec2(x,y)*sk,m); float kl=lum(k); vec3 kc=k-kl; vec3 dc=kc-ch;
    w=g*exp(-(dot(dc,dc)+(kl-L)*(kl-L)*.5)/(2.*sc*sc)); wc+=w; ac+=w*kc; }
  float nl=mix(L,al/wl,min(1.,uN.x*2.)); nl+=(L-nl)*uN.z*.35;
  vec3 nc=mix(ch,ac/wc,min(1.,uCN.x*2.));
  o=vec4(dec(vec3(nl)+nc),s.a);
}`;

/** 3. Small brightness map: mean and variance for the edge-aware base, plus haze. */
export const STATS = HEAD + PRE + `
uniform sampler2D uTex; out vec4 o;
void main(){ vec2 uv=gl_FragCoord.xy/vec2(textureSize(uTex,0)); vec3 c=pre(texture(uTex,uv).rgb,uv);
  float I=min(lum(c),2.); o=vec4(I,I*I,min(min(c.r,c.g),min(c.b,1.)),1.); }`;
export const BLUR = HEAD + `
uniform sampler2D uTex; uniform vec2 uDir; uniform float uR; out vec4 o;
void main(){ vec2 px=1./vec2(textureSize(uTex,0)), uv=gl_FragCoord.xy*px; vec4 s=vec4(0.); float w=0.;
  for(int i=-10;i<=10;i++){ float t=float(i)/10., g=exp(-t*t*2.5); s+=g*texture(uTex,uv+uDir*px*t*uR); w+=g; } o=s/w; }`;
export const GUIDE = HEAD + `
uniform sampler2D uTex; out vec4 o;
void main(){ vec4 m=texelFetch(uTex,ivec2(gl_FragCoord.xy),0); float v=max(0.,m.y-m.x*m.x), a=v/(v+.006); o=vec4(a,m.x*(1.-a),m.z,1.); }`;

/** 4. Light, Curve, Color, Color Mix, Color Grading, Texture, Clarity, Dehaze. */
export const TONE = HEAD + PRE + `
uniform sampler2D uTex, uBase, uCurve; uniform float uPx;
uniform float uContrast,uHigh,uShad,uWhite,uBlack,uTexture,uClarity,uDehaze,uVib,uSat; uniform bool uHasCurve,uHasMix;
uniform float uMixH[8],uMixS[8],uMixL[8]; uniform vec3 uGS,uGH; out vec4 o;
const float HUES[9]=float[9](0.,30.,60.,120.,180.,225.,275.,320.,360.);
vec3 hue2rgb(float h){ return clamp(abs(mod(h/60.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.); }
float hueOf(vec3 c,out float s){ float M=max(c.r,max(c.g,c.b)),m=min(c.r,min(c.g,c.b)),d=M-m; s=M>0.?d/M:0.; if(d<1e-5) return 0.;
  float h=M==c.r?mod((c.g-c.b)/d,6.):M==c.g?(c.b-c.r)/d+2.:(c.r-c.g)/d+4.; return h*60.; }
float con(float x,float p){ const float m=.46; x=clamp(x,0.,1.); return x<m?m*pow(x/m,p):1.-(1.-m)*pow((1.-x)/(1.-m),p); }
// Gives a colour a new brightness while staying inside what a screen can show
vec3 setLum(vec3 c,float L){ c+=L-lum(c); float m=min(c.r,min(c.g,c.b)),M=max(c.r,max(c.g,c.b));
  if(m<0.&&L>0.) c=L+(c-L)*L/(L-m); if(M>1.&&L<1.) c=L+(c-L)*(1.-L)/(M-L); return c; }
void main(){
  ivec2 ip=ivec2(gl_FragCoord.xy), mx=textureSize(uTex,0)-1; vec2 uv=(gl_FragCoord.xy+uTile.xy)/uTile.zw;
  vec4 src=texelFetch(uTex,ip,0); vec3 c=pre(src.rgb,uv); float I=lum(c);
  vec4 g=texture(uBase,uv); float base=clamp(g.x*I+g.y,0.,2.);
  float fine=0.;
  if(uTexture!=0.){ float a=0.,w=0.; for(int i=0;i<12;i++){ float t=float(i)*2.39996, r=(1.+float(i)*.45)*uPx; ivec2 q=clamp(ip+ivec2(round(vec2(cos(t),sin(t))*r)),ivec2(0),mx);
      float l=lum(pre(texelFetch(uTex,q,0).rgb,uv)), k=exp(-(l-I)*(l-I)*30.); a+=l*k; w+=k; } fine=w>0.?I-a/w:0.; }
  if(uDehaze>0.){ float t=max(.25,1.-uDehaze*.85*min(1.,g.z)); c=max((c-.93)/t+.93,0.); base=max((base-.93)/t+.93,0.); I=lum(c); }
  else if(uDehaze<0.){ float t=1.+uDehaze*.55; c=mix(vec3(.82),c,t); base=mix(.82,base,t); I=lum(c); }
  float det=I-base;
  c=vec3(roll(c.r),roll(c.g),roll(c.b)); base=min(roll(base),1.);
  float nb=base, q=1.-base;
  nb+=uShad*(uShad>0.?1.6:.7)*base*q*q*q;
  nb+=uHigh>0.?uHigh*.9*q*base*base*base:uHigh*(.9*q*base*base*base+.1*pow(base,6.));
  c*=(nb+.012)/(base+.012);
  vec3 cc=clamp(c,0.,1.);
  c+=uWhite*.2*cc*cc*cc*cc; c+=uBlack*.13*pow(1.-cc,vec3(6.));
  if(uContrast!=0.){ float p=1.+uContrast*(uContrast>0.?.85:.42); c=vec3(con(c.r,p),con(c.g,p),con(c.b,p)); }
  if(uClarity!=0.||uTexture!=0.){ float mid=.25+3.*clamp(nb,0.,1.)*(1.-clamp(nb,0.,1.)); float L=lum(c);
    float d=uClarity*(uClarity>0.?1.1:.75)*det*mid+uTexture*(uTexture>0.?1.5:.85)*fine; c*=max(0.,L+d+.01)/(L+.01); }
  c=clamp(c,0.,1.);
  if(uHasCurve){ float L=lum(c), n=texture(uCurve,vec2((L*255.+.5)/256.,.5)).r; c=setLum((c-L)*clamp(n/max(L,.004),0.,1.6)+L,n); }
  float s; float h=hueOf(c,s);
  if(uHasMix&&s>.001){ int k=0; for(int i=0;i<8;i++) if(h>=HUES[i]) k=i; int n=(k+1)%8; float f=smoothstep(0.,1.,(h-HUES[k])/(HUES[k+1]-HUES[k]));
    float dh=mix(uMixH[k],uMixH[n],f), ds=mix(uMixS[k],uMixS[n],f), dl=mix(uMixL[k],uMixL[n],f), L=lum(c), V=max(c.r,max(c.g,c.b)), use=smoothstep(0.,.18,s);
    vec3 r=V*mix(vec3(1.),hue2rgb(mod(h+dh*32.*use+360.,360.)),s); r=setLum(r,L); r=L+(r-L)*(1.+ds*(ds>0.?.9:1.)*use);
    c=clamp(setLum(r,clamp(L*(1.+dl*.55*min(1.,s*1.6)*use),0.,1.)),0.,1.); h=hueOf(c,s); }
  if(uVib!=0.||uSat!=0.){ float L=lum(c), skin=smoothstep(8.,18.,h)*(1.-smoothstep(38.,52.,h));
    float k=(1.+uSat)*(1.+uVib*(uVib>0.?(1.-s)*.95*(1.-.55*skin):.75*(1.-s*.4))); c=clamp(L+(c-L)*max(k,0.),0.,1.); }
  if(uGS.y>0.||uGH.y>0.||uGS.z!=0.||uGH.z!=0.){ float L=lum(c), a=(1.-L)*(1.-L), b=L*L; vec3 ts=hue2rgb(uGS.x), th=hue2rgb(uGH.x); ts-=lum(ts); th-=lum(th);
    float n=clamp(L+uGS.z*.16*a*(1.-a*.35)+uGH.z*.16*b*(1.-b*.35),0.,1.); c=setLum(c+ts*uGS.y*.2*a*smoothstep(0.,.12,L)+th*uGH.y*.2*b,n); }
  o=vec4(clamp(c,0.,1.),src.a);
}`;

/** 5. Fringe removal, sharpening, glow, vignette, grain, then 8-bit sRGB. */
export const FINISH = HEAD + `
uniform sampler2D uTex, uGlowTex; uniform vec4 uSharp; uniform float uPx,uFringe,uGlow,uFlipH; uniform vec2 uPad; uniform float uVig[5]; uniform vec3 uGrain; out vec4 o;
float hash(vec2 p){ vec3 a=fract(vec3(p.xyx)*.1031); a+=dot(a,a.yzx+33.33); return fract((a.x+a.y)*a.z); }
float gn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y)-.5; }
#define AT(x,y) texelFetch(uTex,clamp(p+ivec2(x,y),ivec2(0),m),0).rgb
void main(){
  vec2 fc=gl_FragCoord.xy; if(uFlipH>0.) fc.y=uFlipH-fc.y; vec2 px=fc+uTile.xy, uv=px/uTile.zw;
  ivec2 p=ivec2(fc+uPad), m=textureSize(uTex,0)-1; vec4 s=texelFetch(uTex,p,0); vec3 c=s.rgb; float L=lum(c);
  if(uFringe>0.){ int r=max(1,int(uPx*2.+.5)); float lo=1.,hi=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ float l=lum(AT(x*r,y*r)); lo=min(lo,l); hi=max(hi,l); }
    float e=smoothstep(.18,.5,hi-lo), pur=clamp(min(c.r,c.b)-c.g,0.,1.), gre=clamp(c.g-max(c.r,c.b),0.,1.); c=mix(c,vec3(L),uFringe*e*smoothstep(.015,.1,max(pur,gre))); }
  if(uSharp.x>0.){ float a=0.,w=0.,lo=1.,hi=0.,r=max(.35,uSharp.y*uPx); int st=r>1.6?2:1;
    for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ float l=lum(AT(x*st,y*st)); float g=exp(-float((x*x+y*y)*st*st)/(2.*r*r)); a+=g*l; w+=g; lo=min(lo,l); hi=max(hi,l); }
    float d=L-a/w, e=hi-lo; float keep=mix(smoothstep(0.,.05,abs(d)),1.,uSharp.z); float mask=mix(1.,smoothstep(.02,.22,e),uSharp.w);
    float n=clamp(L+d*uSharp.x*2.2*keep*mask,mix(lo,0.,uSharp.z*.6),mix(hi,1.,uSharp.z*.6)); c=clamp(c*(n+.01)/(L+.01),0.,1.); }
  if(uGlow>0.){ vec3 g=texture(uGlowTex,uv).rgb; g*=smoothstep(.15,.85,lum(g)); c=1.-(1.-c)*(1.-g*uGlow*.6); }
  if(uVig[0]!=0.){ vec2 q=(uv-.5)*2.; float asp=uTile.z/uTile.w, rd=uVig[3]; vec2 e=rd>0.?mix(vec2(1.),asp>1.?vec2(asp,1.):vec2(1.,1./asp),rd):vec2(1.); float pw=rd<0.?mix(2.,6.,-rd):2.;
    float d=pow(pow(abs(q.x*e.x),pw)+pow(abs(q.y*e.y),pw),1./pw)/(pw>2.?1.:1.4142); float mid=mix(.15,1.05,uVig[1]), f=mix(.04,.75,uVig[2]);
    float v=smoothstep(mid-f*.6,mid+f*.6,d); if(uVig[0]<0.){ float keep=uVig[4]*smoothstep(.55,1.,lum(c)); c*=1.+uVig[0]*.92*v*(1.-keep); } else c=mix(c,vec3(1.),uVig[0]*.85*v); }
  if(uGrain.x>0.){ vec2 q=uv*uTile.zw/max(uTile.z,uTile.w)*mix(2000.,520.,uGrain.y); float n=gn(q)*(1.-uGrain.z*.45)+gn(q*.37+17.)*uGrain.z+gn(q*1.9+5.)*.35; float l=lum(c); c+=n*uGrain.x*.26*(.35+2.4*l*(1.-l)); }
  vec3 l=dec(clamp(c,0.,1.)); l=mix(l*12.92,1.055*pow(max(l,1e-6),vec3(1./2.4))-.055,step(.0031308,l));
  o=vec4(clamp(l+(hash(px)-.5)/255.,0.,1.)*s.a,1.);
}`;
