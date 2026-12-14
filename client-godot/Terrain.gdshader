shader_type spatial;
render_mode cull_disabled;

varying vec3 world_pos;

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
		mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
		f.y
	);
}

float fbm(vec2 p) {
	float v = 0.0;
	float a = 0.5;
	for (int i = 0; i < 3; i++) {
		v += a * noise(p);
		p *= 2.05;
		a *= 0.5;
	}
	return v;
}

void vertex() {
	world_pos = VERTEX;
}

void fragment() {
	// Staggered weathered stone flagstones with subtle depth relief
	vec2 tile_scale = vec2(1.0 / 1.10, 1.0 / 0.85);
	vec2 p = world_pos.xz * tile_scale;
	float row = floor(p.y);
	p.x += mod(row, 2.0) * 0.44;
	vec2 cell = floor(p);
	vec2 f = fract(p);

	float rnd = hash(cell);
	float rnd2 = hash(cell + vec2(19.3, 7.1));

	// Mortar gaps and sculpted top-left bevel + bottom-right shadow
	vec2 edge = min(f, 1.0 - f);
	float mortar = smoothstep(0.025, 0.065, min(edge.x * 1.05, edge.y * 0.85));
	float bevel_hi = smoothstep(0.11, 0.03, f.y) * smoothstep(0.03, 0.10, f.x) * smoothstep(0.03, 0.10, 1.0 - f.x);
	float bevel_lo = smoothstep(0.88, 0.97, f.y) * smoothstep(0.03, 0.10, f.x) * smoothstep(0.03, 0.10, 1.0 - f.x);

	// Multi-scale stone grain, dust, and cracks
	float grain = fbm(world_pos.xz * 3.8);
	float macro = fbm(world_pos.xz * 0.28);
	float crack = 1.0 - smoothstep(0.0, 0.032, abs(noise(world_pos.xz * 2.2 + rnd * 5.0) - 0.5)) * step(0.78, rnd2);

	vec3 mortar_col = vec3(0.065, 0.082, 0.078);
	vec3 stone_warm = vec3(0.225, 0.232, 0.195);
	vec3 stone_cool = vec3(0.155, 0.188, 0.175);
	vec3 stone = mix(stone_cool, stone_warm, rnd * 0.65 + macro * 0.35);
	stone += vec3(0.065, 0.065, 0.050) * bevel_hi;
	stone -= vec3(0.045, 0.045, 0.040) * bevel_lo;
	stone *= mix(0.84, 1.12, grain);
	stone = mix(mortar_col, stone, crack);

	// Subtle worn sandy arena dust in the center combat ring
	float center_dist = length(world_pos.xz - vec2(0.0, 8.0));
	float arena_dust = (1.0 - smoothstep(4.0, 22.0, center_dist)) * smoothstep(0.35, 0.78, macro);
	stone = mix(stone, vec3(0.25, 0.235, 0.185), arena_dust * 0.28);

	vec3 tile_col = mix(mortar_col, stone, mortar);

	// Blend outer terrain / cliffs naturally with mossy earth and grass
	float in_arena = 1.0 - smoothstep(23.0, 30.0, max(abs(world_pos.x), abs(world_pos.z + 11.0)));
	float duel_zone = 1.0 - smoothstep(13.5, 19.0, length(world_pos.xz - vec2(0.0, 33.75)));
	float paved = clamp(max(in_arena, duel_zone), 0.0, 1.0);
	float moss = smoothstep(0.30, 0.80, fbm(world_pos.xz * 0.65));
	vec3 outer_col = mix(vec3(0.095, 0.145, 0.092), vec3(0.165, 0.190, 0.120), moss);
	// Creeping moss into mortar seams near arena edges
	float edge_moss = (1.0 - mortar) * (1.0 - smoothstep(14.0, 26.0, center_dist)) * 0.4;
	tile_col = mix(tile_col, vec3(0.11, 0.16, 0.10), edge_moss);

	vec3 base = mix(outer_col, tile_col, mix(0.35, 1.0, paved));
	ALBEDO = base * mix(0.90, 1.14, COLOR.g);
	ROUGHNESS = mix(0.94, 0.78, paved * mortar * (0.7 + 0.3 * grain));
	SPECULAR = mix(0.12, 0.26, paved * mortar);
}
