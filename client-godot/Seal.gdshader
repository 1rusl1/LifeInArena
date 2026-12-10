shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never;

void fragment() {
	vec2 p = (UV - 0.5) * 2.0;
	float r = length(p);
	if (r > 0.99) {
		discard;
	}
	float angle = atan(p.y, p.x);

	vec3 gold = vec3(0.73, 0.63, 0.37);
	vec3 teal = vec3(0.38, 0.68, 0.60);
	vec3 glow = vec3(0.46, 0.84, 0.74);

	vec3 col = vec3(0.08, 0.18, 0.17);
	float alpha = 0.56 * smoothstep(0.99, 0.94, r);

	// Concentric rings
	float ring1 = smoothstep(0.022, 0.005, abs(r - 0.955));
	float ring2 = smoothstep(0.016, 0.004, abs(r - 0.922));
	float ring3 = smoothstep(0.018, 0.004, abs(r - 0.805));
	float ring4 = smoothstep(0.016, 0.004, abs(r - 0.770));
	float ring5 = smoothstep(0.018, 0.004, abs(r - 0.485));
	float ring6 = smoothstep(0.016, 0.004, abs(r - 0.195));

	// 8-pointed compass star
	float sector = mod(angle + 3.14159265, 0.78539816) - 0.39269908;
	float star_r = 0.76 / (cos(sector) + 1.85 * abs(sin(sector)));
	float star_fill = step(r, star_r) * step(0.195, r);
	float star_edge = smoothstep(0.022, 0.005, abs(r - star_r)) * step(0.195, r);
	float octant = floor(mod((angle + 3.14159265) / 0.78539816, 8.0));
	vec3 star_col = mod(octant, 2.0) < 0.5 ? vec3(0.26, 0.48, 0.44) : vec3(0.49, 0.51, 0.36);

	// Outer rune ticks (32 segments)
	float tick_ang = abs(mod(angle + 3.14159265, 0.19634954) - 0.09817477);
	float tick = smoothstep(0.026, 0.008, tick_ang) * step(0.83, r) * step(r, 0.905);
	float tick_major = step(0.5, mod(floor((angle + 3.14159265) / 0.19634954), 4.0));

	// Center diamond
	float diamond = abs(p.x) * 1.45 + abs(p.y) * 0.95;
	float center_gem = smoothstep(0.165, 0.135, diamond);

	col = mix(col, star_col, star_fill * 0.88);
	alpha = max(alpha, star_fill * 0.86);

	col = mix(col, glow, center_gem);
	alpha = max(alpha, center_gem * 0.92);

	float gold_lines = max(max(ring1, ring3), max(ring5, max(ring6, star_edge)));
	float teal_lines = max(ring2, ring4);

	col = mix(col, gold, gold_lines);
	col = mix(col, teal, teal_lines);
	col = mix(col, mix(glow, vec3(0.75, 0.72, 0.54), tick_major), tick * 0.85);

	alpha = max(alpha, max(gold_lines, max(teal_lines, tick)) * 0.92);
	ALBEDO = col;
	ALPHA = clamp(alpha, 0.0, 0.92);
}
