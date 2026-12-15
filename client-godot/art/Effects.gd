extends Node3D

var pool: Array[GPUParticles3D] = []
var templates := {}
var tinted := {}
var projectile_mesh: SphereMesh
var halo_mesh: QuadMesh
var ring_mesh: QuadMesh
var shockwave_shader := preload("res://art/effects/Shockwave.gdshader")
var cursor := 0
var last_event := -1
var recent_skill_ms := {}

const ELEMENT_COLORS := {
	"fire": Color("#ff6a33"),
	"heal": Color("#6fe89a"),
	"motherHeal": Color("#66e997"),
	"ice": Color("#70d6ff"),
	"lightning": Color("#8ce4ff"),
	"wave": Color("#f5c26b"),
	"poison": Color("#8be04a"),
	"dark": Color("#7b5c9e"),
	"dash": Color("#7ae8d4"),
	"shield": Color("#f0c869"),
	"ponoAura": Color("#9bc53d"),
	"phone": Color("#f5b952"),
	"busCharge": Color("#f2a944"),
	"busHit": Color("#e8743b"),
	"busSlam": Color("#f5c258"),
	"cleave": Color("#ff6b7d"),
	"arcane": Color("#7fa6ff"),
}

func _ready() -> void:
	var index = JSON.parse_string(FileAccess.get_file_as_string("res://art/effects/index.json"))
	for id in index:
		var template: GPUParticles3D = load("res://art/effects/" + id + ".tscn").instantiate()
		templates[id] = [template.process_material, template.draw_pass_1, template.amount, template.lifetime]
		template.free()
	for i in 48:
		var emitter := GPUParticles3D.new()
		emitter.emitting = false
		emitter.one_shot = true
		emitter.explosiveness = 0.85
		emitter.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(emitter)
		pool.append(emitter)
	ring_mesh = QuadMesh.new()
	ring_mesh.size = Vector2(2.0, 2.0)

func _effect_color(id: String, color_key: String, tint: String) -> Color:
	if Color.html_is_valid(tint):
		return Color(tint)
	if ELEMENT_COLORS.has(color_key):
		return ELEMENT_COLORS[color_key]
	if templates.has(id):
		var mesh: PrimitiveMesh = templates[id][1]
		if mesh and mesh.material is ShaderMaterial:
			var param = mesh.material.get_shader_parameter("aura_tint" if id == "TZ03" else "tint")
			if param is Color:
				return param
	return Color("#82cae1")

func emit_ring(where: Vector3, color: Color, start_scale := 0.35, end_scale := 2.2, duration := 0.55, inner := 0.70) -> void:
	var mesh := MeshInstance3D.new()
	mesh.mesh = ring_mesh
	mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := ShaderMaterial.new()
	mat.shader = shockwave_shader
	mat.set_shader_parameter("ring_color", color)
	mat.set_shader_parameter("progress", 0.0)
	mat.set_shader_parameter("inner_radius", inner)
	mesh.material_override = mat
	mesh.position = where + Vector3.UP * 0.05
	mesh.rotation.x = -PI * 0.5
	mesh.scale = Vector3.ONE * start_scale
	add_child(mesh)
	var tw := mesh.create_tween()
	tw.set_parallel(true)
	tw.tween_property(mesh, "scale", Vector3.ONE * end_scale, duration).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_method(func(v: float):
		if is_instance_valid(mat):
			mat.set_shader_parameter("progress", v)
	, 0.0, 1.0, duration)
	tw.chain().tween_callback(mesh.queue_free)

func emit_click(world_pos: Vector3, is_attack := false) -> void:
	var col := Color("#f07649") if is_attack else Color("#82e9ba")
	emit_ring(world_pos, col, 0.22, 0.72 if is_attack else 0.62, 0.34, 0.78)

func emit_cast_ping(world_pos: Vector3) -> void:
	emit_ring(world_pos, Color("#7ae4f5"), 0.20, 0.85, 0.32, 0.76)

