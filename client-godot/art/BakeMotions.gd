extends SceneTree
# Bake source world-space rest-to-pose rotations into each target rig's own local rest frame.
const ACTIONS := ["idle","walk","attack","cast","death"]
var source_cache := {}
var bone_map := {"hips":"Hips","spine":"Spine","chest":"Spine2","head":"Head"}

func _initialize() -> void:
	for pair in [["l","Left"],["r","Right"]]:
		for bone in {"upperarm":"Arm","lowerarm":"ForeArm","hand":"Hand","upperleg":"UpLeg","lowerleg":"Leg","foot":"Foot","toes":"ToeBase"}:
			var source: String = {"upperarm":"Arm","lowerarm":"ForeArm","hand":"Hand","upperleg":"UpLeg","lowerleg":"Leg","foot":"Foot","toes":"ToeBase"}[bone]
			bone_map[bone+"."+pair[0]]=pair[1]+source
	bake.call_deferred()

func bake() -> void:
	var profiles: Dictionary=JSON.parse_string(FileAccess.get_file_as_string("res://art/motions.json"))
	var roster: Array=JSON.parse_string(FileAccess.get_file_as_string(ProjectSettings.globalize_path("res://../src/content/roster.json")))
	var models: Dictionary=JSON.parse_string(FileAccess.get_file_as_string(ProjectSettings.globalize_path("res://../assets/models.json")))
	var folder:=OS.get_environment("MIXAMO_DIR")
	if folder.is_empty(): folder=ProjectSettings.globalize_path("res://../art/mixamo")
	var jobs: Array[Dictionary] = []
	var selected := OS.get_cmdline_user_args()
	for id in selected:
		if not id in roster:
			printerr("Неизвестный герой: ", id)
			quit(2)
			return
	for id in roster:
		if not selected.is_empty() and not id in selected: continue
		jobs.append({"output": id, "file": models.heroes[id].file, "profile": profiles.default})
		if profiles.has(id):
			var team_file: String = "Rogue.glb" if id == "E00C" else models.heroes[id].file
			jobs.append({"output": id + "-team", "file": team_file, "profile": profiles[id]})
	var missing := PackedStringArray()
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("res://content/motions"))
	for job in jobs:
		var ready := true
		for uuid in job.profile.values():
			if FileAccess.file_exists(folder.path_join(uuid+".fbx")): continue
			ready = false
			if not uuid in missing: missing.append(uuid)
		if not ready: continue
		var id: String = job.output
		var model: Node=load("res://content/models/"+str(job.file)).instantiate()
		root.add_child(model)
		var rig: Skeleton3D=model.find_children("*","Skeleton3D",true,false)[0]
		var player: AnimationPlayer=model.find_children("*","AnimationPlayer",true,false)[0]
		var relative:=player.get_node(player.root_node).get_path_to(rig)
		var library:=AnimationLibrary.new()
		var profile: Dictionary=job.profile
		for action in ACTIONS:
			var window := Vector2(4.9, 5.85) if id == "E00C-team" and action == "cast" else Vector2.ZERO
			var clip:=retarget(folder.path_join(profile[action]+".fbx"),rig,relative,window)
			if not clip:
				printerr("Не удалось перенести ",id," ",action)
				quit(1)
				return
			clip.loop_mode=Animation.LOOP_LINEAR if action in ["idle","walk"] else Animation.LOOP_NONE
			library.add_animation(action,clip)
		if ResourceSaver.save(library,"res://content/motions/"+id+".res") != OK:
			quit(1)
			return
		model.free()
	if not missing.is_empty():
		printerr("Требуются приватные FBX в ",folder,": ",", ".join(missing))
		quit(2)
		return
	quit()

func retarget(file: String, target: Skeleton3D, relative: NodePath, window: Vector2) -> Animation:
	if not source_cache.has(file):
		var loader:=FBXDocument.new()
		var state:=FBXState.new()
		if loader.append_from_file(file,state)!=OK: return null
		var scene:=loader.generate_scene(state)
		if not scene: return null
		root.add_child(scene)
		source_cache[file]=scene
	var scene: Node=source_cache[file]
	var rigs:=scene.find_children("*","Skeleton3D",true,false)
	var players:=scene.find_children("*","AnimationPlayer",true,false)
	if rigs.is_empty() or players.is_empty(): return null
	var rig: Skeleton3D=rigs[0]
	var player: AnimationPlayer=players[0]
	var take: StringName=""
	for name in player.get_animation_list():
		if name!="RESET": take=name; break
	if take.is_empty(): return null
	var names:={}
	for j in rig.get_bone_count():
		names[str(rig.get_bone_name(j)).replace("mixamorig","").replace(":","").replace("_","")]=j
	var source_bones:={}
	var tracks:={}
	var clip:=Animation.new()
	var duration := player.get_animation(take).length
	clip.length = duration if window == Vector2.ZERO else minf(window.y,duration) - window.x
	for i in target.get_bone_count():
		var bone:=str(target.get_bone_name(i))
		var key: String=bone_map.get(bone,bone)
		if not names.has(key): continue
		source_bones[i]=names[key]
		tracks[i]=clip.add_track(Animation.TYPE_ROTATION_3D)
		clip.track_set_path(tracks[i],NodePath(str(relative)+":"+bone))
	if source_bones.size()<12: return null
	var hips := target.find_bone("hips")
	if not source_bones.has(hips): return null
	var source_hip: int = source_bones[hips]
	var hip_rest := rig.to_global(rig.get_bone_global_rest(source_hip).origin)
	var target_hip := target.to_global(target.get_bone_global_rest(hips).origin)
	var parent := target.get_bone_parent(hips)
	var parent_basis := target.global_transform.basis
	if parent >= 0: parent_basis *= target.get_bone_global_rest(parent).basis
	var unit_rise := parent_basis.inverse() * Vector3.UP * ((target_hip.y-target.global_position.y)/maxf(0.001,hip_rest.y-rig.global_position.y))
	var rise := clip.add_track(Animation.TYPE_POSITION_3D)
	clip.track_set_path(rise, NodePath(str(relative)+":hips"))
	player.play(take)
	var sample_count:=maxi(1,ceili(clip.length*30))
	for frame in range(sample_count+1):
		var time:=clip.length*frame/sample_count
		player.seek(window.x+time,true)
		var height := rig.to_global(rig.get_bone_global_pose(source_hip).origin).y - hip_rest.y
		clip.position_track_insert_key(rise,time,target.get_bone_rest(hips).origin+unit_rise*height)
		var poses:={}
		for i in target.get_bone_count():
			var parent_index:=target.get_bone_parent(i)
			var parent_pose: Quaternion=poses.get(parent_index,Quaternion.IDENTITY)
			var local:=target.get_bone_rest(i).basis.orthonormalized().get_rotation_quaternion()
			if source_bones.has(i):
				var j: int=source_bones[i]
				var source_rest: Basis=rig.global_transform.basis*rig.get_bone_global_rest(j).basis
				var source_pose: Basis=rig.global_transform.basis*rig.get_bone_global_pose(j).basis
				var target_base:=target.global_transform.basis.orthonormalized()
				var delta:=source_pose.orthonormalized()*source_rest.orthonormalized().inverse()
				var rotation: Basis=target_base.inverse()*delta*target_base*target.get_bone_global_rest(i).basis.orthonormalized()
				local=(parent_pose.inverse()*rotation.get_rotation_quaternion()).normalized()
				clip.rotation_track_insert_key(tracks[i],time,local)
			poses[i]=parent_pose*local
	return clip
