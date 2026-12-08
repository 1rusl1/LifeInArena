extends Node3D

const SCALE := 80.0
const TEAM := [Color("#da6456"), Color("#70a6ed"), Color("#64d8be"), Color("#ad8be3"), Color("#f0cd59"), Color("#ed9a65")]
var creatures := preload("res://art/Creatures.gd").new()
var effects := preload("res://art/Effects.gd").new()
var mod_models := preload("res://art/ModModels.gd").new()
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
var skins := {}
var prop_meshes := {}
var demo_mode := false

func _ready() -> void:
	add_child(effects)
	add_child(mod_models)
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
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://Terrain.gdshader")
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
			if actors[id].has_meta("belly"):
				actors[id].get_meta("belly").scale=Vector3(0.72,0.61,0.62)*float(row.get("belly",1))
			var action = row.get("a","idle")
			if actors[id].has_meta("motion"):
				var motion = actors[id].get_meta("motion")
				motion.show_action(action,float(row.get("attackPeriod",1.7)),action in ["attack","cast"] and row.get("seq",0) != rows.get(id,{}).get("seq",0))
	for id in actors.keys():
		if not incoming.has(id):
			actors[id].queue_free()
			actors.erase(id)
			targets.erase(id)
			starts.erase(id)
			selected.erase(id)
	rows = incoming
	effects.apply(snapshot.get("fx",[]),self)
	if not initialized and targets.has(hero_id):
		initialized = true
		focus = targets[hero_id]
		selected.assign([hero_id])

func _actor(row: Dictionary, group: String) -> Node3D:
	var holder := Node3D.new()
	var color := Color("#a83f37")
	if row.has("p") and row.p >= 0 and row.p < TEAM.size():
		color = TEAM[int(row.p)]
	if row.get("form")=="tactician":
		var figure: Node3D=preload("res://content/models/Mage.glb").instantiate()
		_attach_model(holder,figure,row,{},false)
		if holder.has_meta("motion"): holder.get_meta("motion").show_action("idle",1.0,false)
		return holder
	if group == "loot":
		var item: Dictionary = catalog.get("models",{}).get("items",{}).get(row.t,{})
		if item.get("external",false):
			_load_mod.call_deferred(weakref(holder),row,item)
			return holder
		shape(holder,PrismMesh.new(),Color.GOLD,Vector3.UP*0.2,Vector3(0.38,0.45,0.38))
		return holder
	if group == "props" or row.has("form"):
		var form: String = row.get("form","")
		holder.scale *= clampf(float(row.get("size",1)),0.5,2.4)
		var base := Color("#6a4c32")
		if form in ["barrel","powder"]:
			var wood := cylinder("barrel",0.30,0.29,0.82,10)
			shape(holder,wood,base,Vector3.UP*0.41,Vector3.ONE)
			for height in [0.18,0.64]:
				shape(holder,cylinder("band",0.306,0.306,0.075,10),Color("#343936"),Vector3.UP*height,Vector3.ONE)
			if form == "powder":
				shape(holder,cylinder("fuse",0.04,0.04,0.19,5),Color("#c79558"),Vector3.UP*0.90,Vector3.ONE)
		elif form=="crate":
			shape(holder,BoxMesh.new(),Color("#8b6744"),Vector3.UP*0.42,Vector3(0.85,0.84,0.85))
			for height in [0.13,0.69]:
				shape(holder,BoxMesh.new(),Color("#59452f"),Vector3.UP*height,Vector3(0.88,0.09,0.88))
		elif form in ["crystal","ice","portal","rift","pulseRune"]:
			shape(holder,cylinder("spire",0.0,0.52,1.7,5),Color("#4fb7ac") if form=="crystal" else Color("#81acc3"),Vector3.UP*0.85,Vector3.ONE)
		else:
			shape(holder,cylinder("stone",0.36,0.62,0.62,6),Color("#70776d"),Vector3.UP*0.31,Vector3.ONE)
		return holder
	var models = catalog.get("models",{})
	var descriptor: Dictionary = models.get("heroes",{}).get(row.t,models.get("bosses",{}).get(row.t,models.get("creeps",{}).get(row.t,{})))
	if descriptor.has("prefab") and not descriptor.has("file"):
		var body:=MeshInstance3D.new()
		body.mesh=creatures.mesh_for(descriptor.prefab)
		body.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		holder.add_child(body)
		holder.set_meta("creature",body)
		holder.scale*=float(row.get("size",1))
		return holder
	var team_skin: bool=skins.has(row.t) and not descriptor.get("external",false)
	var file: String = descriptor.get("file","Skeleton_Minion.glb")
	if team_skin and row.t=="E00C": file="Rogue.glb"
	var model: Node3D
	if not descriptor.get("external",false):
		var path := "res://content/models/"+file
		if ResourceLoader.exists(path):
			if not model_cache.has(path):
				model_cache[path] = load(path)
			model = model_cache[path].instantiate()
	if model:
		_attach_model(holder,model,row,descriptor,models.get("heroes",{}).has(row.t))
	elif descriptor.get("external",false):
		_load_mod.call_deferred(weakref(holder),row,descriptor)
	else:
		shape(holder,CapsuleMesh.new(),color,Vector3.UP*0.65,Vector3(0.65,0.7,0.65))
	if team_skin and model:
		_team_costume(holder,model,row.t)
	if int(row.get("p",11)) < 6:
		shape(holder,cylinder("team",0.58,0.58,0.035,24),color,Vector3.UP*0.025,Vector3.ONE)
		var look: Dictionary=descriptor.get("look",{})
		if not look.is_empty() and not (team_skin and row.t=="E00C"):
			var gear := _costume_anchor(holder,model,"chest")
			var accent:=Color(look.accent)
			var detail: String=look.detail
			if detail in ["banner","relic","staff","flame"]:
				shape(gear,cylinder("staff",0.035,0.035,1.8,7),accent,Vector3(0.41,0.9,0),Vector3.ONE)
				shape(gear,PrismMesh.new(),accent,Vector3(0.41,1.9,0),Vector3(0.36,0.45,0.17))
			elif detail in ["horns","fins","antlers","wings"]:
				for side in [-1,1]:
					var fin:=shape(gear,PrismMesh.new(),accent,Vector3(side*0.35,1.15,-0.12),Vector3(0.22,0.56,0.24))
					fin.rotation.z=side*-0.39
			else:
				shape(gear,BoxMesh.new(),accent,Vector3(0.31,0.86,0.13),Vector3(0.27,0.4,0.23))
	return holder

