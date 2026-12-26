uniform sampler2D heights;
uniform sampler2D colors;
uniform sampler2D waterMap;
uniform float showOverlay;
uniform float terrainTheme;
uniform float seaLevel;
uniform float stepSize;
uniform float scale;
uniform vec3 sun;
varying vec2 vUv;
varying vec3 world;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx)*.1031);
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float height(vec2 p) {
  return texture2D(heights,p).r * scale;
}

float grain(vec2 p){
  vec2 i=floor(p),u=fract(p);
  u=u*u*(3.-2.*u);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),
             mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);
}

// Project grains in three planes. A vertical cliff may cover one texel
// in the height field while spanning hundreds of metres on screen.
float triGrain(vec3 p,vec3 weights){
  return dot(weights,vec3(grain(p.zy+7.),grain(p.xz),grain(p.xy-14.)));
}

void geology(inout vec3 base, inout vec3 n, float reliefPerTexel){
  vec3 p=vec3(vUv.x*4000.,world.y*1200./scale,vUv.y*4000.);
  vec3 dx=dFdx(world)*4000.,dy=dFdy(world)*4000.;
  float span=max(length(dx),length(dy));
  float macro=1.-smoothstep(15.,52.,span);
  float close=1.-smoothstep(1.7,8.,span);
  float steep=1.-smoothstep(.54,.91,n.y);
  vec3 weights=n*n;
  float mass=triGrain(p/33.,weights)-.5;
  float facets=triGrain((p+4.*mass)/9.,weights)-.5;
  float chips=(triGrain((p+facets)/2.8,weights)-.5)*close;
  float micro=hash(floor((p.xz+p.y*vec2(.49,-.63))*1.6))-.5;
  float bump;
  if(terrainTheme==6.){
    float z=p.y+29.*vUv.x-18.*vUv.y+7.*sin(12.*vUv.x+5.*vUv.y)
      +4.*sin(7.*vUv.y-9.*vUv.x)+mass*2.7+facets*1.1;
    float phase=fract(z*.0085+.12*sin(z*.016));
    float pale=1.-smoothstep(.055,.105,abs(phase-.26));
    float ochre=smoothstep(.41,.57,phase)*(1.-smoothstep(.68,.88,phase));
    vec3 stone=vec3(173.,72.,44.)+ochre*vec3(28.,39.,17.)+pale*vec3(51.,94.,76.);
    // Resolve the marker layer analytically where a texel straddles several beds.
    base=mix(base,stone/255.,steep*smoothstep(4.,28.,reliefPerTexel)*.82);
    float lamina=grain(vec2(z*.26,.4*mass))-.5;
    float seam=grain(vec2(z*.068,.7*mass))-.5;
    base*=1.+steep*(.28*seam+.39*lamina*close+.13*facets);
    bump=3.1*seam+.96*lamina*close+1.6*mass+1.23*facets+.56*chips;
  }else{
    // Cooling joints run down the lava flow. Thin cross-fractures interrupt
    // the columns, which are more pronounced on the coastal stacks.
    vec2 columns=(p.xz+p.y*vec2(.021,-.014)+mass*2.8+facets*.85);
    float joint=grain(columns/14.)-.5;
    float fissure=1.-smoothstep(.012,.094,abs(joint));
    float bed=grain(vec2(.037*p.y+.4*mass,dot(p.xz,vec2(.012,.006))))-.5;
    float column=terrainTheme==5.?1.:.48;
    float split=column*(1.9*abs(joint)-.31-.28*fissure);
    base*=1.+steep*(.41*split+.24*bed+.18*mass+.25*facets)*macro;
    bump=3.3*split+1.65*bed+3.1*mass+1.9*facets+.58*chips;
  }
  base*=1.+(.16*chips+.11*micro*close+.13*facets)*macro;

  // Convert the screen derivatives of metre-scale rock relief back into
  // a tangent gradient. Keep silhouettes, hydrology and exported heights intact.
  bump=mix(.41*facets+.17*chips,bump,steep);
  vec3 tx=cross(dy,n),ty=cross(n,dx);
  float det=dot(dx,tx);
  vec3 slope=(dFdx(bump)*tx+dFdy(bump)*ty)*sign(det)/max(abs(det),1.e-5);
  n=normalize(n-slope*macro/(1.+.8*length(slope)));
}

vec3 seaColor(vec2 uv,vec4 water,float shadow){
  vec2 p=mat2(.92,.392,-.392,.92)*uv;
  float swell=grain(uv*40.)-.5;
  float wind=grain(p*vec2(90.,380.)+swell*1.1);
  float wave=grain(p*vec2(226.,940.)+wind*1.7);
  float chop=grain(p*vec2(490.,1700.)+wave);
  float ripples=(wave-.5)*.11+(chop-.5)*.085+(wind-.5)*.072;
  // The blue texture channel stores sea depth over a 120 metre range.
  float metres=120.*water.b;
  float shelf=max(0.,metres+2.*swell+2.*(grain(uv*13.)-.5));
  vec3 shoal=mix(vec3(.48,.79,.72),vec3(.103,.57,.60),smoothstep(.0,13.,shelf));
  vec3 waterColor=mix(shoal,vec3(.051,.29,.409),1.-exp(-.037*max(shelf-6.,0.)));
  waterColor=mix(waterColor,vec3(.043,.165,.29),smoothstep(27.,116.,shelf));
  vec3 eye=normalize(isOrthographic ? vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]) : cameraPosition-world);
  float sheen=pow(1.-clamp(eye.y,0.,1.),4.);
  float glitter=smoothstep(.72,.93,.58*chop+.42*wave);
  float facing=clamp(dot(eye,reflect(-sun,vec3(0,1,0))),0.,1.);
  waterColor+=ripples+vec3(.30,.39,.45)*sheen+glitter*(.14+.7*pow(facing,10.));
  // Bands break over the shallow shelf, even around isolated stacks.
  float breaker=metres+wind*1.6+1.6*swell+.8*wave;
  float bands=1.-smoothstep(.24,1.05,abs(mod(breaker+.8,3.8)-1.9));
  float froth=(.36+.64*chop)*max(1.-smoothstep(.8,3.3,breaker),bands*.68*(1.-smoothstep(2.,11.,metres)));
  froth=max(froth,(1.-smoothstep(.4,.99,water.a))*(.62+.38*wave));
  return mix(waterColor,vec3(.92,.98,.95),froth)*(.63+.37*shadow);
}

