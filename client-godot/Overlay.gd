extends Control

const SPELL_CAST_TOLERANCE := 45.0

var arena
var map_box := Rect2()
var floating_texts: Array = []

const STATUS_BADGES := {
	"stun": ["⚡", Color("#ffe066")],
	"root": ["⛓", Color("#8fd97a")],
	"silence": ["✕", Color("#d294ff")],
	"slow": ["❄", Color("#7be0ff")],
	"poison": ["☠", Color("#9be84a")],
	"shield": ["◈", Color("#f2d282")],
}

const ARENA_GATES := [
	Vector2(0.0, 2560.0),
	Vector2(0.0, -960.0),
	Vector2(-1856.0, 960.0),
	Vector2(1856.0, 960.0),
]

func reset_match() -> void:
	floating_texts.clear()

func spawn_float(world_pos: Vector2, txt: String, col: Color, font_sz := 14) -> void:
	if floating_texts.size() >= 48:
		floating_texts.pop_front()
	floating_texts.append({
		"pos": world_pos + Vector2(randf_range(-16.0, 16.0), randf_range(-12.0, 12.0)),
		"text": txt,
		"color": col,
		"size": font_sz,
		"age": 0.0,
		"ttl": 0.85,
	})

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE

func _process(delta: float) -> void:
	if not floating_texts.is_empty():
		var alive: Array = []
		for ft in floating_texts:
			ft.age = float(ft.age) + delta
			if float(ft.age) < float(ft.ttl):
				alive.append(ft)
		floating_texts = alive
	queue_redraw()

func minimap_to_world(screen_pos: Vector2) -> Vector2:
	var rel := (screen_pos - map_box.position) / map_box.size
	return Vector2(rel.x * 8192.0 - 4096.0, 4096.0 - rel.y * 8192.0)

func _draw_dashed_line(a: Vector2, b: Vector2, col: Color, width := 2.0, dash := 8.0, gap := 6.0) -> void:
	var total := a.distance_to(b)
	if total < 1.0:
		return
	var dir := (b - a) / total
	var pos := 0.0
	while pos < total:
		var seg_end := minf(total, pos + dash)
		draw_line(a + dir * pos, a + dir * seg_end, col, width, true)
		pos += dash + gap

func _draw_diamond_2d(center: Vector2, rx: float, ry: float, fill: Color, edge: Color) -> void:
	var pts := PackedVector2Array([
		center + Vector2(0, -ry),
		center + Vector2(rx, 0),
		center + Vector2(0, ry),
		center + Vector2(-rx, 0),
	])
	draw_colored_polygon(pts, fill)
	pts.append(pts[0])
	draw_polyline(pts, edge, 1.5, true)

func _draw_capsule_on_ground(start: Vector2, end_pt: Vector2, radius: float, fill: Color, edge: Color) -> void:
	var delta := end_pt - start
	var dist := delta.length()
	if dist < 2.0:
		filled_ring(start, radius, fill, edge, 2.2)
		return
	var dir := delta / dist
	var base_ang := dir.angle()
	var pts := PackedVector2Array()
	# End semicircle (from base_ang - PI/2 to base_ang + PI/2)
	for i in 13:
		var a := base_ang - PI * 0.5 + PI * (float(i) / 12.0)
		pts.append(project_point(end_pt + Vector2.from_angle(a) * radius))
	# Start semicircle (from base_ang + PI/2 to base_ang + 3*PI/2)
	for i in 13:
		var a := base_ang + PI * 0.5 + PI * (float(i) / 12.0)
		pts.append(project_point(start + Vector2.from_angle(a) * radius))
	draw_colored_polygon(pts, fill)
	pts.append(pts[0])
	draw_polyline(pts, edge, 2.1, true)

func _draw_arrow_head(tip: Vector2, dir_2d: Vector2, length: float, col: Color, width := 2.4) -> void:
	var n := dir_2d.normalized()
	if n.length_squared() < 0.01:
		return
	var perp := n.orthogonal()
	draw_line(tip, tip - n * length + perp * (length * 0.55), col, width, true)
	draw_line(tip, tip - n * length - perp * (length * 0.55), col, width, true)