func emit_pillar(where: Vector3, color: Color, height := 2.4, radius := 0.42, duration := 0.45) -> void:
	var pillar := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = radius * 0.55
	cyl.bottom_radius = radius
	cyl.height = height
	cyl.radial_segments = 12
	pillar.mesh = cyl
	pillar.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	mat.albedo_color = Color(color.r, color.g, color.b, 0.55)
	pillar.material_override = mat
	pillar.position = where + Vector3.UP * (height * 0.5)
	add_child(pillar)
	var tw := pillar.create_tween()
	tw.set_parallel(true)
	tw.tween_property(pillar, "scale", Vector3(1.5, 1.18, 1.5), duration)
	tw.tween_property(mat, "albedo_color:a", 0.0, duration)
	tw.chain().tween_callback(pillar.queue_free)

func emit_hit_tick(where: Vector3, color: Color) -> void:
	var ground := Vector3(where.x, where.y - 0.35, where.z)
	emit_ring(ground, color, 0.14, 0.62, 0.22, 0.72)

func emit_dash_trail(where: Vector3, heading: float, color: Color, length := 6.5) -> void:
	var ground := Vector3(where.x, where.y - 0.30, where.z)
	var forward := Vector3(cos(heading), 0.0, -sin(heading))
	var strip := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = Vector3(1.15, 0.04, length)
	strip.mesh = box
	strip.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	mat.albedo_color = Color(color.r, color.g, color.b, 0.44)
	strip.material_override = mat
	add_child(strip)
	strip.position = ground + forward * (length * 0.45) + Vector3.UP * 0.05
	strip.rotation.y = heading - PI * 0.5
	var tw := strip.create_tween()
	tw.tween_property(mat, "albedo_color:a", 0.0, 0.52)
	tw.tween_callback(strip.queue_free)

func emit_skill(id: String, where: Vector3, tint := "", heading := 0.0, color_key := "") -> void:
	var col := _effect_color(id, color_key, tint)
	var ground := Vector3(where.x, where.y - 0.35, where.z)
	# Crisp circular cleave for Antokha W (radius 220 -> 2.75 units), no particle spam
	if color_key == "cleave" or id == "AV02":
		emit_ring(ground, col, 0.45, 2.75, 0.26, 0.80)
		return
	# Latfullin Q: distinct one-shot dark splash of radius 280 (3.5 units), not a lingering zone
	if id == "LN01":
		emit_ring(ground, Color("#57416e"), 0.35, 3.5, 0.42, 0.62)
		emit_ring(ground, Color("#291f30"), 0.20, 2.6, 0.34, 0.45)
		_emit_rising_motes(ground, Color("#735a8c"), 5)
		return
	# Khalyapov Q/R dash trail & compact hit marks (eliminates blinding white cloud)
	if color_key == "busHit" and id in ["KH01", "KH04"]:
		emit_hit_tick(where, col)
		return
	if color_key == "busCharge":
		emit_ring(ground, col, 0.32, 1.85, 0.34, 0.76)
		emit_dash_trail(where, heading, col, 6.2 if id == "KH01" else 8.2)
		return
	if not templates.has(id):
		return
	var preset: Array = templates[id]
	var emitter := pool[cursor]
	cursor = (cursor + 1) % pool.size()
	emitter.emitting = false
	emitter.position = where
	emitter.rotation.y = heading
	emitter.process_material = preset[0]
	var mesh: PrimitiveMesh = preset[1]
	if Color.html_is_valid(tint):
		var key := id + tint
		if not tinted.has(key):
			var copy := mesh.duplicate() as PrimitiveMesh
			var mat := mesh.material.duplicate() as ShaderMaterial
			mat.set_shader_parameter("aura_tint" if id == "TZ03" else "tint", Color(tint))
			copy.material = mat
			tinted[key] = copy
		mesh = tinted[key]
	emitter.draw_pass_1 = mesh
	emitter.amount = mini(int(preset[2]), 24)
	emitter.lifetime = minf(float(preset[3]), 0.75)
	emitter.scale = Vector3.ONE
	emitter.restart()

	if id == "KH03" or color_key == "busSlam":
		emit_ring(ground, col, 0.45, 4.2, 0.52, 0.70)
		emit_ring(ground, Color("#ffe39a"), 0.25, 2.6, 0.40, 0.80)
	elif id == "SL04":
		emit_ring(ground, Color("#ffd470"), 0.35, 5.25, 0.58, 0.82)
		emit_ring(ground, Color("#7ae4f5"), 0.20, 3.2, 0.42, 0.86)
	elif color_key == "lightning":
		_emit_lightning(ground, col)
	elif color_key == "ice":
		_emit_ice_burst(ground, col)
	elif color_key == "fire":
		emit_ring(ground, col, 0.35, 2.3, 0.45, 0.68)
		emit_pillar(ground, Color("#ffae4a"), 2.0, 0.45, 0.36)
	elif color_key == "wave":
		_emit_wave(ground, heading, col)
	elif color_key in ["poison", "dark"]:
		emit_ring(ground, col, 0.25, 2.2, 0.52, 0.64)
		_emit_rising_motes(ground, col, 6)
	elif color_key == "dash":
		emit_ring(ground, col, 0.30, 1.8, 0.34, 0.76)
	else:
		emit_ring(ground, col, 0.28, 1.45, 0.42, 0.78)
	if color_key in ["heal", "motherHeal", "shield"] or id in ["A01G", "A0G4", "A02I", "TZ02", "TZ03", "PS02", "PS03", "A01J", "KH02", "LN03"]:
		emit_pillar(ground, col, 1.8, 0.36, 0.42)

