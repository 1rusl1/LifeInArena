extends Node

var arena
var first_state := 0
var sample_start_ms := 0.0
var last_frame := 0
var frames: Array[float] = []
var drew := 0
var max_units := 0
var packets: Array[int] = []
var slow: Array = []
var packet_ms := 0.0

func _ready() -> void:
	arena=get_parent()
	get_tree().root.size=Vector2i(1920,1080)
	arena.net.packet.disconnect(arena._packet)
	arena.net.packet.connect(func(m):
		var begin := Time.get_ticks_usec()
		arena._packet(m)
		packet_ms += (Time.get_ticks_usec()-begin)/1000.0
		handle(m))
	arena.net.state_bytes.connect(func(n):
		if last_frame: packets.append(n))
	arena.net.join_server(OS.get_environment("ARENA_TEST_ADDRESS"))

func handle(m: Dictionary) -> void:
	if m.t=="lobby" and not m.started:
		var seat: Dictionary=m.slots[arena.net.slot]
		if seat.hero!="N00H": arena.net.send({"t":"hero","hero":"N00H"})
		elif not seat.ready: arena.net.send({"t":"ready","ready":true})
	elif m.t=="state":
		if first_state==0: first_state=Time.get_ticks_usec()
		max_units=maxi(max_units,m.s.units.size())

func _process(_delta: float) -> void:
	if not first_state: return
	var now:=Time.get_ticks_usec()
	if now-first_state<1_000_000: return
	if not last_frame: sample_start_ms=Time.get_unix_time_from_system()*1000.0
	else:
		var ms := (now-last_frame)/1000.0
		frames.append(ms)
		if ms>25.0: slow.append({"atSeconds":(now-first_state)/1000000.0,"ms":ms,"stateUpdateMs":packet_ms,"units":arena.state.units.size(),"dialog":arena.active_dialog,"wave":arena.state.wave})
		packet_ms=0
		drew=maxi(drew,RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME))
	last_frame=now
	if now-first_state<17_000_000: return
	frames.sort()
	var count:=maxi(1,ceili(frames.size()*0.01))
	var worst:=0.0
	for i in count: worst+=frames[-1-i]
	print("BENCH ",JSON.stringify({"startMs":sample_start_ms,"endMs":Time.get_unix_time_from_system()*1000.0,"meanFps":1000.0*frames.size()/float(frames.reduce(func(a,b):return a+b,0.0)),"onePercentLowFps":1000.0*count/worst,"maxFrameMs":frames.back(),"guestBytes":{"samples":packets.size(),"average":float(packets.reduce(func(a,b):return a+b,0))/maxi(1,packets.size()),"peak":packets.max()},"slowFrames":slow,"longestFramesMs":frames.slice(-10),"frames":frames.size(),"resolution":[get_viewport().size.x,get_viewport().size.y],"peakDrawCalls":drew,"peakUnits":max_units,"vsync":DisplayServer.window_get_vsync_mode(),"renderer":RenderingServer.get_current_rendering_method(),"device":RenderingServer.get_video_adapter_name()}))
	set_process(false)
	get_tree().quit()
