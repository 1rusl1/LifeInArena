extends SceneTree

func _initialize() -> void:
	capture.call_deferred()

func capture() -> void:
	var fixture = JSON.parse_string(FileAccess.get_file_as_string(OS.get_environment("ARENA_REPLAY")))
	var viewport := SubViewport.new()
	root.add_child(viewport)
	viewport.size = Vector2i(1280,720)
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	var arena = load("res://Arena.tscn").instantiate()
	viewport.add_child(arena)
	arena._catalog(fixture.catalog)
	arena.me=0
	arena._packet({"t":"state","s":fixture.state})
	for resolution in [Vector2i(1280,720),Vector2i(1920,1080),Vector2i(2560,1440)]:
		viewport.size=resolution
		for i in 12: await process_frame
		await RenderingServer.frame_post_draw
		var shot:=viewport.get_texture().get_image()
		var result:=shot.save_png(OS.get_environment("ARENA_SHOTS")+"/godot-%dx%d.png"%[resolution.x,resolution.y])
		if result!=OK or shot.get_size()!=resolution:
			printerr("Capture failed for ",resolution)
			quit(1)
			return
		var hud=arena.hud
		print("HUD ",resolution," ",hud.parts.vitals.get_global_rect()," ",hud.parts.utility.get_global_rect()," ",arena.overlay.map_box)
	quit()
