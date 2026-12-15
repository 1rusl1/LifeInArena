extends Node3D

const TEAM_MODELS := {
	"E00C": "res://art/heroes/pono_sina.glb",
	"H00M": "res://art/heroes/tanya_zabraeva.glb",
	"H018": "res://art/heroes/kapitan_khalyapov.glb",
	"E00S": "res://art/heroes/johnny_narkoman.glb",
	"H00R": "res://art/heroes/sibagat.glb",
	"H00F": "res://art/heroes/traktor_zakirov.glb",
	"H01I": "res://art/heroes/sun_hui_liao.glb",
	"H024": "res://art/heroes/latfullin_nechisty.glb",
	"H017": "res://art/heroes/serzhant_agliev.glb",
	"N0A3": "res://art/heroes/antokha_vasilevsky.glb",
}
const LIAZ_BUS_MODEL := "res://art/heroes/liaz_bus.glb"
const CREATURE_MODELS := {
	"arachnid": ["res://content/models/Spider.glb", 0.22],
	"beast": ["res://content/models/Wolf.glb", 0.34],
	"hydra": ["res://content/models/Hydra.glb", 0.55],
	"golem": ["res://content/models/Golem.glb", 0.06],
}
const PROP_GLBS := {
	"barrel": ["res://content/models/Barrel.glb", 0.42],
	"powder": ["res://content/models/PowderBarrel.glb", 0.38],
	"crate": ["res://content/models/Crate.glb", 0.54],
	"chest": ["res://content/models/Chest.glb", 0.36],
}

func _spawn_cached_glb(path: String) -> Node3D:
	if not ResourceLoader.exists(path):
		return null
	if not model_cache.has(path):
		model_cache[path] = load(path)
	return model_cache[path].instantiate()

func _tint_glb(node: Node, tint: Color, emission_strength := 0.0) -> void:
	for mesh in node.find_children("*", "MeshInstance3D", true, false):
		mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		var mat := StandardMaterial3D.new()
		mat.albedo_color = tint
		mat.roughness = 0.78
		if emission_strength > 0.0:
			mat.emission_enabled = true
			mat.emission = tint
			mat.emission_energy_multiplier = emission_strength
		mesh.material_override = mat

const CUSTOM_FORM_MODELS := {
	"liaz_bus": "res://art/heroes/liaz_bus.glb",
	"bio_pigeon": "res://art/heroes/bio_pigeon.glb",
	"sanitar": "res://art/heroes/sanitar.glb",
	"zhiguli": "res://art/heroes/zhiguli.glb",
}

const SCALE := 80.0
const TEAM := [Color("#da6456"), Color("#70a6ed"), Color("#64d8be"), Color("#ad8be3"), Color("#f0cd59"), Color("#ed9a65")]
var creatures := preload("res://art/Creatures.gd").new()
var effects := preload("res://art/Effects.gd").new()
var mod_models := preload("res://art/ModModels.gd").new()
var ring_shader := preload("res://Ring.gdshader")
var seal_shader := preload("res://Seal.gdshader")
var camera := Camera3D.new()
var terrain: Dictionary = {}
var pathing: Dictionary = {}
var pathing_bytes := PackedByteArray()
var catalog: Dictionary = {}
var actors := {}
var targets := {}
var starts := {}
var target_rotations := {}
var actor_rings := {}
var hero_chevron: MeshInstance3D
var hero_outer_ring: MeshInstance3D
var ranged_shots := {}
var rows := {}
var preview_hero_id := ""
var preview_motion: Node = null
var preview_return_at := 0
var selected: Array = []
var hovered_id := -1
var hero_id := -1
var zoom := 19.0
var elapsed := 0.0
var focus := Vector3.ZERO
var camera_follow := true
var is_clans := false
var player_count := 1
var aiming_cast := false
var initialized := false
var material_cache := {}
var ring_mat_cache := {}
var model_cache := {}
var skins := {}
var prop_meshes := {}
var ring_quad: QuadMesh
var flames: Array = []
var banners: Array = []
var demo_mode := false
var shake_trauma := 0.0
var hit_flashes := {}

func add_shake(amount: float) -> void:
	shake_trauma = clampf(shake_trauma + amount, 0.0, 1.0)

func trigger_hit_flash(id: int) -> void:
	if not actors.has(id):
		return
	hit_flashes[id] = 0.11

func mark_ranged_shot(src_id: int, target_id: int) -> void:
	ranged_shots[src_id] = {"target": target_id, "ttl": 0.95}

func walkable(wx: float, wy: float) -> bool:
	if not pathing_bytes.is_empty():
		var w := int(pathing.get("width", 256))
		var h := int(pathing.get("height", 256))
		var ox := float(pathing.get("x", -4096.0))
		var oy := float(pathing.get("y", -4096.0))
		var cs := float(pathing.get("cellSize", 32.0))
		var cx := floori((wx - ox) / cs)
		var cy := floori((wy - oy) / cs)
		if cx < 0 or cy < 0 or cx >= w or cy >= h:
			return false
		var idx := cy * w + cx
		if (pathing_bytes[idx >> 3] & (1 << (idx & 7))) != 0:
			return false
	for id in rows:
		var r: Dictionary = rows[id]
		if not r.has("form") or r.has("p"):
			continue
		var f := str(r.get("form", ""))
		if f in ["barrel", "powder", "crate", "rock", "ward", "portal", "rift"]:
			if absf(wx - float(r.x)) <= 32.0 and absf(wy - float(r.y)) <= 32.0:
				return false
	return true

func trace_dash(start: Vector2, dir: Vector2, max_dist: float, step := 41.6667) -> Dictionary:
	var remaining := max_dist
	var cur := start
	var blocked := false
	while remaining > 0.5:
		var s := minf(remaining, step)
		var nxt := cur + dir * s
		if walkable(nxt.x, nxt.y):
			cur = nxt
			remaining -= s
		else:
			blocked = true
			break
	return {"end": cur, "dist": start.distance_to(cur), "blocked": blocked}

func _ready() -> void:
	add_child(effects)
	add_child(mod_models)
	add_child(camera)
	camera.fov = 42
	camera.current = true
	var environment := WorldEnvironment.new()
	environment.environment = Environment.new()
	environment.environment.background_mode = Environment.BG_COLOR
	environment.environment.background_color = Color("#18292b")
	environment.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.environment.ambient_light_color = Color("#cfe0e5")
	environment.environment.ambient_light_energy = 0.85
	environment.environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	environment.environment.glow_enabled = true
	environment.environment.glow_intensity = 0.55
	environment.environment.glow_bloom = 0.15
	add_child(environment)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-52, -32, 0)
	sun.light_color = Color("#ffe0ad")
	sun.light_energy = 1.55
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	sun.directional_shadow_max_distance = 72.0
	sun.shadow_bias = 0.03
	sun.shadow_normal_bias = 1.1
	add_child(sun)
	var rim := DirectionalLight3D.new()
	rim.rotation_degrees = Vector3(-24, 152, 0)
	rim.light_color = Color("#87c9e5")
	rim.light_energy = 0.55
	add_child(rim)
	ring_quad = QuadMesh.new()
	ring_quad.size = Vector2(2.0, 2.0)
	terrain = JSON.parse_string(FileAccess.get_file_as_string("res://content/terrain.json"))
	if FileAccess.file_exists("res://content/pathing.json"):
		var parsed_path = JSON.parse_string(FileAccess.get_file_as_string("res://content/pathing.json"))
		if parsed_path is Dictionary and parsed_path.has("blocked"):
			pathing = parsed_path
			pathing_bytes = Marshalls.base64_to_raw(str(parsed_path.blocked))
	_build_ground()
	_build_seals()
	_build_arena_props()
	_position_camera()

func floor_height(x: float, y: float) -> float:
	var gx := clampf((x - float(terrain.x)) / 128.0, 0.0, float(terrain.width) - 1.001)
	var gy := clampf((y - float(terrain.y)) / 128.0, 0.0, float(terrain.height) - 1.001)
	var i := floori(gy) * int(terrain.width) + floori(gx)
	var w := int(terrain.width)
	return lerpf(lerpf(_height(i), _height(i + 1), fmod(gx, 1.0)), lerpf(_height(i + w), _height(i + w + 1), fmod(gx, 1.0)), fmod(gy, 1.0))

