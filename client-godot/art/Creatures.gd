extends RefCounted

var meshes := {}

func _append(surface: SurfaceTool, shape: Mesh, center: Vector3, size: Vector3, tint: Color, euler := Vector3.ZERO) -> void:
	var arrays: Array = shape.get_mesh_arrays()
	var basis := Basis.from_euler(euler) * Basis.from_scale(size)
	var normal_basis := basis.inverse().transposed()
	var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	for i in indices:
		surface.set_color(tint)
		surface.set_normal((normal_basis * normals[i]).normalized())
		surface.add_vertex(basis * vertices[i] + center)

func _box(surface: SurfaceTool, center: Vector3, size: Vector3, tint: Color, euler := Vector3.ZERO) -> void:
	var mesh := BoxMesh.new()
	mesh.size = Vector3.ONE
	_append(surface, mesh, center, size, tint, euler)

func _taper(surface: SurfaceTool, center: Vector3, top_r: float, bottom_r: float, height: float, sides: int, tint: Color, euler := Vector3.ZERO) -> void:
	var mesh := CylinderMesh.new()
	mesh.top_radius = top_r
	mesh.bottom_radius = bottom_r
	mesh.height = height
	mesh.radial_segments = sides
	mesh.rings = 1
	_append(surface, mesh, center, Vector3.ONE, tint, euler)

func _beam(surface: SurfaceTool, a: Vector3, b: Vector3, radius: float, sides: int, tint: Color) -> void:
	var delta := b - a
	var length := delta.length()
	if length < 0.001:
		return
	var dir := delta / length
	var up := Vector3.UP
	var rot := Quaternion(up, dir)
	if absf(dir.dot(up)) > 0.999:
		rot = Quaternion(Vector3.RIGHT, PI) if dir.y < 0.0 else Quaternion.IDENTITY
	var mesh := CylinderMesh.new()
	mesh.top_radius = radius
	mesh.bottom_radius = radius * 0.85
	mesh.height = length
	mesh.radial_segments = sides
	mesh.rings = 1
	var arrays: Array = mesh.get_mesh_arrays()
	var basis := Basis(rot)
	var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	var mid := (a + b) * 0.5
	for i in indices:
		surface.set_color(tint)
		surface.set_normal((basis * normals[i]).normalized())
		surface.add_vertex(basis * vertices[i] + mid)

func _crystal(surface: SurfaceTool, center: Vector3, radius: float, height: float, tint: Color, euler := Vector3.ZERO) -> void:
	_taper(surface, center + Vector3(0, height * 0.25, 0), 0.0, radius, height * 0.5, 5, tint, euler)
	_taper(surface, center - Vector3(0, height * 0.25, 0), radius, 0.0, height * 0.5, 5, tint.darkened(0.15), euler)

