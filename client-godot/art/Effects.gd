extends Node3D

var pool: Array[GPUParticles3D]=[]
var templates := {}
var tinted := {}
var projectile_mesh: BoxMesh
var cursor := 0
var last_event := -1

func _ready() -> void:
	var index=JSON.parse_string(FileAccess.get_file_as_string("res://art/effects/index.json"))
	for id in index:
		var template: GPUParticles3D=load("res://art/effects/"+id+".tscn").instantiate()
		templates[id]=[template.process_material,template.draw_pass_1,template.amount,template.lifetime]
		template.free()
	for i in 48:
		var emitter:=GPUParticles3D.new()
		emitter.emitting=false
		emitter.one_shot=true
		emitter.explosiveness=0.85
		emitter.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(emitter)
		pool.append(emitter)

func emit_skill(id: String, where: Vector3, tint := "", heading := 0.0) -> void:
	if not templates.has(id): return
	var preset: Array=templates[id]
	var emitter:=pool[cursor]
	cursor=(cursor+1)%pool.size()
	emitter.emitting=false
	emitter.position=where
	emitter.rotation.y=heading
	emitter.process_material=preset[0]
	var mesh: PrimitiveMesh = preset[1]
	if Color.html_is_valid(tint):
		var key := id+tint
		if not tinted.has(key):
			var copy := mesh.duplicate() as PrimitiveMesh
			var mat := mesh.material.duplicate() as ShaderMaterial
			mat.set_shader_parameter("aura_tint" if id=="TZ03" else "tint",Color(tint))
			copy.material = mat
			tinted[key] = copy
		mesh=tinted[key]
	emitter.draw_pass_1=mesh
	emitter.amount=preset[2]
	emitter.lifetime=preset[3]
	emitter.restart()

func apply(events: Array, world: Node3D) -> void:
	for fx in events:
		if int(fx.id)<=last_event: continue
		last_event=int(fx.id)
		if fx.kind=="bolt":
			draw_projectile(fx,world)
			continue
		if fx.kind!="spell": continue
		if fx.color=="motherHeal":
			emit_skill("A01G",Vector3(fx.x/80.0,world.floor_height(fx.x,fx.y)+1.2,-fx.y/80.0),"#66e997")
			continue
		var fallback: String={"fire":"A02I","heal":"A01G","ice":"A0NQ","shield":"A0G4"}.get(fx.color,"A0GD")
		var skill: String=fx.get("skill",fallback)
		emit_skill(skill if templates.has(skill) else fallback,Vector3(fx.x/80.0,world.floor_height(fx.x,fx.y)+0.4,-fx.y/80.0),fx.get("tint",""),fx.get("heading",0.0))

func draw_projectile(fx: Dictionary, world: Node3D) -> void:
	var target: Vector3=world.targets.get(int(fx.target),Vector3.INF)
	if not target.is_finite(): return
	var origin:=Vector3(fx.x/80.0,world.floor_height(fx.x,fx.y)+0.75,-fx.y/80.0)
	target+=Vector3.UP*0.65
	var delta:=target-origin
	if delta.length_squared()<0.001: return
	var bolt:=MeshInstance3D.new()
	if not projectile_mesh:
		projectile_mesh=BoxMesh.new()
		projectile_mesh.size=Vector3(0.055,0.055,0.38)
		var gold:=StandardMaterial3D.new()
		gold.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED
		gold.albedo_color=Color("#efcf79")
		projectile_mesh.material=gold
	bolt.mesh=projectile_mesh
	bolt.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(bolt)
	bolt.position=origin
	bolt.look_at(target,Vector3.RIGHT if absf(delta.normalized().y)>0.99 else Vector3.UP)
	var flight:=bolt.create_tween()
	flight.tween_property(bolt,"position",target,clampf(delta.length()/22.0,0.08,0.35))
	flight.tween_callback(bolt.queue_free)

func _exit_tree() -> void:
	for emitter in pool:
		emitter.emitting=false
		emitter.process_material=null
		emitter.draw_pass_1=null
	templates.clear()
	tinted.clear()