func _floor_at_3d(wx: float, wz: float) -> float:
	return floor_height(wx * SCALE, -wz * SCALE)

func _height(i: int) -> float:
	return ((float(terrain.heights[i]) - 8192.0) / 4.0 + (float(terrain.cliffs[i]) - 2.0) * 128.0) / SCALE

func _build_ground() -> void:
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var palette := [Color("#64724e"), Color("#7f8064"), Color("#776e57"), Color("#657658"), Color("#85806b"), Color("#63745a")]
	var w := int(terrain.width)
	for y in range(int(terrain.height)):
		for x in range(w):
			var i := y * w + x
			surface.set_color(palette[int(terrain.tiles[i]) % palette.size()].darkened(0.025 * ((x + y) % 3)))
			surface.add_vertex(Vector3((terrain.x + x * 128) / SCALE, _height(i), -(terrain.y + y * 128) / SCALE))
	for y in range(int(terrain.height) - 1):
		for x in range(w - 1):
			var i := y * w + x
			for corner in [i, i + w, i + 1, i + 1, i + w, i + w + 1]:
				surface.add_index(corner)
	surface.generate_normals()
	var ground := MeshInstance3D.new()
	ground.mesh = surface.commit()
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://Terrain.gdshader")
	ground.material_override = mat
	add_child(ground)

func _build_seals() -> void:
	var mat := ShaderMaterial.new()
	mat.shader = seal_shader
	for spec in [[Vector2(-0.65, -12.5), 10.4], [Vector2(0.0, 33.75), 13.4]]:
		var center: Vector2 = spec[0]
		var size: float = spec[1]
		var steps := 10
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		for iy in range(steps + 1):
			for ix in range(steps + 1):
				var u := float(ix) / steps
				var v := float(iy) / steps
				var wx := center.x + (u - 0.5) * size
				var wz := center.y + (v - 0.5) * size
				st.set_uv(Vector2(u, v))
				st.add_vertex(Vector3(wx, _floor_at_3d(wx, wz) + 0.024, wz))
		for iy in range(steps):
			for ix in range(steps):
				var row_w := steps + 1
				var i := iy * row_w + ix
				for corner in [i, i + 1, i + row_w, i + 1, i + row_w + 1, i + row_w]:
					st.add_index(corner)
		var seal := MeshInstance3D.new()
		seal.mesh = st.commit()
		seal.material_override = mat
		seal.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(seal)

func _append_static(surface: SurfaceTool, mesh: Mesh, pos: Vector3, size: Vector3, color: Color, yaw := 0.0) -> void:
	var arrays: Array = mesh.get_mesh_arrays()
	var basis := Basis(Vector3.UP, yaw) * Basis.from_scale(size)
	var nbasis := basis.inverse().transposed()
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var norms: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var idxs: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	for idx in idxs:
		surface.set_color(color)
		surface.set_normal((nbasis * norms[idx]).normalized())
		surface.add_vertex(basis * verts[idx] + pos)

func _build_arena_props() -> void:
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var box := BoxMesh.new()
	box.size = Vector3.ONE
	var cyl := cylinder("static_cyl", 0.5, 0.5, 1.0, 8)
	var cone := cylinder("static_cone", 0.0, 0.55, 1.0, 6)
	var spire := cylinder("static_spire", 0.0, 0.5, 1.0, 5)
	var stone_cols := [Color("#626c6a"), Color("#75817b"), Color("#6c7975"), Color("#879086"), Color("#576763")]
	var rng := RandomNumberGenerator.new()
	rng.seed = 3903

	var add_pillar := func(px: float, pz: float, height: float):
		var by := _floor_at_3d(px, pz)
		var sc: Color = stone_cols[rng.randi() % stone_cols.size()]
		_append_static(surface, box, Vector3(px, by + 0.18, pz), Vector3(1.35, 0.36, 1.35), Color("#434f4d"))
		_append_static(surface, box, Vector3(px, by + 0.46, pz), Vector3(1.08, 0.24, 1.08), Color("#74817c"))
		_append_static(surface, box, Vector3(px, by + height * 0.51, pz), Vector3(0.84, height - 0.7, 0.84), sc)
		_append_static(surface, box, Vector3(px, by + height - 0.55, pz), Vector3(0.97, 0.16, 0.97), Color("#655c48"))
		_append_static(surface, box, Vector3(px, by + height - 0.28, pz), Vector3(1.13, 0.37, 1.13), Color("#a39d84"))
		_append_static(surface, box, Vector3(px, by + height - 0.03, pz), Vector3(1.21, 0.17, 1.21), Color("#555a52"))

	var add_torch := func(tx: float, tz: float):
		var by := _floor_at_3d(tx, tz)
		_append_static(surface, cyl, Vector3(tx, by + 0.58, tz), Vector3(0.63, 1.15, 0.63), Color("#535c57"))
		_append_static(surface, cyl, Vector3(tx, by + 1.12, tz), Vector3(0.88, 0.18, 0.88), Color("#947753"))
		_append_static(surface, cone, Vector3(tx, by + 1.32, tz), Vector3(0.85, 0.32, 0.85), Color("#584635"))
		var flame := MeshInstance3D.new()
		flame.mesh = spire
		flame.scale = Vector3(0.36, 0.68, 0.36)
		flame.position = Vector3(tx, by + 1.62, tz)
		var fmat := StandardMaterial3D.new()
		fmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		fmat.albedo_color = Color("#ffba61")
		flame.material_override = fmat
		flame.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(flame)
		flames.append({"node": flame, "y": by + 1.62, "phase": rng.randf() * TAU})

	# North & south walls (aligned 1:1 with staticCells in src/engine/pathing.cjs)
	for wz in [-34.6, 11.2]:
		for ix in range(-25, 26, 2):
			var wx := float(ix)
			if absf(wx) < 3.5:
				continue
			var by := _floor_at_3d(wx, wz)
			for row in 3:
				_append_static(surface, box, Vector3(wx + (row % 2) * 0.07, by + row * 0.51 + 0.27, wz), Vector3(1.97, 0.49, 1.15), stone_cols[rng.randi() % stone_cols.size()])
			if ((ix + 25) / 2) % 3 == 0:
				add_pillar.call(wx, wz, 2.8 + rng.randf() * 0.4)
			else:
				_append_static(surface, box, Vector3(wx, by + 1.68, wz), Vector3(2.04, 0.23, 1.26), Color("#8a9386"))

	# West & east walls (aligned 1:1 with staticCells in src/engine/pathing.cjs)
	for wx in [-25.4, 25.4]:
		for iz in range(-34, 12, 2):
			var wz := float(iz)
			if absf(wz + 12.0) < 5.0:
				continue
			var by := _floor_at_3d(wx, wz)
			_append_static(surface, box, Vector3(wx, by + 0.79, wz), Vector3(1.15, 1.58, 1.97), stone_cols[rng.randi() % stone_cols.size()])
			if (iz + 34) % 6 == 0:
				add_pillar.call(wx, wz, 2.9)

	# 4 Gates + Torches
	for gspec in [[0.0, -34.0, 0.0], [0.0, 11.0, 0.0], [-24.0, -12.0, PI * 0.5], [24.0, -12.0, PI * 0.5]]:
		var gx: float = gspec[0]
		var gz: float = gspec[1]
		var rot: float = gspec[2]
		var by := _floor_at_3d(gx, gz)
		var dx := cos(rot)
		var dz := -sin(rot)
		for side: float in [-1.0, 1.0]:
			var px := gx + dx * side * 2.85
			var pz := gz + dz * side * 2.85
			_append_static(surface, box, Vector3(px, by + 2.45, pz), Vector3(1.2, 4.9, 1.8), Color("#4b5c5a"), rot)
			_append_static(surface, box, Vector3(px, by + 4.47, pz), Vector3(1.42, 0.24, 1.94), Color("#95896a"), rot)
			_append_static(surface, cone, Vector3(px, by + 5.48, pz), Vector3(1.32, 1.36, 1.32), Color("#60716d"), rot)
			for z0 in 2:
				var ax := gx + dx * side * (1.95 - z0 * 0.65)
				var az := gz + dz * side * (1.95 - z0 * 0.65)
				_append_static(surface, box, Vector3(ax, by + 4.13 + z0 * 0.46, az), Vector3(0.91, 0.72, 1.63), Color("#767e6f"), rot)
		_append_static(surface, box, Vector3(gx, by + 5.06, gz), Vector3(1.38, 0.73, 1.8), Color("#a99a78"), rot)
		for side: float in [-1.0, 1.0]:
			add_torch.call(gx + dx * side * 4.0, gz + dz * side * 4.0)

	# 4 Crystal pedestals around the central rune circle
	for cpos in [Vector2(-5.0, -16.0), Vector2(4.0, -16.0), Vector2(-6.0, -9.0), Vector2(5.0, -9.0)]:
		var cx: float = cpos.x
		var cz: float = cpos.y
		var by := _floor_at_3d(cx, cz)
		_append_static(surface, cyl, Vector3(cx, by + 0.14, cz), Vector3(0.75, 0.28, 0.75), Color("#686b59"))
		_append_static(surface, spire, Vector3(cx, by + 0.62, cz), Vector3(0.42, 0.85, 0.42), Color("#68b8a6"))

	# Arena banners along northern wall (separate meshes so they fade when between camera and hero)
	for i in 7:
		var bx := -18.0 + i * 6.0
		var bz := -28.0
		var by := _floor_at_3d(bx, bz)
		var bsurf := SurfaceTool.new()
		bsurf.begin(Mesh.PRIMITIVE_TRIANGLES)
		_append_static(bsurf, cyl, Vector3(bx, by + 3.3, bz), Vector3(0.16, 6.6, 0.16), Color("#736951"))
		_append_static(bsurf, box, Vector3(bx, by + 5.9, bz), Vector3(1.28, 0.12, 0.11), Color("#af9868"))
		_append_static(bsurf, box, Vector3(bx, by + 4.72, bz), Vector3(0.97, 2.3, 0.07), Color("#32675f") if i % 2 == 1 else Color("#783f40"))
		_append_static(bsurf, spire, Vector3(bx, by + 4.9, bz + 0.07), Vector3(0.4, 0.65, 0.05), Color("#b3a477"))
		bsurf.index()
		var bmesh := MeshInstance3D.new()
		bmesh.mesh = bsurf.commit()
		var bmat := StandardMaterial3D.new()
		bmat.vertex_color_use_as_albedo = true
		bmat.vertex_color_is_srgb = true
		bmat.roughness = 0.88
		bmesh.material_override = bmat
		bmesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		add_child(bmesh)
		banners.append({"node": bmesh, "mat": bmat, "pos": Vector3(bx, by, bz), "alpha": 1.0})

	# Outer trees & perimeter boulders
	for sign: float in [-1.0, 1.0]:
		for i in 6:
			var tx := sign * (24.5 + rng.randf() * 5.0)
			var tz := -25.0 + i * 5.7
			var by := _floor_at_3d(tx, tz)
			_append_static(surface, cyl, Vector3(tx, by + 2.8, tz), Vector3(0.43, 5.6, 0.43), Color("#514432"))
			for l in 3:
				_append_static(surface, cone, Vector3(tx, by + 2.6 + l * 1.1, tz), Vector3(3.4 - l * 0.6, 3.5 - l * 0.5, 3.4 - l * 0.6), [Color("#344942"), Color("#405a4f"), Color("#4b6759")][l])
	for i in 64:
		var ang := rng.randf() * TAU
		var dist := 37.0 + rng.randf() * 14.0
		var rx := cos(ang) * dist
		var rz := -10.0 + sin(ang) * dist
		var h := 2.6 + rng.randf() * 5.5
		var by := _floor_at_3d(rx, rz)
		_append_static(surface, box, Vector3(rx, by + h * 0.28, rz), Vector3(3.5 + rng.randf() * 5.5, h, 3.5 + rng.randf() * 6.0), Color("#495a59") if i % 3 != 0 else Color("#5d6a64"), rng.randf() * TAU)
	for i in 16:
		if i % 4 == 0:
			continue
		var a := (float(i) / 16.0) * TAU
		add_pillar.call(13.2 * cos(a), 33.75 + 13.2 * sin(a), 2.7)

	surface.index()
	var arch := MeshInstance3D.new()
	arch.mesh = surface.commit()
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.vertex_color_is_srgb = true
	mat.roughness = 0.88
	arch.material_override = mat
	arch.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	add_child(arch)

