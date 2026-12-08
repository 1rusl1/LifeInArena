extends SceneTree

var arena
var host := false
var endpoint := ""
var checked_ui := false
var started := false
var skipped := false
var sent := false
var returned := false
var reconnecting := false
var uid := -1
var start_pos := Vector2.ZERO
var deadline := 0
var finished := false

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	arena = load("res://Arena.tscn").instantiate()
	arena.net.session_store = ""
	root.add_child(arena)
	arena.net.packet.connect(handle)
	arena.net.notice.connect(func(message): print("NOTICE ",message))
	host = "--leader" in OS.get_cmdline_user_args()
	deadline = Time.get_ticks_msec()+40000
	if host: arena.net.create_lobby(0)
	else:
		endpoint = OS.get_environment("ARENA_TEST_ADDRESS")
		arena.net.join_server(endpoint)

func _process(_delta: float) -> bool:
	if not finished and deadline and Time.get_ticks_msec() > deadline:
		printerr("Timeout uid=",uid," reconnected=",returned," sent=",sent)
		quit(1)
	return false

func handle(m: Dictionary) -> void:
	if m.t == "welcome":
		if reconnecting: returned = true
		if host and not reconnecting: print("HOST ",arena.net.endpoint)
	if m.t == "lobby" and not m.started:
		var seats: Array = m.slots.filter(func(p): return p is Dictionary)
		if not seats[arena.net.slot].ready:
			arena.net.send({"t":"ready","ready":true})
		elif host and seats.size()==2 and seats.all(func(p): return p.ready) and not started:
			started = true
			arena.net.send({"t":"start"})
	if m.t != "state" or finished: return
	if not checked_ui and arena.person().has("uid") and not arena.catalog.is_empty():
		for title in ["Навыки","Лавки","Рюкзак","Исследования","Таблица","Чат","Меню"]:
			arena.open_panel(title)
			if not arena.dialog.visible or arena.dialog_body.get_child_count()<2:
				printerr("Panel failed: ",title)
				quit(1)
				return
			arena._close_dialog()
		checked_ui=true
	if not skipped:
		skipped=true
		arena.order("skip")
	if m.s.phase != "battle" or m.s.wave != 1 or arena.me < 0: return
	var player: Dictionary = m.s.players[arena.me]
	var row: Dictionary = arena.world.rows.get(int(player.uid),{})
	if row.is_empty(): return
	if not checked_ui: return
	if not sent:
		uid = int(player.uid)
		start_pos=Vector2(row.x,row.y)
		sent=true
		arena.group_order("move",{"x":row.x+180,"y":row.y},false)
	elif uid == int(player.uid) and start_pos.distance_to(Vector2(row.x,row.y)) > 8:
		if not host and not reconnecting:
			reconnecting=true
			arena.net.socket.close()
		elif host or returned:
			finished=true
			print("VERIFIED ",JSON.stringify({"host":host,"uid":uid,"wave":m.s.wave,"moved":true,"reconnected":returned,"vertices":arena.world.terrain.width*arena.world.terrain.height,"actors":arena.world.actors.size()}))
			if not host:
				quit()
