extends Node

const Connection := preload("res://Connection.gd")
const LobbyRules := preload("res://LobbyRules.gd")
const World := preload("res://World.gd")
var media := preload("res://art/HeroMedia.gd").new()
var hero_by_id := {}
var previously_dead := false
var sound := preload("res://Audio.gd").new()
var last_sound_event := -1
var tactician: Dictionary = {}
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
var dialog_notice: Label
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
var picker
var rules_panel
var draft_view := {}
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
	scroll.offset_left=14
	scroll.offset_top=10
	scroll.offset_right=-14
	scroll.offset_bottom=-10
	scroll.add_child(dialog_body)
	dialog_body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	net.packet.connect(_packet)
	net.notice.connect(show_notice)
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
	last_sound_event=-1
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
		if active_dialog == "Правила": open_panel("Правила")
		show_lobby()
	elif mode == "draft":
		draft_view.clear()
		show_draft()

func _packet(data: Dictionary) -> void:
	match data.t:
		"lobby":
			lobby = data
			if not data.started:
				if mode == "match":
					world.reset_match()
					groups.clear()
					aim=""
					last_sound_event=-1
					last_dialog_id=-1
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
	var settings: Dictionary = lobby.settings
	var manual_pick: bool = settings.mode != 3 and int(settings.get("options", {}).get("pick", 1)) not in [2, 4]
	if active_dialog == "Герои" and is_instance_valid(picker):
		if manual_pick: picker.refresh()
		else: _close_dialog()
	if active_dialog == "Правила" and (rules_panel.settings != settings or rules_panel.editable != (net.slot == lobby.owner)):
		open_panel("Правила")
	mode = "lobby"
	status.position=Vector2(15,12)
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
			var details: String = hero_name(seat.hero) + "   " if manual_pick else ""
			var presence := "Нет связи" if not seat.online else ("ИИ" if seat.bot else ("Готов" if seat.ready else "Не готов"))
			label(line,"%d   %s   ·   %s%s" % [i+1,seat.name,details,presence],15)
			if seat.bot and net.slot == lobby.owner: button(line,"Убрать",func(): net.send({"t":"removeBot","slot":seat.id}))
		else: label(line,"%d   Свободно" % (i+1),15)
	if net.slot == lobby.owner and null in lobby.slots: button(team,"+ Добавить союзника ИИ",func(): net.send({"t":"bot"}))
	for ip in lobby.addresses:
		button(team,ip+"    ·    Копировать",func(): DisplayServer.clipboard_set(ip))
	var own = lobby.slots[net.slot]
	label(options,"Ваш гладиатор",26)
	if manual_pick: label(options,hero_name(own.hero),21)
	else: label(options,"Выбор в турнире" if settings.mode == 3 else "Случайный выбор при старте",18)
	if manual_pick and not own.ready: button(options,"Выбрать героя   →",func(): open_panel("Герои"))
	label(options,"%s · %s" % [LobbyRules.MODES[int(settings.mode)-1], LobbyRules.DIFFICULTIES[int(settings.difficulty)-1]],15)
	button(options,"Правила карты",func(): open_panel("Правила"))
	button(options,"Отменить готовность" if own.ready else "Готов",func(): net.send({"t":"ready","ready":not own.ready}))
	if net.slot == lobby.owner:
		var seats: Array = lobby.slots.filter(func(s): return s is Dictionary)
		var start := button(options,"Начать игру   →",func(): net.send({"t":"start"}))
		if settings.mode == 2 and seats.size() < 2:
			start.tooltip_text = "Для битвы кланов нужны хотя бы два участника"
		elif settings.mode == 3 and seats.size() not in [4,6]:
			start.tooltip_text = "Для турнира нужны четыре или шесть участников"
		elif not seats.all(func(s): return s.online and s.ready):
			start.tooltip_text = "Все участники должны подключиться и подтвердить готовность"
		start.disabled = not start.tooltip_text.is_empty()
	button(body,"Выйти из лобби",func(): net.leave(); menu())