func _draw() -> void:
	if not arena or arena.mode != "match":
		return
	var world = arena.world
	hazards()
	var own: Dictionary = arena.person()
	var mouse := get_local_mouse_position()
	var units_only: bool = arena.aim in ["cast", "use"]
	var hover: int = world.nearest(mouse, false, arena.me, false, units_only)
	if hover != world.hovered_id:
		world.hovered_id = hover
		world._refresh_rings()
	draw_prep_gates()
	draw_ranged_shot_highlights(own)
	draw_hero_specific_overlays(own)
	draw_aim_indicator(mouse, hover)
	draw_attack_range_ring(own, hover)
	var all_bars := Input.is_key_pressed(KEY_ALT)
	var font := ThemeDB.fallback_font
	var own_uid := int(own.get("uid", -1))
	var zoom_scale := clampf(19.0 / clampf(world.zoom, 9.0, 34.0), 0.72, 1.35)
	for id in world.rows:
		var r: Dictionary = world.rows[id]
		if not r.has("h") or r.has("form") or r.get("dead", false):
			continue
		var is_self: bool = id == own_uid
		var point: Vector2 = world.head_screen_position(id) if is_self else world.screen_position(id)
		if not Rect2(Vector2(-40, -40), size + Vector2(80, 80)).has_point(point):
			continue
		var is_boss := bool(r.get("boss", false))
		var is_mage := bool(r.get("ranged", false)) and int(r.get("p", 11)) >= 6
		var bar_top := point.y - (22.0 if is_self else (30.0 if is_boss else 26.0))
		if is_self:
			# Distinct, high-contrast elevated HP + MP bar above own hero's head
			var bar_w := clampf(62.0 * zoom_scale, 52.0, 76.0)
			var bar_h := 8.0
			var corner := Vector2(point.x - bar_w * 0.5, bar_top)
			draw_rect(Rect2(corner - Vector2(2, 2), Vector2(bar_w + 4.0, bar_h + 8.0)), Color("#0a1412eb"))
			draw_rect(Rect2(corner - Vector2(2, 2), Vector2(bar_w + 4.0, bar_h + 8.0)), Color("#ffe885dd"), false, 1.6)
			var ratio := clampf(float(r.h) / maxf(1.0, float(r.m)), 0.0, 1.0)
			var hp_col := Color("#5ce68a") if ratio > 0.45 else (Color("#f0c259") if ratio > 0.22 else Color("#ff6654"))
			draw_rect(Rect2(corner, Vector2(bar_w * ratio, bar_h - 1.0)), hp_col)
			var mp_ratio := clampf(float(own.get("mp", 0)) / maxf(1.0, float(own.get("mpMax", 1))), 0.0, 1.0)
			draw_rect(Rect2(corner + Vector2(0, bar_h + 1.0), Vector2(bar_w * mp_ratio, 3.0)), Color("#5fb5f0"))
			if bool(r.get("hold", false)):
				draw_string(font, Vector2(point.x - 16, corner.y - 5), "H", HORIZONTAL_ALIGNMENT_CENTER, 32, 11, Color("#7ef5e2"))
		elif all_bars or id in world.selected or hover == id or is_boss or is_mage or arena.hero_by_id.has(r.t) or float(r.h) < float(r.m):
			var bar_w := 48.0 if is_boss else (38.0 if is_mage else 34.0)
			var corner := Vector2(point.x - bar_w * 0.5, bar_top)
			draw_rect(Rect2(corner, Vector2(bar_w, 5.0)), Color("#141b19e0"))
			if is_boss:
				draw_rect(Rect2(corner - Vector2(1, 1), Vector2(bar_w + 2.0, 7.0)), Color("#ffbe66cc"), false, 1.2)
			var ratio := clampf(float(r.h) / maxf(1.0, float(r.m)), 0.0, 1.0)
			var fill_col := Color("#79d98a") if int(r.p) < 6 else (Color("#ff9b59") if is_boss else (Color("#69d8ff") if is_mage else Color("#dc6a57")))
			draw_rect(Rect2(corner + Vector2.ONE, Vector2((bar_w - 2.0) * ratio, 3.0)), fill_col)
		# Role sigils for Wave 1 / elite readability (leader matches top boss bar, mage has cyan diamond)
		if is_boss and int(r.get("p", 11)) >= 6:
			_draw_diamond_2d(Vector2(point.x, bar_top - 8.0), 6.5, 6.5, Color("#ff8f42"), Color("#fff0b5"))
		elif is_mage:
			_draw_diamond_2d(Vector2(point.x, bar_top - 7.0), 4.5, 5.5, Color("#62e2ff"), Color("#e3fbff"))
		# Separated vertical tier for statuses / honey timer / summon TTL
		var status_y := bar_top - (18.0 if (is_boss or is_mage or is_self) else 10.0)
		if float(r.get("honeyLeft", 0.0)) > 0.05:
			draw_string(font, Vector2(point.x - 36, status_y), "⛓ %.1fс" % float(r.honeyLeft), HORIZONTAL_ALIGNMENT_CENTER, 72, 11, Color("#ffd15c"))
			status_y -= 13.0
		elif r.get("st") is Array and not r.st.is_empty():
			var badges := PackedStringArray()
			var badge_col := Color("#f2eee0")
			for sk in r.st:
				var info: Array = STATUS_BADGES.get(str(sk), [])
				if not info.is_empty():
					badges.append(str(info[0]))
					badge_col = info[1]
			if not badges.is_empty():
				draw_string(font, Vector2(point.x - 36, status_y), " ".join(badges), HORIZONTAL_ALIGNMENT_CENTER, 72, 12, badge_col)
				status_y -= 13.0
		if float(r.get("ttl", 0.0)) > 0.1 and int(r.get("p", 11)) < 6:
			draw_string(font, Vector2(point.x - 28, status_y), "%d с" % ceili(float(r.ttl)), HORIZONTAL_ALIGNMENT_CENTER, 56, 11, Color("#b6e6d8"))
			status_y -= 12.0
		if r.get("mark", 0) > 0:
			draw_string(font, Vector2(point.x - 20, status_y), "★ " + str(int(r.mark)), HORIZONTAL_ALIGNMENT_CENTER, 40, 14, Color.GOLD)
			status_y -= 14.0
		if hover == id:
			var title: String = arena.unit_display_name(r)
			var is_enemy := int(r.get("p", 11)) >= 6
			var prefix := "👑 " if (is_enemy and is_boss) else ("◈ " if is_mage else ("⚔ " if is_enemy else ""))
			var label_col := Color("#ffd18a") if (is_enemy and is_boss) else (Color("#8ef0ff") if is_mage else (Color("#ffb48a") if is_enemy else Color("#f2eee0")))
			draw_string(font, Vector2(point.x - 110, status_y - 2.0) + Vector2(1, 1), prefix + title, HORIZONTAL_ALIGNMENT_CENTER, 220, 13, Color(0, 0, 0, 0.85))
			draw_string(font, Vector2(point.x - 110, status_y - 2.0), prefix + title, HORIZONTAL_ALIGNMENT_CENTER, 220, 13, label_col)
	for ft in floating_texts:
		var frac: float = clampf(float(ft.age) / float(ft.ttl), 0.0, 1.0)
		var screen_pt := project_point(ft.pos, 1.65 + frac * 1.15)
		var col: Color = ft.color
		col.a = 1.0 - maxf(0.0, (frac - 0.55) / 0.45)
		var shadow_col := Color(0.05, 0.08, 0.07, col.a * 0.85)
		var sz: int = int(ft.size)
		draw_string(font, screen_pt - Vector2(44, 0) + Vector2(1, 1), str(ft.text), HORIZONTAL_ALIGNMENT_CENTER, 90, sz, shadow_col)
		draw_string(font, screen_pt - Vector2(44, 0), str(ft.text), HORIZONTAL_ALIGNMENT_CENTER, 90, sz, col)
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
	var remaining := int(arena.state.get("remaining", 0))
	var highlight_last := str(arena.state.get("phase", "")) == "battle" and remaining > 0 and remaining <= 3
	var pulse := 0.5 + 0.5 * sin(Time.get_ticks_msec() * 0.012)
	for id in world.rows:
		var r: Dictionary = world.rows[id]
		if not r.has("p") or r.get("dead") or r.has("form"):
			continue
		var pt := map_box.position + Vector2((r.x + 4096.0) / 8192.0, (4096.0 - r.y) / 8192.0) * map_box.size
		var is_enemy := int(r.p) >= 6
		var tint: Color = Color("#ffd090") if r.get("boss", false) else (Color("#68e2ff") if (is_enemy and r.get("ranged", false)) else (Color("#ce6b57") if is_enemy else world.TEAM[int(r.p) % world.TEAM.size()]))
		draw_circle(pt, 3.0 if id == own_uid else (2.4 if r.get("boss", false) else 1.6), tint)
		if highlight_last and is_enemy:
			draw_arc(pt, 4.0 + pulse * 3.0, 0.0, TAU, 14, Color("#ffe382", 0.9), 1.4, true)
	var fx := clampf(world.focus.x * world.SCALE, -4096.0, 4096.0)
	var fy := clampf(-world.focus.z * world.SCALE, -4096.0, 4096.0)
	var fpt := map_box.position + Vector2((fx + 4096.0) / 8192.0, (4096.0 - fy) / 8192.0) * map_box.size
	draw_rect(Rect2(fpt - Vector2(7, 5), Vector2(14, 10)).intersection(map_box), Color("#f2eee099"), false, 1.0)

