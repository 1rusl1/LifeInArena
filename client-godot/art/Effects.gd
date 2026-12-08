extends Node3D

var pool: Array[GPUParticles3D]=[]
var templates := {}
var tinted := {}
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

func emit_skill(id: String, where: Vector3, tint := "") -> void:
	if not templates.has(id): return
	var preset: Array=templates[id]
	var emitter:=pool[cursor]
	cursor=(cursor+1)%pool.size()
	emitter.emitting=false
	emitter.position=where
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
		if fx.kind!="spell": continue
		var fallback: String={"fire":"A02I","heal":"A01G","ice":"A0NQ","shield":"A0G4"}.get(fx.color,"A0GD")
		emit_skill(fx.get("skill",fallback),Vector3(fx.x/80.0,world.floor_height(fx.x,fx.y)+0.4,-fx.y/80.0),fx.get("tint",""))

func _exit_tree() -> void:
	for emitter in pool:
		emitter.emitting=false
		emitter.process_material=null
		emitter.draw_pass_1=null
	templates.clear()
	tinted.clear()
