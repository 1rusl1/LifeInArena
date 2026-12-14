extends SceneTree

var failed := false

func verify(ok: bool, msg: String) -> void:
	if not ok:
		failed = true
		printerr("UX CHECK FAILED: ", msg)
	else:
		print("OK: ", msg)

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	# 1. Verify invite code decoding & endpoint normalization
	var Connection := preload("res://Connection.gd")
	var decoded := Connection.decode_invite("LIA-uk5VAQpqKggAAg")
	# 47630 = 0xBA0E -> BA 0E; 192.168.1.106 -> C0 A8 01 6A; 10.8.0.2 -> 0A 08 00 02
	var bytes := PackedByteArray([0xBA, 0x0E, 192, 168, 1, 106, 10, 8, 0, 2])
	var b64 := Marshalls.raw_to_base64(bytes).replace("+", "-").replace("/", "_").rstrip("=")
	var list := Connection.normalize_endpoints("LIA-" + b64)
	verify(list.size() == 2 and list[0] == "ws://192.168.1.106:47630" and list[1] == "ws://10.8.0.2:47630", "Invite code decodes to multi-candidate endpoints")
	verify(Connection.normalize_endpoints("192.168.1.10")[0] == "ws://192.168.1.10:47630", "Plain IP defaults to port 47630")

	# 2. Verify Pono Sina & Tanya Zabraeva facing direction (forward +Z -> f + 90)
	var world := preload("res://World.gd").new()
	root.add_child(world)
	world.skins = {"E00C": true, "H00M": true}
	world.catalog = {"models": {"heroes": {"E00C": {"file": "Skeleton_Minion.glb"}, "H00M": {"file": "Barbarian.glb"}}, "creeps": {}, "bosses": {}, "items": {}}}
	# East (f=0) -> +X, North (f=90) -> -Z, West (f=180) -> -X, South (f=270) -> +Z
	for pair in [[0.0, Vector3(1, 0, 0)], [90.0, Vector3(0, 0, -1)], [180.0, Vector3(-1, 0, 0)], [270.0, Vector3(0, 0, 1)]]:
		world.apply({"players": [{"uid": 1}, {"uid": 2}], "units": [
			{"id": 1, "t": "E00C", "p": 0, "x": 0.0, "y": 0.0, "f": pair[0], "a": "walk"},
			{"id": 2, "t": "H00M", "p": 1, "x": 100.0, "y": 0.0, "f": pair[0], "a": "walk"},
		]}, 0)
		for step in 12:
			world._process(0.1)
		for uid in [1, 2]:
			var fwd: Vector3 = (world.actors[uid].transform.basis * Vector3(0, 0, 1)).normalized()
			var expected: Vector3 = pair[1]
			verify(fwd.distance_to(expected) < 0.01, "Actor %d faces %s for f=%s (got %s)" % [uid, expected, pair[0], fwd])

	# 3. Verify all procedural creature meshes are non-empty and non-spherical
	var creatures := preload("res://art/Creatures.gd").new()
	for kind in ["arachnid", "golem", "treant", "hydra", "beast"]:
		var mesh := creatures.mesh_for(kind)
		verify(mesh != null and mesh.get_surface_count() == 1, "Procedural creature mesh built: " + kind)

	# 4. Verify HUD, dialogs, and Arena stay strictly inside viewport at 1280x720, 1920x1080, 2560x1440
	var arena = preload("res://Arena.tscn").instantiate()
	arena.net.session_store = ""
	root.add_child(arena)
	for res in [Vector2i(1280, 720), Vector2i(1920, 1080), Vector2i(2560, 1440)]:
		root.size = res
		arena.menu()
		await process_frame
		await process_frame
		var vp := Rect2(Vector2.ZERO, Vector2(res))
		verify(vp.encloses(arena.panel.get_global_rect()), "Menu panel fits inside %s (%s)" % [res, arena.panel.get_global_rect()])

	# 4b. Verify invite-code-only UI on Join & Lobby screens (no raw IP/port clutter)
	arena._catalog({"heroes": [
		{"id": "H002", "name": "Воин Света", "person": "Утер", "attr": "STR", "range": 100, "str": 20, "agi": 10, "int": 10, "hp": 590, "mp": 285, "story": "Тест", "skills": [{"id": "A0FU", "name": "Оковы Света", "desc": "Оковы"}]}
	], "items": {}, "models": {"heroes": {"H002": {"file": "Knight.glb"}}, "creeps": {}, "bosses": {}, "items": {}}, "rules": [], "waveDescriptions": ["Волна 1"]})
	arena.connect_form(false)
	await process_frame
	verify(arena.address.placeholder_text == "LIA-...", "Join screen placeholder uses invite-code-only format")
	arena.net.slot = 0
	arena.lobby = {
		"id": "L1", "owner": 0, "started": false,
		"slots": [{"id": 0, "name": "Host", "hero": "H002", "ready": true, "bot": false, "online": true}, null, null, null, null, null],
		"settings": {"difficulty": 2, "mode": 1, "showAllHeroes": false},
		"heroPool": ["H002"], "addresses": ["192.168.1.10:47631"],
		"inviteCode": "LIA-uk5VAQpqKggAAg", "natStatus": "upnp",
	}
	arena.show_lobby(true)
	await process_frame
	var found_copy_code := false
	var found_copy_ip := false
	var stack: Array[Node] = [arena.body]
	while not stack.is_empty():
		var node: Node = stack.pop_back()
		if node is Button:
			if node.text == "Скопировать код":
				found_copy_code = true
			elif node.text == "Копировать адрес":
				found_copy_ip = true
		for child in node.get_children():
			stack.append(child)
	verify(found_copy_code and not found_copy_ip, "Lobby exposes invite-code button only without IP selector")
	arena.menu()
	await process_frame

	arena._catalog({"heroes": [
		{"id": "H002", "name": "Воин Света", "person": "Утер", "attr": "STR", "range": 100, "str": 20, "agi": 10, "int": 10, "hp": 590, "mp": 285, "story": "Тест", "skills": [{"id": "A0FU", "name": "Оковы Света", "desc": "Оковы"}]}
	], "items": {}, "models": {"heroes": {"H002": {"file": "Knight.glb"}}, "creeps": {}, "bosses": {}, "items": {}}, "rules": [], "waveDescriptions": ["Волна 1"]})
	arena.me = 0
	arena._packet({"t": "state", "s": {
		"wave": 1, "waveName": "Хрустальный арахнид", "phase": "prep", "left": 88, "remaining": 0, "altars": 0, "time": 1.0,
		"players": [{"uid": 10, "hero": "H002", "name": "Гладиатор", "level": 1, "hp": 590, "hpMax": 590, "mp": 285, "mpMax": 285, "atk": 43, "armor": 5, "gold": 130, "souls": 4, "points": 1, "ready": false, "quick": false, "skills": [], "learn": [], "research": [], "inv": [null, null, null, null, null, null], "bag": [null, null, null, null, null, null]}],
		"units": [{"id": 10, "t": "H002", "p": 0, "x": 135.0, "y": 1000.0, "f": 270.0, "h": 590, "m": 590, "a": "idle"}],
		"props": [], "loot": [], "fx": [], "logs": [], "shops": [], "portals": [], "beams": []
	}})
	for res in [Vector2i(1280, 720), Vector2i(1920, 1080), Vector2i(2560, 1440)]:
		root.size = res
		await process_frame
		await process_frame
		var vp := Rect2(Vector2.ZERO, Vector2(res))
		for key in ["wave", "top_right", "bottom"]:
			var r: Rect2 = arena.hud.parts[key].get_global_rect()
			verify(vp.encloses(r), "HUD.%s fits inside %s (%s)" % [key, res, r])
		arena.open_panel("Управление")
		await process_frame
		verify(vp.encloses(arena.dialog.get_global_rect()), "Dialog fits inside %s (%s)" % [res, arena.dialog.get_global_rect()])
		arena._close_dialog()

	# 5. Verify Dota 2 controls, horizontal toast sizing (no 1-char vertical wrap), and skill targeting UX
	root.size = Vector2i(1280, 720)
	arena._packet({"t": "state", "s": {
		"wave": 1, "waveName": "Хрустальный арахнид", "phase": "battle", "left": 0, "remaining": 2, "altars": 0, "time": 2.0,
		"players": [{"uid": 10, "hero": "H002", "name": "Гладиатор", "level": 3, "hp": 590, "hpMax": 590, "mp": 285, "mpMax": 285, "atk": 43, "armor": 5, "gold": 130, "souls": 4, "points": 0, "ready": true, "quick": false, "skills": [
			{"id": "A0FU", "name": "Оковы Света", "l": 1, "mp": 60, "cd": 0, "cooldown": 10, "range": 700, "area": 300, "key": "Q", "order": "cloudoffog", "point": null, "passive": false, "icon": "", "desc": "Оковы"},
			{"id": "A0G4", "name": "Божественная защита", "l": 1, "mp": 80, "cd": 0, "cooldown": 25, "range": 0, "key": "R", "order": "stomp", "point": null, "passive": false, "icon": "", "desc": "Защита"},
			{"id": "A0A5", "name": "Точечный удар", "l": 1, "mp": 50, "cd": 0, "cooldown": 8, "range": 500, "key": "W", "order": "shadowstrike", "point": 1, "passive": false, "icon": "", "desc": "Цель"},
			{"id": "A0PA", "name": "Аура стойкости", "l": 2, "mp": 0, "cd": 0, "cooldown": 0, "range": 0, "key": "", "order": "", "point": null, "passive": true, "icon": "", "desc": "Увеличивает броню и регенерацию союзников"}
		], "learn": [], "research": [], "inv": [null, null, null, null, null, null], "bag": [null, null, null, null, null, null]}],
		"units": [
			{"id": 10, "t": "H002", "p": 0, "x": 0.0, "y": 1000.0, "f": 270.0, "h": 590, "m": 590, "a": "idle"},
			{"id": 20, "t": "n001", "p": 11, "x": 220.0, "y": 1000.0, "f": 180.0, "h": 200, "m": 200, "a": "idle"}
		],
		"props": [], "loot": [], "fx": [], "logs": [], "shops": [], "portals": [], "beams": []
	}})
	await process_frame
	await process_frame

	# 5a. Toast notice must lay out horizontally, never 1-char vertical column
	arena.show_notice("Выберите цель · ЛКМ")
	await process_frame
	await process_frame
	verify(arena.status_panel.size.x > 120.0 and arena.status_panel.size.y < 60.0, "Status notice lays out horizontally (%s)" % [arena.status_panel.size])
	arena.status_panel.hide()

	# 5b. Activating a ranged skill enters targeting mode without vertical status banner, shows horizontal aim pill
	arena.choose_cast(arena.person().skills[0])
	await process_frame
	await process_frame
	verify(arena.aim == "cast" and arena.cast_id == "A0FU", "Ranged skill enters cast aiming mode")
	verify(not arena.status_panel.visible, "Entering cast aim does not pop up giant status notice")
	verify(arena.hud.aim_hint_panel.visible and arena.hud.aim_hint_panel.size.x > 160.0 and arena.hud.aim_hint_panel.size.y < 50.0, "Aim hint pill is compact and horizontal (%s)" % [arena.hud.aim_hint_panel.size])
	verify(arena.hud.text.aimhint.text.contains("Оковы Света"), "Aim hint displays active skill name")

	# 5c. Escape cancels aiming cleanly
	var esc_ev := InputEventKey.new()
	esc_ev.physical_keycode = KEY_ESCAPE
	esc_ev.keycode = KEY_ESCAPE
	esc_ev.pressed = true
	arena._unhandled_input(esc_ev)
	await process_frame
	verify(arena.aim.is_empty() and arena.cast_id.is_empty() and not arena.hud.aim_hint_panel.visible, "Esc cancels skill targeting cleanly")

	# 5d. Instant skill (range == 0) casts immediately without entering aiming mode
	arena.choose_cast(arena.person().skills[1])
	await process_frame
	verify(arena.aim.is_empty(), "Instant skill casts immediately without entering aim mode")

	# 5e. Unit-only skill (point == 1) stays in aim mode if LMB clicks empty ground
	arena.choose_cast(arena.person().skills[2])
	await process_frame
	var keep_aim: bool = arena.issue_at(Vector2(60.0, 60.0), "cast", false)
	verify(keep_aim and arena.aim == "cast", "Unit-target skill stays primed if clicking empty ground")

	# 5f. Right-clicking while aiming cancels aim cleanly (Dota 2 behavior)
	var rmb_ev := InputEventMouseButton.new()
	rmb_ev.button_index = MOUSE_BUTTON_RIGHT
	rmb_ev.pressed = true
	rmb_ev.position = Vector2(540.0, 340.0)
	arena._unhandled_input(rmb_ev)
	verify(arena.aim.is_empty() and arena.rmb_held, "RMB cancels active aim and initiates ground move")
	rmb_ev.pressed = false
	arena._unhandled_input(rmb_ev)
	verify(not arena.rmb_held, "Releasing RMB stops continuous move")

	# 5g. Left-clicking empty ground preserves hero selection
	var lmb_down := InputEventMouseButton.new()
	lmb_down.button_index = MOUSE_BUTTON_LEFT
	lmb_down.pressed = true
	lmb_down.position = Vector2(40.0, 40.0)
	arena._unhandled_input(lmb_down)
	var lmb_up := InputEventMouseButton.new()
	lmb_up.button_index = MOUSE_BUTTON_LEFT
	lmb_up.pressed = false
	lmb_up.position = Vector2(40.0, 40.0)
	arena._unhandled_input(lmb_up)
	verify(10 in arena.world.selected, "Left-clicking empty ground preserves hero selection")

	# 5h. Camera pan detaches follow, F1 re-locks on hero
	arena.world.pan_camera(Vector2(40.0, 20.0))
	verify(not arena.world.camera_follow, "Camera panning detaches hero follow")
	arena.world.center_on_hero()
	verify(arena.world.camera_follow and 10 in arena.world.selected, "F1 re-locks camera on hero")

	# 6. Verify passive vs active skill differentiation & hover description tooltip
	var active_btn: Button = arena.hud.skill_buttons.get("A0FU")
	var passive_btn: Button = arena.hud.skill_buttons.get("A0PA")
	verify(active_btn != null and passive_btn != null, "HUD tracks learned active and passive skill buttons")
	verify(not passive_btn.disabled, "Passive skill button is not greyed out as disabled")
	var passive_has_tag := false
	for child in passive_btn.get_children():
		if child is Label and child.text == "ПАСС":
			passive_has_tag = true
	verify(passive_has_tag, "Passive skill displays explicit ПАСС badge")
	passive_btn.mouse_entered.emit()
	await process_frame
	verify(arena.hud.skill_tip_panel.visible and arena.hud.skill_tip_kind.text.contains("ПАССИВНАЯ") and arena.hud.skill_tip_desc.text.contains("броню"), "Hovering learned passive skill shows description and passive type")
	active_btn.mouse_entered.emit()
	await process_frame
	verify(arena.hud.skill_tip_panel.visible and arena.hud.skill_tip_kind.text.contains("АКТИВНАЯ") and arena.hud.skill_tip_desc.text.contains("Оковы"), "Hovering learned active skill shows description and active type")
	active_btn.mouse_exited.emit()
	await process_frame
	verify(not arena.hud.skill_tip_panel.visible, "Leaving skill button hides tooltip cleanly")

	# 7. Verify northern arena banners turn transparent when hero is behind them
	verify(arena.world.banners.size() == 7, "Arena creates 7 individual fadeable banners")
	# Hero at y=1000 -> z=-12.5 (in front of banners at z=-28): banners stay opaque
	for step in 12:
		arena.world._process(0.1)
	verify(float(arena.world.banners[3].alpha) > 0.95, "Center banner stays opaque when hero is in front of it (alpha=%s)" % arena.world.banners[3].alpha)
	# Move hero behind center banner (x=0, y=2480 -> z=-31.0)
	arena.world.targets[10] = Vector3(0.0, arena.world._floor_at_3d(0.0, -31.0), -31.0)
	arena.world.actors[10].position = arena.world.targets[10]
	arena.world.focus = arena.world.targets[10]
	for step in 12:
		arena.world._process(0.1)
	verify(float(arena.world.banners[3].alpha) < 0.35, "Center banner fades transparent when camera views hero through it (alpha=%s)" % arena.world.banners[3].alpha)

	arena.queue_free()
	world.queue_free()
	await process_frame
	quit(1 if failed else 0)
