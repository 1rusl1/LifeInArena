extends Control

var arena
var map_box := Rect2()

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE

func _process(_delta: float) -> void:
	queue_redraw()

func minimap_to_world(screen_pos: Vector2) -> Vector2:
	var rel := (screen_pos - map_box.position) / map_box.size
	return Vector2(rel.x * 8192.0 - 4096.0, 4096.0 - rel.y * 8192.0)

func _draw() -> void:
	if not arena or arena.mode != "match":
		return
	var world = arena.world
	hazards()
	var own = arena.person()
	var mouse := get_local_mouse_position()
	var hover: int = world.nearest(mouse, false, arena.me, false)
	world.hovered_id = hover
	var all_bars := Input.is_key_pressed(KEY_ALT)
	var font := ThemeDB.fallback_font
	for id in world.rows:
		var r: Dictionary = world.rows[id]
		if not r.has("h") or r.has("form") or r.get("dead", false):
			continue
		var point: Vector2 = world.screen_position(id)
		if not Rect2(Vector2.ZERO, size).has_point(point):
			continue
		if all_bars or id in world.selected or hover == id or r.get("boss", false) or arena.hero_by_id.has(r.t) or r.h < r.m:
			var bar_w := 44.0 if r.get("boss", false) else 38.0
			var corner := point - Vector2(bar_w * 0.5, 28)
			draw_rect(Rect2(corner, Vector2(bar_w, 5)), Color("#141b19e0"))
			var ratio := clampf(float(r.h) / maxf(1.0, float(r.m)), 0.0, 1.0)
			var fill_col := Color("#79d98a") if int(r.p) < 6 else (Color("#ff9b59") if r.get("boss", false) else Color("#dc6a57"))
			draw_rect(Rect2(corner + Vector2.ONE, Vector2((bar_w - 2.0) * ratio, 3)), fill_col)
		if hover == id:
			var title: String = arena.hero_name(r.t)
			if r.get("control") is Dictionary:
				title = r.control.name
			var prefix := "⚔ " if int(r.get("p", 11)) >= 6 else ""
			var label_col := Color("#ffb48a") if int(r.get("p", 11)) >= 6 else Color("#f2eee0")
			draw_string(font, point - Vector2(70, 35), prefix + title, HORIZONTAL_ALIGNMENT_CENTER, 140, 13, label_col)
		if r.get("mark", 0) > 0:
			draw_string(font, point - Vector2(18, 46), "★ " + str(int(r.mark)), HORIZONTAL_ALIGNMENT_CENTER, 36, 15, Color.GOLD)
	if arena.dragging:
		draw_rect(Rect2(arena.pressed_at, mouse - arena.pressed_at).abs(), Color("#8de7a6"), false, 1.5)
		draw_rect(Rect2(arena.pressed_at, mouse - arena.pressed_at).abs(), Color("#71ca9b26"), true)

	var bottom_top := size.y - 118.0
	if arena.hud and arena.hud.parts.has("bottom") and is_instance_valid(arena.hud.parts.bottom):
		bottom_top = arena.hud.parts.bottom.position.y - 10.0
	var mw := 124.0 if size.x > 1000 else 104.0
	var mh := 98.0 if size.x > 1000 else 82.0
	map_box = Rect2(maxf(12.0, size.x - maxf(18.0, size.x * 0.025) - mw), maxf(140.0, bottom_top - mh), mw, mh)
	draw_rect(map_box, Color("#111f1ce8"))
	draw_rect(map_box, Color("#978966b8"), false, 1.5)
	draw_rect(map_box.grow(-4), Color("#7d876540"), false, 1.0)
	if arena.state.get("portals") is Array:
		for portal in arena.state.portals:
			var ppt := map_box.position + Vector2((portal.x + 4096.0) / 8192.0, (4096.0 - portal.y) / 8192.0) * map_box.size
			draw_rect(Rect2(ppt - Vector2(2, 2), Vector2(4, 4)), Color("#799e89") if portal.closed else Color("#efbe79"), false, 1.0)
	for id in world.rows:
		var r: Dictionary = world.rows[id]
		if not r.has("p") or r.get("dead") or r.has("form"):
			continue
		var pt := map_box.position + Vector2((r.x + 4096.0) / 8192.0, (4096.0 - r.y) / 8192.0) * map_box.size
		var tint: Color = Color("#ffd090") if r.get("boss", false) else (Color("#ce6b57") if int(r.p) >= 6 else world.TEAM[int(r.p) % world.TEAM.size()])
		draw_circle(pt, 2.8 if id == own.get("uid", -1) else (2.4 if r.get("boss", false) else 1.5), tint)
	# Camera focus indicator on minimap
	var fx := clampf(world.focus.x * world.SCALE, -4096.0, 4096.0)
	var fy := clampf(-world.focus.z * world.SCALE, -4096.0, 4096.0)
	var fpt := map_box.position + Vector2((fx + 4096.0) / 8192.0, (4096.0 - fy) / 8192.0) * map_box.size
	draw_rect(Rect2(fpt - Vector2(7, 5), Vector2(14, 10)).intersection(map_box), Color("#f2eee099"), false, 1.0)