func material(color: Color) -> StandardMaterial3D:
	if not material_cache.has(color):
		var mat := StandardMaterial3D.new()
		mat.albedo_color = color
		mat.roughness = 0.82
		material_cache[color] = mat
	return material_cache[color]

func _ring_material(color: Color, thickness := 0.14) -> ShaderMaterial:
	var key := str(color.to_html(), "|", thickness)
	if not ring_mat_cache.has(key):
		var mat := ShaderMaterial.new()
		mat.shader = ring_shader
		mat.set_shader_parameter("ring_color", color)
		mat.set_shader_parameter("thickness", thickness)
		ring_mat_cache[key] = mat
	return ring_mat_cache[key]

func _make_ring(holder: Node3D, radius: float, color: Color, thickness := 0.14) -> MeshInstance3D:
	var ring := MeshInstance3D.new()
	ring.mesh = ring_quad
	ring.material_override = _ring_material(color, thickness)
	ring.rotation.x = -PI * 0.5
	ring.position = Vector3(0, 0.04, 0)
	ring.scale = Vector3.ONE * radius
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	holder.add_child(ring)
	return ring

func shape(parent: Node3D, mesh: Mesh, color: Color, pos: Vector3, size: Vector3, shadows := true) -> MeshInstance3D:
	var part := MeshInstance3D.new()
	part.mesh = mesh
	part.material_override = material(color)
	part.position = pos
	part.scale = size
	part.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if shadows else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(part)
	return part

func apply(snapshot: Dictionary, index: int) -> void:
	elapsed = 0
	is_clans = snapshot.get("clans") is Array
	player_count = snapshot.get("players", []).size()
	if index >= 0 and index < player_count:
		hero_id = int(snapshot.players[index].get("uid", -1))
	var incoming := {}
	for group in ["units", "props", "loot"]:
		for row in snapshot.get(group, []):
			var id := int(row.id)
			incoming[id] = row
			var target := Vector3(row.x / SCALE, floor_height(row.x, row.y) + float(row.get("z", 0)) / SCALE, -row.y / SCALE)
			var facing := deg_to_rad(float(row.get("f", 90)) + 90.0)
			var actor_key := "%s:%s:%s" % [group, str(row.get("t", "")), str(row.get("form", ""))]
			if actors.has(id) and str(actors[id].get_meta("actor_key", "")) != actor_key:
				actors[id].queue_free()
				actors.erase(id)
				actor_rings.erase(id)
			if not actors.has(id):
				actors[id] = _actor(row, group)
				actors[id].set_meta("actor_key", actor_key)
				actors[id].position = target
				actors[id].rotation.y = facing
				add_child(actors[id])
			starts[id] = actors[id].position
			targets[id] = target
			target_rotations[id] = facing
			if actors[id].has_meta("maternity"):
				var dress: MeshInstance3D = actors[id].get_meta("maternity")
				dress.set_blend_shape_value(0, clampf((float(row.get("belly", 1)) - 1.0) / 0.4, 0.0, 1.0))
			if actors[id].has_meta("bus_root"):
				var away := bool(row.get("busAway", false))
				var bus_node: Node3D = actors[id].get_meta("bus_root")
				bus_node.visible = not away
				var rider: Node3D = actors[id].get_meta("rider_root")
				if rider:
					rider.visible = true
					var rest_y := float(actors[id].get_meta("rider_rest_y", 0.0))
					var drop_y := float(actors[id].get_meta("rider_drop_y", -1.18))
					rider.position.y = (rest_y + drop_y) if away else rest_y
					var tl := rider.find_child("ThighL", true, false) as Node3D
					var tr := rider.find_child("ThighR", true, false) as Node3D
					if tl and tr:
						tl.rotation = Vector3(0.18, 0.0, -0.78) if away else Vector3.ZERO
						tr.rotation = Vector3(0.18, 0.0, 0.78) if away else Vector3.ZERO
			if actors[id].has_meta("ice_ring"):
				actors[id].get_meta("ice_ring").visible = bool(row.get("locked", false))
			var action = row.get("a", "idle")
			if actors[id].has_meta("motion"):
				var motion = actors[id].get_meta("motion")
				motion.show_action(action, float(row.get("attackPeriod", 1.7)), action in ["attack", "cast"] and row.get("seq", 0) != rows.get(id, {}).get("seq", 0))
	for id in actors.keys():
		if not incoming.has(id):
			actors[id].queue_free()
			actors.erase(id)
			targets.erase(id)
			starts.erase(id)
			target_rotations.erase(id)
			actor_rings.erase(id)
			selected.erase(id)
	rows = incoming
	_refresh_rings()
	effects.apply(snapshot.get("fx", []), self)
	if not initialized and targets.has(hero_id):
		initialized = true
		focus = targets[hero_id]
		selected.assign([hero_id])
		_refresh_rings()