func show_draft() -> void:
	var view := {"draft":state.draft, "players":state.players, "seat":me}
	if mode == "draft" and draft_view == view: return
	draft_view = view
	mode = "draft"
	_close_dialog()
	panel.show()
	panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	panel.grow_horizontal = Control.GROW_DIRECTION_BOTH
	panel.grow_vertical = Control.GROW_DIRECTION_BOTH
	panel.custom_minimum_size = Vector2(minf(760, screen.size.x*0.88),0)
	clear(body)
	label(body,"Турнир кланов · " + ("Запрет героев" if state.draft.ban else "Выбор героев"),24)
	var teams := HBoxContainer.new()
	body.add_child(teams)
	var active := PackedStringArray()
	for side in 2:
		var column := VBoxContainer.new()
		column.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		teams.add_child(column)
		label(column,["Клан Света","Клан Тьмы"][side],18)
		var half := floori(state.players.size()/2.0)
		for player in state.players.slice(side*half,(side+1)*half):
			label(column,player.name + (" · " + hero_name(player.hero) if player.get("hero") else ""),14)
			if player.turn: active.append(player.name)
	var bans := PackedStringArray()
	for id in state.draft.banned: bans.append(hero_name(id))
	if not bans.is_empty():
		label(body,"Запрещены · " + ", ".join(bans),14).autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	if not person().get("turn",false):
		label(body,"Ход · " + ", ".join(active) if not active.is_empty() else "Ожидание следующего хода")
		return
	label(body,"Ваш ход")
	var query := entry(body,"Найти героя")
	var scroll := ScrollContainer.new()
	scroll.custom_minimum_size.y = minf(240,screen.size.y*0.30)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	body.add_child(scroll)
	var grid := GridContainer.new()
	grid.columns = 3
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(grid)
	for id in state.draft.available:
		var pick := button(grid,hero_name(id),func(): order("draft",{"id":id}))
		pick.clip_text = true
		pick.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	query.text_changed.connect(func(value):
		for pick in grid.get_children():
			pick.visible = pick.text.containsn(value.strip_edges())
		scroll.scroll_vertical = 0)

func show_notice(message: String) -> void:
	if dialog.visible and is_instance_valid(dialog_notice):
		dialog_notice.text=message
		dialog_notice.show()
		return
	status.text=message
	status.show()
	if mode=="match":
		status.position=Vector2(24,116)
		hide_notice_later(message)

