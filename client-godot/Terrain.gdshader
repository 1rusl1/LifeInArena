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

void vertex() {
	world_pos = VERTEX;
}

void fragment() {
	// Staggered stone flagstones matching 0.1.0 arena floor
	vec2 tile_scale = vec2(1.0 / 1.05, 1.0 / 0.80);
	vec2 p = world_pos.xz * tile_scale;
	float row = floor(p.y);
	p.x += mod(row, 2.0) * 0.42;
	vec2 cell = floor(p);
	vec2 f = fract(p);

	float rnd = hash(cell);
	float rnd2 = hash(cell + vec2(19.3, 7.1));

	// Mortar gaps and subtle top/left bevel highlight
	vec2 edge = min(f, 1.0 - f);
	float mortar = smoothstep(0.024, 0.058, min(edge.x * 1.05, edge.y * 0.85));
	float bevel = smoothstep(0.09, 0.03, f.y) * smoothstep(0.02, 0.08, f.x) * smoothstep(0.02, 0.08, 1.0 - f.x);

	// Stone grain and cracks
	float grain = noise(world_pos.xz * 4.5) * 0.6 + noise(world_pos.xz * 14.0) * 0.4;
	float crack = 1.0 - smoothstep(0.0, 0.035, abs(noise(world_pos.xz * 2.1 + rnd * 5.0) - 0.5)) * step(0.80, rnd2);

	vec3 mortar_col = vec3(0.072, 0.092, 0.088);
	vec3 stone_a = vec3(0.145, 0.175, 0.160);
	vec3 stone_b = vec3(0.195, 0.222, 0.192);
	vec3 stone = mix(stone_a, stone_b, rnd * 0.75 + grain * 0.25);
	stone += vec3(0.045, 0.050, 0.038) * bevel;
	stone *= mix(0.84, 1.06, grain);
	stone = mix(mortar_col, stone, crack);

	vec3 tile_col = mix(mortar_col, stone, mortar);

	// Blend outer terrain / cliffs naturally with mossy stone
	float in_arena = 1.0 - smoothstep(23.0, 30.0, max(abs(world_pos.x), abs(world_pos.z + 11.0)));
	float duel_zone = 1.0 - smoothstep(13.5, 19.0, length(world_pos.xz - vec2(0.0, 33.75)));
	float paved = clamp(max(in_arena, duel_zone), 0.0, 1.0);
	float moss = smoothstep(0.35, 0.82, noise(world_pos.xz * 0.55) * 0.65 + noise(world_pos.xz * 2.2) * 0.35);
	vec3 outer_col = mix(vec3(0.085, 0.125, 0.085), vec3(0.145, 0.165, 0.110), moss);

	vec3 base = mix(outer_col, tile_col, mix(0.38, 1.0, paved));
	ALBEDO = base * mix(0.88, 1.12, COLOR.g);
	ROUGHNESS = mix(0.95, 0.86, paved * mortar);
}