func _ensure_hero_marker() -> void:
	if hero_id <= 0 or not actors.has(hero_id):
		return
	var holder: Node3D = actors[hero_id]
	var dead := bool(rows.get(hero_id, {}).get("dead", false))
	if not is_instance_valid(hero_outer_ring) or hero_outer_ring.get_parent() != holder:
		if is_instance_valid(hero_outer_ring):
			hero_outer_ring.queue_free()
		hero_outer_ring = _make_ring(holder, 0.86, Color("#ffe885"), 0.11)
		hero_outer_ring.position.y = 0.055
	hero_outer_ring.visible = not dead
	if not is_instance_valid(hero_chevron) or hero_chevron.get_parent() != holder:
		if is_instance_valid(hero_chevron):
			hero_chevron.queue_free()
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		# Crisp forward arrow (+Z in actor local space)
		st.add_vertex(Vector3(0.0, 0.0, 1.18))
		st.add_vertex(Vector3(-0.26, 0.0, 0.82))
		st.add_vertex(Vector3(0.26, 0.0, 0.82))
		st.add_vertex(Vector3(0.0, 0.0, 1.18))
		st.add_vertex(Vector3(0.26, 0.0, 0.82))
		st.add_vertex(Vector3(-0.26, 0.0, 0.82))
		st.generate_normals()
		hero_chevron = MeshInstance3D.new()
		hero_chevron.mesh = st.commit()
		hero_chevron.position = Vector3(0.0, 0.065, 0.0)
		hero_chevron.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var cmat := StandardMaterial3D.new()
		cmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		cmat.albedo_color = Color("#8af5d2")
		hero_chevron.material_override = cmat
		holder.add_child(hero_chevron)
	hero_chevron.visible = not dead

func _refresh_rings() -> void:
	_ensure_hero_marker()
	for id in actor_rings:
		var ring: MeshInstance3D = actor_rings[id]
		if not is_instance_valid(ring) or not rows.has(id):
			continue
		var r: Dictionary = rows[id]
		var dead := bool(r.get("dead", false))
		ring.visible = not dead
		if dead:
			continue
		var p := int(r.get("p", 11))
		var is_self: bool = id == hero_id
		var is_selected: bool = id in selected
		var is_hovered: bool = id == hovered_id
		if aiming_cast and is_hovered:
			ring.material_override = _ring_material(Color("#7ae4f5"), 0.14)
			ring.scale = Vector3.ONE * (0.82 if r.get("boss", false) else 0.72)
		elif is_self:
			ring.material_override = _ring_material(Color("#7ff5c8") if is_selected else Color("#ffe27a"), 0.14)
			ring.scale = Vector3.ONE * 0.72
		elif is_selected:
			ring.material_override = _ring_material(Color("#82e9ba"), 0.09)
			ring.scale = Vector3.ONE * 0.68
		elif r.get("motherGuard", false):
			ring.material_override = _ring_material(Color("#ffd970"), 0.09)
			ring.scale = Vector3.ONE * 0.64
		elif r.get("busPassenger", false):
			ring.material_override = _ring_material(Color("#78e3ff"), 0.10)
			ring.scale = Vector3.ONE * 0.66
		elif p < 6:
			var c: Color = TEAM[p % TEAM.size()]
			ring.material_override = _ring_material(Color(c.r, c.g, c.b, 0.85 if is_hovered else 0.65), 0.08)
			ring.scale = Vector3.ONE * 0.60
		elif r.get("boss", false):
			ring.material_override = _ring_material(Color("#ff9b42") if not is_hovered else Color("#ffd288"), 0.12)
			ring.scale = Vector3.ONE * 0.78
		elif r.get("ranged", false):
			ring.material_override = _ring_material(Color("#6ae8ff") if is_hovered else Color("#52c6e8aa"), 0.10)
			ring.scale = Vector3.ONE * (0.56 if is_hovered else 0.50)
		else:
			ring.material_override = _ring_material(Color("#e86c5a") if is_hovered else Color(0.75, 0.34, 0.30, 0.36), 0.07)
			ring.scale = Vector3.ONE * (0.48 if is_hovered else 0.40)

