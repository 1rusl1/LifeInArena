extends RefCounted

var meshes := {}

func piece(surface: SurfaceTool, center: Vector3, size: Vector3, tint: Color, rotation:=0.0) -> void:
	var shape:=SphereMesh.new()
	shape.radial_segments=7
	shape.rings=3
	var arrays:=shape.get_mesh_arrays()
	var basis:=Basis(Vector3.FORWARD,rotation)*Basis.from_scale(size)
	var vertices: PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
	var normals: PackedVector3Array=arrays[Mesh.ARRAY_NORMAL]
	var indices: PackedInt32Array=arrays[Mesh.ARRAY_INDEX]
	for i in indices:
		surface.set_color(tint)
		surface.set_normal((basis.inverse().transposed()*normals[i]).normalized())
		surface.add_vertex(basis*vertices[i]+center)

func mesh_for(form: String) -> ArrayMesh:
	if meshes.has(form): return meshes[form]
	var surface:=SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	match form:
		"arachnid":
			piece(surface,Vector3(0,0.65,-0.24),Vector3(1.05,0.66,1.3),Color("#62898d"))
			piece(surface,Vector3(0,0.53,0.55),Vector3(0.65,0.48,0.65),Color("#49626f"))
			for side in [-1,1]:
				for i in 4:
					piece(surface,Vector3(0.63*side,0.32,(i-1.5)*0.28),Vector3(0.15,0.98,0.14),Color("#344a4f"),side*0.8)
		"golem","treant":
			var stone:=Color("#788374") if form=="golem" else Color("#675338")
			piece(surface,Vector3(0,1.1,0),Vector3(1.25,1.35,0.8),stone)
			piece(surface,Vector3(0,1.9,0.05),Vector3(0.53,0.59,0.51),stone.lightened(0.12))
			for side in [-1,1]:
				piece(surface,Vector3(side*0.75,1,0),Vector3(0.57,1.1,0.63),stone,side*0.18)
				piece(surface,Vector3(side*0.39,0.34,0),Vector3(0.55,0.74,0.63),stone.darkened(0.16))
			if form=="treant": piece(surface,Vector3(0,2.1,0),Vector3(1.5,0.75,1.1),Color("#4f7347"))
		"hydra":
			piece(surface,Vector3(0,0.65,0),Vector3(1.2,0.94,1.65),Color("#496c68"))
			for side in [-1,0,1]:
				piece(surface,Vector3(side*0.4,1.05,0.48),Vector3(0.3,1.2,0.3),Color("#658977"),side*0.33)
				piece(surface,Vector3(side*0.56,1.55,0.63),Vector3(0.37,0.32,0.55),Color("#87a386"))
		_:
			piece(surface,Vector3(0,0.7,0),Vector3(0.86,0.85,1.56),Color("#835e43"))
			piece(surface,Vector3(0,0.96,0.73),Vector3(0.58,0.55,0.64),Color("#a57f54"))
			for side in [-1,1]:
				for end in [-1,1]:
					piece(surface,Vector3(side*0.29,0.32,end*0.49),Vector3(0.24,0.72,0.26),Color("#644d39"))
	surface.index()
	var mesh:=surface.commit()
	var mat:=StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo=true
	mat.vertex_color_is_srgb=true
	mesh.surface_set_material(0,mat)
	meshes[form]=mesh
	return mesh
