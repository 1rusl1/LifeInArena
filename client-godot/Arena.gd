extends Node

const Connection := preload("res://Connection.gd")
const World := preload("res://World.gd")
var media := preload("res://art/HeroMedia.gd").new()
var hero_by_id := {}
var previously_dead := false
var sound := preload("res://Audio.gd").new()
var marks: Dictionary = {}
var prior_phase := ""
var hud := preload("res://Hud.gd").new()
var aimed_slot := -1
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
	add_child(sound)
	add_child(media)
	add_child(world)
	if "--benchmark" in OS.get_cmdline_user_args(): net.session_store=""
	add_child(net)
	add_child(canvas)
	canvas.add_child(screen)
	screen.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	screen.theme = hud.create_theme()
	screen.mouse_filter = Control.MOUSE_FILTER_IGNORE
	screen.add_child(overlay)
	overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	overlay.arena = self
	hud.arena=self
	screen.add_child(hud)
	hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	hud.hide()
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
	dialog.theme = screen.theme
	dialog.transient = true
	dialog.exclusive = true
	dialog.window_input.connect(func(event):
		if event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE: _close_dialog())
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
		if arg == "--benchmark":
			add_child(preload("res://Benchmark.gd").new())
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
	world.reset_match()
	groups.clear()
	aim=""
	prior_phase=""
	previously_dead=false
	marks.clear()
	hud.hide()
	status.show()
	clear(body)
	clear(toolbar)
	panel.show()
	wave.text = ""
	journal.text = ""
	panel.custom_minimum_size = Vector2(minf(490,screen.size.x*0.42),0)
	panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER_LEFT)
	panel.offset_left=clampf(screen.size.x*0.07,35,145)
	panel.grow_vertical=Control.GROW_DIRECTION_BOTH
	world.set_preview(true)
	label(body,"КООПЕРАТИВНОЕ ВЫЖИВАНИЕ",11)
	var heading := label(body,"Жизнь\nна арене",82)
	heading.add_theme_font_override("font",hud.serif)
	heading.add_theme_constant_override("line_spacing",-22)
	var lead := label(body,"Соберите отряд гладиаторов, переживите 30 волн и бросьте вызов Орну.",16)
	lead.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
	label(body,"1–6 игроков    ·    Карта 3.9c",13)
	button(body,"Создать лобби   →",func(): connect_form(true))
	button(body,"Присоединиться   ↗",func(): connect_form(false))
	var actions := HBoxContainer.new()
	body.add_child(actions)
	button(actions,"Звук вкл." if sound.enabled else "Звук выкл.",func(): sound.toggle(); menu())
	button(actions,"Полный экран",func(): DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED if DisplayServer.window_get_mode()==DisplayServer.WINDOW_MODE_FULLSCREEN else DisplayServer.WINDOW_MODE_FULLSCREEN))
	button(actions,"Выйти",func(): get_tree().quit())

func connect_form(creating: bool) -> void:
	clear(body)
	label(body,"Создать лобби" if creating else "Присоединиться",32)
	nickname=entry(body,"Имя игрока",net.user_name)
	if not creating: address=entry(body,"Адрес ведущего","127.0.0.1:47630")
	button(body,"Создать" if creating else "Подключиться",func():
		net.user_name=nickname.text
		if creating: net.create_lobby()
		else: net.join_server(address.text))
	button(body,"Назад",menu)

func _catalog(value: Dictionary) -> void:
	catalog = value
	world.catalog = value
	media.endpoint = net.endpoint
	hero_by_id.clear()
	world.skins.clear()
	for hero in value.get("heroes",[]):
		hero_by_id[hero.id]=hero
		if hero.has("role") and hero.id in ["E00C","H00M"]: world.skins[hero.id]=true
	world.mod_models.endpoint=net.endpoint
	if mode == "lobby":
		show_lobby()