func _team_tint(mesh: MeshInstance3D, accent: Color, hair: bool, dark_suit: bool) -> void:
	var original := mesh.mesh.surface_get_material(0) as BaseMaterial3D
	if not original or not original.albedo_texture: return
	var paint := ShaderMaterial.new()
	paint.shader = preload("res://art/TeamColors.gdshader")
	paint.set_shader_parameter("atlas",original.albedo_texture)
	paint.set_shader_parameter("accent",accent)
	paint.set_shader_parameter("hair",hair)
	paint.set_shader_parameter("dark_suit",dark_suit)
	mesh.material_override = paint

func _team_costume(holder: Node3D, model: Node3D, id: String) -> void:
	var pono := id == "E00C"
	var prefix := "Rogue_" if pono else "Barbarian_"
	for part in model.find_children("*","MeshInstance3D",true,false):
		var n := str(part.name)
		part.visible = n.begins_with(prefix) and not n.ends_with("Cape") and not n.ends_with("Hat") and not n.ends_with("Shield")
		if not part.visible: continue
		if n.ends_with("_Head"):
			if pono: _team_tint(part,Color("#dfbc61"),true,false)
			else: part.hide()
		else: _team_tint(part,Color("#282b33") if pono else Color("#654367"),false,pono)
	if pono:
		var chest := _costume_anchor(holder,model,"chest")
		for i in 9:
			var x := (i-4)*0.065
			shape(chest,SphereMesh.new(),Color("#ddb044"),Vector3(x,0.98+x*x,0.27-x*x),Vector3.ONE*0.079)
		return
	var head := _costume_anchor(holder,model,"head")
	var donor: Node3D = preload("res://content/models/Rogue.glb").instantiate()
	var face: MeshInstance3D = donor.find_child("Rogue_Head",true,false)
	for side in [-1,1]:
		var twin := MeshInstance3D.new()
		twin.mesh = face.mesh
		twin.scale = Vector3.ONE*0.60
		twin.position = Vector3(side*0.27,0.45,0.04)
		twin.rotation.y = side*0.09
		head.add_child(twin)
		_team_tint(twin,Color("#d3ae65") if side<0 else Color("#3d2c2b"),true,false)
	donor.free()
	var torso := _costume_anchor(holder,model,"spine")
	var belly := shape(torso,SphereMesh.new(),Color("#795278"),Vector3(0,0.78,0.24),Vector3(0.72,0.61,0.62))
	holder.set_meta("belly",belly)
	var palm := _costume_anchor(holder,model,"hand.r")
	var hand: Skeleton3D = model.find_children("*","Skeleton3D",true,false)[0]
	var wrist := model.transform * hand.get_bone_global_rest(hand.find_bone("hand.r")).origin
	shape(palm,BoxMesh.new(),Color("#824c40"),wrist+Vector3(0,0.02,0.04),Vector3(0.23,0.065,0.32))
	shape(palm,BoxMesh.new(),Color("#e4d3a6"),wrist+Vector3(0,0.02,0.052),Vector3(0.214,0.043,0.31))

