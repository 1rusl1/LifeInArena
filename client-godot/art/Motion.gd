extends AnimationTree

const DEFAULTS := {
	"idle": ["Idle", "stand", "SpiderArmature|Spider_Idle", "AnimalArmature|Idle", "SnakeArmature|Snake_Idle", "Armature|TRex_Idle"],
	"walk": ["Running_A", "Walking_A", "walk", "run", "SpiderArmature|Spider_Walk", "AnimalArmature|Walk", "AnimalArmature|Gallop", "SnakeArmature|Snake_Walk", "Armature|TRex_Walk", "Armature|TRex_Run"],
	"attack": ["1H_Melee_Attack_Chop", "attack", "SpiderArmature|Spider_Attack", "AnimalArmature|Attack", "SnakeArmature|Snake_Attack", "Armature|TRex_Attack"],
	"cast": ["Spellcast_Shoot", "Spellcast_Raise", "cast", "SpiderArmature|Spider_Jump", "SnakeArmature|Snake_Jump"],
	"death": ["Death_A", "death", "SpiderArmature|Spider_Death", "AnimalArmature|Death", "Armature|TRex_Death"]
}
var machine := AnimationNodeStateMachine.new()
var clips := {}
var lengths := {}
var player: AnimationPlayer
var playing := ""
var cast_hold_until := 0
var attack_hold_until := 0

func setup(model: Node3D, id: String, custom: Dictionary, use_baked: bool) -> bool:
	var available := model.find_children("*", "AnimationPlayer", true, false)
	if available.is_empty():
		return false
	player = available[0]
	var baked := "res://content/motions/" + id + ".res"
	if use_baked and ResourceLoader.exists(baked):
		player.add_animation_library("mixamo", load(baked))
	var names := player.get_animation_list()
	for action in DEFAULTS:
		var candidates: Array = [custom.get(action, ""), "mixamo/" + action]
		candidates.append_array(DEFAULTS[action])
		for name in candidates:
			if not str(name).is_empty() and name in names:
				clips[action] = name
				break
		if not clips.has(action):
			continue
		var anim := AnimationNodeAnimation.new()
		anim.animation = clips[action]
		var res: Animation = player.get_animation(clips[action])
		if action in ["idle", "walk"] and res.loop_mode == Animation.LOOP_NONE:
			res.loop_mode = Animation.LOOP_LINEAR
		lengths[action] = res.length
		if action in ["attack", "walk"]:
			var blend := AnimationNodeBlendTree.new()
			blend.add_node("Clip", anim)
			blend.add_node("Rate", AnimationNodeTimeScale.new())
			blend.connect_node("Rate", 0, "Clip")
			blend.connect_node("output", 0, "Rate")
			machine.add_node(action, blend)
		else:
			machine.add_node(action, anim)
	if clips.has("idle"):
		var start_tr := AnimationNodeStateMachineTransition.new()
		start_tr.advance_mode = AnimationNodeStateMachineTransition.ADVANCE_MODE_AUTO
		machine.add_transition("Start", "idle", start_tr)
	for a in clips:
		for b in clips:
			if a == b:
				continue
			var transition := AnimationNodeStateMachineTransition.new()
			transition.xfade_time = 0.09
			machine.add_transition(a, b, transition)
	if clips.is_empty():
		return false
	anim_player = get_path_to(player)
	root_node = get_path_to(player.get_node(player.root_node))
	tree_root = machine
	active = true
	return true

func set_walk_rate(rate: float) -> void:
	if active and clips.has("walk"):
		set("parameters/walk/Rate/scale", clampf(rate, 0.65, 3.5))

func show_action(action: String, attack_period: float, restart: bool) -> void:
	if not active or not clips.has(action):
		return
	var playback: AnimationNodeStateMachinePlayback = get("parameters/playback")
	if not playback:
		return
	var now := Time.get_ticks_msec()
	if action == "cast":
		cast_hold_until = now + 480
		attack_hold_until = 0
	elif action == "attack":
		var rate := clampf(float(lengths.attack) / minf(0.52, maxf(0.18, attack_period * 0.52)), 0.95, 3.0)
		set("parameters/attack/Rate/scale", rate)
		if restart or playing != "attack":
			attack_hold_until = now + int(clampf(float(lengths.attack) / rate * 920.0, 340.0, 560.0))
	elif action == "idle" and (now < cast_hold_until or now < attack_hold_until):
		return
	elif action in ["walk", "death"]:
		cast_hold_until = 0
		attack_hold_until = 0
	var current := String(playback.get_current_node())
	if playing != action or (current != action and not playback.is_playing()):
		playback.travel(action)
	elif restart:
		playback.start(action, true)
	playing = action
