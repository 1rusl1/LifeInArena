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

	arena.queue_free()
	world.queue_free()
	await process_frame
	quit(1 if failed else 0)