func draw_prep_gates() -> void:
	var st: Dictionary = arena.state
	if str(st.get("phase", "")) != "prep":
		return
	var left_sec := int(st.get("left", 99))
	if left_sec > 8 or left_sec <= 0:
		return
	var pulse := 0.45 + 0.55 * sin(Time.get_ticks_msec() * 0.011)
	var col := Color(1.0, 0.62, 0.30, 0.35 + 0.45 * pulse)
	var center := Vector2(0.0, 960.0)
	for g_val in ARENA_GATES:
		var g: Vector2 = g_val
		var sp := project_point(g)
		if not Rect2(Vector2(-120, -120), size + Vector2(240, 240)).has_point(sp):
			continue
		filled_ring(g, 160.0 + pulse * 35.0, Color(col.r, col.g, col.b, 0.14), col, 2.4)
		var inward: Vector2 = (center - g).normalized()
		var tip := project_point(g + inward * 240.0)
		draw_line(sp, tip, col, 2.6, true)
		_draw_arrow_head(tip, tip - sp, 12.0, col, 2.6)

func draw_ranged_shot_highlights(own: Dictionary) -> void:
	var world = arena.world
	var own_uid := int(own.get("uid", -1))
	for src_id in world.ranged_shots:
		if not world.rows.has(src_id):
			continue
		var info: Dictionary = world.ranged_shots[src_id]
		var sr: Dictionary = world.rows[src_id]
		if sr.get("dead", false):
			continue
		var alpha := clampf(float(info.ttl) / 0.95, 0.0, 1.0)
		var spos := Vector2(float(sr.x), float(sr.y))
		ring(spos, 64.0, Color(0.42, 0.92, 1.0, alpha * 0.9), 2.2)
		if int(info.target) == own_uid and world.rows.has(own_uid):
			var hr: Dictionary = world.rows[own_uid]
			_draw_dashed_line(project_point(spos, 0.7), project_point(Vector2(float(hr.x), float(hr.y)), 0.7), Color(0.45, 0.90, 1.0, alpha * 0.55), 1.6, 7.0, 6.0)

