extends Control

var arena
var map_box := Rect2()

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE

func _process(_delta: float) -> void:
	queue_redraw()

func _draw() -> void:
	if not arena or arena.mode != "match": return
	var world = arena.world
	hazards()
	var own = arena.person()
	var mouse := get_local_mouse_position()
	var hover: int = world.nearest(mouse)
	var all_bars := Input.is_key_pressed(KEY_ALT)
	var font := ThemeDB.fallback_font
	for id in world.rows:
		var r: Dictionary = world.rows[id]
		if not r.has("h") or r.has("form") or r.get("dead",false): continue
		var point: Vector2 = world.screen_position(id)
		if not Rect2(Vector2.ZERO,size).has_point(point): continue
		if id in world.selected:
			draw_arc(point+Vector2(0,12),14,0,TAU,24,Color("#82e9ba"),2,true)
		if all_bars or id in world.selected or hover == id or r.get("boss",false):
			var corner := point-Vector2(19,24)
			draw_rect(Rect2(corner,Vector2(38,5)),Color("#202522"))
			draw_rect(Rect2(corner+Vector2.ONE,Vector2(36*clampf(float(r.h)/maxf(1,r.m),0,1),3)),Color("#79d98a") if r.p<6 else Color("#dc6a57"))
		if hover == id:
			var title: String = arena.hero_name(r.t)
			if r.get("control") is Dictionary: title = r.control.name
			draw_string(font,point-Vector2(45,31),title,HORIZONTAL_ALIGNMENT_CENTER,90,13)
		if r.get("mark",0)>0:
			draw_string(font,point-Vector2(5,45),"☎ "+str(int(r.mark)),HORIZONTAL_ALIGNMENT_LEFT,-1,18,Color.GOLD)
	if arena.dragging:
		draw_rect(Rect2(arena.pressed_at,mouse-arena.pressed_at).abs(),Color("#8de7a6"),false,1)
	map_box = Rect2(size.x-size.x*0.035-114,size.y-203,114,91)
	draw_rect(map_box,Color("#142025e8"))
	draw_rect(map_box,Color("#978966"),false,1)
	for id in world.rows:
		var r: Dictionary = world.rows[id]
		if not r.has("p") or r.get("dead") or r.has("form"): continue
		var pt := map_box.position+Vector2((r.x+4096)/8192.0,(4096-r.y)/8192.0)*map_box.size
		var tint := Color("#ce6b57") if r.p>=6 else Color("#65aec8")
		draw_circle(pt,2.4 if id==own.get("uid",-1) else 1.4,tint)

func project_point(point: Vector2, height := 0.06) -> Vector2:
	var world=arena.world
	return world.camera.unproject_position(Vector3(point.x/80.0,world.floor_height(point.x,point.y)+height,-point.y/80.0))

func polygon_on_ground(points: PackedVector2Array, tint: Color) -> void:
	var shape:=PackedVector2Array()
	for point in points: shape.append(project_point(point))
	draw_colored_polygon(shape,tint)
	shape.append(shape[0])
	draw_polyline(shape,Color(tint,0.92),2,true)

func ring(center: Vector2, radius: float, color: Color) -> void:
	var points:=PackedVector2Array()
	for i in 33:
		points.append(project_point(center+Vector2.from_angle(TAU*i/32.0)*radius))
	draw_polyline(points,color,2.2,true)

func hazards() -> void:
	var state: Dictionary=arena.state
	var safe:=Color("#4ac37f59")
	var danger:=Color("#f07649bd")
	if state.get("safeZone") is Dictionary:
		var s: Dictionary=state.safeZone
		polygon_on_ground(PackedVector2Array([Vector2(s.x1,s.y1),Vector2(s.x2,s.y1),Vector2(s.x2,s.y2),Vector2(s.x1,s.y2)]),safe)
	for beam in state.get("beams",[])+state.get("erebRay",[]):
		var a:=project_point(Vector2(beam.x,beam.y),beam.z/80.0)
		var b:=project_point(Vector2(beam.tx,beam.ty),beam.tz/80.0)
		draw_line(a,b,Color(beam.color[0],beam.color[1],beam.color[2],beam.alpha),3,true)
	var ereb: Dictionary={}
	if int(state.get("wave",0))==25:
		for u in state.units:
			if u.t=="n0AW": ereb=u; break
	for u in state.units:
		var form: String=u.get("form","")
		var pos:=Vector2(u.x,u.y)
		if form=="crystal" and not ereb.is_empty():
			var direction:=(pos-Vector2(ereb.x,ereb.y)).normalized()
			if direction.length_squared()>0.9:
				var across:=direction.orthogonal()*56
				polygon_on_ground(PackedVector2Array([pos+across,pos+direction*380+across*1.5,pos+direction*380-across*1.5,pos-across]),safe)
		elif form in ["charge","chargeWarning"]:
			var direction:=Vector2.from_angle(deg_to_rad(u.f))
			var side:=direction.orthogonal()*40
			polygon_on_ground(PackedVector2Array([pos-side,pos+side,pos+direction*220]),Color("#fa764966"))
		elif form in ["echo","whirlwind","pulse","pulseRune"] or u.get("spinning",false):
			var radius:=170.0 if form=="echo" else 300.0
			if form.begins_with("pulse"): radius=60+fmod(state.time*170,230)
			ring(pos,radius,danger)
		elif form=="ice":
			ring(pos,56,Color("#6cc4df") if not u.get("locked") else danger)
		if u.get("motherGuard") or u.get("friendAura"):
			ring(pos,95 if u.get("motherGuard") else 700,Color("#e9ad67") if u.get("motherGuard") else Color("#9564b585"))
	if state.get("portals") is Array:
		for portal in state.portals: ring(Vector2(portal.x,portal.y),75,safe if portal.closed else danger)