func _packet(data: Dictionary) -> void:
	match data.t:
		"lobby":
			lobby = data
			if not data.started:
				if mode == "match":
					world.reset_match()
					_close_dialog()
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
					world.set_preview(false)
					mode = "match"
					_close_dialog()
					panel.hide()
					build_toolbar()
				world.apply(state,me)
				update_hud()

func hero_name(id: String) -> String:
	return hero_by_id.get(id,{}).get("name",id)

func speak(action: String, variations := 1, hero := "") -> void:
	if not sound.enabled: return
	if hero.is_empty(): hero=person().get("hero","")
	var directory = hero_by_id.get(hero,{}).get("voice")
	if directory is String: media.speak(directory,action,variations)

func show_lobby() -> void:
	mode = "lobby"
	hud.hide()
	status.show()
	panel.show()
	clear(body)
	clear(toolbar)
	panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	panel.grow_horizontal=Control.GROW_DIRECTION_BOTH
	panel.custom_minimum_size=Vector2(minf(1250,screen.size.x*0.89),0)
	label(body,"СЕТЕВАЯ ИГРА",11)
	label(body,"Лобби арены",42).add_theme_font_override("font",hud.serif)
	var columns:=HBoxContainer.new()
	body.add_child(columns)
	columns.add_theme_constant_override("separation",24)
	var team := VBoxContainer.new()
	var options := VBoxContainer.new()
	for column in [team,options]:
		columns.add_child(column)
		column.size_flags_horizontal=Control.SIZE_EXPAND_FILL
	label(team,"Отряд",26)
	for i in lobby.slots.size():
		var seat = lobby.slots[i]
		var line := HBoxContainer.new()
		team.add_child(line)
		if seat is Dictionary:
			label(line,"%d   %s   ·   %s   %s" % [i+1,seat.name,hero_name(seat.hero),"✓" if seat.ready else "…"],15)
			if seat.bot and net.slot == lobby.owner: button(line,"Убрать",func(): net.send({"t":"removeBot","slot":seat.id}))
		else: label(line,"%d   Свободно" % (i+1),15)
	if net.slot == lobby.owner: button(team,"+ Добавить союзника ИИ",func(): net.send({"t":"bot"}))
	for ip in lobby.addresses:
		button(team,ip+"    ·    Копировать",func(): DisplayServer.clipboard_set(ip))
	var own = lobby.slots[net.slot]
	label(options,"Ваш гладиатор",26)
	label(options,hero_name(own.hero),21)
	if not own.ready: button(options,"Выбрать героя   →",func(): open_panel("Герои"))
	if net.slot == lobby.owner:
		button(options,"Правила карты",func(): open_panel("Правила"))
	button(options,"Отменить готовность" if own.ready else "Готов",func(): net.send({"t":"ready","ready":not own.ready}))
	if net.slot == lobby.owner: button(options,"Начать игру   →",func(): net.send({"t":"start"}))
	button(body,"Выйти из лобби",func(): net.leave(); menu())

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
	hud.show()
	status.hide()
	wave.hide()
	toolbar.hide()

func person() -> Dictionary:
	return state.players[me] if me >= 0 and me < state.get("players",[]).size() else {}