func draw_hero_specific_overlays(own: Dictionary) -> void:
	var world = arena.world
	var font := ThemeDB.fallback_font
	var own_uid := int(own.get("uid", -1))
	var show_alt := Input.is_key_pressed(KEY_ALT)
	if own_uid > 0 and world.rows.has(own_uid) and not own.get("dead", false):
		var hr: Dictionary = world.rows[own_uid]
		var hpos := Vector2(float(hr.x), float(hr.y))
		# Alt aura / passive radius previews for Pono Sina (W=275), Zakirov (Q=600), Antokha (W=220)
		if show_alt:
			for sk in own.get("skills", []):
				var sid := str(sk.get("id", ""))
				if sid == "PS01":
					ring(hpos, 275.0, Color("#9bc53db8"), 2.0)
				elif sid == "ZK01":
					ring(hpos, 600.0, Color("#74db84b0"), 2.0)
				elif sid == "AV02":
					ring(hpos, 220.0, Color("#ff6e82b8"), 2.0)
	# Tanya's textbook (form == "textbook") return trajectory + pickup radius 80 + remaining time
	for id in world.rows:
		var r: Dictionary = world.rows[id]
		if str(r.get("form", "")) != "textbook":
			continue
		var bpos := Vector2(float(r.x), float(r.y))
		filled_ring(bpos, 80.0, Color("#ffd86b24"), Color("#ffd86be0"), 2.2)
		if own_uid > 0 and world.rows.has(own_uid) and int(r.get("p", -1)) == arena.me:
			var hr: Dictionary = world.rows[own_uid]
			_draw_dashed_line(project_point(bpos, 0.35), project_point(Vector2(float(hr.x), float(hr.y)), 0.35), Color("#ffe07d99"), 1.8, 7.0, 5.0)
		var ttl := float(r.get("ttl", 0.0))
		if ttl > 0.1:
			var sp := project_point(bpos, 0.95)
			draw_string(font, sp - Vector2(56, 8), "Учебник · %.1f с" % ttl, HORIZONTAL_ALIGNMENT_CENTER, 112, 12, Color("#ffe885"))

func project_point(point: Vector2, height := 0.06) -> Vector2:
	var world = arena.world
	return world.camera.unproject_position(Vector3(point.x / 80.0, world.floor_height(point.x, point.y) + height, -point.y / 80.0))

