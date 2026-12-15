extends SceneTree

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var world=preload("res://World.gd").new()
	root.add_child(world)
	var http:=HTTPRequest.new()
	root.add_child(http)
	var url:=OS.get_environment("ARENA_ART_URL")
	http.request(url+"/api/catalog")
	var response=await http.request_completed
	if response[1]!=200: quit(1);return
	var catalog=JSON.parse_string(response[3].get_string_from_utf8())
	world.catalog=catalog
	world.mod_models.endpoint=url
	for pair in [["heroes","H00Z"],["bosses","n0AW"]]:
		var data: Dictionary=catalog.models[pair[0]][pair[1]]
		if not data.get("external"): printerr("Missing override ",pair);quit(1);return
		var loaded: Node3D=await world.mod_models.fetch_model(data)
		if not loaded or loaded.find_children("*","MeshInstance3D",true,false).is_empty(): printerr("Missing mesh ",pair);quit(1);return
		var holder:=Node3D.new()
		world.add_child(holder)
		world._attach_model(holder,loaded,{"t":pair[1],"size":1},data,false)
		var motion=holder.get_meta("motion")
		for name in ["idle","walk","attack","cast","death"]:
			if not motion.clips.has(name): printerr("Missing ",name," in ",motion.player.get_animation_list());quit(1);return
			motion.show_action(name,0.8,true)
			await process_frame
		if motion.clips.idle!=data.animations.idle or not is_equal_approx(loaded.rotation.y,deg_to_rad(data.yaw)): printerr("Bad override ",motion.clips,loaded.rotation.y);quit(1);return
		print("MOD ",pair[1]," ",data.file," · 5 состояний")
		holder.queue_free()
	var roster: Array = JSON.parse_string(FileAccess.get_file_as_string(ProjectSettings.globalize_path("res://../src/content/roster.json")))
	var unique_ids := {}
	for entry in roster:
		var id: String = entry.id if entry is Dictionary else entry
		unique_ids[id] = true
		if id in ["E00C", "H00M", "H018", "E00S", "H00R", "H00F", "H01I", "H024", "H017", "N0A3"]: world.skins[id] = true
		var descriptor: Dictionary = catalog.models.heroes[id]
		if descriptor.get("external"):
			var defaults = JSON.parse_string(FileAccess.get_file_as_string("res://content/models.json"))
			descriptor = defaults.heroes[id]
			catalog.models.heroes[id] = descriptor
		var holder: Node3D = world._actor({"id": 1, "t": id, "p": 0, "size": 1}, "units")
		world.add_child(holder)
		if world.TEAM_MODELS.has(id) and holder.get_child(0).scene_file_path != world.TEAM_MODELS[id]:
			printerr("Не загружен командный облик ", id)
			quit(1)
			return
		if not holder.has_meta("motion") or holder.get_meta("motion").clips.size()!=5:
			printerr("Неполный набор движений ",id)
			quit(1)
			return
		var baked_id := id + "-team" if world.skins.has(id) else id
		if world.TEAM_MODELS.has(id) and world.skins.has(id):
			var motion = holder.get_meta("motion")
			var skels := holder.find_children("*", "Skeleton3D", true, false)
			var bone_names := {}
			if not skels.is_empty():
				var skel: Skeleton3D = skels[0]
				for bi in skel.get_bone_count():
					bone_names[skel.get_bone_name(bi)] = true
			for action in motion.clips:
				var clip: Animation = motion.player.get_animation(motion.clips[action])
				if clip.get_track_count() < 1 or clip.length <= 0:
					printerr("Пустая анимация героя ", id, " ", action)
					quit(1)
					return
				if not bone_names.is_empty():
					var matched_bones := 0
					for ti in clip.get_track_count():
						var tp := str(clip.track_get_path(ti))
						if tp.contains(":") and bone_names.has(tp.get_slice(":", 1)):
							matched_bones += 1
					if matched_bones < 1:
						printerr("Анимация героя не совпадает со скелетом: ", id, " ", action)
						quit(1)
						return
		elif ResourceLoader.exists("res://content/motions/" + baked_id + ".res") or OS.get_environment("ARENA_REQUIRE_MIXAMO") == "1":
			var motion = holder.get_meta("motion")
			for action in motion.clips:
				if motion.clips[action] != "mixamo/" + action:
					printerr("Требуется Mixamo: ", baked_id, " ", action)
					quit(1)
					return
				var clip: Animation = motion.player.get_animation(motion.clips[action])
				if clip.get_track_count()<12 or clip.length <= 0:
					quit(1)
					return
		holder.free()
	var tanya := {"id": 1, "t": "H00M", "x": 0, "y": 0, "p": 0}
	for size in [1.0, 1.2, 1.4]:
		tanya["belly"] = size
		world.apply({"players": [], "units": [tanya]}, -1)
		var dress := world.actors[1].get_meta("maternity", null) as MeshInstance3D
		if not dress or dress.get_blend_shape_count() != 1 or not is_equal_approx(dress.get_blend_shape_value(0), (size - 1.0) / 0.4):
			printerr("Не применён размер живота ", size)
			quit(1)
			return
	var cap := {"id": 2, "t": "H018", "x": 0, "y": 0, "p": 0, "busAway": true}
	var bus_prop := {"id": -5001, "t": "H018", "x": 200, "y": 0, "f": 0, "size": 1, "form": "liaz_bus"}
	world.apply({"players": [], "units": [cap], "props": [bus_prop]}, -1)
	var bus_root := world.actors[2].get_meta("bus_root", null) as Node3D
	var rider_root := world.actors[2].get_meta("rider_root", null) as Node3D
	if not bus_root or not rider_root or bus_root.visible or not rider_root.visible or not world.actors.has(-5001):
		printerr("Не сработала высадка с автобуса ЛИАЗ")
		quit(1)
		return
	cap["busAway"] = false
	world.apply({"players": [], "units": [cap], "props": []}, -1)
	if not bus_root.visible or not rider_root.visible or world.actors.has(-5001):
		printerr("Автобус ЛИАЗ не вернулся к Халяпову")
		quit(1)
		return
	if roster.size() != 10 or unique_ids.size() != 10:
		printerr("Ожидалось 10 уникальных авторских героев, получено ", roster.size(), " / ", unique_ids.size())
		quit(1)
		return
	print("ROSTER 10 · 5 состояний на героя")
	for id in world.effects.templates: world.effects.emit_skill(id,Vector3.ZERO)
	if world.effects.pool.size()!=48: quit(1);return
	print("EFFECTS ",world.effects.templates.size()," · pool ",world.effects.pool.size())
	world.queue_free()
	await process_frame
	await process_frame
	quit()