func update_hud() -> void:
	var p := person()
	if not p.has("uid"):
		return
	hud.update_snapshot(state,p)
	if active_dialog=="Лавки" and dialog_body.has_node("QuickBuy"):
		dialog_body.get_node("QuickBuy").text="Быстрая сборка · "+("вкл." if p.quick else "выкл.")
	if p.get("dead",false) and not previously_dead: speak("death")
	previously_dead=p.get("dead",false)
	if prior_phase != state.phase and state.phase == "battle": sound.tone(142,0.30)
	prior_phase=state.phase
	var next_marks:={}
	for unit in state.units:
		if unit.get("mark",0)>0: next_marks[int(unit.id)]=int(unit.mark)
	for id in marks:
		if marks[id]==1 and not next_marks.has(id):
			sound.tone(910,0.24)
			break
	marks=next_marks
	for effect in state.fx:
		if effect.kind=="hit" and effect.target==p.uid: sound.hit()
	journal.position = Vector2(screen.size.x*0.035,screen.size.y-172)
	var lines := PackedStringArray()
	for log in state.logs:
		if log.recipients.any(func(recipient): return int(recipient) in [-1,me]):
			lines.append(log.text.left(95))
	journal.text = "\n".join(lines.slice(maxi(0,lines.size()-3)))
	if p.get("bet") and state.get("fighters"):
		journal.text+="\nСтавка · %s · %d золота · ← → ↑ ↓"%[" / ".join(state.fighters),p.bet.gold]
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
	dialog.size = Vector2i(mini(1000,int(screen.size.x*0.92)) if title in ["Лавки","Таблица","Герои"] else mini(510,int(screen.size.x*0.92)), mini(700,int(screen.size.y*0.84)))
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
						var pick := button(list_box,hero.name+"  ·  "+hero.person,func(): speak("select",3,hero.id); net.send({"t":"hero","hero":hero.id}); _close_dialog())
						var portrait = hero.get("portrait")
						media.set_icon(pick,portrait if portrait is String else "/assets/portraits/"+hero.id+".png")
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
			var quick := button(dialog_body,"Быстрая сборка · "+("вкл." if p.quick else "выкл."),func(): order("quickbuy"))
			quick.name="QuickBuy"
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
			button(dialog_body,"Звук включён" if sound.enabled else "Звук выключен",func(): sound.toggle(); open_panel(title))
			button(dialog_body,"Во весь экран",func(): DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED if DisplayServer.window_get_mode()==DisplayServer.WINDOW_MODE_FULLSCREEN else DisplayServer.WINDOW_MODE_FULLSCREEN))
			button(dialog_body,"Вернуться в главное меню",func(): net.leave(); state={}; _close_dialog(); menu())
	button(dialog_body,"Закрыть",_close_dialog)
	if not dialog.visible:
		dialog.popup_centered()
	if title=="Чат": chat.grab_focus()

func choose_cast(skill: Dictionary) -> void:
	if skill.get("key")=="R": speak("ultimate")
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
			elif number<=6: use_item(number-1)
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
					var actor: Dictionary = world.rows.get(world.selected.front(),{}) if not world.selected.is_empty() else {}
					var bindings: Array = actor.control.skills if actor.get("control") is Dictionary else person().get("skills",[])
					for skill in bindings:
						if not skill.passive and skill.key == OS.get_keycode_string(key):
							choose_cast(skill); break

func issue_at(point: Vector2, kind: String, queue: bool) -> void:
	var map := world.ground_point(point)
	var fields := {"x":map.x,"y":map.y}
	var target := world.nearest(point)
	if target > 0 and kind in ["move","cast","use"]:
		fields.target = target
	if kind == "use":
		fields.slot=aimed_slot
		order(kind,fields)
	elif kind == "cast":
		fields.id=cast_id
		fields.actor=world.selected.front() if world.selected.size() else 0
		order(kind,fields)
	else:
		group_order(kind,fields,queue)

func group_order(kind: String, fields: Dictionary, queue: bool) -> void:
	if kind=="attackMove" or (fields.has("target") and world.rows.get(fields.target,{}).get("p",me)!=me): speak("attack",2)
	else: speak("order",3)
	for id in world.selected if world.selected.size() else [world.hero_id]:
		if world.controllable(id,me):
			var payload := fields.duplicate()
			payload.merge({"actor":id,"queue":queue})
			order(kind,payload)

func use_item(slot: int) -> void:
	var p := person()
	if not p.has("inv") or p.inv[slot] == null: return
	if catalog.get("items",{}).get(p.inv[slot].id,{}).get("aimed",false):
		aim = "use"
		aimed_slot = slot
	else:
		order("use",{"slot":slot})