func _point_in_front(point: Vector2) -> bool:
	var world = arena.world
	var w3 := Vector3(point.x / world.SCALE, world.floor_height(point.x, point.y), -point.y / world.SCALE)
	return not world.camera.is_position_behind(w3)

func polygon_on_ground(points: PackedVector2Array, tint: Color, edge := Color.TRANSPARENT) -> void:
	if points.size() < 3:
		return
	var shape := PackedVector2Array()
	for point in points:
		if not _point_in_front(point):
			return
		shape.append(project_point(point))
	if not Geometry2D.triangulate_polygon(shape).is_empty():
		draw_colored_polygon(shape, tint)
	shape.append(shape[0])
	draw_polyline(shape, edge if edge.a > 0.01 else Color(tint, 0.92), 2.0, true)

func ring(center: Vector2, radius: float, color: Color, width := 2.2) -> void:
	var points := PackedVector2Array()
	for i in 33:
		var pt := center + Vector2.from_angle(TAU * i / 32.0) * radius
		if not _point_in_front(pt):
			return
		points.append(project_point(pt))
	draw_polyline(points, color, width, true)

func filled_ring(center: Vector2, radius: float, fill: Color, edge: Color, width := 2.2) -> void:
	var points := PackedVector2Array()
	for i in 32:
		var pt := center + Vector2.from_angle(TAU * i / 32.0) * radius
		if not _point_in_front(pt):
			return
		points.append(project_point(pt))
	if not Geometry2D.triangulate_polygon(points).is_empty():
		draw_colored_polygon(points, fill)
	points.append(points[0])
	draw_polyline(points, edge, width, true)

func draw_reticle_ticks(screen_pt: Vector2, radius: float, color: Color) -> void:
	for dir in [Vector2.LEFT, Vector2.RIGHT, Vector2.UP, Vector2.DOWN]:
		draw_line(screen_pt + dir * (radius - 5.0), screen_pt + dir * (radius + 5.0), color, 2.0, true)

func draw_attack_range_ring(own: Dictionary, hover: int) -> void:
	if own.is_empty() or own.get("dead", false):
		return
	var world = arena.world
	var uid := int(own.get("uid", -1))
	if not world.rows.has(uid):
		return
	var hover_enemy: bool = hover > 0 and world.rows.has(hover) and world.is_enemy_row(world.rows[hover], arena.me)
	var show_range: bool = arena.aim == "attackMove" or Input.is_key_pressed(KEY_ALT) or hover_enemy
	if not show_range:
		return
	var hero_row: Dictionary = world.rows[uid]
	var hero_pos := Vector2(float(hero_row.x), float(hero_row.y))
	var atk_range := float(own.get("range", 0.0))
	if atk_range <= 0.0:
		atk_range = float(arena.hero_by_id.get(str(own.get("hero", "")), {}).get("range", 100.0))
	var col := Color("#f0c87899")
	var display_radius := atk_range
	if hover_enemy:
		var er: Dictionary = world.rows[hover]
		var target_r := float(er.get("r", 16.0))
		display_radius = atk_range + target_r
		var dist := hero_pos.distance_to(Vector2(float(er.x), float(er.y)))
		var in_reach := dist <= display_radius
		col = Color("#7de69acc") if in_reach else Color("#f09b59b8")
	elif arena.aim == "attackMove":
		col = Color("#f07649cc")
	filled_ring(hero_pos, display_radius, Color(col.r, col.g, col.b, 0.06), col, 2.0)

func _valid_allies_in_range(caster_id: int, caster_pos: Vector2, max_range: float) -> Array:
	var world = arena.world
	var out: Array = []
	for id in world.rows:
		if id == caster_id:
			continue
		var r: Dictionary = world.rows[id]
		if not r.has("p") or r.get("dead", false) or r.has("form"):
			continue
		if world.is_enemy_row(r, arena.me):
			continue
		var pos := Vector2(float(r.x), float(r.y))
		if caster_pos.distance_to(pos) <= max_range + 80.0:
			out.append({"id": id, "pos": pos, "row": r})
	return out

