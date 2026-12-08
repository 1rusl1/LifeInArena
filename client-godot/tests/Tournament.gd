extends SceneTree

var checks := []
var failed := false

func _initialize() -> void:
	run.call_deferred()

func check(ok: bool, description: String) -> bool:
	if ok: checks.append(description)
	else:
		failed = true
		printerr("TOURNAMENT FAILED ", description)
	return ok

func until(test: Callable) -> bool:
	var deadline := Time.get_ticks_msec() + 12000
	while Time.get_ticks_msec() < deadline:
		if test.call(): return true
		await process_frame
	return false

func client(nickname: String):
	var viewport := Window.new()
	viewport.size = Vector2i(1280,720)
	viewport.gui_embed_subwindows = true
	root.add_child(viewport)
	var scene = preload("res://Arena.tscn").instantiate()
	scene.net.session_store = ""
	scene.net.user_name = nickname
	viewport.add_child(scene)
	return scene

func button_in(parent: Node, title: String) -> Button:
	for button in parent.find_children("*","Button",true,false):
		if button.text.begins_with(title): return button
	return null

func exercise(host, guest) -> void:
	host.net.create_lobby(0)
	if not check(await until(func(): return host.mode == "lobby" and not host.catalog.is_empty()),"Встроенный сервер создал лобби"): return
	guest.net.join_server(host.net.endpoint)
	if not check(await until(func(): return guest.mode == "lobby" and not guest.catalog.is_empty()),"Гость вошёл в лобби"): return
	button_in(guest.body,"Правила карты").pressed.emit()
	check(guest.rules_panel.difficulty.disabled and guest.rules_panel.controls.pick.disabled and not button_in(guest.dialog_body,"Применить"),"Правила гостя доступны только для просмотра")
	button_in(host.body,"Правила карты").pressed.emit()
	var rules = host.rules_panel
	rules.difficulty.select(3)
	rules.difficulty.item_selected.emit(3)
	check(rules.controls.curse.selected == 0 and rules.controls.barrels.selected == 2,"Пресет Кошмара выставил проклятие и разрушенные бочки")
	rules.controls.pick.select(1)
	rules.full_pool.button_pressed = true
	button_in(rules,"Применить").pressed.emit()
	if not check(await until(func(): return guest.rules_panel.settings.showAllHeroes and guest.rules_panel.controls.pick.selected == 1 and guest.rules_panel.difficulty.selected == 3),"Гость увидел новые настройки в открытом окне"): return
	check(not button_in(guest.body,"Выбрать героя"),"Случайный выбор скрывает ручной подбор")
	guest._close_dialog()
	button_in(host.body,"Правила карты").pressed.emit()
	rules = host.rules_panel
	rules.mode.select(2)
	rules.difficulty.select(0)
	rules.difficulty.item_selected.emit(0)
	button_in(rules,"Применить").pressed.emit()
	if not check(await until(func(): return host.lobby.settings.mode == 3 and host.lobby.heroPool.size() == 96),"Турнир с полным каталогом"): return
	for count in [3,4]:
		button_in(host.body,"+ Добавить").pressed.emit()
		if not await until(func(): return host.lobby.slots.filter(func(s): return s != null).size() == count):
			check(false,"Добавление союзника"); return
		if count == 3: check(button_in(host.body,"Начать игру").tooltip_text.contains("четыре"),"Старт турнира втроём недоступен")
	check(button_in(host.body,"Начать игру").disabled,"Старт до готовности недоступен")
	for player in [guest,host]: button_in(player.body,"Готов").pressed.emit()
	if not check(await until(func(): return not button_in(host.body,"Начать игру").disabled),"Четверо участников готовы"): return
	button_in(host.body,"Начать игру").pressed.emit()
	if not check(await until(func(): return host.mode == "draft"),"Начался турнирный драфт"): return
	var max_bans := 0
	var tested_search := false
	var picks := {}
	var deadline := Time.get_ticks_msec() + 90000
	while host.mode == "draft" and Time.get_ticks_msec() < deadline:
		for player in [host,guest]:
			if player.mode != "draft": continue
			max_bans = maxi(max_bans,player.state.draft.banned.size())
			if not player.person().turn: continue
			var grid: GridContainer = player.body.find_children("*","GridContainer",true,false)[0]
			var pick: Button = grid.get_child(-1)
			if not tested_search:
				var query: LineEdit = player.body.find_children("*","LineEdit",true,false)[0]
				query.text = pick.text
				query.text_changed.emit(query.text)
				await create_timer(0.35).timeout
				if not check(is_instance_valid(query) and query.text == pick.text and pick.visible and not grid.get_child(0).visible,"Поиск по 96 героям сохраняется между снимками"): return
				tested_search = true
			if not player.state.draft.ban: picks[player.net.slot] = pick.text
			pick.pressed.emit()
			var old_grid: WeakRef = weakref(grid)
			if not await until(func(): return not old_grid.get_ref() or player.mode == "match"):
				check(false,"Сервер принял турнирный выбор"); return
		await process_frame
	check(max_bans == 4,"Оба клана завершили четыре запрета")
	check(picks.size() == 2 and await until(func(): return host.mode == "match" and guest.mode == "match"),"Оба игрока выбрали героев и вошли в матч")
	for player in [host,guest]:
		check(player.hero_name(player.person().get("hero","")) == picks.get(player.net.slot),"Сервер подтвердил героя игрока " + player.net.user_name)

func run() -> void:
	root.size = Vector2i(1280,720)
	root.gui_embed_subwindows = true
	var host = client("Капитан")
	var guest = client("Гость")
	await exercise(host,guest)
	guest.net.leave()
	host.net.leave()
	print("TOURNAMENT ",JSON.stringify(checks))
	quit(1 if failed else 0)
