extends SceneTree

var arena
var frames: Array = []
var samples: Array[float] = []
var warmup_frames := 0
var warmup_ms := 0
var started := 0
var last_frame := 0
var last_index := -1

func _initialize() -> void:
	setup.call_deferred()

func setup() -> void:
	root.size = Vector2i(1920,1080)
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	var fixture = JSON.parse_string(FileAccess.get_file_as_string(OS.get_environment("ARENA_REPLAY")))
	frames = fixture.frames
	arena = load("res://Arena.tscn").instantiate()
	root.add_child(arena)
	arena._catalog(fixture.catalog)
	arena.me=0
	started = Time.get_ticks_usec()
	last_frame = started

func _process(_delta: float) -> bool:
	if not started: return false
	var now := Time.get_ticks_usec()
	if warmup_frames < 90:
		if warmup_frames == 0: arena._packet({"t":"state","s":frames[0]})
		warmup_frames += 1
		if warmup_frames == 90:
			warmup_ms = int((now-started)/1000.0)
			started = now
		last_frame = now
		return false
	var time := (now-started)/1000000.0
	if time<10.0:
		samples.append((now-last_frame)/1000.0)
	last_frame = now
	var index := floori(time*10)%frames.size()
	if index != last_index:
		arena._packet({"t":"state","s":frames[index]})
		last_index=index
	if time >= 10:
		samples.sort()
		var total := 0.0
		for sample in samples: total+=sample
		var worst_count := maxi(1,ceili(samples.size()*0.01))
		var tail := 0.0
		for i in worst_count: tail+=samples[-1-i]
		print("BENCH ",JSON.stringify({"warmupMs":warmup_ms,"renderer":RenderingServer.get_current_rendering_method(),"device":RenderingServer.get_video_adapter_name(),"frames":samples.size(),"meanFps":1000*samples.size()/total,"onePercentLowFps":1000*worst_count/tail,"maxFrameMs":samples.back(),"resolution":[root.size.x,root.size.y],"longestFramesMs":samples.slice(maxi(0,samples.size()-10))}))
		quit()
	return false
