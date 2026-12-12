extends Node

var world:=preload("res://World.gd").new()
var id_select:=OptionButton.new()
var motion_select:=OptionButton.new()
var fx_select:=OptionButton.new()
var ids:=PackedStringArray()
var moves:=["idle","walk","attack","cast","death"]
var effects:=PackedStringArray()
var actor: Node3D
var connection:=preload("res://Connection.gd").new()

func _ready() -> void:
	add_child(world)
	var source: Dictionary=JSON.parse_string(FileAccess.get_file_as_string("res://content/models.json"))
	world.catalog={"models":source}
	world.skins={
		"E00C":true,"H00M":true,"H018":true,
		"E00S":true,"H00R":true,"H00F":true,"H01I":true,"H024":true,"H017":true,"N0A3":true
	}
	world.zoom=6
	world.focus=Vector3.UP
	var hud:=CanvasLayer.new()
	add_child(hud)
	var panel:=PanelContainer.new()
	panel.theme=preload("res://Hud.gd").create_theme()
	panel.position=Vector2(22,18)
	hud.add_child(panel)
	var form:=VBoxContainer.new()
	panel.add_child(form)
	for pair in [["Модель",id_select],["Анимация",motion_select],["Эффект навыка",fx_select]]:
		var label:=Label.new()
		label.text=pair[0]
		form.add_child(label)
		form.add_child(pair[1])
	for move in moves: motion_select.add_item(move)
	var names: Dictionary=JSON.parse_string(FileAccess.get_file_as_string("res://art/effects/index.json"))
	for id in names:
		effects.append(id)
		fx_select.add_item(id+" · "+names[id])
	var play:=Button.new()
	play.text="Показать эффект"
	form.add_child(play)
	play.pressed.connect(func(): world.effects.emit_skill(effects[fx_select.selected],Vector3.UP))
	id_select.item_selected.connect(show_model)
	motion_select.item_selected.connect(show_action)
	connection.session_store=""
	add_child(connection)
	connection.catalog_received.connect(func(catalog):
		world.catalog=catalog
		world.mod_models.endpoint=connection.endpoint
		populate())
	populate()
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--server="):
			connection.join_server(arg.trim_prefix("--server=").replace("http://","ws://").replace("https://","wss://"))
			return
	connection.create_lobby(0)

func populate() -> void:
	ids.clear()
	id_select.clear()
	var custom := [
		["E00S", "Джонни Наркоман"],
		["H00R", "Сибагат"],
		["H00F", "Трактор Закиров"],
		["H01I", "Сунь Хуй Ляо"],
		["H024", "Латфуллин Нечистый"],
		["H017", "Сержант Аглиев"],
		["N0A3", "Антоха Васильевский"],
		["H018", "Капитан Халяпов"],
		["H00M", "Таня Забраева"],
		["E00C", "Pono Sina"],
		["form:bio_pigeon", "Био-голубь (призыв Сибагата)"],
		["form:sanitar", "Санитар (призыв Сибагата)"],
		["form:zhiguli", "Жигули (ульт Латфуллина)"],
		["form:liaz_bus", "Автобус ЛИАЗ (ульт Халяпова)"],
	]
	for entry in custom:
		ids.append(entry[0])
		id_select.add_item(entry[1] + " (" + entry[0].trim_prefix("form:") + ")")
	show_model(0)

func show_model(index: int) -> void:
	if actor: actor.queue_free()
	var id := ids[index]
	if id.begins_with("form:"):
		actor = world._actor({"id": 1, "t": "H018", "p": 0, "size": 1, "form": id.trim_prefix("form:")}, "units")
	else:
		actor = world._actor({"id": 1, "t": id, "p": 0, "size": 1}, "units")
	world.add_child(actor)
	show_action(motion_select.selected)

func show_action(index: int) -> void:
	if actor and actor.has_meta("motion"):
		actor.get_meta("motion").show_action(moves[index],1.3,true)
