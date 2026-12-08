extends Node

signal resolved(key: String)
var endpoint := ""
var cache := {}
var loading := {}

func fetch_model(descriptor: Dictionary) -> Node3D:
	var file: String=descriptor.file
	var base:=endpoint.replace("wss://","https://").replace("ws://","http://")+"/mods/"
	var key:=base+file
	if loading.has(key):
		while loading.has(key): await resolved
	if not cache.has(key):
		loading[key]=true
		cache[key]=await _load(base,file)
		loading.erase(key)
		resolved.emit(key)
	var state: GLTFState=cache[key]
	if not state: return null
	var scene:=GLTFDocument.new().generate_scene(state)
	# Editor builds can retain importer nodes; exported builds may convert them automatically.
	for source in scene.find_children("*","ImporterMeshInstance3D",true,false):
		var drawable:=MeshInstance3D.new()
		drawable.mesh=source.mesh.get_mesh()
		drawable.skin=source.skin
		drawable.skeleton=source.skeleton_path
		drawable.transform=source.transform
		drawable.layers=source.layer_mask
		drawable.cast_shadow=source.cast_shadow
		source.replace_by(drawable)
		drawable.name=source.name
		source.free()
	return scene

func _download(url: String, dest: String) -> bool:
	var request:=HTTPRequest.new()
	add_child(request)
	request.body_size_limit=128*1024*1024
	request.timeout=30
	var ok:=false
	if request.request(url)==OK:
		var result=await request.request_completed
		if result[0]==HTTPRequest.RESULT_SUCCESS and result[1]==200:
			DirAccess.make_dir_recursive_absolute(dest.get_base_dir())
			var file:=FileAccess.open(dest,FileAccess.WRITE)
			if file:
				file.store_buffer(result[3])
				file.close()
				ok=true
	request.queue_free()
	return ok

func _url(base: String, relative: String) -> String:
	var parts:=PackedStringArray()
	for part in relative.split("/"): parts.append(part.uri_encode())
	return base+"/".join(parts)

func _load(base: String, file: String) -> GLTFState:
	var relative:=file.simplify_path()
	if relative.is_absolute_path() or relative.begins_with("..") or relative.contains(":"): return null
	var root:=ProjectSettings.globalize_path("user://model-cache/"+base.sha256_text())
	var local:=root.path_join(relative)
	if not await _download(_url(base,relative),local): return null
	if file.get_extension().to_lower()=="gltf":
		var document=JSON.parse_string(FileAccess.get_file_as_string(local))
		if not document is Dictionary: return null
		var dependencies: Array=document.get("buffers",[])+document.get("images",[])
		for resource in dependencies:
			var uri: String=resource.get("uri","")
			if uri.is_empty() or uri.begins_with("data:"): continue
			var child:=relative.get_base_dir().path_join(uri.uri_decode()).simplify_path()
			if child.is_absolute_path() or child.begins_with("..") or child.contains(":"): return null
			if not await _download(_url(base,child),root.path_join(child)): return null
	var state:=GLTFState.new()
	if GLTFDocument.new().append_from_file(local,state)!=OK: return null
	return state
