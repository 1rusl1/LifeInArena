extends Control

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

func spawn_float(world_pos: Vector2, txt: String, col: Color, font_sz := 14) -> void:
	if floating_texts.size() >= 48:
		floating_texts.pop_front()
	floating_texts.append({
		"pos": world_pos + Vector2(randf_range(-18.0, 18.0), randf_range(-18.0, 18.0)),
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

func _draw() -> void:
	if not arena or arena.mode != "match":
		return
	var world = arena.world
	hazards()
	var own = arena.person()
	var mouse := get_local_mouse_position()
	var units_only: bool = arena.aim in ["cast", "use"]
	var hover: int = world.nearest(mouse, false, arena.me, false, units_only)
	if hover != world.hovered_id:
		world.hovered_id = hover
		world._refresh_rings()
	draw_aim_indicator(mouse, hover)
	draw_attack_range_ring(own, hover)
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
		if r.get("st") is Array and not r.st.is_empty():
			var badges := PackedStringArray()
			var badge_col := Color("#f2eee0")
			for sk in r.st:
				var info: Array = STATUS_BADGES.get(str(sk), [])
				if not info.is_empty():
					badges.append(str(info[0]))
					badge_col = info[1]
			if not badges.is_empty():
				draw_string(font, point - Vector2(36, 36), " ".join(badges), HORIZONTAL_ALIGNMENT_CENTER, 72, 12, badge_col)
	for ft in floating_texts:
		var frac: float = clampf(float(ft.age) / float(ft.ttl), 0.0, 1.0)
		var screen_pt := project_point(ft.pos, 1.15 + frac * 1.15)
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

func ring(center: Vector2, radius: float, color: Color, width := 2.2) -> void:
	var points := PackedVector2Array()
	for i in 33:
		points.append(project_point(center + Vector2.from_angle(TAU * i / 32.0) * radius))
	draw_polyline(points, color, width, true)

func filled_ring(center: Vector2, radius: float, fill: Color, edge: Color, width := 2.2) -> void:
	var points := PackedVector2Array()
	for i in 32:
		points.append(project_point(center + Vector2.from_angle(TAU * i / 32.0) * radius))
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
	if hover_enemy:
		var er: Dictionary = world.rows[hover]
		var dist := hero_pos.distance_to(Vector2(float(er.x), float(er.y)))
		var in_reach := dist <= atk_range + 40.0
		col = Color("#7de69acc") if in_reach else Color("#f09b59b8")
	elif arena.aim == "attackMove":
		col = Color("#f07649cc")
	filled_ring(hero_pos, atk_range + 24.0, Color(col.r, col.g, col.b, 0.06), col, 2.0)

func draw_aim_indicator(mouse: Vector2, hover: int) -> void:
	var aim_kind: String = arena.aim
	if aim_kind.is_empty():
		return
	if map_box.has_point(mouse):
		return
	if arena.hud and arena.hud.parts.has("bottom") and is_instance_valid(arena.hud.parts.bottom) and arena.hud.parts.bottom.get_global_rect().has_point(mouse):
		return
	var world = arena.world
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
	var is_unit_only: bool = skill.get("point") != null and int(skill.get("point")) == 1

	var target_pos := mouse_world
	if not is_dir and hover > 0 and world.rows.has(hover):
		target_pos = Vector2(float(world.rows[hover].x), float(world.rows[hover].y))
	var dist := caster_pos.distance_to(target_pos) if has_caster else 0.0
	var in_range := (not has_caster) or skill_range <= 0.0 or is_dir or dist <= skill_range + 45.0

	# 1. Cast range ring around caster
	if has_caster and skill_range > 0.0 and skill_range < 4000.0:
		var range_col := Color("#7ae4f599") if in_range else Color("#e8c07a88")
		ring(caster_pos, skill_range, range_col, 1.8)

	# 2. Directional cone or line corridor
	if is_dir and has_caster:
		var dir := (mouse_world - caster_pos)
		if dir.length_squared() < 1.0:
			dir = Vector2.from_angle(deg_to_rad(float(caster.get("f", 90.0))))
		else:
			dir = dir.normalized()
		var reach := skill_range if skill_range > 0.0 else (skill_area if skill_area > 0.0 else 450.0)
		if str(skill.get("id", "")) == "PS02":
			var cone_pts := PackedVector2Array([caster_pos])
			var base_ang := dir.angle()
			var half_arc := deg_to_rad(70.0)
			for i in 17:
				var a := base_ang - half_arc + (2.0 * half_arc) * (float(i) / 16.0)
				cone_pts.append(caster_pos + Vector2.from_angle(a) * reach)
			polygon_on_ground(cone_pts, Color("#7ae4f538"))
		else:
			var half_w := maxf(48.0, skill_area * 0.5)
			var side := dir.orthogonal() * half_w
			var tip_base := caster_pos + dir * maxf(60.0, reach - 70.0)
			var tip := caster_pos + dir * reach
			polygon_on_ground(PackedVector2Array([
				caster_pos - side,
				tip_base - side,
				tip,
				tip_base + side,
				caster_pos + side,
			]), Color("#7ae4f538"))
		return

	# 3. Walk-into-range guide line if aiming outside cast range
	if has_caster and not in_range and skill_range > 0.0 and skill_range < 4000.0:
		var dir := (target_pos - caster_pos).normalized()
		var edge_pt := caster_pos + dir * skill_range
		draw_line(project_point(edge_pt), project_point(target_pos), Color("#e8c07a99"), 1.6, true)

	# 4. AoE ground circle or target reticle
	if skill_area > 0.0:
		var fill_col := Color("#7ae4f530") if in_range else Color("#e8c07a28")
		var edge_col := Color("#7ae4f5e6") if in_range else Color("#e8c07ad8")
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
		var ret_col := Color("#e8c07ad0") if (is_unit_only or not in_range) else Color("#7ae4f5d8")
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
