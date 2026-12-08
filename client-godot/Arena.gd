extends Node

const Connection := preload("res://Connection.gd")
const World := preload("res://World.gd")
var net := Connection.new()
var world := World.new()
var canvas := CanvasLayer.new()
var screen := Control.new()
var panel := PanelContainer.new()
var body := VBoxContainer.new()
var status := Label.new()
var toolbar := HBoxContainer.new()
var wave := Label.new()
var journal := Label.new()
var dialog := Window.new()
var dialog_body := VBoxContainer.new()
var state: Dictionary = {}
var lobby: Dictionary = {}
var catalog: Dictionary = {}
var me := -1
var mode := ""
var aim := ""
var cast_id := ""
var groups := {}
var pressed_at := Vector2.ZERO
var dragging := false
var shop_bag := false
var chat: LineEdit
var address: LineEdit
var nickname: LineEdit
var phrase := ""
var selected_hero := ""
var filter_attr := ""
var overlay := preload("res://Overlay.gd").new()
var active_dialog := ""
var last_dialog_id := -1

func _ready() -> void:
	add_child(world)
	add_child(net)
	add_child(canvas)
	canvas.add_child(screen)
	screen.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	screen.mouse_filter = Control.MOUSE_FILTER_IGNORE
	screen.add_child(overlay)
	overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	overlay.arena = self
	screen.add_child(panel)
	panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	panel.grow_horizontal = Control.GROW_DIRECTION_BOTH
	panel.grow_vertical = Control.GROW_DIRECTION_BOTH
	panel.custom_minimum_size = Vector2(460,0)
	var margins := MarginContainer.new()
	for side in ["top","bottom","left","right"]:
		margins.add_theme_constant_override("margin_"+side,18)
	panel.add_child(margins)
	margins.add_child(body)
	body.add_theme_constant_override("separation",7)
	screen.add_child(toolbar)
	toolbar.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	toolbar.offset_bottom = -12
	toolbar.grow_horizontal = Control.GROW_DIRECTION_BOTH
	toolbar.grow_vertical = Control.GROW_DIRECTION_BEGIN
	screen.add_child(wave)
	wave.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	wave.offset_top = 14
	wave.grow_horizontal = Control.GROW_DIRECTION_BOTH
	screen.add_child(status)
	status.position = Vector2(15,12)
	screen.add_child(journal)
	journal.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
	journal.offset_left = 12
	journal.offset_top = -170
	journal.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(dialog)
	dialog.size = Vector2i(640,450)
	dialog.visible = false
	dialog.close_requested.connect(_close_dialog)
	var scroll := ScrollContainer.new()
	dialog.add_child(scroll)
	scroll.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	scroll.add_child(dialog_body)
	dialog_body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	net.packet.connect(_packet)
	net.notice.connect(func(message): status.text = message)
	net.catalog_received.connect(_catalog)
	menu()
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--join="):
			net.join_server(arg.trim_prefix("--join="))
		if arg == "--host":
			net.create_lobby()

func clear(box: Node) -> void:
	for child in box.get_children():
		box.remove_child(child)
		child.queue_free()

func label(box: Node, title: String, size := 17) -> Label:
	var item := Label.new()
	item.text = title
	item.add_theme_font_size_override("font_size",size)
	box.add_child(item)
	return item

func button(box: Node, title: String, action: Callable) -> Button:
	var item := Button.new()
	item.text = title
	item.focus_mode = Control.FOCUS_NONE
	item.pressed.connect(action)
	box.add_child(item)
	return item

func entry(box: Node, placeholder: String, value := "") -> LineEdit:
	var field := LineEdit.new()
	field.placeholder_text = placeholder
	field.text = value
	box.add_child(field)
	return field

func menu() -> void:
	mode = "menu"
	clear(body)
	clear(toolbar)
	panel.show()
	wave.text = ""
	journal.text = ""
	label(body,"Жизнь на арене",38)
	nickname = entry(body,"Имя игрока",net.user_name)
	address = entry(body,"Адрес сервера","127.0.0.1:47630")
	button(body,"Создать лобби",func(): net.user_name = nickname.text; net.create_lobby())
	button(body,"Присоединиться",func(): net.user_name = nickname.text; net.join_server(address.text))
	button(body,"Выйти",func(): get_tree().quit())

func _catalog(value: Dictionary) -> void:
	catalog = value
	world.catalog = value
	if mode == "lobby":
		show_lobby()

func _packet(data: Dictionary) -> void:
	match data.t:
		"lobby":
			lobby = data
			if not data.started:
				show_lobby()
		"start":
			me = net.roster.find(float(net.slot))
			if me < 0:
				me = net.roster.find(net.slot)
		"state":
			state = data.s
			if state.phase == "draft":
				show_draft()
			else:
				if mode != "match":
					mode = "match"
					_close_dialog()
					panel.hide()
					build_toolbar()
				world.apply(state,me)
				update_hud()

