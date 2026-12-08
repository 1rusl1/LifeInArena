shader_type spatial;
render_mode cull_disabled;
uniform sampler2D atlas : filter_linear;
uniform vec4 accent : source_color;
uniform bool hair = false;
uniform bool dark_suit = false;

void fragment() {
	vec3 texel = texture(atlas, UV).rgb;
	vec3 linear_rgb = pow(texel, vec3(2.2));
	float shade = dot(texel, vec3(0.30, 0.59, 0.11));
	bool hair_color = texel.r > texel.g * 1.3 && texel.r < 0.85 && texel.r > 0.23;
	bool clothing = dark_suit ? texel.g > texel.r * 1.15 || hair_color : texel.b > texel.r * 1.12;
	if (hair ? hair_color : clothing) {
		linear_rgb = accent.rgb * (0.50 + shade);
	}
	ALBEDO = linear_rgb;
	ROUGHNESS = 0.88;
}