func _actor(row: Dictionary, group: String) -> Node3D:
	var holder := Node3D.new()
	var color := Color("#a83f37")
	if row.has("p") and row.p >= 0 and row.p < TEAM.size():
		color = TEAM[int(row.p)]
	if row.has("form") and CUSTOM_FORM_MODELS.has(row.get("form")):
		var form_name: String = str(row.get("form"))
		var form_path: String = CUSTOM_FORM_MODELS[form_name]
		if ResourceLoader.exists(form_path):
			if not model_cache.has(form_path):
				model_cache[form_path] = load(form_path)
			var inst: Node3D = model_cache[form_path].instantiate()
			var form_scale := 0.96 if form_name == "liaz_bus" else 0.92 if form_name == "zhiguli" else 0.78 if form_name == "bio_pigeon" else 0.90
			_attach_model(holder, inst, row, {"scale": form_scale}, false)
			if holder.has_meta("motion"):
				holder.get_meta("motion").show_action("walk" if form_name == "liaz_bus" else "idle", 1.0, false)
		if group == "units":
			actor_rings[int(row.id)] = _make_ring(holder, 0.44, color)
		return holder
	if row.get("form") == "tactician":
		var figure: Node3D = preload("res://content/models/Mage.glb").instantiate()
		_attach_model(holder, figure, row, {}, false)
		if holder.has_meta("motion"):
			holder.get_meta("motion").show_action("idle", 1.0, false)
		return holder
	if group == "loot":
		var item: Dictionary = catalog.get("models", {}).get("items", {}).get(row.t, {})
		if item.get("external", false):
			_load_mod.call_deferred(weakref(holder), row, item)
			return holder
		var prefab: String = str(item.get("prefab", "chest"))
		if prefab == "blade":
			shape(holder, BoxMesh.new(), Color("#c8d6d8"), Vector3(0, 0.46, 0), Vector3(0.08, 0.58, 0.04))
			shape(holder, BoxMesh.new(), Color("#caa45c"), Vector3(0, 0.24, 0), Vector3(0.26, 0.06, 0.07))
			shape(holder, BoxMesh.new(), Color("#634934"), Vector3(0, 0.13, 0), Vector3(0.06, 0.16, 0.06))
		elif prefab == "potion":
			shape(holder, cylinder("pot_body", 0.13, 0.16, 0.28, 8), Color("#46b595"), Vector3(0, 0.18, 0), Vector3.ONE)
			shape(holder, cylinder("pot_neck", 0.06, 0.09, 0.12, 8), Color("#d7cbb4"), Vector3(0, 0.35, 0), Vector3.ONE)
		elif prefab == "relic":
			shape(holder, PrismMesh.new(), Color("#7be0c7"), Vector3(0, 0.32, 0), Vector3(0.28, 0.44, 0.28))
			shape(holder, BoxMesh.new(), Color("#cfb36e"), Vector3(0, 0.10, 0), Vector3(0.32, 0.10, 0.32))
		else:
			var chest_glb := _spawn_cached_glb(PROP_GLBS["chest"][0])
			if chest_glb:
				chest_glb.scale = Vector3.ONE * float(PROP_GLBS["chest"][1])
				for mesh in chest_glb.find_children("*", "MeshInstance3D", true, false):
					mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
				holder.add_child(chest_glb)
			else:
				shape(holder, BoxMesh.new(), Color("#7e5838"), Vector3(0, 0.17, 0), Vector3(0.46, 0.28, 0.34))
				shape(holder, BoxMesh.new(), Color("#cfa95e"), Vector3(0, 0.33, 0), Vector3(0.50, 0.07, 0.38))
		return holder
	if group == "props" or row.has("form"):
		var form: String = row.get("form", "")
		holder.scale *= clampf(float(row.get("size", 1)), 0.5, 2.4)
		if form in ["barrel", "powder"]:
			var bspec: Array = PROP_GLBS[form]
			var bglb := _spawn_cached_glb(bspec[0])
			if bglb:
				bglb.scale = Vector3.ONE * float(bspec[1])
				for mesh in bglb.find_children("*", "MeshInstance3D", true, false):
					mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
				if form == "powder":
					_tint_glb(bglb, Color("#c9382b"), 0.18)
				holder.add_child(bglb)
			else:
				var wood_col := Color("#b8352a") if form == "powder" else Color("#7d5836")
				shape(holder, cylinder("barrel", 0.30, 0.29, 0.84, 10), wood_col, Vector3.UP * 0.42, Vector3.ONE)
			if form == "powder":
				shape(holder, cylinder("fuse", 0.035, 0.035, 0.22, 5), Color("#f2d08b"), Vector3.UP * 0.98, Vector3.ONE)
				var spark := MeshInstance3D.new()
				var sph := SphereMesh.new()
				sph.radius = 0.10
				sph.height = 0.20
				sph.radial_segments = 6
				sph.rings = 4
				spark.mesh = sph
				spark.position = Vector3.UP * 1.12
				spark.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				var smat := StandardMaterial3D.new()
				smat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
				smat.albedo_color = Color("#ffae33")
				spark.material_override = smat
				holder.add_child(spark)
				holder.set_meta("powder_spark", spark)
			var target_scale := holder.scale
			holder.scale = target_scale * 0.2
			var pop := holder.create_tween()
			pop.tween_property(holder, "scale", target_scale, 0.24).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
		elif form == "crate":
			var cgl := _spawn_cached_glb(PROP_GLBS["crate"][0])
			if cgl:
				cgl.scale = Vector3.ONE * float(PROP_GLBS["crate"][1])
				for mesh in cgl.find_children("*", "MeshInstance3D", true, false):
					mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
				holder.add_child(cgl)
			else:
				shape(holder, BoxMesh.new(), Color("#886440"), Vector3.UP * 0.40, Vector3(0.84, 0.80, 0.84))
				for height in [0.11, 0.72]:
					shape(holder, BoxMesh.new(), Color("#5c442c"), Vector3.UP * height, Vector3(0.88, 0.09, 0.88))
				shape(holder, BoxMesh.new(), Color("#b48d5a"), Vector3.UP * 0.83, Vector3(0.82, 0.06, 0.82))
		elif form in ["crystal", "ice", "portal", "rift", "pulseRune"]:
			var crys_col := Color("#84ccdf") if form == "ice" else Color("#9376ca") if form == "crystal" else Color("#8d52a1") if form == "rift" else Color("#5cd2c2") if form == "portal" else Color("#8be095")
			shape(holder, cylinder("pedestal", 0.56, 0.64, 0.24, 6), Color("#546461"), Vector3.UP * 0.12, Vector3.ONE)
			shape(holder, cylinder("spire", 0.0, 0.44, 1.55, 5), crys_col, Vector3.UP * 0.88, Vector3.ONE)
			var shard := shape(holder, cylinder("shard", 0.0, 0.24, 0.78, 5), crys_col.lightened(0.15), Vector3(0.38, 0.42, 0.12), Vector3.ONE)
			shard.rotation.z = -0.45
			if form == "ice":
				var ice_ring := _make_ring(holder, 0.85, Color("#64ffff"), 0.18)
				ice_ring.visible = bool(row.get("locked", false))
				holder.set_meta("ice_ring", ice_ring)
		elif form == "textbook":
			var cover := shape(holder, BoxMesh.new(), Color("#8c3b2b"), Vector3(0, 0.45, 0), Vector3(0.46, 0.12, 0.58), false)
			cover.rotation.y = 0.4
			var pages := shape(holder, BoxMesh.new(), Color("#f7edd2"), Vector3(0, 0.47, 0), Vector3(0.40, 0.08, 0.52), false)
			pages.rotation.y = 0.4
			var glow_ring := _make_ring(holder, 0.92, Color("#ffd870"), 0.14)
			holder.set_meta("textbook_mesh", cover)
			holder.set_meta("textbook_ring", glow_ring)
		else:
			shape(holder, cylinder("stone", 0.36, 0.62, 0.62, 6), Color("#70776d"), Vector3.UP * 0.31, Vector3.ONE)
		return holder

	var models = catalog.get("models", {})
	var descriptor: Dictionary = models.get("heroes", {}).get(row.t, models.get("bosses", {}).get(row.t, models.get("creeps", {}).get(row.t, {})))
	if descriptor.has("prefab") and not descriptor.has("file"):
		var prefab_name: String = str(descriptor.prefab)
		if CREATURE_MODELS.has(prefab_name):
			var cspec: Array = CREATURE_MODELS[prefab_name]
			var cglb := _spawn_cached_glb(cspec[0])
			if cglb:
				var vis_scale := float(cspec[1])
				var is_mage := bool(row.get("ranged", false)) or str(row.get("t", "")) == "n05J"
				var is_leader := bool(row.get("boss", false)) or str(row.get("t", "")) == "n009"
				if prefab_name == "arachnid":
					if is_leader:
						vis_scale *= 1.18
					elif is_mage:
						vis_scale *= 1.02
					else:
						vis_scale *= 0.88
				_attach_model(holder, cglb, row, {"scale": vis_scale}, false)
				var stride_map := {"arachnid": 1.05, "beast": 1.65, "hydra": 1.55, "golem": 1.95}
				holder.set_meta("stride_ref", float(stride_map.get(prefab_name, 1.5)))
				holder.set_meta("walk_body", cglb)
				holder.set_meta("walk_body_base_y", cglb.position.y)
				if prefab_name == "arachnid":
					if is_leader:
						_tint_glb(cglb, Color("#6b2626"), 0.18)
						# Wide crystalline dorsal crest matching the top boss bar
						for ci in [-1, 0, 1]:
							var sp := shape(holder, cylinder("boss_crest", 0.0, 0.14 if ci == 0 else 0.10, 0.72 if ci == 0 else 0.52, 5), Color("#ff8f4a") if ci == 0 else Color("#ffd478"), Vector3(ci * 0.24, 0.78 if ci == 0 else 0.64, -0.05), Vector3.ONE, false)
							sp.rotation.z = -ci * 0.42
							var sm := StandardMaterial3D.new()
							sm.albedo_color = Color("#ff9447") if ci == 0 else Color("#ffd97d")
							sm.emission_enabled = true
							sm.emission = Color("#ff8a3d")
							sm.emission_energy_multiplier = 1.1
							sp.material_override = sm
						holder.set_meta("head_height", 1.38)
					elif is_mage:
						_tint_glb(cglb, Color("#35395c"), 0.12)
						# Two glowing crystal facets + floating cyan diamond marker
						for side in [-1.0, 1.0]:
							var facet := shape(holder, PrismMesh.new(), Color("#6be8ff"), Vector3(side * 0.22, 0.56, -0.04), Vector3(0.16, 0.34, 0.14), false)
							facet.rotation.z = -side * 0.35
							var fm := StandardMaterial3D.new()
							fm.albedo_color = Color("#70e8ff")
							fm.emission_enabled = true
							fm.emission = Color("#58d6ff")
							fm.emission_energy_multiplier = 1.4
							facet.material_override = fm
						var diam := shape(holder, PrismMesh.new(), Color("#9ef5ff"), Vector3(0.0, 1.08, 0.0), Vector3(0.22, 0.28, 0.22), false)
						var dm := StandardMaterial3D.new()
						dm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
						dm.albedo_color = Color("#8ef2ff")
						diam.material_override = dm
						holder.set_meta("mage_diamond", diam)
						holder.set_meta("head_height", 1.25)
					else:
						_tint_glb(cglb, Color("#2f343a"), 0.0)
						holder.set_meta("head_height", 0.78)
				if holder.has_meta("motion"):
					holder.get_meta("motion").show_action("idle", 1.0, false)
				actor_rings[int(row.id)] = _make_ring(holder, 0.55, Color("#e86c5a"))
				return holder
		var body := MeshInstance3D.new()
		body.mesh = creatures.mesh_for(prefab_name)
		body.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		holder.add_child(body)
		holder.set_meta("creature", body)
		holder.scale *= clampf(float(row.get("size", 1)), 0.45, 2.4)
		actor_rings[int(row.id)] = _make_ring(holder, 0.55, Color("#e86c5a"))
		return holder

	var team_skin: bool = skins.has(row.t) and TEAM_MODELS.has(row.t) and not descriptor.get("external", false)
	var model: Node3D
	if not descriptor.get("external", false):
		var path: String = TEAM_MODELS[row.t] if team_skin else "res://content/models/" + str(descriptor.get("file", "Skeleton_Minion.glb"))
		if ResourceLoader.exists(path):
			if not model_cache.has(path):
				model_cache[path] = load(path)
			model = model_cache[path].instantiate()
	if model:
		var custom_rig: bool = team_skin and TEAM_MODELS.has(row.t)
		_attach_model(holder, model, row, descriptor, models.get("heroes", {}).has(row.t) and not custom_rig)
	elif descriptor.get("external", false):
		_load_mod.call_deferred(weakref(holder), row, descriptor)
	else:
		shape(holder, CapsuleMesh.new(), color, Vector3.UP * 0.65, Vector3(0.65, 0.7, 0.65))
	holder.set_meta("head_height", 1.78 if int(row.get("p", 11)) < 6 else (1.85 if row.get("boss", false) else 1.25))
	if team_skin and model and row.t == "H00M":
		var dress := model.find_child("maternity", true, false) as MeshInstance3D
		if dress:
			holder.set_meta("maternity", dress)
	if team_skin and model and row.t == "H018":
		var bus_root := model.find_child("BusMesh", true, false) as Node3D
		if not bus_root:
			bus_root = model.find_child("BusRoot", true, false) as Node3D
		var rider_root := model.find_child("RiderMesh", true, false) as Node3D
		if not rider_root:
			rider_root = model.find_child("RiderRoot", true, false) as Node3D
		if bus_root and rider_root:
			holder.set_meta("bus_root", bus_root)
			holder.set_meta("rider_root", rider_root)
			holder.set_meta("rider_rest_y", rider_root.position.y)
			holder.set_meta("rider_drop_y", -1.18 if rider_root.name == "RiderMesh" else (0.72 - rider_root.position.y))
	if int(row.get("p", 11)) < 6:
		var look: Dictionary = descriptor.get("look", {})
		if not look.is_empty() and not team_skin:
			var gear := _costume_anchor(holder, model, "chest")
			var accent := Color(look.accent)
			var detail: String = look.detail
			if detail in ["banner", "relic", "staff", "flame"]:
				shape(gear, cylinder("staff", 0.035, 0.035, 1.8, 7), accent, Vector3(0.41, 0.9, 0), Vector3.ONE)
				shape(gear, PrismMesh.new(), accent, Vector3(0.41, 1.9, 0), Vector3(0.36, 0.45, 0.17))
			elif detail in ["horns", "fins", "antlers", "wings"]:
				for side in [-1, 1]:
					var fin := shape(gear, PrismMesh.new(), accent, Vector3(side * 0.35, 1.15, -0.12), Vector3(0.22, 0.56, 0.24))
					fin.rotation.z = side * -0.39
			else:
				shape(gear, BoxMesh.new(), accent, Vector3(0.31, 0.86, 0.13), Vector3(0.27, 0.4, 0.23))
	actor_rings[int(row.id)] = _make_ring(holder, 0.62 if int(row.get("p", 11)) < 6 else 0.48, color)
	return holder