func hero_name(id: String) -> String:
	for hero in catalog.get("heroes",[]):
		if hero.id == id:
			return hero.name
	return id

func show_lobby() -> void:
	mode = "lobby"
	panel.show()
	clear(body)
	clear(toolbar)
	label(body,"Лобби",32)
	label(body," · ".join(lobby.addresses),14)
	for seat in lobby.slots:
		if seat is Dictionary:
			var line := HBoxContainer.new()
			body.add_child(line)
			label(line,"%s   %s   %s" % [seat.name, hero_name(seat.hero), "✓" if seat.ready else "…"])
			if seat.bot and net.slot == lobby.owner:
				button(line,"Убрать",func(): net.send({"t":"removeBot","slot":seat.id}))
	var own = lobby.slots[net.slot]
	if not own.ready:
		button(body,"Выбрать героя",func(): open_panel("Герои"))
	button(body,"Отменить готовность" if own.ready else "Готов",func(): net.send({"t":"ready","ready":not own.ready}))
	if net.slot == lobby.owner:
		var actions := HBoxContainer.new()
		body.add_child(actions)
		button(actions,"Добавить ИИ",func(): net.send({"t":"bot"}))
		button(actions,"Правила",func(): open_panel("Правила"))
		button(actions,"Начать матч",func(): net.send({"t":"start"}))
	button(body,"Назад",func(): net.leave(); menu())

func show_draft() -> void:
	mode = "draft"
	panel.show()
	clear(body)
	label(body,"Турнир · запрет" if state.draft.ban else "Турнир · выбор")
	if me >= 0 and state.players[me].turn:
		var grid := GridContainer.new()
		grid.columns = 3
		body.add_child(grid)
		for id in state.draft.available:
			button(grid,hero_name(id),func(): order("draft",{"id":id}))
	else:
		label(body,"Ход другого игрока")

func build_toolbar() -> void:
	clear(toolbar)
	for title in ["Навыки","Лавки","Рюкзак","Исследования","Таблица","Чат","Меню"]:
		button(toolbar,title,func(): open_panel(title))
	button(toolbar,"Готов",func(): order("skip"))
func person() -> Dictionary:
	return state.players[me] if me >= 0 and me < state.get("players",[]).size() else {}

func update_hud() -> void:
	var p := person()
	if not p.has("uid"):
		return
	wave.text = "Волна %d · %s    %d с    Алтари %d" % [state.wave,state.waveName,state.left,state.altars]
	status.text = "%s  ·  ур. %d\nЗдоровье %d / %d    Мана %d / %d\nЗолото %d    Души %d" % [hero_name(p.hero),p.level,p.hp,p.hpMax,p.mp,p.mpMax,p.gold,p.souls]
	var lines := PackedStringArray()
	for log in state.logs:
		if -1 in log.recipients or me in log.recipients:
			lines.append(log.text.left(95))
	journal.text = "\n".join(lines.slice(maxi(0,lines.size()-3)))
	if p.dialog and p.dialog.id != last_dialog_id:
		last_dialog_id = int(p.dialog.id)
		open_panel("Выбор")
	if state.result and active_dialog != "Итоги":
		open_panel("Итоги")

func order(kind: String, fields := {}) -> void:
	var command := {"t":"input","kind":kind}
	command.merge(fields)
	net.send(command)

