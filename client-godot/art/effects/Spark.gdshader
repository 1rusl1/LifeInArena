shader_type spatial;
render_mode unshaded, cull_disabled, blend_add, depth_draw_never;
uniform vec4 tint : source_color = vec4(1.0,0.7,0.3,1.0);
void vertex() {
	MODELVIEW_MATRIX=VIEW_MATRIX*mat4(INV_VIEW_MATRIX[0],INV_VIEW_MATRIX[1],INV_VIEW_MATRIX[2],MODEL_MATRIX[3]);
	VERTEX*=length(MODEL_MATRIX[0].xyz);
}
void fragment() {
	vec2 centered=(UV-0.5)*2.0;
	float radius=dot(centered,centered);
	float halo=pow(max(0.0,1.0-radius),2.0);
	ALBEDO=mix(tint.rgb,vec3(1.0),halo*0.4);
	EMISSION=tint.rgb*halo*2.0;
	ALPHA=halo*tint.a;
}