# Shape coordinates are authored in the actor's rest pose. Keep their local axes
# in that frame while the selected joint carries them through the animation.
func _costume_anchor(holder: Node3D, model: Node3D, bone: String) -> Node3D:
	if not model:
		return holder
	var rigs := model.find_children("*", "Skeleton3D", true, false)
	if rigs.is_empty():
		return holder
	var rig: Skeleton3D = rigs[0]
	var index := rig.find_bone(bone)
	if index < 0:
		return holder
	var bind := rig.get_bone_global_rest(index)
	var ancestor: Node3D = rig
	while ancestor != holder:
		bind = ancestor.transform * bind
		ancestor = ancestor.get_parent()
	var attachment := BoneAttachment3D.new()
	rig.add_child(attachment)
	attachment.bone_name = bone
	var anchor := Node3D.new()
	attachment.add_child(anchor)
	anchor.transform = bind.affine_inverse()
	return anchor

func screen_position(id: int) -> Vector2:
	return camera.unproject_position(actors[id].position + Vector3.UP * 0.65)

func head_screen_position(id: int) -> Vector2:
	var h := float(actors[id].get_meta("head_height", 1.25)) * clampf(float(rows.get(id, {}).get("size", 1.0)), 0.7, 2.0)
	return camera.unproject_position(actors[id].position + Vector3.UP * h)

func _is_prop_row(r: Dictionary) -> bool:
	if not r.has("form"):
		return false
	return (not r.has("p")) or str(r.get("form", "")) in ["tactician", "liaz_bus", "zhiguli"]

func is_enemy_row(r: Dictionary, owner: int) -> bool:
	if _is_prop_row(r) or not r.has("p"):
		return false
	var p := int(r.get("p", 11))
	if p >= 6:
		return true
	if is_clans and owner >= 0 and player_count >= 2:
		var half := maxi(1, floori(player_count / 2.0))
		return (owner < half) != (p < half)
	return false

func _hitbox_distance(id: int, point: Vector2, r: Dictionary, is_prop: bool, is_loot: bool) -> float:
	var base: Vector3 = actors[id].position
	var unit_scale: float = clampf(float(r.get("size", 1.0)), 0.6, 2.2)
	var default_h: float = 0.55 if is_loot else (1.15 if is_prop else (1.55 if r.get("boss", false) else 1.20))
	var top_h: float = float(actors[id].get_meta("head_height", default_h)) * unit_scale
	var p_bot_3d := base + Vector3.UP * 0.10
	var p_top_3d := base + Vector3.UP * top_h
	if camera.is_position_behind(p_bot_3d) and camera.is_position_behind(p_top_3d):
		return 999999.0
	var p_bot := camera.unproject_position(p_bot_3d)
	var p_top := camera.unproject_position(p_top_3d)
	var p_mid := (p_bot + p_top) * 0.5
	var closest := Geometry2D.get_closest_point_to_segment(point, p_bot, p_top)
	# Blend capsule segment distance with body center so hovering directly over a mob in a crowd wins cleanly
	return point.distance_to(closest) * 0.72 + point.distance_to(p_mid) * 0.28

