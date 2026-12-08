extends Node3D

const SCALE := 80.0
const TEAM := [Color("#da6456"), Color("#70a6ed"), Color("#64d8be"), Color("#ad8be3"), Color("#f0cd59"), Color("#ed9a65")]
var camera := Camera3D.new()
var terrain: Dictionary = {}
var catalog: Dictionary = {}
var actors := {}
var targets := {}
var starts := {}
var rows := {}
var selected: Array = []
var hero_id := -1
var zoom := 19.0
var elapsed := 0.0
var focus := Vector3.ZERO
var initialized := false
var material_cache := {}
var model_cache := {}
var demo_mode := false

func _ready() -> void:
	add_child(camera)
	camera.fov = 42
	camera.current = true
	var environment := WorldEnvironment.new()
	environment.environment = Environment.new()
	environment.environment.background_mode = Environment.BG_COLOR
	environment.environment.background_color = Color("#283c46")
	environment.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.environment.ambient_light_color = Color("#dce4ef")
	environment.environment.ambient_light_energy = 0.8
	add_child(environment)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-50, -32, 0)
	sun.light_energy = 1.35
	add_child(sun)
	terrain = JSON.parse_string(FileAccess.get_file_as_string("res://content/terrain.json"))
	_build_ground()
	_position_camera()

func floor_height(x: float, y: float) -> float:
	var gx := clampf((x - float(terrain.x))/128, 0, float(terrain.width)-1.001)
	var gy := clampf((y - float(terrain.y))/128, 0, float(terrain.height)-1.001)
	var i := floori(gy)*int(terrain.width) + floori(gx)
	var w := int(terrain.width)
	return lerpf(lerpf(_height(i),_height(i+1),fmod(gx,1)),lerpf(_height(i+w),_height(i+w+1),fmod(gx,1)),fmod(gy,1))

func _height(i: int) -> float:
	return ((float(terrain.heights[i])-8192)/4 + (float(terrain.cliffs[i])-2)*128)/SCALE

func _build_ground() -> void:
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var palette := [Color("#64724e"),Color("#7f8064"),Color("#776e57"),Color("#657658"),Color("#85806b"),Color("#63745a")]
	var w := int(terrain.width)
	for y in range(int(terrain.height)):
		for x in range(w):
			var i := y*w+x
			surface.set_color(palette[int(terrain.tiles[i])%palette.size()].darkened(0.025*((x+y)%3)))
			surface.add_vertex(Vector3((terrain.x+x*128)/SCALE,_height(i),-(terrain.y+y*128)/SCALE))
	for y in range(int(terrain.height)-1):
		for x in range(w-1):
			var i := y*w+x
			for corner in [i,i+w,i+1,i+1,i+w,i+w+1]:
				surface.add_index(corner)
	surface.generate_normals()
	var ground := MeshInstance3D.new()
	ground.mesh = surface.commit()
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	ground.material_override = mat
	add_child(ground)

func material(color: Color) -> StandardMaterial3D:
	if not material_cache.has(color):
		var mat := StandardMaterial3D.new()
		mat.albedo_color = color
		material_cache[color] = mat
	return material_cache[color]

func shape(parent: Node3D, mesh: Mesh, color: Color, pos: Vector3, size: Vector3) -> MeshInstance3D:
	var part := MeshInstance3D.new()
	part.mesh = mesh
	part.material_override = material(color)
	part.position = pos
	part.scale = size
	part.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(part)
	return part

func apply(snapshot: Dictionary, index: int) -> void:
	elapsed = 0
	if index >= 0 and index < snapshot.players.size():
		hero_id = int(snapshot.players[index].get("uid",-1))
	var incoming := {}
	for group in ["units","props","loot"]:
		for row in snapshot.get(group,[]):
			var id := int(row.id)
			incoming[id] = row
			var target := Vector3(row.x/SCALE, floor_height(row.x,row.y)+float(row.get("z",0))/SCALE,-row.y/SCALE)
			if not actors.has(id):
				actors[id] = _actor(row,group)
				actors[id].position = target
				add_child(actors[id])
			starts[id] = actors[id].position
			targets[id] = target
			actors[id].rotation.y = deg_to_rad(float(row.get("f",90))-90)
			var action = row.get("a","idle")
			var player = actors[id].get_meta("anim",null) if actors[id].has_meta("anim") else null
			if player and (actors[id].get_meta("action","") != action or (action == "attack" and row.get("seq",0) != rows.get(id,{}).get("seq",0))):
				actors[id].set_meta("action",action)
				var clip: String = actors[id].get_meta("clips",{}).get(action,"")
				if not clip.is_empty():
					player.play(clip,0.12)
	for id in actors.keys():
		if not incoming.has(id):
			actors[id].queue_free()
			actors.erase(id)
			targets.erase(id)
			starts.erase(id)
			selected.erase(id)
	rows = incoming
	if not initialized and targets.has(hero_id):
		initialized = true
		focus = targets[hero_id]
		selected.assign([hero_id])