func hide_notice_later(message: String) -> void:
	await get_tree().create_timer(3.0).timeout
	if mode=="match" and status.text==message: status.hide()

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
	tactician={}
	for prop in state.props:
		if prop.form=="tactician":
			tactician=prop
			break
	if active_dialog=="Тактик" and tactician.is_empty(): _close_dialog()
	hud.update_snapshot(state,p)
	if active_dialog=="Лавки" and dialog_body.has_node("QuickBuy"):
		dialog_body.get_node("QuickBuy").text="Быстрая сборка · "+("вкл." if p.quick else "выкл.")
	if p.get("dead",false) and not previously_dead: speak("death")
	previously_dead=p.get("dead",false)
	if prior_phase != state.phase and state.phase == "battle": sound.tone(142,0.30)
	prior_phase=state.phase
	var delivery:=false
	for effect in state.fx:
		if int(effect.id)<=last_sound_event: continue
		last_sound_event=int(effect.id)
		if effect.kind=="spell" and effect.color=="phone": delivery=true
		if effect.kind=="hit" and effect.target==p.uid: sound.hit()
	if delivery: sound.ring()
	journal.position = Vector2(screen.size.x*0.035,screen.size.y-172)
	var lines := PackedStringArray()
	for log in state.logs:
		if log.recipients.any(func(recipient): return int(recipient) in [-1,me]):
			lines.append(log.text.left(95))
	journal.text = "\n".join(lines.slice(maxi(0,lines.size()-3)))
	if p.get("bet") and state.get("fighters"):
		var side:=int(p.bet.side)
		var choice: String=state.fighters[side-1] if side in [1,2] else "Боец не выбран"
		journal.text+="\nСтавка · %s / %s · %s · %d золота"%[state.fighters[0],state.fighters[1],choice,p.bet.gold]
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
	dialog_notice=label(dialog_body,"")
	dialog_notice.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
	dialog_notice.hide()
	var p := person()
	match title:
		"Герои":
			picker=preload("res://HeroPicker.gd").new()
			dialog_body.add_child(picker)
			picker.setup(self)
		"Сведения о волне":
			label(dialog_body,"Волна %d · %s"%[state.wave,state.waveName],20)
			var descriptions: Array=catalog.get("waveDescriptions",[])
			if state.wave>=1 and state.wave<=descriptions.size():
				var details:=label(dialog_body,descriptions[int(state.wave)-1])
				details.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
		"Правила":
			rules_panel = LobbyRules.new()
			dialog_body.add_child(rules_panel)
			rules_panel.setup(self)
		"Чат":
			chat = entry(dialog_body,"Сообщение или команда карты")
			chat.text_submitted.connect(func(value): order("chat",{"text":value}); _close_dialog())
		"Навыки":
			for skill in p.get("learn",[]):
				var definition: Dictionary={}
				for candidate in hero_by_id.get(p.hero,{}).get("skills",[]):
					if candidate.id==skill.id: definition=candidate; break
				var learn_button:=button(dialog_body,"%s   %d/%d   ·   изучить" % [definition.get("name",skill.id),skill.level,skill.max],func(): order("learn",{"id":skill.id}); _close_dialog())
				learn_button.tooltip_text=definition.get("desc","")+"\nТребуемый уровень: %d"%skill.req
				learn_button.disabled=p.points<=0 or p.level<skill.req or skill.level>=skill.max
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
							var purchase:=button(list_box,"%s · %s · %d золота / %d душ" % [shop.name,item.name,item.gold,item.souls],func(): order("buy",{"id":id,"bag":shop_bag}))
							purchase.tooltip_text=item.get("desc","")
			search.text_changed.connect(fill)
			button(dialog_body,"Доставка в хранилище" if not shop_bag else "Доставка герою",func(): shop_bag=not shop_bag; open_panel(title))
			fill.call("")
		"Исследования":
			for research in p.get("research",[]):
				var b := button(dialog_body,"%s  %d/%d  ·  %d душ" % [research.name,research.level,research.max,research.cost],func(): order("research",{"id":research.id}); _close_dialog())
				b.tooltip_text=research.desc
				b.disabled = research.locked or research.level >= research.max or research.cost>p.souls
		"Рюкзак":
			for bag in [false,true]:
				label(dialog_body,"Хранилище" if bag else "Герой")
				var slots: Array = p.bag if bag else p.inv
				for i in slots.size():
					if slots[i] == null: continue
					var row := HBoxContainer.new()
					dialog_body.add_child(row)
					label(row,catalog.items[slots[i].id].name)
					if not bag:
						button(row,"Использовать",func(): _close_dialog(); use_item(i))
					for kind in ["transfer","drop","sell"]:
						button(row,{"transfer":"Переложить","drop":"Бросить","sell":"Продать"}[kind],func(): order(kind,{"slot":i,"bag":bag}); _close_dialog())
		"Тактик":
			label(dialog_body,"Позиция союзников ИИ",20)
			for area in tactician.get("areas",[]):
				var seller_id:=int(tactician.id)
				var pick_area:=button(dialog_body,area.name,func(): order("tactic",{"target":seller_id,"id":area.id}); _close_dialog())
				var title_area: String=area.name
				if title_area.ends_with(")") and title_area.length()>=3:
					var event:=InputEventKey.new()
					event.physical_keycode=OS.find_keycode_from_string(title_area.substr(title_area.length()-2,1))
					pick_area.shortcut=Shortcut.new()
					pick_area.shortcut.events=[event]
		"Таблица","Итоги":
			if state.get("result"):
				var outcome: String="Победа" if state.result == "victory" else "Поражение"
				if state.get("clans") is Array:
					outcome=["Ничья","Победа клана Света","Победа клана Тьмы"][int(state.winningClan)]
				label(dialog_body,outcome,30)
				var wave_title: String="Волна %d"%state.wave if state.get("clans") is Array else "Волна %d из 30"%state.wave
				label(dialog_body,wave_title+" · "+state.waveName)
			if state.get("clans") is Array:
				label(dialog_body,"Свет %d · Тьма %d"%[state.clans[0],state.clans[1]])
			if state.get("board"):
				label(dialog_body,state.board.title)
				for line in state.board.rows:
					label(dialog_body,"   ".join(line))
			elif title=="Таблица":
				for seat in state.get("players",[]):
					label(dialog_body,"%s · %s" % [seat.name,hero_name(seat.hero)])
			if title=="Итоги":
				for seat in state.players:
					label(dialog_body,"%s · %s · ур. %d"%[seat.name,hero_name(seat.hero),seat.get("level",0)])
				button(dialog_body,"Главное меню",func(): net.leave(); state={}; _close_dialog(); menu())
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
	var actor: Dictionary=world.rows.get(world.selected.front(),{}) if not world.selected.is_empty() else {}
	var available_mana: float=actor.control.mp if actor.get("control") is Dictionary else person().get("mp",0)
	if skill.passive or skill.cd>0 or available_mana<skill.mp:
		show_notice("Не хватает маны" if available_mana<skill.mp else "Способность недоступна")
		return
	if skill.get("key")=="R": speak("ultimate")
	_close_dialog()
	if not skill.get("direction",false) and (not skill.range or skill.point == 0):
		order("cast",{"id":skill.id,"actor":world.selected.front() if world.selected.size() else 0})
	else:
		aim = "cast"
		cast_id = skill.id
		show_notice("Выберите направление · ЛКМ" if skill.get("direction",false) else "Выберите цель · ЛКМ")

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
	if kind=="move" and target==tactician.get("id",0):
		open_panel("Тактик")
		return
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