func _emit_lightning(ground: Vector3, col: Color) -> void:
	emit_ring(ground, col, 0.22, 1.9, 0.36, 0.72)
	var prev := ground + Vector3(0.0, 4.2, 0.0)
	for seg in 5:
		var t := float(seg + 1) / 5.0
		var next := ground.lerp(ground + Vector3(0.0, 4.2, 0.0), 1.0 - t)
		if seg < 4:
			next.x += randf_range(-0.35, 0.35)
			next.z += randf_range(-0.35, 0.35)
		var delta := next - prev
		var bolt := MeshInstance3D.new()
		var cyl := CylinderMesh.new()
		cyl.top_radius = 0.055
		cyl.bottom_radius = 0.055
		cyl.height = maxf(0.1, delta.length())
		cyl.radial_segments = 6
		bolt.mesh = cyl
		bolt.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var mat := StandardMaterial3D.new()
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		mat.albedo_color = Color(col.r, col.g, col.b, 0.95)
		bolt.material_override = mat
		add_child(bolt)
		bolt.position = (prev + next) * 0.5
		if delta.length_squared() > 0.001:
			var dir := delta.normalized()
			if absf(dir.dot(Vector3.UP)) < 0.999:
				bolt.basis = Basis(Quaternion(Vector3.UP, dir))
		var tw := bolt.create_tween()
		tw.tween_property(mat, "albedo_color:a", 0.0, 0.24)
		tw.tween_callback(bolt.queue_free)
		prev = next

