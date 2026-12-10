shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never;

uniform vec4 ring_color : source_color = vec4(0.51, 0.91, 0.73, 0.85);
uniform float thickness = 0.09;

void fragment() {
	vec2 p = (UV - 0.5) * 2.0;
	float r = length(p);
	float outer = 0.96;
	float inner = outer - thickness;
	float band = smoothstep(inner - 0.025, inner, r) * smoothstep(outer + 0.02, outer, r);
	if (band < 0.01) {
		discard;
	}
	ALBEDO = ring_color.rgb;
	ALPHA = band * ring_color.a;
}
