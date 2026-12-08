extends AudioStreamPlayer

var enabled := true
var last_hit := 0
var config := ConfigFile.new()

func _ready() -> void:
	config.load("user://audio.cfg")
	enabled = config.get_value("sound","enabled",true)

func toggle() -> void:
	enabled = not enabled
	config.set_value("sound","enabled",enabled)
	config.save("user://audio.cfg")
	tone(330,0.12)

func ring() -> void:
	tone(910,0.10)
	await get_tree().create_timer(0.13).timeout
	tone(1200,0.15)

func hit() -> void:
	if Time.get_ticks_msec()-last_hit>390:
		last_hit=Time.get_ticks_msec()
		tone(85,0.10)

func tone(hz: float, length: float) -> void:
	if not enabled: return
	var sample := AudioStreamWAV.new()
	sample.format=AudioStreamWAV.FORMAT_16_BITS
	sample.mix_rate=22050
	var frames := int(length*sample.mix_rate)
	var data := PackedByteArray()
	data.resize(frames*2)
	for i in frames:
		var t:=float(i)/sample.mix_rate
		var envelope:=minf(t*140,1.0)*exp(-5*t/length)
		data.encode_s16(i*2,roundi(sin(TAU*hz*t)*envelope*3800))
	sample.data=data
	stream=sample
	play()