func _emit_ice_burst(ground: Vector3, col: Color) -> void:
	emit_ring(ground, col, 0.28, 2.3, 0.52, 0.68)
	for i in 6:
		var ang := TAU * float(i) / 6.0 + randf_range(-0.18, 0.18)
		var shard := MeshInstance3D.new()
		var cyl := CylinderMesh.new()
		cyl.top_radius = 0.0
		cyl.bottom_radius = 0.16
		cyl.height = 0.95
		cyl.radial_segments = 5
		shard.mesh = cyl
		shard.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var mat := StandardMaterial3D.new()
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.albedo_color = Color(col.r, col.g, col.b, 0.85)
		shard.material_override = mat
		add_child(shard)
		var offset := Vector3(cos(ang), 0.0, sin(ang)) * 0.85
		shard.position = ground + offset + Vector3.UP * 0.15
		shard.rotation = Vector3(sin(ang) * 0.35, -ang, -cos(ang) * 0.35)
		shard.scale = Vector3(0.4, 0.1, 0.4)
		var tw := shard.create_tween()
		tw.set_parallel(true)
		tw.tween_property(shard, "scale", Vector3.ONE, 0.14).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
		tw.tween_property(shard, "position:y", ground.y + 0.48, 0.14)
		tw.chain().tween_property(mat, "albedo_color:a", 0.0, 0.36)
		tw.tween_callback(shard.queue_free)

func _emit_wave(ground: Vector3, heading: float, col: Color) -> void:
	emit_ring(ground, col, 0.3, 1.5, 0.35, 0.74)
	var forward := Vector3(cos(heading), 0.0, -sin(heading))
	var wave := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = Vector3(1.9, 0.35, 0.45)
	wave.mesh = box
	wave.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.albedo_color = Color(col.r, col.g, col.b, 0.78)
	wave.material_override = mat
	add_child(wave)
	wave.position = ground + Vector3.UP * 0.25 + forward * 0.5
	wave.rotation.y = heading - PI * 0.5
	var tw := wave.create_tween()
	tw.set_parallel(true)
	tw.tween_property(wave, "position", ground + Vector3.UP * 0.25 + forward * 4.2, 0.42).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_property(wave, "scale", Vector3(1.6, 0.6, 1.2), 0.42)
	tw.tween_property(mat, "albedo_color:a", 0.0, 0.42)
	tw.chain().tween_callback(wave.queue_free)

func _emit_rising_motes(ground: Vector3, col: Color, count: int) -> void:
	for i in count:
		var ang := TAU * float(i) / float(count) + randf_range(-0.3, 0.3)
		var mote := MeshInstance3D.new()
		var sph := SphereMesh.new()
		sph.radius = 0.11
		sph.height = 0.22
		sph.radial_segments = 6
		sph.rings = 4
		mote.mesh = sph
		mote.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var mat := StandardMaterial3D.new()
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		mat.albedo_color = Color(col.r, col.g, col.b, 0.85)
		mote.material_override = mat
		add_child(mote)
		var r := randf_range(0.35, 1.15)
		mote.position = ground + Vector3(cos(ang) * r, 0.15, sin(ang) * r)
		var tw := mote.create_tween()
		tw.set_parallel(true)
		tw.tween_property(mote, "position:y", ground.y + randf_range(1.4, 2.3), 0.55).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
		tw.tween_property(mat, "albedo_color:a", 0.0, 0.55)
		tw.chain().tween_callback(mote.queue_free)