func open_panel(title: String) -> void:
	active_dialog = title
	dialog.title = title
	clear(dialog_body)
	var p := person()
	match title:
		"Герои":
			var search := entry(dialog_body,"Найти героя",phrase)
			var filters := HBoxContainer.new()
			dialog_body.add_child(filters)
			for key in ["","STR","AGI","INT"]:
				button(filters,{"":"Все","STR":"Сила","AGI":"Ловкость","INT":"Разум"}[key],func(): filter_attr=key; open_panel(title))
			var list_box := VBoxContainer.new()
			dialog_body.add_child(list_box)
			var fill := func(query: String):
				phrase = query
				clear(list_box)
				for hero in catalog.get("heroes",[]):
					if hero.id in lobby.heroPool and (filter_attr == "" or hero.attr == filter_attr) and (query == "" or (hero.name+" "+hero.person).to_lower().contains(query.to_lower())):
						var pick := button(list_box,hero.name+"  ·  "+hero.person,func(): net.send({"t":"hero","hero":hero.id}); _close_dialog())
						var file: String = str(hero.get("portrait","")).get_file()
						if file.is_empty():
							file = hero.id+".png"
						var path := "res://content/portraits/"+file
						if ResourceLoader.exists(path):
							pick.icon = load(path)
							pick.add_theme_constant_override("icon_max_width",42)
			search.text_changed.connect(fill)
			fill.call(phrase)
		"Правила":
			for i in 4:
				button(dialog_body,["Легко","Стандарт","Экстрим","Кошмар"][i],func(): net.send({"t":"settings","difficulty":i+1}))
			for i in 3:
				button(dialog_body,["Выживание","Битва кланов","Турнир"][i],func(): net.send({"t":"settings","mode":i+1}))
			button(dialog_body,"Все герои (96) · переключить",func(): net.send({"t":"settings","showAllHeroes":not lobby.settings.showAllHeroes}))
			for rule in catalog.get("rules",[]):
				var line := HBoxContainer.new()
				dialog_body.add_child(line)
				label(line,rule.label)
				for i in rule.choices.size():
					button(line,rule.choices[i],func():
						var options: Dictionary = lobby.settings.get("options",{}).duplicate()
						options[rule.id]=i+1
						net.send({"t":"settings","options":options}))
		"Чат":
			chat = entry(dialog_body,"Сообщение или команда карты")
			chat.text_submitted.connect(func(value): order("chat",{"text":value}); _close_dialog())
			chat.grab_focus.call_deferred()
		"Навыки":
			for skill in p.get("learn",[]):
				var title_skill: String = skill.id
				for hero in catalog.get("heroes",[]):
					if hero.id == p.hero:
						for definition in hero.skills:
							if definition.id == skill.id:
								title_skill = definition.name
				button(dialog_body,"%s   %d/%d   ·   изучить" % [title_skill,skill.level,skill.max],func(): order("learn",{"id":skill.id}); _close_dialog())
			for skill in p.get("skills",[]):
				if not skill.passive:
					button(dialog_body,"Применить "+skill.name,func(): choose_cast(skill))
		"Лавки":
			var search := entry(dialog_body,"Найти товар или рецепт")
			var list_box := VBoxContainer.new()
			dialog_body.add_child(list_box)
			var fill := func(query: String):
				clear(list_box)
				for shop in state.get("shops",[]):
					for id in shop.items:
						var item: Dictionary = catalog.get("items",{}).get(id,{})
						if item.has("name") and (query == "" or item.name.to_lower().contains(query.to_lower())):
							button(list_box,"%s · %s · %d золота / %d душ" % [shop.name,item.name,item.gold,item.souls],func(): order("buy",{"id":id,"bag":shop_bag}))
			search.text_changed.connect(fill)
			button(dialog_body,"Доставка в хранилище" if not shop_bag else "Доставка герою",func(): shop_bag=not shop_bag; open_panel(title))
			fill.call("")
		"Исследования":
			for research in p.get("research",[]):
				var b := button(dialog_body,"%s  %d/%d  ·  %d душ" % [research.name,research.level,research.max,research.cost],func(): order("research",{"id":research.id}); _close_dialog())
				b.disabled = research.locked or research.level >= research.max
		"Рюкзак":
			for bag in [false,true]:
				label(dialog_body,"Хранилище" if bag else "Герой")
				var slots: Array = p.bag if bag else p.inv
				for i in slots.size():
					if slots[i] == null: continue
					var row := HBoxContainer.new()
					dialog_body.add_child(row)
					label(row,catalog.items[slots[i].id].name)
					for kind in ["transfer","drop","sell","use"]:
						button(row,{"transfer":"Переложить","drop":"Бросить","sell":"Продать","use":"Использовать"}[kind],func(): order(kind,{"slot":i,"bag":bag}); _close_dialog())
		"Таблица","Итоги":
			if state.get("result"):
				label(dialog_body,"Победа" if state.result == "victory" else "Поражение",30)
			if state.get("board"):
				label(dialog_body,state.board.title)
				for line in state.board.rows:
					label(dialog_body,"   ".join(line))
			else:
				for seat in state.get("players",[]):
					label(dialog_body,"%s · %s" % [seat.name,hero_name(seat.hero)])
			if title == "Итоги" and lobby.owner == net.slot:
				button(dialog_body,"Вернуться в лобби",func(): net.send({"t":"reset"}); _close_dialog())
		"Выбор":
			label(dialog_body,p.dialog.title)
			for choice in p.dialog.buttons:
				button(dialog_body,choice.text,func(): order("dialog",{"button":choice.id}); _close_dialog())
		"Меню":
			button(dialog_body,"Во весь экран",func(): DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED if DisplayServer.window_get_mode()==DisplayServer.WINDOW_MODE_FULLSCREEN else DisplayServer.WINDOW_MODE_FULLSCREEN))
			button(dialog_body,"Вернуться в главное меню",func(): net.leave(); state={}; _close_dialog(); menu())
	button(dialog_body,"Закрыть",_close_dialog)
	if not dialog.visible:
		dialog.popup_centered()

