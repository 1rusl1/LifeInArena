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

const ELEMENT_COLORS := {
	"fire": Color("#ff6a33"),
	"heal": Color("#6fe89a"),
	"motherHeal": Color("#66e997"),
	"ice": Color("#70d6ff"),
	"shield": Color("#f0c869"),
	"ponoAura": Color("#9bc53d"),
	"phone": Color("#f5b952"),
	"busCharge": Color("#f2a944"),
	"busHit": Color("#e8743b"),
	"busSlam": Color("#f5c258"),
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

func emit_skill(id: String, where: Vector3, tint := "", heading := 0.0, color_key := "") -> void:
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
	emitter.amount = preset[2]
	emitter.lifetime = preset[3]
	emitter.scale = Vector3.ONE
	emitter.restart()

	var col := _effect_color(id, color_key, tint)
	var ground := Vector3(where.x, where.y - 0.35, where.z)
	if id == "KH03" or color_key == "busSlam":
		emit_ring(ground, col, 0.45, 4.4, 0.62, 0.66)
		emit_ring(ground, Color("#ffe39a"), 0.25, 2.8, 0.48, 0.78)
	else:
		emit_ring(ground, col, 0.28, 1.85 if id in ["KH01", "KH04"] else 1.45, 0.48, 0.76)
	if color_key in ["heal", "motherHeal", "shield"] or id in ["A01G", "A0G4", "A02I", "TZ02", "TZ03", "PS02", "PS03", "A01J", "KH02"]:
		emit_pillar(ground, col, 1.8, 0.35, 0.42)

func apply(events: Array, world: Node3D) -> void:
	var initial := last_event < 0
	var start_idx := maxi(0, events.size() - 3) if initial else 0
	var bursts := 0
	for idx in range(start_idx, events.size()):
		var fx: Dictionary = events[idx]
		if int(fx.id) <= last_event:
			continue
		last_event = int(fx.id)
		if fx.kind == "bolt":
			draw_projectile(fx, world)
			continue
		if fx.kind == "death":
			var death_pos := Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y), -fx.y / 80.0)
			emit_ring(death_pos, Color("#d78b6a"), 0.22, 1.05, 0.40, 0.76)
			continue
		if fx.kind != "spell":
			continue
		if bursts >= 5:
			continue
		bursts += 1
		if fx.color == "motherHeal":
			emit_skill("A01G", Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y) + 0.45, -fx.y / 80.0), "#66e997", 0.0, "motherHeal")
			continue
		var fallback: String = {"fire": "A02I", "heal": "A01G", "ice": "A0NQ", "shield": "A0G4"}.get(fx.color, "A0GD")
		var skill: String = fx.get("skill", fallback)
		emit_skill(
			skill if templates.has(skill) else fallback,
			Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y) + 0.45, -fx.y / 80.0),
			fx.get("tint", ""),
			fx.get("heading", 0.0),
			fx.get("color", ""),
		)

func draw_projectile(fx: Dictionary, world: Node3D) -> void:
	var target: Vector3 = world.targets.get(int(fx.target), Vector3.INF)
	if not target.is_finite():
		return
	var origin := Vector3(fx.x / 80.0, world.floor_height(fx.x, fx.y) + 0.85, -fx.y / 80.0)
	target += Vector3.UP * 0.7
	var delta := target - origin
	if delta.length_squared() < 0.001:
		return
	var bolt := MeshInstance3D.new()
	if not projectile_mesh:
		projectile_mesh = SphereMesh.new()
		projectile_mesh.radius = 0.11
		projectile_mesh.height = 0.22
		projectile_mesh.radial_segments = 8
		projectile_mesh.rings = 4
		var gold := StandardMaterial3D.new()
		gold.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		gold.albedo_color = Color("#ffe594")
		projectile_mesh.material = gold
	bolt.mesh = projectile_mesh
	bolt.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(bolt)
	bolt.position = origin
	bolt.look_at(target, Vector3.RIGHT if absf(delta.normalized().y) > 0.99 else Vector3.UP)
	var duration := clampf(delta.length() / 22.0, 0.08, 0.35)
	var flight := bolt.create_tween()
	flight.tween_property(bolt, "position", target, duration)
	flight.tween_callback(bolt.queue_free)

func _exit_tree() -> void:
	for emitter in pool:
		emitter.emitting = false
		emitter.process_material = null
		emitter.draw_pass_1 = null
	templates.clear()
	tinted.clear()