func emit_barrel_break(where: Vector3, is_powder: bool) -> void:
	if is_powder:
		# Fiery barrel explosion: flash core + double shockwave + blast pillar + flaming debris
		emit_ring(where, Color("#ff8a33"), 0.35, 3.8, 0.55, 0.58)
		emit_ring(where, Color("#ff3e1f"), 0.22, 4.7, 0.68, 0.72)
		emit_pillar(where, Color("#ff9c38"), 3.2, 0.75, 0.45)
		var flash := MeshInstance3D.new()
		var sph := SphereMesh.new()
		sph.radius = 0.55
		sph.height = 1.1
		sph.radial_segments = 10
		sph.rings = 6
		flash.mesh = sph
		flash.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var fmat := StandardMaterial3D.new()
		fmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		fmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		fmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		fmat.albedo_color = Color("#ffe082", 0.92)
		flash.material_override = fmat
		add_child(flash)
		flash.position = where + Vector3.UP * 0.55
		var ftw := flash.create_tween()
		ftw.set_parallel(true)
		ftw.tween_property(flash, "scale", Vector3.ONE * 3.1, 0.24).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
		ftw.tween_property(fmat, "albedo_color:a", 0.0, 0.28)
		ftw.chain().tween_callback(flash.queue_free)
	else:
		# Wooden barrel shatter: dust puff ring
		emit_ring(where, Color("#bba47c"), 0.22, 1.35, 0.38, 0.68)

	var shard_count := 12 if is_powder else 8
	for i in shard_count:
		var shard := MeshInstance3D.new()
		var box := BoxMesh.new()
		if is_powder and i % 3 == 0:
			box.size = Vector3(0.18, 0.18, 0.18)
		else:
			box.size = Vector3(0.11, 0.36, 0.06)
		shard.mesh = box
		shard.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var mat := StandardMaterial3D.new()
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		if is_powder:
			mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED if i % 2 == 0 else BaseMaterial3D.SHADING_MODE_PER_PIXEL
			mat.albedo_color = Color("#ff8f3a") if i % 2 == 0 else Color("#5e2d24")
		else:
			mat.albedo_color = Color("#8f6741") if i % 3 != 0 else Color("#404543")
		shard.material_override = mat
		add_child(shard)
		var ang := TAU * float(i) / float(shard_count) + randf_range(-0.35, 0.35)
		var spd := randf_range(1.6, 3.2) if is_powder else randf_range(0.85, 1.75)
		var peak_y := randf_range(1.5, 2.7) if is_powder else randf_range(0.75, 1.35)
		var start_pos := where + Vector3(cos(ang) * 0.18, randf_range(0.25, 0.65), sin(ang) * 0.18)
		var end_xz := where + Vector3(cos(ang) * spd, 0.08, sin(ang) * spd)
		var mid_pos := start_pos.lerp(end_xz, 0.45)
		mid_pos.y = where.y + peak_y
		shard.position = start_pos
		shard.rotation = Vector3(randf() * TAU, randf() * TAU, randf() * TAU)
		var dur := randf_range(0.45, 0.65) if is_powder else randf_range(0.38, 0.55)
		var tw := shard.create_tween()
		tw.set_parallel(true)
		tw.tween_property(shard, "rotation", shard.rotation + Vector3(randf_range(4.0, 9.0), randf_range(4.0, 9.0), randf_range(3.0, 7.0)), dur)
		tw.tween_property(shard, "position:x", end_xz.x, dur).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
		tw.tween_property(shard, "position:z", end_xz.z, dur).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
		tw.tween_property(mat, "albedo_color:a", 0.0, dur * 0.45).set_delay(dur * 0.55)
		var y_tw := shard.create_tween()
		y_tw.tween_property(shard, "position:y", mid_pos.y, dur * 0.42).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
		y_tw.tween_property(shard, "position:y", end_xz.y, dur * 0.58).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
		y_tw.tween_callback(shard.queue_free)

