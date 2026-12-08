shader_type spatial;
render_mode cull_disabled;
varying vec2 world_uv;
float hash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p) {
	vec2 i=floor(p), f=fract(p);
	f=f*f*(3.0-2.0*f);
	return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0)),f.x),f.y);
}
void vertex() { world_uv=VERTEX.xz; }
void fragment() {
	float patches=noise(world_uv*0.8)*0.55+noise(world_uv*2.7)*0.3+noise(world_uv*12.0)*0.15;
	vec3 grass=mix(vec3(0.062,0.093,0.054),vec3(0.158,0.180,0.094),smoothstep(0.25,0.78,patches));
	float path=1.0-smoothstep(0.10,0.39,abs(noise(world_uv*0.11)-0.58)*2.5);
	vec3 stone=mix(vec3(0.12,0.125,0.096),vec3(0.26,0.244,0.18),patches);
	ALBEDO=mix(grass,stone,path*0.72)*mix(0.86,1.14,COLOR.g);
	ROUGHNESS=0.93;
}