func project_point(point: Vector2, height := 0.06) -> Vector2:
	var world = arena.world
	return world.camera.unproject_position(Vector3(point.x / 80.0, world.floor_height(point.x, point.y) + height, -point.y / 80.0))

func polygon_on_ground(points: PackedVector2Array, tint: Color) -> void:
	var shape := PackedVector2Array()
	for point in points:
		shape.append(project_point(point))
	draw_colored_polygon(shape, tint)
	shape.append(shape[0])
	draw_polyline(shape, Color(tint, 0.92), 2.0, true)

func ring(center: Vector2, radius: float, color: Color) -> void:
	var points := PackedVector2Array()
	for i in 33:
		points.append(project_point(center + Vector2.from_angle(TAU * i / 32.0) * radius))
	draw_polyline(points, color, 2.2, true)

func hazards() -> void:
	var state: Dictionary = arena.state
	var safe := Color("#4ac37f59")
	var danger := Color("#f07649bd")
	if state.get("safeZone") is Dictionary:
		var s: Dictionary = state.safeZone
		polygon_on_ground(PackedVector2Array([Vector2(s.x1, s.y1), Vector2(s.x2, s.y1), Vector2(s.x2, s.y2), Vector2(s.x1, s.y2)]), safe)
	for beam in state.get("beams", []) + state.get("erebRay", []):
		var a := project_point(Vector2(beam.x, beam.y), beam.z / 80.0)
		var b := project_point(Vector2(beam.tx, beam.ty), beam.tz / 80.0)
		draw_line(a, b, Color(beam.color[0], beam.color[1], beam.color[2], beam.alpha), 3.0, true)
	var ereb: Dictionary = {}
	if int(state.get("wave", 0)) == 25:
		for u in state.units:
			if u.t == "n0AW":
				ereb = u
				break
	for u in state.units:
		var form: String = u.get("form", "")
		var pos := Vector2(u.x, u.y)
		if form == "crystal" and not ereb.is_empty():
			var direction := (pos - Vector2(ereb.x, ereb.y)).normalized()
			if direction.length_squared() > 0.9:
				var across := direction.orthogonal() * 56.0
				polygon_on_ground(PackedVector2Array([pos + across, pos + direction * 380.0 + across * 1.5, pos + direction * 380.0 - across * 1.5, pos - across]), safe)
		elif form in ["charge", "chargeWarning"]:
			var direction := Vector2.from_angle(deg_to_rad(u.f))
			var side := direction.orthogonal() * 40.0
			polygon_on_ground(PackedVector2Array([pos - side, pos + side, pos + direction * 220.0]), Color("#fa764966"))
		elif form in ["echo", "whirlwind", "pulse", "pulseRune"] or u.get("spinning", false):
			var radius := 170.0 if form == "echo" else 300.0
			if form.begins_with("pulse"):
				radius = 60.0 + fmod(state.time * 170.0, 230.0)
			ring(pos, radius, danger)
		elif form == "ice":
			ring(pos, 56.0, Color("#6cc4df") if not u.get("locked") else danger)
		if u.get("friendAura"):
			ring(pos, 700.0, Color("#9564b585"))
		if u.get("motherGuard"):
			ring(pos, 95.0, Color("#e9ad67"))
	if state.get("portals") is Array:
		for portal in state.portals:
			ring(Vector2(portal.x, portal.y), 75.0, safe if portal.closed else danger)