func apply(events: Array, world: Node3D) -> void:
	var initial := last_event < 0
	var start_idx := maxi(0, events.size() - 3) if initial else 0
	var bursts := 0
	var hit_ticks := 0
	var batch_skills := {}
	var now_ms := Time.get_ticks_msec()
	for idx in range(start_idx, events.size()):
		var fx: Dictionary = events[idx]
		if int(fx.id) <= last_event:
			continue
		last_event = int(fx.id)
		if fx.kind == "bolt":
			draw_projectile(fx, world)
			continue
		if fx.kind == "slash":
			draw_slash(fx, world)
			continue
		if fx.kind == "barrelBreak":
			var bpos := Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y), -fx.y / 80.0)
			emit_barrel_break(bpos, str(fx.get("color", "")) == "powder")
			continue
		if fx.kind == "death":
			var death_pos := Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y), -fx.y / 80.0)
			emit_ring(death_pos, Color("#d78b6a"), 0.22, 1.05, 0.40, 0.76)
			continue
		if fx.kind != "spell":
			continue
		var col_key: String = str(fx.get("color", ""))
		var skill_id: String = str(fx.get("skill", ""))
		# Multi-target per-hit ticks from AoE/cones/dashes: deduplicate heavy particles!
		if col_key == "busHit" and skill_id in ["KH01", "KH04"]:
			if hit_ticks < 4:
				hit_ticks += 1
				emit_hit_tick(Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y) + 0.45, -fx.y / 80.0), _effect_color(skill_id, col_key, str(fx.get("tint", ""))))
			continue
		var dedupe_key := skill_id + "|" + col_key
		var seen_count: int = int(batch_skills.get(dedupe_key, 0))
		batch_skills[dedupe_key] = seen_count + 1
		if seen_count >= 1:
			if hit_ticks < 4:
				hit_ticks += 1
				emit_hit_tick(Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y) + 0.45, -fx.y / 80.0), _effect_color(skill_id, col_key, str(fx.get("tint", ""))))
			continue
		if int(recent_skill_ms.get(dedupe_key, 0)) > now_ms - 180 and skill_id in ["SB02", "SL02", "SA01", "KH01", "KH04", "PS03", "AV02"]:
			continue
		recent_skill_ms[dedupe_key] = now_ms
		if bursts >= 4:
			continue
		bursts += 1
		if col_key == "motherHeal":
			emit_skill("A01G", Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y) + 0.45, -fx.y / 80.0), "#66e997", 0.0, "motherHeal")
			continue
		var fallback: String = {"fire": "A02I", "heal": "A01G", "ice": "A0NQ", "shield": "A0G4"}.get(col_key, "A0GD")
		var skill: String = skill_id if not skill_id.is_empty() else fallback
		emit_skill(
			skill if templates.has(skill) or skill in ["LN01", "AV02"] else fallback,
			Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y) + 0.45, -fx.y / 80.0),
			str(fx.get("tint", "")),
			float(fx.get("heading", 0.0)),
			col_key,
		)

const PROJECTILE_STYLES := {
	"arrow": [Color("#f0e4c8"), Color("#fff7e0"), 0.045, 0.72],
	"fire": [Color("#ff7b33"), Color("#ffe082"), 0.13, 0.58],
	"ice": [Color("#6ce0ff"), Color("#d6f7ff"), 0.095, 0.62],
	"poison": [Color("#7de04a"), Color("#d2ff99"), 0.11, 0.50],
	"arcane": [Color("#9f86ff"), Color("#e0d6ff"), 0.10, 0.58],
	"paper": [Color("#f2ead8"), Color("#a8343a"), 0.12, 0.42],
	"mud": [Color("#6e5236"), Color("#9c7852"), 0.15, 0.44],
	"bolt": [Color("#ffd873"), Color("#fff3c4"), 0.075, 0.56],
}

func draw_slash(fx: Dictionary, world: Node3D) -> void:
	var sstyle := str(fx.get("color", ""))
	var is_hero := sstyle != "creep"
	var origin := Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y) + 0.75, -fx.y / 80.0)
	var heading := float(fx.get("heading", 0.0))
	var arc := MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = 0.55 if is_hero else 0.42
	torus.outer_radius = 0.82 if is_hero else 0.62
	torus.rings = 10
	torus.ring_segments = 6
	arc.mesh = torus
	arc.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	if sstyle == "acid":
		mat.albedo_color = Color("#9ee84a", 0.78)
	elif sstyle == "fire":
		mat.albedo_color = Color("#ff8833", 0.82)
	elif is_hero:
		mat.albedo_color = Color("#ffe5a3", 0.72)
	else:
		mat.albedo_color = Color("#ff9c7a", 0.42)
	arc.material_override = mat
	add_child(arc)
	var forward := Vector3(cos(heading), 0.0, -sin(heading))
	arc.position = origin + forward * 0.48
	arc.rotation = Vector3(0.0, heading, 0.0)
	arc.scale = Vector3(0.7, 0.25, 0.9)
	var tw := arc.create_tween()
	tw.set_parallel(true)
	tw.tween_property(arc, "scale", Vector3(1.15, 0.18, 1.25), 0.17).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_property(mat, "albedo_color:a", 0.0, 0.17)
	tw.chain().tween_callback(arc.queue_free)

