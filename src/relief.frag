uniform sampler2D heights;
uniform sampler2D colors;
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
  vec3 base=texture2D(colors,vUv).rgb;
  float detail=hash(floor((vUv+vec2(.13,h)) * 2100.))-.5;
  float sky=.52+.48*n.y;
  vec3 ambient=vec3(.113,.163,.241)*sky*occ;
  vec3 sunColor=vec3(1.43,1.236,.977);
  vec3 c=base*base*(ambient + sunColor*diffuse*shadow*occ
    +vec3(.079,.067,.057)*(1.-n.y));
  c=sqrt(c)* (1.+detail*.125);
  float aerial=clamp(.042*(.5-world.z-.35*world.x),0.,.07);
  gl_FragColor=vec4(mix(c,vec3(.59,.68,.77),aerial),1.);
}
