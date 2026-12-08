shader_type particles;

uniform bool planar_fan = false;
uniform float radius = 0.15;
uniform float spread_degrees = 90.0;
uniform float speed_min = 0.7;
uniform float speed_max = 1.5;
uniform vec3 gravity = vec3(0.0, -1.6, 0.0);

float random_value(inout uint seed) {
	seed = seed * 1664525u + 1013904223u;
	return float(seed >> 8u) / 16777216.0;
}

void start() {
	uint seed = RANDOM_SEED ^ ((NUMBER + 1u) * 2654435761u);
	float azimuth = random_value(seed) * TAU;
	float elevation = mix(cos(radians(spread_degrees)), 1.0, random_value(seed));
	float radial = sqrt(max(0.0, 1.0 - elevation * elevation));
	vec3 direction = vec3(radial * cos(azimuth), elevation, radial * sin(azimuth));
	if (planar_fan) {
		float angle = (random_value(seed) * 2.0 - 1.0) * radians(spread_degrees);
		direction = normalize(vec3(cos(angle), 0.06 + 0.14 * random_value(seed), sin(angle)));
	}
	float size = mix(0.55, 1.3, random_value(seed));
	float distance_from_origin = radius * pow(random_value(seed), 1.0 / 3.0);
	mat4 pose = mat4(vec4(size, 0.0, 0.0, 0.0), vec4(0.0, size, 0.0, 0.0),
			vec4(0.0, 0.0, size, 0.0), vec4(direction * distance_from_origin, 1.0));
	TRANSFORM = EMISSION_TRANSFORM * pose;
	VELOCITY = mat3(EMISSION_TRANSFORM) * direction * mix(speed_min, speed_max, random_value(seed));
}

void process() {
	VELOCITY += gravity * DELTA;
}