func nearest(point: Vector2, own_only := false, owner := -1, skip_allies := false, units_only := false) -> int:
	var best_score := 999999.0
	var best := -1
	var zoom_scale := clampf(19.0 / clampf(zoom, 8.0, 32.0), 0.65, 1.6)
	var cam_pos := camera.global_position
	for id in actors:
		var r: Dictionary = rows.get(id, {})
		if r.get("dead", false):
			continue
		var is_prop := _is_prop_row(r)
		var is_loot := not r.has("p") and not is_prop
		if units_only and (is_prop or is_loot):
			continue
		if own_only and not controllable(id, owner):
			continue
		if skip_allies and owner >= 0 and r.has("p") and not is_enemy_row(r, owner) and r.get("form", "") != "tactician":
			continue
		var unit_scale: float = clampf(float(r.get("size", 1.0)), 0.7, 2.0)
		var is_hero := int(r.get("p", 11)) < 6 and not is_prop and not is_loot
		var base_rad := 34.0 if r.get("boss", false) else (20.0 if (is_prop or is_loot) else (26.0 if is_hero else 22.0))
		var max_dist := base_rad * unit_scale * zoom_scale
		var d := _hitbox_distance(id, point, r, is_prop, is_loot)
		if d >= max_dist:
			continue
		var cam_depth: float = (actors[id] as Node3D).position.distance_to(cam_pos)
		var score: float = d + cam_depth * 0.14
		if skip_allies:
			if is_enemy_row(r, owner):
				score -= 8.0
			elif is_loot or r.get("form", "") == "tactician":
				score -= 5.0
		elif units_only:
			if is_enemy_row(r, owner):
				score -= 6.0
			elif id == hero_id:
				score += 10.0
		if score < best_score:
			best_score = score
			best = id
	return best

func clamp_focus(pos: Vector3) -> Vector3:
	return Vector3(clampf(pos.x, -44.0, 44.0), pos.y, clampf(pos.z, -44.0, 48.0))

func focus_on(pos: Vector3, follow := false) -> void:
	camera_follow = follow
	focus = clamp_focus(pos)

func pan_camera(screen_delta: Vector2) -> void:
	camera_follow = false
	var speed := zoom * 0.0022
	focus = clamp_focus(focus + Vector3(-screen_delta.x * speed, 0.0, -screen_delta.y * speed * 1.25))

func center_on_hero() -> void:
	if hero_id > 0 and rows.has(hero_id):
		selected.assign([hero_id])
		_refresh_rings()
	camera_follow = true
	if actors.has(hero_id):
		focus = clamp_focus(actors[hero_id].position)

func controllable(id: int, owner: int) -> bool:
	var r: Dictionary = rows.get(id, {})
	return not r.get("dead", false) and (id == hero_id or (int(r.get("p", -1)) == owner and r.get("control") is Dictionary))

func ground_point(screen: Vector2) -> Vector2:
	var origin := camera.project_ray_origin(screen)
	var direction := camera.project_ray_normal(screen)
	var low := 0.0
	var high := 220.0
	for i in 18:
		var middle := (low + high) * 0.5
		var p := origin + direction * middle
		if p.y > floor_height(p.x * SCALE, -p.z * SCALE):
			low = middle
		else:
			high = middle
	var point := origin + direction * high
	return Vector2(point.x * SCALE, -point.z * SCALE)

func _position_camera() -> void:
	if demo_mode:
		camera.fov = 38
		var sway := sin(Time.get_ticks_msec() * 0.00018) * 0.75
		camera.position = Vector3(7.5 + sway, 4.4, -3.4)
		camera.look_at(Vector3(-2.4, 1.15, -12.4))
		return
	camera.fov = 42
	var shake_off := Vector3.ZERO
	if shake_trauma > 0.001:
		var mag := shake_trauma * shake_trauma * 0.45
		shake_off = Vector3(randf_range(-mag, mag), randf_range(-mag * 0.6, mag * 0.6), randf_range(-mag, mag))
	camera.position = focus + Vector3(0, zoom * 0.92, zoom * 0.79) + shake_off
	camera.look_at(focus + shake_off * 0.4)

func _process(delta: float) -> void:
	elapsed += delta
	if preview_return_at > 0 and Time.get_ticks_msec() >= preview_return_at:
		preview_return_at = 0
		if is_instance_valid(preview_motion):
			preview_motion.show_action("idle", 1.0, false)
	if not ranged_shots.is_empty():
		var expired_shots: Array = []
		for sid in ranged_shots:
			ranged_shots[sid].ttl = float(ranged_shots[sid].ttl) - delta
			if float(ranged_shots[sid].ttl) <= 0.0:
				expired_shots.append(sid)
		for sid in expired_shots:
			ranged_shots.erase(sid)
	if shake_trauma > 0.0:
		shake_trauma = maxf(0.0, shake_trauma - delta * 2.4)
	if not hit_flashes.is_empty():
		var expired: Array = []
		for fid in hit_flashes:
			hit_flashes[fid] = float(hit_flashes[fid]) - delta
			if not actors.has(fid) or float(hit_flashes[fid]) <= 0.0:
				expired.append(fid)
				if actors.has(fid):
					var base_sc: Vector3 = actors[fid].get_meta("base_scale", Vector3.ONE)
					actors[fid].scale = base_sc
			else:
				if not actors[fid].has_meta("base_scale"):
					actors[fid].set_meta("base_scale", actors[fid].scale)
				var base_sc: Vector3 = actors[fid].get_meta("base_scale", Vector3.ONE)
				var pulse := 1.0 + 0.10 * (float(hit_flashes[fid]) / 0.11)
				actors[fid].scale = Vector3(base_sc.x * pulse, base_sc.y / sqrt(pulse), base_sc.z * pulse)
		for fid in expired:
			hit_flashes.erase(fid)
	var smooth := 1.0 - exp(-15.0 * delta)
	var rot_smooth := 1.0 - exp(-14.0 * delta)
	for id in targets:
		if not actors.has(id):
			continue
		var holder: Node3D = actors[id]
		var prev_pos := holder.position
		holder.position = prev_pos.lerp(targets[id], smooth)
		var horiz_speed := Vector2(holder.position.x - prev_pos.x, holder.position.z - prev_pos.z).length() / maxf(delta, 0.001)
		var row: Dictionary = rows.get(id, {})
		if row.has("loot"):
			holder.rotation.y += delta * 0.9
		elif target_rotations.has(id):
			holder.rotation.y = lerp_angle(holder.rotation.y, target_rotations[id], rot_smooth)
		if holder.has_meta("motion"):
			var motion = holder.get_meta("motion")
			var srv_action: String = str(row.get("a", "idle"))
			var is_dead := bool(row.get("dead", false)) or srv_action == "death"
			if not is_dead and srv_action == "idle" and horiz_speed > 0.45:
				motion.show_action("walk", 1.0, false)
			elif not is_dead and srv_action == "walk" and horiz_speed < 0.08:
				motion.show_action("idle", 1.0, false)
			if motion.playing == "walk":
				var stride_ref := float(holder.get_meta("stride_ref", 2.15))
				motion.set_walk_rate(clampf(horiz_speed / maxf(0.4, stride_ref), 0.75, 3.2))
				if holder.has_meta("walk_body"):
					var wb: Node3D = holder.get_meta("walk_body")
					var base_y := float(holder.get_meta("walk_body_base_y", 0.0))
					var cadence := clampf(horiz_speed / maxf(0.4, stride_ref), 0.8, 3.0) * 11.0
					var phase := Time.get_ticks_msec() * 0.001 * cadence + float(id % 13)
					wb.position.y = base_y + absf(sin(phase)) * 0.045
			elif holder.has_meta("walk_body"):
				var wb: Node3D = holder.get_meta("walk_body")
				wb.position.y = lerpf(wb.position.y, float(holder.get_meta("walk_body_base_y", 0.0)), smooth)
		if holder.has_meta("creature"):
			var body: Node3D = holder.get_meta("creature")
			var action: String = row.get("a", "idle")
			if action == "idle" and horiz_speed > 0.45:
				action = "walk"
			var phase := Time.get_ticks_msec() * 0.011 + float(id % 11)
			body.position.y = absf(sin(phase)) * 0.13 if action == "walk" else 0.025 * sin(phase * 0.35)
			body.position.z = sin(phase * 1.4) * 0.14 if action in ["attack", "cast"] else 0.0
			body.rotation.x = sin(phase) * 0.22 if action in ["attack", "cast"] else (0.08 if action == "walk" else 0.0)
			body.rotation.z = 1.38 if action == "death" else (sin(phase) * 0.11 if action == "walk" else 0.0)
		if actors[id].has_meta("powder_spark"):
			var sp: Node3D = actors[id].get_meta("powder_spark")
			var pulse := 0.82 + 0.32 * sin(Time.get_ticks_msec() * 0.018 + float(id % 7))
			sp.scale = Vector3.ONE * pulse
		if actors[id].has_meta("mage_diamond"):
			var dm: Node3D = actors[id].get_meta("mage_diamond")
			dm.rotation.y += delta * 2.4
			dm.position.y = 1.08 + 0.08 * sin(Time.get_ticks_msec() * 0.006 + float(id % 7))
		if actors[id].has_meta("textbook_mesh"):
			var tb: Node3D = actors[id].get_meta("textbook_mesh")
			tb.rotation.y += delta * 3.2
	for f in flames:
		var n: Node3D = f.node
		var t := Time.get_ticks_msec() * 0.005 + float(f.phase)
		n.position.y = float(f.y) + 0.04 * sin(t)
		n.scale = Vector3(0.34 + 0.05 * sin(t * 1.7), 0.62 + 0.14 * cos(t * 2.1), 0.34 + 0.05 * sin(t * 1.7))
	if camera_follow:
		var id = selected.front() if selected.size() else hero_id
		if actors.has(id):
			focus = focus.lerp(actors[id].position, 1.0 - exp(-8.0 * delta))
	_position_camera()
	_update_banner_occlusion(delta)