func draw_aim_indicator(mouse: Vector2, hover: int) -> void:
	var aim_kind: String = arena.aim
	if aim_kind.is_empty():
		return
	if map_box.has_point(mouse):
		return
	if arena.hud and arena.hud.parts.has("bottom") and is_instance_valid(arena.hud.parts.bottom) and arena.hud.parts.bottom.get_global_rect().has_point(mouse):
		return
	var world = arena.world
	var font := ThemeDB.fallback_font
	var mouse_world: Vector2 = world.ground_point(mouse)
	if aim_kind == "attackMove":
		filled_ring(mouse_world, 54.0, Color("#f0764928"), Color("#f07649e6"), 2.2)
		draw_reticle_ticks(project_point(mouse_world), 14.0, Color("#ffb08f"))
		return
	if aim_kind == "moveOnly":
		filled_ring(mouse_world, 54.0, Color("#7ce07c28"), Color("#7ce07ce6"), 2.2)
		draw_reticle_ticks(project_point(mouse_world), 14.0, Color("#aaf2aa"))
		return
	if aim_kind == "patrol":
		filled_ring(mouse_world, 54.0, Color("#64d8be28"), Color("#64d8bee6"), 2.2)
		draw_reticle_ticks(project_point(mouse_world), 14.0, Color("#8ef2db"))
		return
	if aim_kind == "use":
		if hover > 0 and world.rows.has(hover):
			var hr: Dictionary = world.rows[hover]
			var hpos := Vector2(hr.x, hr.y)
			filled_ring(hpos, 64.0, Color("#f5d47a2e"), Color("#f5d47ae8"), 2.4)
			draw_reticle_ticks(world.screen_position(hover), 18.0, Color("#ffe8a3"))
		else:
			filled_ring(mouse_world, 54.0, Color("#f5d47a22"), Color("#f5d47ad8"), 2.0)
			draw_reticle_ticks(project_point(mouse_world), 13.0, Color("#f5d47a"))
		return
	if aim_kind != "cast":
		return
	var skill: Dictionary = arena.aimed_skill()
	if skill.is_empty():
		return
	var caster_id: int = arena.active_caster_id()
	var caster: Dictionary = world.rows.get(caster_id, {})
	var has_caster := caster.has("x") and caster.has("y")
	var caster_pos := Vector2(float(caster.get("x", 0.0)), float(caster.get("y", 0.0)))
	var skill_range := float(skill.get("range", 0.0))
	var skill_area := float(skill.get("area", 0.0))
	var is_dir := bool(skill.get("direction", false))
	var shape_kind := str(skill.get("shape", ""))
	var is_unit_only: bool = skill.get("point") != null and int(skill.get("point")) == 1
	var target_filter := str(skill.get("targetFilter", ""))
	var holding := bool(caster.get("hold", false))

	var target_pos := mouse_world
	if not is_dir and hover > 0 and world.rows.has(hover):
		target_pos = Vector2(float(world.rows[hover].x), float(world.rows[hover].y))
	var dist := caster_pos.distance_to(target_pos) if has_caster else 0.0
	var in_range := (not has_caster) or skill_range <= 0.0 or is_dir or dist <= skill_range + SPELL_CAST_TOLERANCE

	# 1. Directional skills: dash (KH01), boomerang (KH04), true cones (SB02/SL02/LN02/SA01/PS02)
	if is_dir and has_caster:
		var raw_dir := mouse_world - caster_pos
		var click_dist := raw_dir.length()
		var dir := raw_dir / click_dist if click_dist > 1.0 else Vector2.from_angle(deg_to_rad(float(caster.get("f", 90.0))))
		if shape_kind == "dash":
			var max_travel := float(skill.get("travel", skill_range))
			var hit_r := skill_area if skill_area > 0.0 else 165.0
			var traced: Dictionary = world.trace_dash(caster_pos, dir, max_travel)
			var end_pt: Vector2 = traced.end
			var blocked: bool = bool(traced.blocked)
			# Full hit-area capsule around actual bus path (radius = 165, NOT half!)
			var fill_col := Color("#f0a65028") if blocked else Color("#7ae4f526")
			var edge_col := Color("#ffb666cc") if blocked else Color("#7ae4f5cc")
			_draw_capsule_on_ground(caster_pos, end_pt, hit_r, fill_col, edge_col)
			# If obstacle blocks early, show faint dashed remainder to full range
			if blocked and float(traced.dist) < max_travel - 10.0:
				var full_end := caster_pos + dir * max_travel
				_draw_dashed_line(project_point(end_pt), project_point(full_end), Color("#ffb66666"), 1.6, 6.0, 6.0)
			# Distinct bus centerline trajectory + endpoint ring
			var p_start := project_point(caster_pos, 0.14)
			var p_end := project_point(end_pt, 0.14)
			draw_line(p_start, p_end, Color("#fff0a8"), 3.0, true)
			_draw_arrow_head(p_end, p_end - p_start, 13.0, Color("#fff0a8"), 2.8)
			filled_ring(end_pt, 42.0, Color("#ffe38244"), Color("#ffe382f0") if not blocked else Color("#ff8a54f0"), 2.5)
			if blocked:
				draw_string(font, p_end - Vector2(64, 16), "Препятствие · %d" % int(traced.dist), HORIZONTAL_ALIGNMENT_CENTER, 128, 12, Color("#ffb878"))
			return
		if shape_kind == "boomerang":
			var max_travel := float(skill.get("travel", skill_range))
			var min_travel := float(skill.get("minTravel", 520.0))
			var def_travel := float(skill.get("defaultTravel", max_travel * 0.85))
			var travel := clampf(click_dist, min_travel, max_travel) if click_dist >= 250.0 else def_travel
			var hit_r := skill_area if skill_area > 0.0 else 220.0
			var turn_pt := caster_pos + dir * travel
			ring(caster_pos, max_travel, Color("#e8c07a44"), 1.4)
			_draw_capsule_on_ground(caster_pos, turn_pt, hit_r, Color("#f2a94426"), Color("#f2c26be0"))
			var side := dir.orthogonal() * 26.0
			var out_a := project_point(caster_pos + side, 0.15)
			var out_b := project_point(turn_pt + side, 0.15)
			draw_line(out_a, out_b, Color("#ffe485"), 2.8, true)
			_draw_arrow_head(out_b, out_b - out_a, 12.0, Color("#ffe485"), 2.6)
			var ret_a := project_point(turn_pt - side, 0.15)
			var ret_b := project_point(caster_pos - side, 0.15)
			_draw_dashed_line(ret_a, ret_b, Color("#7ae4f5e0"), 2.4, 8.0, 6.0)
			_draw_arrow_head(ret_b, ret_b - ret_a, 11.0, Color("#7ae4f5e0"), 2.4)
			filled_ring(turn_pt, 52.0, Color("#ffbe5c38"), Color("#ffe082f0"), 2.5)
			draw_string(font, project_point(turn_pt, 0.3) - Vector2(56, 14), "Туда и обратно · %d" % int(travel), HORIZONTAL_ALIGNMENT_CENTER, 112, 12, Color("#ffe499"))
			return
		if shape_kind == "cone":
			var cone_r := skill_area if skill_area > 0.0 else (skill_range if skill_range > 0.0 else 320.0)
			var full_deg := float(skill.get("angle", 120.0))
			var close_r := float(skill.get("closeRadius", 0.0))
			var base_ang := dir.angle()
			var half_arc := deg_to_rad(full_deg * 0.5)
			var cone_pts := PackedVector2Array([caster_pos])
			for i in 25:
				var a := base_ang - half_arc + (2.0 * half_arc) * (float(i) / 24.0)
				cone_pts.append(caster_pos + Vector2.from_angle(a) * cone_r)
			polygon_on_ground(cone_pts, Color("#7ae4f534"), Color("#7ae4f5e0"))
			if close_r > 0.0:
				ring(caster_pos, close_r, Color("#a8f2ffaa"), 1.6)
			# Sun Hui Liao W (SL02): show knockback direction arrows along the sector
			if str(skill.get("id", "")) == "SL02":
				for ang_off in [-0.45, 0.0, 0.45]:
					var kd := Vector2.from_angle(base_ang + half_arc * ang_off)
					var ka := project_point(caster_pos + kd * (cone_r * 0.48), 0.14)
					var kb := project_point(caster_pos + kd * (cone_r * 0.88), 0.14)
					draw_line(ka, kb, Color("#ffb870d8"), 2.2, true)
					_draw_arrow_head(kb, kb - ka, 9.0, Color("#ffb870d8"), 2.2)
			return
		# Generic directional fallback
		var reach := skill_range if skill_range > 0.0 else (skill_area if skill_area > 0.0 else 450.0)
		_draw_capsule_on_ground(caster_pos, caster_pos + dir * reach, maxf(48.0, skill_area), Color("#7ae4f528"), Color("#7ae4f5d8"))
		return

	# 2. Cast range ring around caster
	if has_caster and skill_range > 0.0 and skill_range < 4000.0:
		var range_col := Color("#7ae4f599") if in_range else (Color("#ff8466cc") if holding else Color("#e8c07a88"))
		ring(caster_pos, skill_range, range_col, 1.9)

	# 3. Ally-target skills (KH02 "Прокатимся?", ZK02 "Взять на буксир"): highlight valid allies or warn if none
	if has_caster and target_filter == "ally":
		var allies := _valid_allies_in_range(caster_id, caster_pos, skill_range)
		if allies.is_empty():
			ring(caster_pos, skill_range, Color("#ff8a5c99"), 2.0)
			draw_string(font, project_point(caster_pos, 1.4) - Vector2(96, 12), "Нет подходящего союзника рядом", HORIZONTAL_ALIGNMENT_CENTER, 192, 13, Color("#ffb48a"))
		else:
			for al in allies:
				filled_ring(al.pos, 56.0, Color("#7ef5c828"), Color("#7ef5c8e6"), 2.2)

	# 4. Walk-into-range guide line or Hold-position block indicator
	if has_caster and not in_range and skill_range > 0.0 and skill_range < 4000.0:
		var dir := (target_pos - caster_pos).normalized()
		var edge_pt := caster_pos + dir * skill_range
		var line_col := Color("#ff8466cc") if holding else Color("#e8c07a99")
		_draw_dashed_line(project_point(edge_pt), project_point(target_pos), line_col, 1.8, 7.0, 5.0)
		if holding:
			draw_string(font, project_point(target_pos, 0.35) - Vector2(92, 18), "Вне дальности · H удерживает", HORIZONTAL_ALIGNMENT_CENTER, 184, 12, Color("#ff9d78"))

	# 5. Johnny Q (JN01): highlight enemy + exact behind-target landing spot near barrels
	if shape_kind == "blinkBehind" and hover > 0 and world.rows.has(hover) and world.is_enemy_row(world.rows[hover], arena.me):
		var foe: Dictionary = world.rows[hover]
		var fpos := Vector2(float(foe.x), float(foe.y))
		var frad := deg_to_rad(float(foe.get("f", 0.0)))
		var bdist := float(skill.get("behindDist", 75.0))
		var behind := fpos - Vector2(cos(frad), sin(frad)) * bdist
		var land_ok: bool = world.walkable(behind.x, behind.y)
		var actual_land := behind if land_ok else fpos
		filled_ring(fpos, 58.0, Color("#ff9c6e26"), Color("#ff9c6ee6"), 2.4)
		var lcol := Color("#74f09e") if land_ok else Color("#ffb866")
		filled_ring(actual_land, 34.0, Color(lcol.r, lcol.g, lcol.b, 0.28), lcol, 2.2)
		_draw_dashed_line(project_point(caster_pos, 0.15), project_point(actual_land, 0.15), Color(lcol.r, lcol.g, lcol.b, 0.72), 1.8, 7.0, 5.0)
		draw_string(font, project_point(actual_land, 0.35) - Vector2(68, 12), "Появление за спиной" if land_ok else "За спиной бочка → на цель", HORIZONTAL_ALIGNMENT_CENTER, 136, 11, lcol)
		return

	# 6. Pono Sina Q (A06I): show live 10% current-HP cost right near cursor
	var hp_pct := float(skill.get("hpCostPct", 0.0))
	if hp_pct > 0.0:
		var cur_hp := int(arena.person().get("hp", 0))
		var hp_cost := maxi(1, int(round(float(cur_hp) * hp_pct)))
		draw_string(font, project_point(target_pos, 0.35) - Vector2(64, -22), "Цена: -%d HP (10%%)" % hp_cost, HORIZONTAL_ALIGNMENT_CENTER, 128, 12, Color("#a8f052"))

	# 7. AoE ground circle or target reticle
	if skill_area > 0.0:
		var fill_col := Color("#7ae4f530") if in_range else (Color("#ff846622") if holding else Color("#e8c07a28"))
		var edge_col := Color("#7ae4f5e6") if in_range else (Color("#ff8466dd") if holding else Color("#e8c07ad8"))
		filled_ring(target_pos, skill_area, fill_col, edge_col, 2.3)
		draw_reticle_ticks(project_point(target_pos), 12.0, edge_col)
		if hover > 0 and world.rows.has(hover):
			draw_reticle_ticks(world.screen_position(hover), 18.0, Color("#ffffffcc"))
	elif hover > 0 and world.rows.has(hover):
		var is_enemy: bool = world.is_enemy_row(world.rows[hover], arena.me)
		var lock_col := Color("#ff9c6e") if is_enemy else Color("#7ae4f5")
		filled_ring(target_pos, 64.0, Color(lock_col.r, lock_col.g, lock_col.b, 0.22), lock_col, 2.5)
		draw_reticle_ticks(world.screen_position(hover), 19.0, lock_col)
	else:
		var ret_col := Color("#ff8466d0") if (holding and not in_range) else (Color("#e8c07ad0") if (is_unit_only or not in_range) else Color("#7ae4f5d8"))
		filled_ring(target_pos, 52.0, Color(ret_col.r, ret_col.g, ret_col.b, 0.16), ret_col, 2.0)
		draw_reticle_ticks(project_point(target_pos), 13.0, ret_col)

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
