extends Node

signal packet(value: Dictionary)
signal state_bytes(size: int)
signal notice(message: String)
signal catalog_received(value: Dictionary)

var state_revision := -1
var snapshot: Dictionary = {}
var waiting_full := false
var socket := WebSocketPeer.new()
var endpoint := ""
var slot := -1
var roster: Array = []
var user_name := "Гладиатор"
var ticket := ""
var token := ""
var pid := -1
var discovery := ""
var host_start := 0
var retry_at := 0
var connecting := false
var catalog_request := HTTPRequest.new()
var config := ConfigFile.new()
var session_store := "user://sessions.cfg"
var stopping := false

func _ready() -> void:
	add_child(catalog_request)
	catalog_request.request_completed.connect(_catalog)
	if not session_store.is_empty():
		config.load(session_store)

func create_lobby(port := 47630) -> void:
	leave()
	stopping = false
	ticket = Crypto.new().generate_random_bytes(24).hex_encode()
	discovery = ProjectSettings.globalize_path("user://host-" + ticket + ".port")
	var bundled := OS.get_executable_path().get_base_dir().path_join("arena-server")
	if OS.get_name() == "macOS":
		bundled = OS.get_executable_path().get_base_dir().path_join("../Resources/arena-server")
	var script := bundled.path_join("scripts/godot/host.cjs")
	var executable := bundled.path_join("node.exe" if OS.get_name() == "Windows" else "node")
	if OS.has_feature("editor"):
		script = ProjectSettings.globalize_path("res://../scripts/godot/host.cjs")
		executable = OS.get_environment("ARENA_NODE")
		if executable.is_empty():
			executable = "node"
	var adjacent := OS.get_executable_path().get_base_dir()
	if OS.get_name()=="macOS": adjacent=adjacent.path_join("../../..").simplify_path()
	var mods := ProjectSettings.globalize_path("res://../mods") if OS.has_feature("editor") else adjacent.path_join("mods")
	pid = OS.create_process(executable, [script, discovery, ticket, str(OS.get_process_id()), str(port), mods], false)
	host_start = Time.get_ticks_msec()
	if pid < 0:
		discovery = ""
		notice.emit("Не удалось запустить встроенный Node-сервер")

func join_server(address: String) -> void:
	var url := address.strip_edges().trim_suffix("/")
	if not url.begins_with("ws://") and not url.begins_with("wss://"):
		url = "ws://" + url
	endpoint = url.trim_suffix("/arena")
	token = config.get_value("tokens", endpoint, "")
	_connect_socket()
	var http := endpoint.replace("wss://", "https://").replace("ws://", "http://")
	catalog_request.cancel_request()
	catalog_request.request(http + "/api/catalog")

func _catalog(result: int, code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	if result == HTTPRequest.RESULT_SUCCESS and code == 200:
		var parsed = JSON.parse_string(body.get_string_from_utf8())
		if parsed is Dictionary:
			catalog_received.emit(parsed)

func _connect_socket() -> void:
	stopping = false
	retry_at = 0
	connecting = true
	state_revision = -1
	waiting_full = false
	snapshot = {}
	socket = WebSocketPeer.new()
	socket.inbound_buffer_size = 8 * 1024 * 1024
	if socket.connect_to_url(endpoint + "/arena") != OK:
		connecting = false
		notice.emit("Некорректный адрес сервера")

func send(value: Dictionary) -> void:
	if socket.get_ready_state() == WebSocketPeer.STATE_OPEN:
		socket.send_text(JSON.stringify(value))

func _process(_delta: float) -> void:
	if not discovery.is_empty() and host_start >= 0:
		if FileAccess.file_exists(discovery):
			var port := FileAccess.get_file_as_string(discovery).strip_edges()
			if port.is_valid_int():
				host_start = -1
				join_server("127.0.0.1:" + port)
		elif Time.get_ticks_msec() - host_start > 10000 or not OS.is_process_running(pid):
			host_start = -1
			notice.emit("Сервер не запустился. Проверьте порт и файлы игры.")
	if retry_at and Time.get_ticks_msec() >= retry_at:
		_connect_socket()
	if not connecting:
		return
	socket.poll()
	match socket.get_ready_state():
		WebSocketPeer.STATE_OPEN:
			if not socket.has_meta("joined"):
				socket.set_meta("joined", true)
				send({"t":"join","v":1,"name":user_name,"token":token,"hostTicket":ticket,"stateDeltas":true})
			while socket.get_available_packet_count():
				var bytes := socket.get_packet()
				var data = JSON.parse_string(bytes.get_string_from_utf8())
				if data is Dictionary:
					if data.t == "welcome":
						slot = int(data.slot)
						token = data.token
						config.set_value("tokens", endpoint, token)
						if not session_store.is_empty():
							config.save(session_store)
					elif data.t == "start":
						roster = data.roster
					elif data.t == "error":
						notice.emit(data.message)
					if data.t in ["state","stateDelta"]: state_bytes.emit(bytes.size())
					if data.t == "state":
						state_revision = int(data.revision)
						waiting_full = false
						snapshot = data.s
					elif data.t == "stateDelta":
						if waiting_full: continue
						if int(data.base) != state_revision:
							waiting_full = true
							send({"t":"syncState"})
							continue
						snapshot = apply_delta(snapshot,data)
						state_revision = int(data.revision)
						data = {"t":"state","revision":state_revision,"s":snapshot}
					packet.emit(data)
		WebSocketPeer.STATE_CLOSED:
			connecting = false
			if not stopping and socket.get_close_code() != 1008:
				notice.emit("Связь потеряна. Переподключение…")
				retry_at = Time.get_ticks_msec() + 1200

func apply_delta(previous: Dictionary, delta: Dictionary) -> Dictionary:
	var next := previous.duplicate()
	next.merge(delta.values,true)
	for key in delta.get("removed",[]):
		next.erase(key)
	for name in delta.rows:
		var patch: Dictionary = delta.rows[name]
		var ordered: Array = []
		var by_id := {}
		var before: Array = previous.get(name,[])
		for index in before.size():
			var id := index if name == "players" else int(before[index].id)
			ordered.append(id)
			by_id[id] = before[index]
		for edit in patch.edits:
			var id := int(edit[0])
			var item: Dictionary = by_id.get(id,{}).duplicate()
			item.merge(edit[1],true)
			if edit.size() > 2:
				for key in edit[2]: item.erase(key)
			by_id[id] = item
		var rows: Array = []
		for id in patch.get("ids",ordered):
			rows.append(by_id[int(id)])
		next[name] = rows
	return next

func leave() -> void:
	stopping = true
	retry_at = 0
	connecting = false
	if socket.get_ready_state() == WebSocketPeer.STATE_OPEN:
		send({"t":"leave"})
		socket.close()
	if pid > 0 and OS.is_process_running(pid):
		OS.kill(pid)
	if not discovery.is_empty() and FileAccess.file_exists(discovery):
		DirAccess.remove_absolute(discovery)
	pid = -1
	discovery = ""
	ticket = ""
	roster.clear()
	slot = -1

func _exit_tree() -> void:
	leave()
