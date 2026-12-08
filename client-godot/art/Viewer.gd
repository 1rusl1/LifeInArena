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
	world.skins={"E00C":true,"H00M":true}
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
	for group in ["heroes","bosses","creeps","items"]:
		for id in world.catalog.models.get(group,{}):
			if id in ids: continue
			ids.append(id)
			id_select.add_item(id+" · "+group)
	show_model(0)

func show_model(index: int) -> void:
	if actor: actor.queue_free()
	var id:=ids[index]
	actor=world._actor({"id":1,"t":id,"p":0 if world.catalog.models.heroes.has(id) else 11,"size":1},"loot" if world.catalog.models.get("items",{}).has(id) else "units")
	world.add_child(actor)
	show_action(motion_select.selected)

func show_action(index: int) -> void:
	if actor and actor.has_meta("motion"):
		actor.get_meta("motion").show_action(moves[index],1.3,true)
