shader_type spatial;
render_mode unshaded, cull_disabled, blend_add, depth_draw_never;

uniform vec4 ring_color : source_color = vec4(0.4, 0.9, 0.7, 1.0);
uniform float progress = 0.0;
uniform float inner_radius = 0.65;

void fragment() {
	vec2 p = (UV - 0.5) * 2.0;
	float r = length(p);
	if (r > 1.0) {
		discard;
	}
	float band = smoothstep(inner_radius - 0.05, inner_radius, r) * smoothstep(1.0, 0.92, r);
	float fill = smoothstep(1.0, 0.35, r) * 0.08;
	float fade = (1.0 - progress) * 0.55;
	float intensity = (band + fill) * fade;
	ALBEDO = ring_color.rgb;
	EMISSION = ring_color.rgb * band * 0.35;
	ALPHA = clamp(intensity * ring_color.a, 0.0, 0.75);
}