func choose_cast(skill: Dictionary) -> void:
	_close_dialog()
	if not skill.range or skill.point == 0:
		order("cast",{"id":skill.id,"actor":world.selected.front() if world.selected.size() else 0})
	else:
		aim = "cast"
		cast_id = skill.id

func _close_dialog() -> void:
	dialog.hide()
	active_dialog = ""

func _unhandled_input(event: InputEvent) -> void:
	if mode != "match" or dialog.visible:
		return
	if event is InputEventMouseButton:
		var point: Vector2 = event.position
		var queue: bool = event.shift_pressed
		match event.button_index:
			MOUSE_BUTTON_WHEEL_UP,MOUSE_BUTTON_WHEEL_DOWN:
				world.zoom = clampf(world.zoom + (-1.5 if event.button_index==MOUSE_BUTTON_WHEEL_UP else 1.5),9,34)
			MOUSE_BUTTON_RIGHT:
				if event.pressed:
					issue_at(point,"move",queue)
					aim = ""
			MOUSE_BUTTON_LEFT:
				if event.pressed:
					pressed_at = point
					dragging = true
					if not aim.is_empty():
						issue_at(point,aim,queue)
						aim = ""
						dragging = false
					elif event.double_click:
						var id := world.nearest(point,true,me)
						if id > 0:
							world.selected.clear()
							for other in world.rows:
								if world.controllable(other,me) and world.rows[other].t == world.rows[id].t:
									world.selected.append(other)
						dragging = false
				elif dragging:
					dragging = false
					if not queue: world.selected.clear()
					if point.distance_to(pressed_at)<6:
						var id := world.nearest(point,true,me)
						if id > 0 and id not in world.selected: world.selected.append(id)
					else:
						var rect := Rect2(pressed_at,point-pressed_at).abs()
						for id in world.rows:
							if world.controllable(id,me) and rect.has_point(world.screen_position(id)) and id not in world.selected:
								world.selected.append(id)
	if event is InputEventKey and not event.echo:
		var key: int = event.physical_keycode
		var arrows := {KEY_LEFT:"LEFT",KEY_RIGHT:"RIGHT",KEY_UP:"UP",KEY_DOWN:"DOWN"}
		if key in arrows and person().get("bet"):
			order("betKey",{"key":arrows[key],"held":event.pressed})
			return
		if not event.pressed: return
		if key >= KEY_1 and key <= KEY_9:
			var number := key-KEY_1+1
			if event.ctrl_pressed: groups[number] = world.selected.duplicate()
			elif event.alt_pressed: world.selected.assign(groups.get(number,[]).filter(func(id): return world.controllable(id,me)))
			elif number<=6: order("use",{"slot":number-1})
			return
		match key:
			KEY_F1: world.selected.assign([world.hero_id])
			KEY_S: group_order("stop",{},event.shift_pressed)
			KEY_H: group_order("hold",{},event.shift_pressed)
			KEY_A: aim="attackMove"
			KEY_P: aim="patrol"
			KEY_SPACE: order("skip")
			KEY_K: open_panel("Навыки")
			KEY_B: open_panel("Лавки")
			KEY_F8: open_panel("Исследования")
			KEY_TAB: open_panel("Таблица")
			KEY_ENTER: open_panel("Чат")
			KEY_ESCAPE:
				if aim.is_empty(): open_panel("Меню")
				else: aim=""
			_:
				if key in arrows and world.rows.has(world.hero_id):
					var r: Dictionary = world.rows[world.hero_id]
					var d: Vector2 = {KEY_LEFT:Vector2.LEFT,KEY_RIGHT:Vector2.RIGHT,KEY_UP:Vector2.DOWN,KEY_DOWN:Vector2.UP}[key]
					group_order("move",{"x":r.x+d.x*180,"y":r.y+d.y*180},event.shift_pressed)
				else:
					for skill in person().get("skills",[]):
						if not skill.passive and skill.key == OS.get_keycode_string(key):
							choose_cast(skill); break

func issue_at(point: Vector2, kind: String, queue: bool) -> void:
	var map := world.ground_point(point)
	var fields := {"x":map.x,"y":map.y}
	var target := world.nearest(point)
	if target > 0 and kind in ["move","cast"]:
		fields.target = target
	if kind == "cast":
		fields.id=cast_id
		fields.actor=world.selected.front() if world.selected.size() else 0
		order(kind,fields)
	else:
		group_order(kind,fields,queue)

func group_order(kind: String, fields: Dictionary, queue: bool) -> void:
	for id in world.selected if world.selected.size() else [world.hero_id]:
		if world.controllable(id,me):
			var payload := fields.duplicate()
			payload.merge({"actor":id,"queue":queue})
			order(kind,payload)