void main() {
  vec2 dx=vec2(stepSize,0.);
  vec2 dy=dx.yx;
  float h=height(vUv);
  float l=height(vUv-dx),r=height(vUv+dx),u=height(vUv-dy),d=height(vUv+dy);
  vec3 n=normalize(vec3(l-r,2.*stepSize,u-d));
  float ao=0.;
  float radius=stepSize;
  for (int i=0;i<5;i++){
    float avg=height(vUv+vec2(radius,0.))+height(vUv-vec2(radius,0.))
      +height(vUv+vec2(0.,radius))+height(vUv-vec2(0.,radius));
    ao+=clamp((avg*.25-h)/radius,-.12,.42);
    radius*=2.6;
  }
  float occ = clamp(1.-.49*ao,.37,1.15);
  vec3 base=texture2D(colors,vUv).rgb;
  if(terrainTheme>4.5 && terrainTheme<7.5) geology(base,n,max(abs(l-r),abs(u-d))*600./scale);
  float diffuse=max(0.,dot(n,sun));
  float shadow=1.;
  float t=stepSize*1.6;
  for (int i=0;i<34;i++){
    vec2 p=vUv+sun.xz*t;
    if(min(p.x,p.y)<0. || max(p.x,p.y)>1. || shadow<=0.) break;
    float horizon=(height(p)-h-.24*stepSize)/t;
    shadow=min(shadow,smoothstep(-.05,.08,sun.y-horizon));
    t=t*1.123+stepSize*1.05;
  }
  float detail=hash(floor((vUv+vec2(.13,h)) * 2100.))-.5;
  float sky=.52+.48*n.y;
  vec3 ambient=vec3(.113,.163,.241)*sky*occ;
  if(terrainTheme>4.5){
    vec3 bounce=terrainTheme==6.?vec3(.122,.064,.043):terrainTheme==8.?vec3(.27,.16,.08):vec3(.052,.067,.083);
    ambient+=bounce*(1.-n.y)*occ;
  }
  vec3 sunColor=vec3(1.43,1.236,.977);
  vec3 c=base*base*(ambient + sunColor*diffuse*shadow*occ
    +vec3(.079,.067,.057)*(1.-n.y));
  c=sqrt(c)* (1.+detail*.125);
  if(terrainTheme==4. && n.y<.85){
    float z=world.y/scale;
    float seam=grain(vec2(dot(world.xz,vec2(13.,6.)),z*190.));
    float face=grain(world.xz*430.+z*vec2(6.,15.));
    float flint=sin(z*370.+4.*grain(vUv*9.)+.52*seam);
    c*=1.+(1.-smoothstep(.48,.85,n.y))*(.14*(seam-.5)+.19*(face-.5)-.085*smoothstep(.84,.99,flint));
  }
  vec4 water=texture2D(waterMap,vUv);
  float cover=max(water.r,water.g);
  if(cover>0.) {
    float depth=water.b;
    vec3 stream=mix(vec3(.32,.68,.94),vec3(.085,.42,.67),depth);
    if(terrainTheme==6.)stream=mix(vec3(.32,.65,.63),vec3(.071,.35,.4),depth);
    vec3 basin=mix(vec3(.22,.58,.67),vec3(.075,.32,.49),depth);
    vec3 tint=mix(stream,basin,water.g);
    vec3 toEye=normalize(isOrthographic ? vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]) : cameraPosition-world);
    float sheen=pow(1.-clamp(toEye.y,0.,1.),4.);
    float sparkle=pow(max(0.,dot(reflect(-sun,vec3(0.,1.,0.)),toEye)),90.);
    tint=tint*(.62+.38*shadow+.05*detail)+sheen*vec3(.25,.32,.4)+sparkle*shadow*.5;
    c=mix(c,tint,smoothstep(.04,.90,cover));
  }
  if(showOverlay<.5 && water.a>0.) {
    // Interpolated coverage alone stretches the foam up steep cliff triangles.
    float shoreline=1.-smoothstep(.25,3.8,world.y*1200./scale-seaLevel);
    c=mix(c,seaColor(vUv,water,shadow),smoothstep(.16,.76,water.a)*shoreline);
  }
  if(showOverlay>.5) {
    float luma=dot(c,vec3(.21,.72,.07));
    c=mix(vec3(luma*.66),vec3(1.,.34,.075)*(.64+.7*luma),water.a);
  }
  float aerial=clamp(.042*(.5-world.z-.35*world.x),0.,.07);
  gl_FragColor=vec4(mix(c,vec3(.59,.68,.77),aerial),1.);
}
