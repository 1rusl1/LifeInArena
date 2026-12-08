extends SceneTree

var arena
var checks: Array[String] = []
var failed := false

func _initialize() -> void: run.call_deferred()

func verify(ok: bool, message: String) -> void:
	if not ok:
		failed=true
		printerr("PARITY FAILED ",message)
	else: checks.append(message)

func until(predicate: Callable) -> bool:
	var deadline:=Time.get_ticks_msec()+6500
	while Time.get_ticks_msec()<deadline:
		if predicate.call(): return true
		await process_frame
	return false

func click(box: Node, title: String) -> bool:
	for item in box.find_children("*","Button",true,false):
		if item.text.begins_with(title) and not item.disabled:
			item.pressed.emit()
			return true
	verify(false,"Кнопка "+title)
	return false

func key(code: Key, mods: Array=[], down:=true) -> void:
	var event:=InputEventKey.new()
	event.physical_keycode=code
	event.pressed=down
	event.shift_pressed="shift" in mods
	event.ctrl_pressed="ctrl" in mods
	event.alt_pressed="alt" in mods
	arena._unhandled_input(event)

func mouse(which: MouseButton, point: Vector2, down: bool, double:=false, shift:=false) -> void:
	var event:=InputEventMouseButton.new()
	event.position=point
	event.button_index=which
	event.pressed=down
	event.double_click=double
	event.shift_pressed=shift
	arena._unhandled_input(event)

func slot_is(id: String) -> bool:
	var slot = arena.person().inv[0]
	return slot is Dictionary and slot.id==id

