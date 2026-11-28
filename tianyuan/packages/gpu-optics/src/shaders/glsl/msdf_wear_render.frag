#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp sampler2DArray;
precision highp sampler2D;
in vec2 screen_uv;
layout(location=0) out vec4 color;
uniform sampler2DArray atlas;
uniform usampler2D cells;
uniform usampler2D wear_cells;
uniform sampler2D paper_ink;
uniform usampler2D glyph_lut;
uint lut_word(int address){
 int word=address/4;int texel=word/4;int component=word%4;
 uvec4 value=texelFetch(glyph_lut,ivec2(texel%8192,texel/8192),0);
 return component==0?value.x:component==1?value.y:component==2?value.z:value.w;
}
uvec2 glyph_mapping(int glyph){
 int address=64+glyph*224;
 uint layer=(lut_word(address+8)>>0)&255u;
 uint atlas_index=lut_word(address+12)&65535u;
 return uvec2(layer,atlas_index);
}
uniform float polarity;
uniform float wear_scale;
// Round 12 pressure-driven acoustic wear: the same field the WebGPU sidecar
// consumes, uploaded per frame instead of being baked into a fixed texture.
uniform sampler2D acoustic_pressure;
uniform ivec2 acoustic_grid;
uniform float wear_coc_t;
uniform float wear_envelope;
uniform float wear_intensity;
uniform float wear_threshold;
uniform float wear_pixel_size;
uniform uint wear_salt;
// 1 renders the bare scratch value instead of the composed frame, so the
// WebGL2 fallback can read the same numbers the WebGPU sidecar produces.
uniform float scratch_mask_mode;
uint wear_hash32(uint a,uint b,uint salt){
 uint h=(a*0x27d4eb2du)^(b*0x165667b1u)^(salt*0x9e3779b1u);
 h=h^(h>>15u);h=h*0x85ebca6bu;h=h^(h>>13u);h=h*0xc2b2ae35u;h=h^(h>>16u);return h;
}
float wear_hash_unit(uint a,uint b,uint salt){return float(wear_hash32(a,b,salt))/4294967295.0;}
float wear_bell(float distance,float pixelSize){float sigma=max(1e-6,pixelSize*0.09);float t=distance/sigma;return exp(-2.0*t*t);}
float wear_crack_distance(uint seed,uint direction,float localX,float localY){
 float angle=wear_hash_unit(seed,direction,0x85ebca6bu)*6.28318530718;
 float offset=(wear_hash_unit(seed,direction,0x27d4eb2du)-0.5)*0.6;
 float nx=-sin(angle);float ny=cos(angle);
 return abs(localX*nx+localY*ny+offset);
}
float wear_scratch(uint sx,uint sy,float pressure){
 float magnitude=abs(pressure)+wear_envelope*0.05;
 if(magnitude<wear_threshold)return 0.0;
 uint seed=wear_hash32(sx,sy,wear_salt);
 float localX=(float(sx&7u)-3.5)*wear_pixel_size;
 float localY=(float(sy&15u)-7.5)*wear_pixel_size;
 float best=0.0;
 for(uint d=0u;d<4u;d=d+1u){
  float value=wear_bell(wear_crack_distance(seed,d,localX,localY),wear_pixel_size);
  best=max(best,value);
 }
 float gain=min(1.0,log2(1.0+magnitude*4096.0)*0.2);
 return best*gain*wear_intensity*(1.0-clamp(wear_coc_t,0.0,1.0));
}
float median3(vec3 rgb){return max(min(rgb.r,rgb.g),min(max(rgb.r,rgb.g),rgb.b));}
float hash3(vec3 point){
 vec3 p=fract(point*vec3(0.1031,0.1030,0.0973));
 p+=dot(p,p.yxz+33.33);
 return fract((p.x+p.y)*p.z);
}
float value_noise(vec3 p){
 vec3 cell=floor(p),f=fract(p),u=f*f*(3.0-2.0*f);float result=0.0;
 for(int z=0;z<2;z++)for(int y=0;y<2;y++)for(int x=0;x<2;x++){
  vec3 o=vec3(x,y,z);float weight=mix(1.0-u.x,u.x,o.x)*mix(1.0-u.y,u.y,o.y)*mix(1.0-u.z,u.z,o.z);result+=weight*hash3(cell+o);
 }
 return result;
}
float fbm3(vec3 p){float result=0.0,amplitude=0.5;for(int octave=0;octave<3;octave++){result+=amplitude*value_noise(p);p*=2.03;amplitude*=0.5;}return result/0.875;}
vec2 cell_hash(vec2 point,float seed){
 vec3 p3=fract(vec3(point.x,point.y,seed)*vec3(0.1031,0.1030,0.0973));
 p3+=dot(p3,p3.yzx+33.33);
 return fract((p3.xx+p3.yz)*p3.zy);
}
float voronoi_edge_distance(vec2 point,float seed){
 vec2 cell=floor(point),local=fract(point);float nearest=10.0,second=10.0;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
  vec2 offset=vec2(x,y),feature=offset+cell_hash(cell+offset,seed);vec2 diff=feature-local;float dist=dot(diff,diff);
  if(dist<nearest){second=nearest;nearest=dist;}else if(dist<second)second=dist;
 }
 return (sqrt(second)-sqrt(nearest))*0.5;
}
void main(){
 vec2 cell_position=clamp(screen_uv,vec2(0.0),vec2(0.999999))*vec2(256.0,128.0);
 ivec2 cell=ivec2(min(vec2(255.0,127.0),floor(cell_position)));
 uvec4 cell_data=texelFetch(cells,ivec2(cell.x,cell.y),0);
 uint glyph=cell_data.r;
 uvec2 mapping=glyph_mapping(int(glyph));uint layer=mapping.x;uint atlas_index=mapping.y;
 vec2 local=fract(cell_position);
 vec2 zoom_local=glyph<384u?vec2(0.34+local.x*0.32,0.25+local.y*0.50):vec2(0.24+local.x*0.52,0.22+local.y*0.56);
 vec2 atlas_uv=(vec2(atlas_index%16u,atlas_index/16u)+clamp(zoom_local,vec2(0.01),vec2(0.99)))/vec2(16.0,40.0);
 vec3 msdf=textureLod(atlas,vec3(atlas_uv,float(layer)),0.0).rgb;
 float sd=median3(msdf)-0.5;
 uvec2 wear_data=texelFetch(wear_cells,ivec2(cell.x,cell.y),0).xy;
 float wear=float(wear_data.x)/65535.0*wear_scale;
 uint seed_u32=wear_data.y==0u?cell_data.z:wear_data.y;
 float seed=float(seed_u32&65535u)*(37.0/65535.0);
 float worn=sd;
 // Beyond the maximum 0.18+0.14 noise amplitude no pixel can cross the zero isosurface.
 if(wear>0.0&&abs(sd)<=wear*0.32){float erosion=0.18*fbm3(vec3(local*11.0,seed));float crack=0.14*smoothstep(0.08,0.0,voronoi_edge_distance(local*4.5,seed));worn=sd-wear*(erosion+crack);}
 float coverage=clamp(worn/clamp(fwidth(worn)*0.80,0.032,0.15)+0.64,0.0,1.0);
 vec3 pigment=texture(paper_ink,screen_uv).rgb;
 vec3 background=mix(vec3(0.87,0.82,0.69),vec3(0.008,0.011,0.012),clamp(polarity,0.0,1.0));
 vec3 foreground=mix(vec3(0.015,0.012,0.009),vec3(0.94,0.91,0.82),clamp(polarity,0.0,1.0));
 vec3 out_rgb=mix(background*pigment,foreground*pigment,coverage);
 // Round 12 acoustic scratch: a fine cinnabar hairline on top of the stroke.
 int gx=min(acoustic_grid.x-1,(cell.x*acoustic_grid.x)/256);
 int gy=min(acoustic_grid.y-1,(cell.y*acoustic_grid.y)/128);
 float pressure=texelFetch(acoustic_pressure,ivec2(gx,gy),0).r;
 float scratch=wear_scratch(uint(cell.x),uint(cell.y),pressure);
 if(scratch_mask_mode>0.5){color=vec4(scratch,0.0,0.0,1.0);return;}
 out_rgb=mix(out_rgb,vec3(0.74,0.15,0.11),clamp(scratch,0.0,1.0)*coverage);
 color=vec4(out_rgb,1.0);
}