func _update_banner_occlusion(delta: float) -> void:
	if banners.is_empty():
		return
	var sight_targets: Array[Vector3] = []
	if not demo_mode:
		if actors.has(hero_id):
			sight_targets.append(actors[hero_id].position + Vector3(0.0, 1.0, 0.0))
		if not selected.is_empty():
			var sel_id := int(selected.front())
			if sel_id != hero_id and actors.has(sel_id):
				sight_targets.append(actors[sel_id].position + Vector3(0.0, 1.0, 0.0))
		sight_targets.append(focus + Vector3(0.0, 0.8, 0.0))
	var cam := camera.position
	var smooth := 1.0 - exp(-12.0 * delta)
	for b in banners:
		var bp: Vector3 = b.pos
		var occluded := false
		for tp in sight_targets:
			var ab := tp - cam
			var len_sq := ab.length_squared()
			if len_sq > 0.001:
				var t := clampf((Vector3(bp.x, bp.y + 3.2, bp.z) - cam).dot(ab) / len_sq, 0.0, 1.0)
				if t > 0.05 and t < 0.99:
					var closest := cam + ab * t
					if absf(closest.x - bp.x) < 2.4 and absf(closest.z - bp.z) < 2.4 and closest.y >= bp.y - 0.6 and closest.y <= bp.y + 7.2:
						occluded = true
						break
			if tp.z < bp.z + 0.5 and tp.z > bp.z - 8.5 and absf(tp.x - bp.x) < 2.2:
				occluded = true
				break
		var target_a := 0.14 if occluded else 1.0
		var next_a := lerpf(float(b.alpha), target_a, smooth)
		b.alpha = next_a
		var bmat: StandardMaterial3D = b.mat
		var bmesh: MeshInstance3D = b.node
		if next_a < 0.98:
			bmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			bmat.albedo_color = Color(1.0, 1.0, 1.0, next_a)
			bmesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		else:
			bmat.transparency = BaseMaterial3D.TRANSPARENCY_DISABLED
			bmat.albedo_color = Color.WHITE
			bmesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON

func set_preview(enabled: bool, hero_id_to_show := "") -> void:
	demo_mode = enabled
	var target_hero := hero_id_to_show if not hero_id_to_show.is_empty() else (preview_hero_id if not preview_hero_id.is_empty() else "H00M")
	if not enabled:
		if has_node("Preview"):
			get_node("Preview").visible = false
		return
	if has_node("Preview") and preview_hero_id == target_hero:
		get_node("Preview").visible = true
		return
	if has_node("Preview"):
		var old_p := get_node("Preview")
		remove_child(old_p)
		old_p.queue_free()
	preview_motion = null
	preview_return_at = 0
	preview_hero_id = target_hero
	var preview := Node3D.new()
	preview.name = "Preview"
	add_child(preview)
	var model_path: String = TEAM_MODELS.get(target_hero, "")
	if model_path.is_empty() or not ResourceLoader.exists(model_path):
		var descriptor: Dictionary = catalog.get("models", {}).get("heroes", {}).get(target_hero, {})
		var fname := str(descriptor.get("file", "Knight.glb"))
		model_path = "res://content/models/" + fname
	if not ResourceLoader.exists(model_path):
		model_path = TEAM_MODELS["H00M"]
	if not model_cache.has(model_path):
		model_cache[model_path] = load(model_path)
	var holder := Node3D.new()
	var actor: Node3D = model_cache[model_path].instantiate()
	holder.add_child(actor)
	preview.add_child(holder)
	holder.position = Vector3(0.45, floor_height(0.45 * SCALE, 12.2 * SCALE), -12.2)
	holder.rotation.y = 0.55
	holder.scale = Vector3.ONE * 1.48
	for mesh in actor.find_children("*", "MeshInstance3D", true, false):
		mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	var motion := preload("res://art/Motion.gd").new()
	holder.add_child(motion)
	if motion.setup(actor, target_hero + "-team", {}, false):
		preview_motion = motion
		motion.show_action("idle", 1.0, false)
	else:
		motion.queue_free()
		for anim in actor.find_children("*", "AnimationPlayer", true, false):
			if anim.has_animation("Idle"):
				anim.play("Idle")

func preview_action(action := "attack") -> void:
	if is_instance_valid(preview_motion):
		preview_motion.show_action(action, 1.0, true)
		preview_return_at = Time.get_ticks_msec() + 1100

func cylinder(key: String, top: float, bottom: float, height: float, sides: int) -> CylinderMesh:
	if not prop_meshes.has(key):
		var mesh := CylinderMesh.new()
		mesh.top_radius = top
		mesh.bottom_radius = bottom
		mesh.height = height
		mesh.radial_segments = sides
		mesh.rings = 1
		prop_meshes[key] = mesh
	return prop_meshes[key]

func reset_match() -> void:
	for id in actors:
		actors[id].queue_free()
	actors.clear()
	targets.clear()
	starts.clear()
	target_rotations.clear()
	actor_rings.clear()
	hero_chevron = null
	hero_outer_ring = null
	ranged_shots.clear()
	rows.clear()
	selected.clear()
	hovered_id = -1
	hero_id = -1
	camera_follow = true
	aiming_cast = false
	initialized = false
	effects.last_event = -1
	effects.recent_skill_ms.clear()

func _load_mod(ref: WeakRef, row: Dictionary, descriptor: Dictionary) -> void:
	var model := await mod_models.fetch_model(descriptor)
	var holder = ref.get_ref()
	if not is_instance_valid(holder):
		if model:
			model.free()
		return
	if model:
		_attach_model(holder, model, row, descriptor, false)
	else:
		shape(holder, CapsuleMesh.new(), Color("#989d84"), Vector3.UP * 0.65, Vector3(0.65, 0.7, 0.65))

func _attach_model(holder: Node3D, model: Node3D, row: Dictionary, descriptor: Dictionary, use_baked: bool) -> void:
	holder.add_child(model)
	model.scale *= float(descriptor.get("scale", 1.0)) * float(row.get("size", 1.0)) * 0.85
	model.rotation.y = deg_to_rad(float(descriptor.get("yaw", 0)))
	for mesh in model.find_children("*", "MeshInstance3D", true, false):
		mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	var motion := preload("res://art/Motion.gd").new()
	holder.add_child(motion)
	var rig_id: String = row.t + "-team" if skins.has(row.t) else row.t
	if motion.setup(model, rig_id, descriptor.get("animations", {}), use_baked):
		holder.set_meta("motion", motion)
		if not holder.has_meta("stride_ref"):
			var is_hero := int(row.get("p", 11)) < 6
			var is_vehicle := str(row.get("t", "")) in ["H00F", "H018"]
			holder.set_meta("stride_ref", 2.4 if is_vehicle else (2.65 if is_hero else 1.85))
	else:
		motion.queue_free()