func draw_projectile(fx: Dictionary, world: Node3D) -> void:
	var target: Vector3 = world.targets.get(int(fx.target), Vector3.INF)
	if not target.is_finite():
		return
	var origin := Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y) + 0.92, -fx.y / 80.0)
	target += Vector3.UP * 0.75
	var delta := target - origin
	if delta.length_squared() < 0.001:
		return
	var src_id := int(fx.get("source", 0))
	if src_id > 0 and world.rows.has(src_id) and int(world.rows[src_id].get("p", 0)) >= 6:
		emit_ring(Vector3(origin.x, origin.y - 0.86, origin.z), Color("#6be8ff"), 0.18, 0.92, 0.32, 0.72)
		if world.has_method("mark_ranged_shot"):
			world.mark_ranged_shot(src_id, int(fx.target))
	var style_key := str(fx.get("color", "bolt"))
	var spec: Array = PROJECTILE_STYLES.get(style_key, PROJECTILE_STYLES["bolt"])
	var main_col: Color = spec[0]
	var core_col: Color = spec[1]
	var rad: float = spec[2]
	var length: float = spec[3]

	var holder := Node3D.new()
	var body := MeshInstance3D.new()
	if style_key == "paper":
		var page := BoxMesh.new()
		page.size = Vector3(0.30, 0.04, 0.40)
		body.mesh = page
	elif style_key == "mud":
		var glob := SphereMesh.new()
		glob.radius = 0.17
		glob.height = 0.30
		glob.radial_segments = 8
		glob.rings = 5
		body.mesh = glob
	else:
		var cyl := CylinderMesh.new()
		cyl.top_radius = rad * 0.22
		cyl.bottom_radius = rad
		cyl.height = length
		cyl.radial_segments = 8
		cyl.rings = 1
		body.mesh = cyl
		body.rotation.x = -PI * 0.5
	body.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED if style_key != "mud" else BaseMaterial3D.SHADING_MODE_PER_PIXEL
	mat.albedo_color = main_col
	body.material_override = mat
	holder.add_child(body)

	# Glowing tail for clear visual trajectory
	var tail := MeshInstance3D.new()
	var tail_cyl := CylinderMesh.new()
	tail_cyl.top_radius = rad * 0.65
	tail_cyl.bottom_radius = 0.01
	tail_cyl.height = length * 1.45
	tail_cyl.radial_segments = 6
	tail_cyl.rings = 1
	tail.mesh = tail_cyl
	tail.rotation.x = -PI * 0.5
	tail.position.z = length * 0.95
	tail.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var tail_mat := StandardMaterial3D.new()
	tail_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	tail_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	tail_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	tail_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	tail_mat.albedo_color = Color(core_col.r, core_col.g, core_col.b, 0.58)
	tail.material_override = tail_mat
	holder.add_child(tail)

	add_child(holder)
	holder.position = origin
	holder.look_at(target, Vector3.RIGHT if absf(delta.normalized().y) > 0.99 else Vector3.UP)

	var speed_wc3 := clampf(float(fx.get("speed", 900.0)), 450.0, 1800.0)
	var speed_3d := speed_wc3 / 80.0
	var duration := clampf(delta.length() / speed_3d, 0.14, 0.72)
	var flight := holder.create_tween()
	flight.tween_property(holder, "position", target, duration)
	flight.tween_callback(func():
		if is_instance_valid(self):
			emit_ring(Vector3(target.x, target.y - 0.55, target.z), main_col, 0.12, 0.45, 0.22, 0.72)
		holder.queue_free())

func _exit_tree() -> void:
	for emitter in pool:
		emitter.emitting = false
		emitter.process_material = null
		emitter.draw_pass_1 = null
	templates.clear()
	tinted.clear()
