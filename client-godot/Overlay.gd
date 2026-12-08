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
			draw_string(font,point-Vector2(5,45),str(int(r.mark)),HORIZONTAL_ALIGNMENT_LEFT,-1,18,Color.GOLD)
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