func mesh_for(form: String) -> ArrayMesh:
	if meshes.has(form):
		return meshes[form]
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	match form:
		"arachnid":
			# Compact arachnid proportioned to match its 24u collision radius (~0.62x)
			_taper(surface, Vector3(0, 0.38, -0.22), 0.22, 0.32, 0.58, 6, Color("#56415c"), Vector3(1.38, 0, 0))
			_crystal(surface, Vector3(0, 0.54, -0.28), 0.24, 0.58, Color("#3a8a81"), Vector3(-0.35, 0, 0))
			for i in [-1, 0, 1]:
				_crystal(surface, Vector3(i * 0.14, 0.65, -0.26), 0.08, 0.34, Color("#84d1bb"), Vector3(-0.3, 0, i * -0.4))
			# Thorax & head
			_box(surface, Vector3(0, 0.34, 0.16), Vector3(0.38, 0.28, 0.35), Color("#454857"))
			_box(surface, Vector3(0, 0.35, 0.38), Vector3(0.28, 0.22, 0.22), Color("#3b414c"))
			# 8 jointed angular legs + glowing eyes + fangs
			for side in [-1, 1]:
				for i in 4:
					var z := -0.26 + i * 0.17
					var hip := Vector3(side * 0.17, 0.32, z)
					var knee := Vector3(side * (0.42 + i * 0.025), 0.52, z - 0.07)
					var foot := Vector3(side * (0.64 + i * 0.02), 0.03, z + 0.06)
					_beam(surface, hip, knee, 0.048, 5, Color("#5a6270"))
					_beam(surface, knee, foot, 0.034, 5, Color("#3e5451"))
				_box(surface, Vector3(side * 0.10, 0.39, 0.49), Vector3(0.07, 0.06, 0.04), Color("#f5a651"))
				_taper(surface, Vector3(side * 0.11, 0.23, 0.48), 0.0, 0.04, 0.17, 4, Color("#e2d9ae"), Vector3(2.85, 0, side * -0.15))
		"golem":
			var stone := Color("#6f7b72")
			var trim := Color("#4f5a55")
			# Heavy angular torso + rune core
			_box(surface, Vector3(0, 1.18, 0), Vector3(1.12, 0.92, 0.68), stone)
			_box(surface, Vector3(0, 1.38, 0.04), Vector3(1.36, 0.42, 0.74), stone.lightened(0.08))
			_crystal(surface, Vector3(0, 1.18, 0.35), 0.18, 0.42, Color("#6fe3c8"), Vector3(0.2, 0, 0))
			# Angular head + glowing visor
			_box(surface, Vector3(0, 1.84, 0.06), Vector3(0.48, 0.44, 0.46), stone.lightened(0.12))
			_box(surface, Vector3(0, 1.86, 0.30), Vector3(0.32, 0.09, 0.04), Color("#f0a64f"))
			# Arms, fists, legs
			for side in [-1, 1]:
				_box(surface, Vector3(side * 0.76, 1.46, 0), Vector3(0.42, 0.44, 0.48), trim, Vector3(0, 0, side * -0.18))
				_box(surface, Vector3(side * 0.82, 0.96, 0.08), Vector3(0.34, 0.62, 0.38), stone.darkened(0.08), Vector3(-0.15, 0, side * 0.08))
				_box(surface, Vector3(side * 0.85, 0.56, 0.14), Vector3(0.40, 0.34, 0.44), trim)
				_box(surface, Vector3(side * 0.33, 0.42, 0), Vector3(0.40, 0.76, 0.48), stone.darkened(0.16))
				_box(surface, Vector3(side * 0.34, 0.09, 0.06), Vector3(0.44, 0.18, 0.58), trim)
		"treant":
			var bark := Color("#5f4832")
			var leaf_dark := Color("#365a3c")
			var leaf_light := Color("#4f7b49")
			# Gnarled trunk + roots
			_taper(surface, Vector3(0, 1.02, 0), 0.36, 0.52, 1.38, 6, bark)
			for side in [-1, 1]:
				_taper(surface, Vector3(side * 0.32, 0.35, 0.04), 0.16, 0.24, 0.72, 5, bark.darkened(0.15), Vector3(0, 0, side * -0.15))
				_beam(surface, Vector3(side * 0.36, 1.38, 0), Vector3(side * 0.92, 1.05, 0.24), 0.13, 5, bark)
				_beam(surface, Vector3(side * 0.92, 1.05, 0.24), Vector3(side * 1.02, 0.52, 0.36), 0.10, 5, bark.darkened(0.1))
				_box(surface, Vector3(side * 0.13, 1.48, 0.34), Vector3(0.09, 0.07, 0.06), Color("#a8f078"))
			# Layered foliage crown
			_taper(surface, Vector3(0, 1.88, 0), 0.15, 0.92, 0.78, 6, leaf_dark)
			_taper(surface, Vector3(0, 2.34, -0.04), 0.0, 0.68, 0.82, 6, leaf_light)
		"hydra":
			var scale_col := Color("#4b7f72")
			var ridge_col := Color("#d1bf85")
			# Armored reptilian body + tail
			_taper(surface, Vector3(0, 0.62, -0.05), 0.44, 0.52, 1.42, 6, scale_col, Vector3(1.52, 0, 0))
			_beam(surface, Vector3(0, 0.62, -0.62), Vector3(0.18, 0.72, -1.48), 0.18, 5, scale_col.darkened(0.12))
			for n in 4:
				_taper(surface, Vector3(0, 1.04, -0.4 + n * 0.26), 0.0, 0.14, 0.32, 4, ridge_col, Vector3(-0.35, 0, 0))
			for side in [-1, 1]:
				for z in [-0.45, 0.36]:
					_beam(surface, Vector3(side * 0.34, 0.56, z), Vector3(side * 0.44, 0.08, z + 0.08), 0.14, 5, scale_col.darkened(0.15))
			# Three serpentine necks & horned dragon heads
			for side in [-1, 0, 1]:
				var x := float(side) * 0.42
				var y_off := absf(x) * 0.25
				var neck_base := Vector3(0, 0.84, 0.45)
				var head_pos := Vector3(x, 1.32 + y_off, 0.95)
				_beam(surface, neck_base, head_pos, 0.17, 6, scale_col)
				_box(surface, head_pos + Vector3(0, 0, 0.16), Vector3(0.32, 0.24, 0.44), scale_col.lightened(0.08))
				for horn in [-1, 1]:
					_taper(surface, head_pos + Vector3(horn * 0.12, 0.22, 0.04), 0.0, 0.06, 0.28, 4, ridge_col, Vector3(-0.4, 0, horn * -0.22))
					_box(surface, head_pos + Vector3(horn * 0.12, 0.05, 0.34), Vector3(0.06, 0.06, 0.06), Color("#ffc46f"))
		_:
			# Angular beast / predator
			var fur := Color("#8a6244")
			var mane := Color("#a87d52")
			_box(surface, Vector3(0, 0.68, -0.08), Vector3(0.68, 0.56, 1.24), fur)
			_box(surface, Vector3(0, 0.78, 0.34), Vector3(0.76, 0.64, 0.58), mane)
			_box(surface, Vector3(0, 0.94, 0.78), Vector3(0.46, 0.40, 0.48), mane.lightened(0.08))
			_box(surface, Vector3(0, 0.86, 1.06), Vector3(0.28, 0.24, 0.28), fur.darkened(0.12))
			for side in [-1, 1]:
				_taper(surface, Vector3(side * 0.16, 1.22, 0.76), 0.0, 0.09, 0.28, 4, Color("#ded19b"), Vector3(-0.35, 0, side * -0.25))
				_box(surface, Vector3(side * 0.15, 1.00, 1.01), Vector3(0.08, 0.08, 0.06), Color("#ffc46f"))
				for z in [-0.48, 0.42]:
					_beam(surface, Vector3(side * 0.26, 0.56, z), Vector3(side * 0.30, 0.04, z + 0.06), 0.11, 5, fur.darkened(0.2))
			_beam(surface, Vector3(0, 0.74, -0.68), Vector3(0.08, 0.96, -1.24), 0.09, 5, fur.darkened(0.15))
	surface.index()
	var mesh := surface.commit()
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.vertex_color_is_srgb = true
	mat.roughness = 0.82
	mesh.surface_set_material(0, mat)
	meshes[form] = mesh
	return mesh