func run() -> void:
	root.size=Vector2i(1280,720)
	arena=preload("res://Arena.tscn").instantiate()
	arena.net.session_store=""
	root.add_child(arena)
	click(arena.body,"Присоединиться")
	arena.address.text=OS.get_environment("ARENA_TEST_ADDRESS")
	click(arena.body,"Подключиться")
	if not await until(func():return arena.mode=="lobby" and not arena.catalog.is_empty()):
		verify(false,"Лобби");quit(1);return
	click(arena.body,"Выбрать героя")
	verify(click(arena.dialog_body,"Адмирал"),"Выбор героя")
	if not await until(func():return arena.lobby.slots[0].hero=="H01Z"): quit(1);return
	click(arena.body,"Готов")
	await until(func():return arena.lobby.slots[0].ready)
	click(arena.body,"Начать игру")
	if not await until(func():return arena.mode=="match" and arena.person().has("uid")): quit(1);return
	verify(true,"Главное меню → лобби → матч")
	arena._close_dialog()
	key(KEY_B)
	var quick_was: bool=arena.person().quick
	click(arena.dialog_body,"Быстрая сборка")
	verify(await until(func():return arena.person().quick!=quick_was),"Переключение быстрой сборки")
	click(arena.dialog_body,"Быстрая сборка")
	await until(func():return arena.person().quick==quick_was)
	click(arena.dialog_body,"Оружейная 1 · Рунные Перчатки")
	verify(await until(func():return slot_is("I003")),"Покупка рецепта")
	for b in arena.dialog_body.find_children("*","Button",true,false):
		if b.text.contains(" · Когти (65)"): b.pressed.emit();break
	verify(await until(func():return arena.person().inv[1]!=null),"Покупка компонента")
	arena._close_dialog()
	key(KEY_1)
	verify(await until(func():return slot_is("I001")),"Быстрая сборка в инвентаре")
	arena.open_panel("Рюкзак")
	click(arena.dialog_body,"Переложить")
	verify(await until(func():return arena.person().bag[0]!=null),"Передача в хранилище")
	var gold: int=int(arena.person().gold)
	arena.open_panel("Рюкзак")
	click(arena.dialog_body,"Продать")
	verify(await until(func():return arena.person().bag[0]==null and arena.person().gold>gold),"Продажа из хранилища")
	key(KEY_F8)
	var research: Dictionary=arena.person().research[0]
	click(arena.dialog_body,research.name)
	verify(await until(func():return arena.person().research[0].level==1),"Исследование за души")
	key(KEY_K)
	var learned:=false
	for b in arena.dialog_body.find_children("*","Button",true,false):
		if b.text.contains("изучить"): b.pressed.emit();learned=true;break
	verify(learned and await until(func():return not arena.person().skills.is_empty()),"Изучение навыка")
	var skill: Dictionary=arena.person().skills[0]
	if not skill.passive:
		key(OS.find_keycode_from_string(skill.key))
		if arena.aim=="cast": mouse(MOUSE_BUTTON_LEFT,arena.world.screen_position(arena.world.hero_id),true)
	key(KEY_TAB);verify(arena.active_dialog=="Таблица","Таблица матча");arena._close_dialog()
	key(KEY_ENTER);arena.chat.text_submitted.emit("Проверка арены")
	verify(await until(func():return arena.journal.text.contains("Проверка арены")),"Чат")
	key(KEY_ESCAPE);verify(arena.active_dialog=="Меню","Меню по Esc");arena._close_dialog()
	key(KEY_F1)
	var uid: int=arena.world.hero_id
	var screen_pos: Vector2=arena.world.screen_position(uid)
	mouse(MOUSE_BUTTON_LEFT,screen_pos-Vector2(12,12),true)
	mouse(MOUSE_BUTTON_LEFT,screen_pos+Vector2(12,12),false)
	verify(uid in arena.world.selected,"Рамка выделения")
	mouse(MOUSE_BUTTON_LEFT,screen_pos,true,true)
	verify(uid in arena.world.selected,"Двойной щелчок")
	key(KEY_1,["ctrl"]);arena.world.selected.clear();key(KEY_1,["alt"])
	verify(uid in arena.world.selected,"Группа по Ctrl+1 и Alt+1")
	var before: float=arena.world.zoom
	mouse(MOUSE_BUTTON_WHEEL_UP,screen_pos,true);verify(arena.world.zoom<before,"Масштаб")
	mouse(MOUSE_BUTTON_RIGHT,screen_pos+Vector2(60,0),true)
	key(KEY_A);mouse(MOUSE_BUTTON_LEFT,screen_pos+Vector2(70,0),true)
	key(KEY_P);mouse(MOUSE_BUTTON_LEFT,screen_pos+Vector2(90,0),true,false,true)
	key(KEY_H,["shift"]);key(KEY_S);key(KEY_RIGHT);key(KEY_SPACE)
	await create_timer(0.35).timeout
	var capture = JSON.parse_string(FileAccess.get_file_as_string(OS.get_environment("ARENA_CAMPAIGN_REPLAY")))
	var recorded: Dictionary=capture.examples
	# Stop live packets while inspecting snapshots from the complete campaign.
	arena.net.packet.disconnect(arena._packet)
	arena._catalog(capture.catalog)
	for warning in ["safeZone","crystal","erebRay","chargeWarning","pulse","lockedIce","portals","echo","whirlwind"]:
		verify(recorded.has(warning),"Предупреждение "+warning)
		if not recorded.has(warning): continue
		arena._packet({"t":"state","s":recorded[warning]})
		await process_frame
		await RenderingServer.frame_post_draw
	var wager: Dictionary=recorded.bet
	for i in wager.players.size():
		if wager.players[i].bet: arena.me=i;break
	arena._packet({"t":"state","s":wager})
	arena._close_dialog()
	verify(arena.journal.text.contains("Ставка"),"Дуэль и выбор ставки")
	key(KEY_UP);key(KEY_UP,[],false)
	arena.me=0
	arena._packet({"t":"state","s":recorded.end})
	verify(arena.active_dialog=="Итоги" and arena.state.result=="victory","Победа после волны 30")
	await create_timer(0.15).timeout
	arena.net.leave()
	arena._close_dialog()
	arena.menu()
	arena.net.packet.connect(arena._packet)
	click(arena.body,"Присоединиться")
	arena.address.text=OS.get_environment("ARENA_END_ADDRESS")
	click(arena.body,"Подключиться")
	if not await until(func():return arena.mode=="lobby" and arena.lobby.slots[0]!=null):
		verify(false,"Одиночное лобби");quit(1);return
	click(arena.body,"Готов")
	await until(func():return arena.lobby.slots[0].ready)
	click(arena.body,"Начать игру")
	var deadline:=Time.get_ticks_msec()+50000
	while arena.active_dialog!="Итоги" and Time.get_ticks_msec()<deadline: await process_frame
	verify(arena.active_dialog=="Итоги" and arena.state.get("result")=="defeat","Одиночный матч по сети до поражения")
	click(arena.dialog_body,"Вернуться в лобби")
	verify(await until(func():return arena.mode=="lobby" and not arena.lobby.started),"Возврат ведущего в лобби после матча")
	arena.net.leave()
	arena.queue_free()
	await process_frame
	await process_frame
	print("PARITY ",JSON.stringify(checks))
	quit(1 if failed else 0)
