extends Node

var endpoint := ""
var cache := {}
var pending := {}
var voice := AudioStreamPlayer.new()
var last_voice := -1000
var voice_serial := 0
var select_count := 0
var last_select := -2000

func _ready() -> void:
	add_child(voice)
	voice.volume_db = -4

func set_icon(button: Button, file: String) -> void:
	if file.is_empty(): return
	var target: WeakRef = weakref(button)
	var texture = await _load_media(file)
	var control = target.get_ref()
	if is_instance_valid(control) and texture is Texture2D: control.icon = texture

func set_portrait(rect: TextureRect, file: String) -> void:
	var target: WeakRef=weakref(rect)
	var texture=await _load_media(file)
	var control=target.get_ref()
	if is_instance_valid(control) and texture is Texture2D: control.texture=texture

func speak(directory: String, action: String, variations: int) -> void:
	var now := Time.get_ticks_msec()
	if action == "select":
		select_count = select_count + 1 if now-last_select < 1300 else 1
		last_select = now
		if select_count >= 3: action = "annoyed"
	if directory.is_empty() or now-last_voice < 380: return
	last_voice = now
	var suffix := "-%d" % (voice_serial % variations + 1) if variations > 1 else ""
	voice_serial += 1
	var serial := voice_serial
	var stream = await _load_media(directory+"/"+action+suffix+".ogg")
	if serial == voice_serial and stream is AudioStream:
		voice.stream = stream
		voice.play()

func _load_media(file: String) -> Resource:
	if file.begins_with("/assets/portraits/"):
		var bundled := "res://content/portraits/"+file.trim_prefix("/assets/portraits/")
		if ResourceLoader.exists(bundled): return load(bundled)
	if endpoint.is_empty() or file.contains("..") or file.contains(":"): return null
	var parts := PackedStringArray()
	for part in file.split("/",false): parts.append(part.uri_encode())
	var prefix := "/" if file.begins_with("/assets/") else "/mods/"
	var url := endpoint.replace("wss://","https://").replace("ws://","http://")+prefix+"/".join(parts)
	if cache.has(url): return cache[url]
	if pending.has(url):
		await pending[url].request_completed
		return cache.get(url)
	var request := HTTPRequest.new()
	add_child(request)
	pending[url] = request
	request.body_size_limit = 8*1024*1024
	request.timeout = 12
	var resource: Resource
	if request.request(url)==OK:
		var result = await request.request_completed
		if result[0]==HTTPRequest.RESULT_SUCCESS and result[1]==200:
			var bytes: PackedByteArray = result[3]
			if file.get_extension().to_lower()=="ogg":
				resource = AudioStreamOggVorbis.load_from_buffer(bytes)
			else:
				var picture := Image.new()
				var error := ERR_INVALID_DATA
				match file.get_extension().to_lower():
					"jpg","jpeg": error=picture.load_jpg_from_buffer(bytes)
					"webp": error=picture.load_webp_from_buffer(bytes)
					"png": error=picture.load_png_from_buffer(bytes)
				if error==OK: resource=ImageTexture.create_from_image(picture)
	cache[url]=resource
	pending.erase(url)
	request.queue_free()
	return resource
