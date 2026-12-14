extends Node

var enabled := true
var last_hit := 0
var last_sfx := {}
var config := ConfigFile.new()
var players: Array[AudioStreamPlayer] = []
var cursor := 0

func _ready() -> void:
	config.load("user://audio.cfg")
	enabled = config.get_value("sound", "enabled", true)
	for i in 6:
		var p := AudioStreamPlayer.new()
		add_child(p)
		players.append(p)

func toggle() -> void:
	enabled = not enabled
	config.set_value("sound", "enabled", enabled)
	config.save("user://audio.cfg")
	tone(330, 0.12)

func _can_play(tag: String, cooldown_ms: int) -> bool:
	if not enabled or players.is_empty():
		return false
	var now := Time.get_ticks_msec()
	if now - int(last_sfx.get(tag, 0)) < cooldown_ms:
		return false
	last_sfx[tag] = now
	return true

func _play_buffer(data: PackedByteArray, mix_rate := 22050) -> void:
	if not enabled or players.is_empty():
		return
	var sample := AudioStreamWAV.new()
	sample.format = AudioStreamWAV.FORMAT_16_BITS
	sample.mix_rate = mix_rate
	sample.data = data
	var p := players[cursor]
	cursor = (cursor + 1) % players.size()
	p.stream = sample
	p.play()

func tone(hz: float, length: float, hz_end := -1.0, noise_mix := 0.0, gain := 3600.0) -> void:
	if not enabled or players.is_empty():
		return
	var rate := 22050
	var frames := maxi(1, int(length * rate))
	var data := PackedByteArray()
	data.resize(frames * 2)
	var phase := 0.0
	var target_hz := hz if hz_end <= 0.0 else hz_end
	for i in frames:
		var frac := float(i) / float(frames)
		var t := float(i) / float(rate)
		var cur_hz := lerpf(hz, target_hz, frac)
		phase += TAU * cur_hz / float(rate)
		var env := minf(t * 140.0, 1.0) * exp(-4.8 * frac)
		var sig := sin(phase) * (1.0 - noise_mix) + randf_range(-1.0, 1.0) * noise_mix
		data.encode_s16(i * 2, clampi(roundi(sig * env * gain), -32767, 32767))
	_play_buffer(data, rate)

func ring() -> void:
	if not enabled:
		return
	tone(910, 0.10)
	await get_tree().create_timer(0.13).timeout
	tone(1200, 0.15)

func hit() -> void:
	if Time.get_ticks_msec() - last_hit > 320:
		last_hit = Time.get_ticks_msec()
		tone(105, 0.11, 58, 0.35, 3900.0)

func sfx_explosion() -> void:
	if not _can_play("explosion", 90):
		return
	tone(92, 0.44, 28, 0.65, 6200.0)

func sfx_wood() -> void:
	if not _can_play("wood", 70):
		return
	tone(210, 0.14, 95, 0.55, 4200.0)

func sfx_slash() -> void:
	if not _can_play("slash", 140):
		return
	tone(380, 0.09, 130, 0.50, 2200.0)

func sfx_arrow() -> void:
	if not _can_play("arrow", 140):
		return
	tone(680, 0.08, 320, 0.20, 2100.0)

func sfx_coin() -> void:
	if not _can_play("coin", 120):
		return
	tone(1046, 0.09, 1046, 0.0, 2800.0)
	await get_tree().create_timer(0.07).timeout
	tone(1396, 0.14, 1396, 0.0, 2800.0)

func sfx_levelup() -> void:
	if not _can_play("levelup", 400):
		return
	tone(523, 0.12, 523, 0.0, 3400.0)
	await get_tree().create_timer(0.09).timeout
	tone(659, 0.12, 659, 0.0, 3400.0)
	await get_tree().create_timer(0.09).timeout
	tone(784, 0.22, 784, 0.0, 3800.0)

func sfx_spell(kind: String) -> void:
	if not _can_play("spell_" + kind, 110):
		return
	match kind:
		"fire":
			tone(190, 0.26, 75, 0.55, 4200.0)
		"ice":
			tone(960, 0.20, 520, 0.22, 3000.0)
		"lightning":
			tone(820, 0.18, 190, 0.60, 4400.0)
		"heal", "motherHeal":
			tone(440, 0.22, 660, 0.05, 3000.0)
		"shield":
			tone(340, 0.20, 510, 0.08, 3100.0)
		"wave", "busSlam":
			tone(150, 0.28, 55, 0.45, 4600.0)
		_:
			tone(320, 0.18, 220, 0.15, 2900.0)