func _actor(row: Dictionary, group: String) -> Node3D:
	var holder := Node3D.new()
	var color := Color("#a83f37")
	if row.has("p") and row.p >= 0 and row.p < TEAM.size():
		color = TEAM[int(row.p)]
	if group == "loot":
		shape(holder,PrismMesh.new(),Color.GOLD,Vector3.UP*0.2,Vector3(0.38,0.45,0.38))
		return holder
	if group == "props" or row.has("form"):
		var form: String = row.get("form","")
		var tint := Color("#71af90") if form in ["crystal","portal"] else Color("#87755e")
		var mesh: Mesh = PrismMesh.new() if form in ["crystal","ice"] else CylinderMesh.new()
		shape(holder,mesh,tint,Vector3.UP*0.4,Vector3(0.65,0.7,0.65))
		return holder
	var models = catalog.get("models",{})
	var descriptor: Dictionary = models.get("heroes",{}).get(row.t,models.get("bosses",{}).get(row.t,models.get("creeps",{}).get(row.t,{})))
	var file: String = descriptor.get("file","Skeleton_Minion.glb")
	var model: Node3D
	if not descriptor.get("external",false):
		var path := "res://content/models/"+file
		if ResourceLoader.exists(path):
			if not model_cache.has(path):
				model_cache[path] = load(path)
			model = model_cache[path].instantiate()
	if model:
		holder.add_child(model)
		model.scale *= float(descriptor.get("scale",1.0))*float(row.get("size",1.0))*0.85
		model.rotation.y = float(descriptor.get("yaw",0))
		var player := model.find_children("*","AnimationPlayer",true,false)
		if player.size():
			var clips := {}
			for action in {"idle":["Idle"],"walk":["Running_A","Walking_A"],"attack":["1H_Melee_Attack_Chop"],"cast":["Spellcast_Shoot","Spellcast_Raise"],"death":["Death_A"]}:
				var available: PackedStringArray = player[0].get_animation_list()
				var custom: String = descriptor.get("animations",{}).get(action,"")
				for clip in available:
					if clip == custom or (custom.is_empty() and (clip.to_lower().contains(action) or (action=="walk" and clip.begins_with("Running_A")) or (action=="attack" and clip.contains("Melee_Attack_Chop")) or (action=="cast" and clip.contains("Spellcast_Shoot")))):
						clips[action] = clip
						break
			holder.set_meta("anim",player[0])
			holder.set_meta("clips",clips)
	else:
		shape(holder,CapsuleMesh.new(),color,Vector3.UP*0.65,Vector3(0.65,0.7,0.65))
	if int(row.get("p",11)) < 6:
		shape(holder,CylinderMesh.new(),color,Vector3.UP*0.025,Vector3(1.05,0.025,1.05))
	return holder

func screen_position(id: int) -> Vector2:
	return camera.unproject_position(actors[id].position + Vector3.UP*0.65)

func nearest(point: Vector2, own_only := false, owner := -1) -> int:
	var distance := 32.0
	var best := -1
	for id in actors:
		if own_only and not controllable(id,owner):
			continue
		var d := point.distance_to(screen_position(id))
		if d < distance:
			distance = d
			best = id
	return best

func controllable(id: int, owner: int) -> bool:
	var r: Dictionary = rows.get(id,{})
	return not r.get("dead",false) and (id == hero_id or (int(r.get("p",-1)) == owner and r.get("control") is Dictionary))

func ground_point(screen: Vector2) -> Vector2:
	var origin := camera.project_ray_origin(screen)
	var direction := camera.project_ray_normal(screen)
	var low := 0.0
	var high := 220.0
	for i in 18:
		var middle := (low+high)*0.5
		var p := origin+direction*middle
		if p.y > floor_height(p.x*SCALE,-p.z*SCALE):
			low = middle
		else:
			high = middle
	var point := origin+direction*high
	return Vector2(point.x*SCALE,-point.z*SCALE)

func _position_camera() -> void:
	camera.position = focus + Vector3(0,zoom*0.92,zoom*0.79)
	camera.look_at(focus)

func _process(delta: float) -> void:
	elapsed += delta
	for id in targets:
		actors[id].position = Vector3(starts[id]).lerp(targets[id],minf(elapsed*10,1))
	var id = selected.front() if selected.size() else hero_id
	if actors.has(id):
		focus = focus.lerp(actors[id].position,1-exp(-8*delta))
	_position_camera()