# Shape coordinates are authored in the actor's rest pose. Keep their local axes
# in that frame while the selected joint carries them through the animation.
func _costume_anchor(holder: Node3D, model: Node3D, bone: String) -> Node3D:
	if not model: return holder
	var rigs := model.find_children("*","Skeleton3D",true,false)
	if rigs.is_empty(): return holder
	var rig: Skeleton3D = rigs[0]
	var index := rig.find_bone(bone)
	if index < 0: return holder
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
	if demo_mode:
		camera.position=Vector3(2.4,4.2,11)
		camera.look_at(Vector3(0,1,0))
		return
	camera.position = focus + Vector3(0,zoom*0.92,zoom*0.79)
	camera.look_at(focus)

func _process(delta: float) -> void:
	elapsed += delta
	for id in targets:
		actors[id].position = Vector3(starts[id]).lerp(targets[id],minf(elapsed*10,1))
		if actors[id].has_meta("creature"):
			var body: Node3D=actors[id].get_meta("creature")
			var action: String=rows[id].get("a","idle")
			var phase:=Time.get_ticks_msec()*0.008+float(id%11)
			body.position.y=absf(sin(phase))*0.10 if action=="walk" else 0.02*sin(phase*0.3)
			body.rotation.x=sin(phase)*0.20 if action in ["attack","cast"] else 0.0
			body.rotation.z=1.38 if action=="death" else 0.0
	var id = selected.front() if selected.size() else hero_id
	if actors.has(id):
		focus = focus.lerp(actors[id].position,1-exp(-8*delta))
	_position_camera()

func set_preview(enabled: bool) -> void:
	demo_mode=enabled
	if has_node("Preview"):
		get_node("Preview").visible=enabled
		return
	if not enabled: return
	var preview := Node3D.new()
	preview.name="Preview"
	add_child(preview)
	for spec in [["Knight",Vector3(3.2,0,1.0),-0.8],["Barbarian",Vector3(6.6,0,-0.6),-0.2],["Mage",Vector3(5,0,-3.3),-0.5]]:
		var scene: PackedScene = load("res://content/models/%s.glb"%spec[0])
		var actor: Node3D = scene.instantiate()
		preview.add_child(actor)
		actor.position=spec[1]
		actor.position.y=floor_height(actor.position.x*SCALE,-actor.position.z*SCALE)
		actor.rotation.y=spec[2]
		actor.scale=Vector3.ONE*1.6
		for anim in actor.find_children("*","AnimationPlayer",true,false):
			if anim.has_animation("Idle"): anim.play("Idle")

func cylinder(key: String, top: float, bottom: float, height: float, sides: int) -> CylinderMesh:
	if not prop_meshes.has(key):
		var mesh := CylinderMesh.new()
		mesh.top_radius=top
		mesh.bottom_radius=bottom
		mesh.height=height
		mesh.radial_segments=sides
		mesh.rings=1
		prop_meshes[key]=mesh
	return prop_meshes[key]

func reset_match() -> void:
	for id in actors:
		actors[id].queue_free()
	actors.clear()
	targets.clear()
	starts.clear()
	rows.clear()
	selected.clear()
	hero_id=-1
	initialized=false
	effects.last_event=-1

func _load_mod(ref: WeakRef, row: Dictionary, descriptor: Dictionary) -> void:
	var model:=await mod_models.fetch_model(descriptor)
	var holder=ref.get_ref()
	if not is_instance_valid(holder):
		if model: model.free()
		return
	if model:
		_attach_model(holder,model,row,descriptor,false)
	else:
		shape(holder,CapsuleMesh.new(),Color("#989d84"),Vector3.UP*0.65,Vector3(0.65,0.7,0.65))

func _attach_model(holder: Node3D, model: Node3D, row: Dictionary, descriptor: Dictionary, use_baked: bool) -> void:
	holder.add_child(model)
	model.scale *= float(descriptor.get("scale",1.0))*float(row.get("size",1.0))*0.85
	model.rotation.y=deg_to_rad(float(descriptor.get("yaw",0)))
	var motion:=preload("res://art/Motion.gd").new()
	holder.add_child(motion)
	var rig_id: String = row.t + "-team" if skins.has(row.t) else row.t
	if motion.setup(model,rig_id,descriptor.get("animations",{}),use_baked):
		holder.set_meta("motion",motion)
	else: motion.queue_free()
