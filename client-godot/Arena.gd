extends Node

const Connection := preload("res://Connection.gd")
const LobbyRules := preload("res://LobbyRules.gd")
const World := preload("res://World.gd")
const Icons := preload("res://art/Icons.gd")

var media := preload("res://art/HeroMedia.gd").new()
var icons := Icons.new()
var hero_by_id := {}
var previously_dead := false
var prev_hero_level := 0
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
var menu_shade := TextureRect.new()
var top_bar := PanelContainer.new()
var top_sound_btn: Button
var panel := PanelContainer.new()
var panel_scroll := ScrollContainer.new()
var body := VBoxContainer.new()
var status_panel := PanelContainer.new()
var status := Label.new()
var dialog_backdrop := ColorRect.new()
var dialog := PanelContainer.new()
var dialog_eyebrow := Label.new()
var dialog_title := Label.new()
var dialog_scroll := ScrollContainer.new()
var dialog_body := VBoxContainer.new()
var dialog_notice: Label
var dialog_footer_close: Button
var wave := Label.new()
var journal_panel := PanelContainer.new()
var journal := Label.new()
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
var rmb_held := false
var rmb_repeat_timer := 0.0
var rmb_ping_timer := 0.0
var panning_camera := false
var minimap_dragging := false
var last_move_was_ground := false
var shop_bag := false
var shop_cat := "all"
var shop_query := ""
var shop_selected := ""
var shop_wallet_lbl: Label
var shop_list_box: VBoxContainer
var shop_detail_box: VBoxContainer
var shop_tabs_box: HFlowContainer
var shop_last_click_id := ""
var shop_last_click_ms := 0
var chat: LineEdit
var address: LineEdit
var nickname: LineEdit
var picker
var rules_panel
var draft_view := {}
var lobby_key := ""
var overlay := preload("res://Overlay.gd").new()
var active_dialog := ""
var last_dialog_id := -1

func _ready() -> void:
	add_child(sound)
	add_child(media)
	add_child(world)
	if "--benchmark" in OS.get_cmdline_user_args():
		net.session_store = ""
	add_child(net)
	add_child(canvas)
	canvas.add_child(screen)
	screen.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	screen.theme = hud.create_theme()
	screen.mouse_filter = Control.MOUSE_FILTER_IGNORE
	screen.resized.connect(_on_screen_resized)

	# Atmospheric horizontal gradient backdrop for menu/lobby
	menu_shade.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	menu_shade.mouse_filter = Control.MOUSE_FILTER_IGNORE
	menu_shade.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	menu_shade.stretch_mode = TextureRect.STRETCH_SCALE
	var shade_grad := Gradient.new()
	shade_grad.offsets = PackedFloat32Array([0.0, 0.34, 0.70, 1.0])
	shade_grad.colors = PackedColorArray([Color("#071214eb"), Color("#0b1a19b8"), Color("#0f1b1a28"), Color("#0f1b1a00")])
	var shade_tex := GradientTexture2D.new()
	shade_tex.gradient = shade_grad
	shade_tex.fill_from = Vector2(0, 0.5)
	shade_tex.fill_to = Vector2(1, 0.5)
	menu_shade.texture = shade_tex
	screen.add_child(menu_shade)

	screen.add_child(overlay)
	overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	overlay.arena = self
	hud.arena = self
	screen.add_child(hud)
	hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	hud.hide()

	# Top bar for menu / lobby / draft
	top_bar.add_theme_stylebox_override("panel", hud.style(Color("#0d1a1bb8"), Color("#7e846644"), 0, 0))
	screen.add_child(top_bar)
	var top_margin := MarginContainer.new()
	for side in ["left", "right"]:
		top_margin.add_theme_constant_override("margin_" + side, 28)
	for side in ["top", "bottom"]:
		top_margin.add_theme_constant_override("margin_" + side, 10)
	top_bar.add_child(top_margin)
	var top_row := HBoxContainer.new()
	top_margin.add_child(top_row)
	var brand := Label.new()
	brand.text = "◆  LIFE IN ARENA"
	brand.add_theme_font_override("font", hud.serif)
	brand.add_theme_font_size_override("font_size", 20)
	brand.add_theme_color_override("font_color", Color("#e3c991"))
	brand.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	top_row.add_child(brand)
	var sys_row := HBoxContainer.new()
	sys_row.add_theme_constant_override("separation", 8)
	top_row.add_child(sys_row)
	top_sound_btn = button(sys_row, "Звук вкл." if sound.enabled else "Звук выкл.", func():
		sound.toggle()
		top_sound_btn.text = "Звук вкл." if sound.enabled else "Звук выкл.")
	button(sys_row, "⛶", _toggle_fullscreen).tooltip_text = "Полный экран"
	button(sys_row, "?", func(): open_panel("Управление")).tooltip_text = "Управление и клавиши"

	# Main menu / lobby / draft container
	screen.add_child(panel)
	var margins := MarginContainer.new()
	for side in ["top", "bottom", "left", "right"]:
		margins.add_theme_constant_override("margin_" + side, 20)
	panel.add_child(margins)
	panel_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	panel_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	panel_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	margins.add_child(panel_scroll)
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", 8)
	panel_scroll.add_child(body)

	# Journal in bottom-left of match HUD
	journal_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	journal_panel.add_theme_stylebox_override("panel", hud.style(Color("#0c181696"), Color("#7f876933"), 3, 1))
	screen.add_child(journal_panel)
	var j_margin := MarginContainer.new()
	j_margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	for side in ["left", "right"]:
		j_margin.add_theme_constant_override("margin_" + side, 10)
	for side in ["top", "bottom"]:
		j_margin.add_theme_constant_override("margin_" + side, 5)
	journal_panel.add_child(j_margin)
	journal.mouse_filter = Control.MOUSE_FILTER_IGNORE
	journal.custom_minimum_size = Vector2(300, 0)
	journal.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	journal.add_theme_font_size_override("font_size", 11)
	journal.add_theme_color_override("font_color", Color("#d4dbcb"))
	journal.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	j_margin.add_child(journal)
	journal_panel.hide()

	# Toast notice banner
	status_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	status_panel.add_theme_stylebox_override("panel", hud.style(Color("#27352ae8"), Color("#cfb77b99"), 4, 1))
	screen.add_child(status_panel)
	var st_margin := MarginContainer.new()
	st_margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	for side in ["left", "right"]:
		st_margin.add_theme_constant_override("margin_" + side, 14)
	for side in ["top", "bottom"]:
		st_margin.add_theme_constant_override("margin_" + side, 7)
	status_panel.add_child(st_margin)
	status.mouse_filter = Control.MOUSE_FILTER_IGNORE
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	status.add_theme_font_size_override("font_size", 13)
	status.add_theme_color_override("font_color", Color("#f6dfa4"))
	status.autowrap_mode = TextServer.AUTOWRAP_OFF
	st_margin.add_child(status)
	status_panel.hide()

	# In-canvas modal dialog (never overflows viewport or breaks macOS fullscreen)
	dialog_backdrop.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	dialog_backdrop.color = Color("#071314bd")
	dialog_backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	dialog_backdrop.hide()
	dialog_backdrop.gui_input.connect(func(ev: InputEvent):
		if ev is InputEventMouseButton and ev.pressed and ev.button_index == MOUSE_BUTTON_LEFT:
			if not dialog.get_global_rect().has_point(ev.global_position):
				_close_dialog())
	screen.add_child(dialog_backdrop)

	dialog.add_theme_stylebox_override("panel", hud.style(Color("#192c25fa"), Color("#9aa17e7a"), 6, 1))
	dialog_backdrop.add_child(dialog)
	dialog.hide()
	var dlg_margin := MarginContainer.new()
	for side in ["left", "right"]:
		dlg_margin.add_theme_constant_override("margin_" + side, 22)
	for side in ["top", "bottom"]:
		dlg_margin.add_theme_constant_override("margin_" + side, 18)
	dialog.add_child(dlg_margin)
	var dlg_root := VBoxContainer.new()
	dlg_root.add_theme_constant_override("separation", 10)
	dlg_margin.add_child(dlg_root)

	var dlg_head := HBoxContainer.new()
	dlg_head.add_theme_constant_override("separation", 12)
	dlg_root.add_child(dlg_head)
	var dlg_titles := VBoxContainer.new()
	dlg_titles.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	dlg_titles.add_theme_constant_override("separation", 2)
	dlg_head.add_child(dlg_titles)
	dialog_eyebrow.add_theme_font_size_override("font_size", 10)
	dialog_eyebrow.add_theme_color_override("font_color", Color("#ddbc7a"))
	dlg_titles.add_child(dialog_eyebrow)
	dialog_title.add_theme_font_override("font", hud.serif)
	dialog_title.add_theme_font_size_override("font_size", 30)
	dialog_title.add_theme_color_override("font_color", Color("#f2eee0"))
	dlg_titles.add_child(dialog_title)
	var x_btn := button(dlg_head, "×", _close_dialog)
	x_btn.custom_minimum_size = Vector2(34, 34)

	dialog_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	dialog_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	dlg_root.add_child(dialog_scroll)
	dialog_body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	dialog_body.add_theme_constant_override("separation", 7)
	dialog_scroll.add_child(dialog_body)

	dialog_footer_close = button(dlg_root, "Закрыть", _close_dialog)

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

func _toggle_fullscreen() -> void:
	var is_full := DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN
	DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED if is_full else DisplayServer.WINDOW_MODE_FULLSCREEN)

func _on_screen_resized() -> void:
	_layout_top_bar()
	if panel.visible:
		_layout_panel()
	if dialog.visible:
		_layout_dialog()
	if status_panel.visible:
		_layout_status()
	if journal_panel.visible:
		_layout_journal()

func _layout_top_bar() -> void:
	if not is_instance_valid(top_bar):
		return
	top_bar.position = Vector2.ZERO
	top_bar.size = Vector2(screen.size.x, 54)

func _layout_panel() -> void:
	var sx := maxf(320.0, screen.size.x)
	var sy := maxf(240.0, screen.size.y)
	if mode == "menu" or mode == "connect":
		var w := clampf(sx * 0.44, 360.0, 510.0)
		var content_h := body.get_combined_minimum_size().y + 44.0
		var h := minf(content_h, sy - 96.0)
		var x := clampf(sx * 0.06, 20.0, 120.0) if mode == "menu" else (sx - w) * 0.5
		panel.position = Vector2(x, clampf(68.0 + (sy - 88.0 - h) * 0.45, 68.0, maxf(68.0, sy - h - 20.0)))
		panel.size = Vector2(w, h)
	elif mode == "lobby":
		var margin_x := clampf(sx * 0.04, 16.0, 64.0)
		var w := minf(1180.0, sx - margin_x * 2.0)
		var h := minf(sy - 90.0, 690.0)
		panel.position = Vector2((sx - w) * 0.5, 68.0 + maxf(0.0, (sy - 88.0 - h) * 0.35))
		panel.size = Vector2(w, h)
	elif mode == "draft":
		var w := minf(840.0, sx * 0.92)
		var h := minf(sy - 92.0, 620.0)
		panel.position = Vector2((sx - w) * 0.5, 68.0 + maxf(0.0, (sy - 88.0 - h) * 0.4))
		panel.size = Vector2(w, h)

func _layout_dialog() -> void:
	var sx := maxf(320.0, screen.size.x)
	var sy := maxf(240.0, screen.size.y)
	var wide := active_dialog in ["Лавки", "Таблица", "Герои", "Управление", "Правила"]
	var w := minf(980.0 if wide else 530.0, sx * 0.92)
	var max_h := sy * 0.88
	dialog_scroll.custom_minimum_size = Vector2(0, minf(520.0 if wide else 420.0, maxf(180.0, max_h - 140.0)))
	var min_size := dialog.get_combined_minimum_size()
	var h := clampf(min_size.y, 180.0, max_h)
	dialog.size = Vector2(w, h)
	dialog.position = Vector2((sx - w) * 0.5, (sy - h) * 0.5)

func _layout_status() -> void:
	var sx := maxf(320.0, screen.size.x)
	var max_w := minf(560.0, sx - 48.0)
	var font: Font = status.get_theme_font("font")
	var text_w := font.get_string_size(status.text, HORIZONTAL_ALIGNMENT_LEFT, -1, 13).x if font else float(status.text.length()) * 8.0
	if text_w + 32.0 <= max_w:
		status.autowrap_mode = TextServer.AUTOWRAP_OFF
		status.custom_minimum_size = Vector2.ZERO
	else:
		status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		status.custom_minimum_size = Vector2(maxf(180.0, max_w - 32.0), 0.0)
	status.reset_size()
	status_panel.custom_minimum_size = Vector2.ZERO
	status_panel.reset_size()
	var s_size := status_panel.get_combined_minimum_size()
	s_size.x = clampf(maxf(s_size.x, text_w + 32.0), 64.0, max_w)
	status_panel.size = s_size
	if mode == "match":
		status_panel.position = Vector2((sx - s_size.x) * 0.5, clampf(screen.size.y * 0.12, 74.0, 125.0))
	else:
		status_panel.position = Vector2((sx - s_size.x) * 0.5, 64.0)

func _layout_journal() -> void:
	var pad := 14.0 if screen.size.x <= 1040 else 22.0
	var bottom_top := screen.size.y - 122.0
	if hud and hud.parts.has("bottom") and is_instance_valid(hud.parts.bottom) and hud.parts.bottom.position.y > 100.0:
		bottom_top = hud.parts.bottom.position.y - 8.0
	var jw := clampf(screen.size.x * 0.34, 220.0, 380.0)
	journal.custom_minimum_size = Vector2(jw - 20.0, 0)
	journal_panel.custom_minimum_size = Vector2(jw, 0)
	journal_panel.size = Vector2(jw, 0)
	var jh := minf(96.0, journal_panel.get_combined_minimum_size().y)
	journal_panel.size = Vector2(jw, jh)
	journal_panel.position = Vector2(pad, maxf(140.0, bottom_top - jh))

func portrait_path(hero_id: String) -> String:
	var model: Dictionary = catalog.get("models", {}).get("heroes", {}).get(hero_id, {})
	if model.has("portrait") and not model.get("external", false):
		return "/assets/portraits/" + str(model.portrait)
	var file_name := str(model.get("file", "")).trim_suffix(".glb")
	var remapped := {"Skeleton_Mage": "Mage", "Skeleton_Minion": "Barbarian", "Skeleton_Rogue": "Rogue", "Skeleton_Warrior": "Knight"}
	if remapped.has(file_name):
		file_name = remapped[file_name]
	elif model.get("external", false) or file_name.is_empty():
		var attr := str(hero_by_id.get(hero_id, {}).get("attr", "STR"))
		file_name = {"STR": "Knight", "INT": "Mage", "AGI": "Rogue"}.get(attr, "Knight")
	return "/assets/portraits/" + file_name + ".png"

func clear(box: Node) -> void:
	for child in box.get_children():
		box.remove_child(child)
		child.queue_free()

func label(box: Node, title: String, size := 16) -> Label:
	var item := Label.new()
	item.text = title
	item.add_theme_font_size_override("font_size", size)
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
	cancel_aim()
	rmb_held = false
	panning_camera = false
	minimap_dragging = false
	prior_phase = ""
	previously_dead = false
	last_sound_event = -1
	lobby_key = ""
	hud.hide()
	journal_panel.hide()
	menu_shade.show()
	top_bar.show()
	clear(body)
	panel.show()
	wave.text = ""
	journal.text = ""
	world.set_preview(true)

	var ey := label(body, "КООПЕРАТИВНОЕ ВЫЖИВАНИЕ", 11)
	ey.add_theme_color_override("font_color", Color("#ddbc7a"))
	var heading := label(body, "Жизнь\nна арене", 72)
	heading.add_theme_font_override("font", hud.serif)
	heading.add_theme_constant_override("line_spacing", -18)
	var lead := label(body, "Соберите отряд гладиаторов, переживите 30 волн и бросьте вызов Орну.", 15)
	lead.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	lead.add_theme_color_override("font_color", Color("#c5cec0"))
	var meta := label(body, "1–6 игроков    ·    Карта 3.9c", 13)
	meta.add_theme_color_override("font_color", Color("#ded9bd"))
	var create_btn := button(body, "Создать лобби   →", func(): connect_form(true))
	create_btn.add_theme_stylebox_override("normal", hud.style(Color("#344939"), Color("#d6bd7a")))
	create_btn.custom_minimum_size.y = 42
	var join_btn := button(body, "Присоединиться   ↗", func(): connect_form(false))
	join_btn.custom_minimum_size.y = 42
	var actions := HBoxContainer.new()
	actions.add_theme_constant_override("separation", 8)
	body.add_child(actions)
	var snd := button(actions, "Звук вкл." if sound.enabled else "Звук выкл.", func():
		sound.toggle()
		menu())
	snd.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var fs := button(actions, "Полный экран", _toggle_fullscreen)
	fs.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var qt := button(actions, "Выйти", func(): get_tree().quit())
	qt.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_layout_top_bar()
	_layout_panel.call_deferred()

func connect_form(creating: bool) -> void:
	mode = "connect"
	clear(body)
	var title := label(body, "Создать лобби" if creating else "Присоединиться", 32)
	title.add_theme_font_override("font", hud.serif)
	label(body, "Имя гладиатора", 13).add_theme_color_override("font_color", Color("#c5cec0"))
	nickname = entry(body, "Имя игрока", net.user_name)
	if not creating:
		label(body, "Код приглашения", 13).add_theme_color_override("font_color", Color("#c5cec0"))
		address = entry(body, "LIA-...", "")
		var hint := label(body, "Вставьте код приглашения (LIA-...), который скопировал ведущий лобби. Локальная сеть, VPN, порт и интернет подбираются автоматически.", 12)
		hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		hint.add_theme_color_override("font_color", Color("#9eb0a5"))
	else:
		var hint := label(body, "После открытия лобби нажмите «Скопировать код» и отправьте друзьям. Если стандартный порт занят, игра сама выберет свободный и попробует открыть его через UPnP / NAT-PMP.", 12)
		hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		hint.add_theme_color_override("font_color", Color("#9eb0a5"))
	var go := button(body, "Создать" if creating else "Подключиться", func():
		net.user_name = nickname.text.strip_edges() if not nickname.text.strip_edges().is_empty() else "Гладиатор"
		if creating:
			net.create_lobby()
		else:
			net.join_server(address.text))
	go.add_theme_stylebox_override("normal", hud.style(Color("#344939"), Color("#d6bd7a")))
	go.custom_minimum_size.y = 40
	button(body, "Назад", menu)
	_layout_panel.call_deferred()

func _catalog(value: Dictionary) -> void:
	catalog = value
	world.catalog = value
	media.endpoint = net.endpoint
	hero_by_id.clear()
	world.skins.clear()
	for hero in value.get("heroes", []):
		hero_by_id[hero.id] = hero
		if hero.has("role") and hero.id in ["E00C", "H00M", "H018", "E00S", "H00R", "H00F", "H01I", "H024", "H017", "N0A3"]:
			world.skins[hero.id] = true
	world.mod_models.endpoint = net.endpoint
	if mode == "lobby":
		if active_dialog == "Правила":
			open_panel("Правила")
		show_lobby(true)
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
					cancel_aim()
					rmb_held = false
					panning_camera = false
					minimap_dragging = false
					last_sound_event = -1
					last_dialog_id = -1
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
					menu_shade.hide()
					top_bar.hide()
					build_toolbar()
				world.apply(state, me)
				update_hud()

func hero_name(id: String) -> String:
	return hero_by_id.get(id, {}).get("name", id)

func speak(action: String, variations := 1, hero := "") -> void:
	if not sound.enabled:
		return
	if hero.is_empty():
		hero = person().get("hero", "")
	var directory = hero_by_id.get(hero, {}).get("voice")
	if directory is String:
		media.speak(directory, action, variations)

func show_lobby(force := false) -> void:
	var settings: Dictionary = lobby.settings
	var manual_pick: bool = settings.mode != 3 and int(settings.get("options", {}).get("pick", 1)) not in [2, 4]
	if active_dialog == "Герои" and is_instance_valid(picker):
		if manual_pick:
			picker.refresh()
		else:
			_close_dialog()
	if active_dialog == "Правила" and (rules_panel.settings != settings or rules_panel.editable != (net.slot == lobby.owner)):
		open_panel("Правила")

	var next_key := JSON.stringify([lobby, net.slot, hero_by_id.size()])
	if not force and mode == "lobby" and next_key == lobby_key:
		return
	lobby_key = next_key

	mode = "lobby"
	hud.hide()
	journal_panel.hide()
	menu_shade.show()
	top_bar.show()
	panel.show()
	clear(body)

	var head := HBoxContainer.new()
	body.add_child(head)
	var head_titles := VBoxContainer.new()
	head_titles.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(head_titles)
	var ey := label(head_titles, "СЕТЕВАЯ ИГРА", 10)
	ey.add_theme_color_override("font_color", Color("#ddbc7a"))
	var h2 := label(head_titles, "Лобби арены", 38)
	h2.add_theme_font_override("font", hud.serif)
	button(head, "Выйти из лобби", func(): net.leave(); menu())

	var columns := HBoxContainer.new()
	columns.add_theme_constant_override("separation", 20)
	columns.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(columns)

	var team_card := PanelContainer.new()
	team_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	team_card.add_theme_stylebox_override("panel", hud.style(Color("#12211ce8"), Color("#8d967644"), 4, 1))
	columns.add_child(team_card)
	var team_m := MarginContainer.new()
	for side in ["left", "right", "top", "bottom"]:
		team_m.add_theme_constant_override("margin_" + side, 14)
	team_card.add_child(team_m)
	var team := VBoxContainer.new()
	team.add_theme_constant_override("separation", 6)
	team_m.add_child(team)

	var filled: int = lobby.slots.filter(func(s): return s is Dictionary).size()
	var team_head := HBoxContainer.new()
	team.add_child(team_head)
	var t_lbl := label(team_head, "Отряд", 24)
	t_lbl.add_theme_font_override("font", hud.serif)
	t_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	label(team_head, "%d / 6" % filled, 14).add_theme_color_override("font_color", Color("#ddbc7a"))

	for i in lobby.slots.size():
		var seat = lobby.slots[i]
		var line_panel := PanelContainer.new()
		line_panel.add_theme_stylebox_override("panel", hud.style(Color("#1a2d26") if seat is Dictionary else Color("#14231e88"), Color("#7c876c38"), 3, 1))
		team.add_child(line_panel)
		var lm := MarginContainer.new()
		for side in ["left", "right"]:
			lm.add_theme_constant_override("margin_" + side, 8)
		for side in ["top", "bottom"]:
			lm.add_theme_constant_override("margin_" + side, 5)
		line_panel.add_child(lm)
		var line := HBoxContainer.new()
		line.add_theme_constant_override("separation", 8)
		lm.add_child(line)
		if seat is Dictionary:
			var icon := TextureRect.new()
			icon.custom_minimum_size = Vector2(28, 28)
			icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
			icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
			var pfile = hero_by_id.get(seat.hero, {}).get("portrait")
			media.set_portrait(icon, pfile if pfile is String else portrait_path(seat.hero))
			line.add_child(icon)
			var info_col := VBoxContainer.new()
			info_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			info_col.add_theme_constant_override("separation", 0)
			line.add_child(info_col)
			var who := "%s%s%s" % [seat.name, " · вы" if i == net.slot else "", " · ведущий" if i == int(lobby.owner) else ""]
			var nl := label(info_col, who, 13)
			nl.clip_text = true
			var hl := label(info_col, hero_name(seat.hero) if manual_pick else "Случайный / драфт", 11)
			hl.add_theme_color_override("font_color", Color("#aab8ad"))
			hl.clip_text = true
			var presence := "Нет связи" if not seat.online else ("ИИ" if seat.bot else ("Готов" if seat.ready else "Не готов"))
			var st_lbl := label(line, presence, 12)
			st_lbl.add_theme_color_override("font_color", Color("#82e9ba") if seat.ready else Color("#c9c2a6"))
			if seat.bot and net.slot == lobby.owner:
				button(line, "Убрать", func(): net.send({"t": "removeBot", "slot": seat.id}))
		else:
			var emp := label(line, "%d   Свободное место" % (i + 1), 13)
			emp.add_theme_color_override("font_color", Color("#809085"))

	if net.slot == lobby.owner and null in lobby.slots:
		button(team, "+ Добавить союзника ИИ", func(): net.send({"t": "bot"}))

	# Invite code only (IP/port selection is automatic under the hood)
	var invite_code: String = str(lobby.get("inviteCode", ""))
	if not invite_code.is_empty():
		var inv_box := PanelContainer.new()
		inv_box.add_theme_stylebox_override("panel", hud.style(Color("#15251f"), Color("#ccb47766"), 4, 1))
		team.add_child(inv_box)
		var inv_m := MarginContainer.new()
		for side in ["left", "right", "top", "bottom"]:
			inv_m.add_theme_constant_override("margin_" + side, 10)
		inv_box.add_child(inv_m)
		var inv_col := VBoxContainer.new()
		inv_col.add_theme_constant_override("separation", 5)
		inv_m.add_child(inv_col)
		var inv_cap := label(inv_col, "Код приглашения для друзей", 12)
		inv_cap.add_theme_color_override("font_color", Color("#d6bd7a"))
		var inv_row := HBoxContainer.new()
		inv_row.add_theme_constant_override("separation", 8)
		inv_col.add_child(inv_row)
		var code_field := entry(inv_row, "", invite_code)
		code_field.editable = false
		code_field.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var copy_code_btn := button(inv_row, "Скопировать код", func():
			DisplayServer.clipboard_set(invite_code)
			show_notice("Код приглашения скопирован"))
		copy_code_btn.add_theme_stylebox_override("normal", hud.style(Color("#344939"), Color("#d6bd7a")))
		var nat_state: String = str(lobby.get("natStatus", "local"))
		var nat_msg := "✓ Порт открыт автоматически — друзья могут заходить по коду приглашения" if nat_state == "upnp" else ("Автоматическая настройка сетевого порта (UPnP / NAT-PMP)…" if nat_state == "checking" else "Локальная сеть / VPN — отправьте код друзьям в одной сети или используйте Radmin / ZeroTier / Tailscale")
		var nat_lbl := label(inv_col, nat_msg, 11)
		nat_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		nat_lbl.add_theme_color_override("font_color", Color("#82e9ba") if nat_state == "upnp" else Color("#aab8ad"))

	# Right column: your hero & game settings
	var opt_card := PanelContainer.new()
	opt_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	opt_card.add_theme_stylebox_override("panel", hud.style(Color("#12211ce8"), Color("#8d967644"), 4, 1))
	columns.add_child(opt_card)
	var opt_m := MarginContainer.new()
	for side in ["left", "right", "top", "bottom"]:
		opt_m.add_theme_constant_override("margin_" + side, 14)
	opt_card.add_child(opt_m)
	var options := VBoxContainer.new()
	options.add_theme_constant_override("separation", 9)
	opt_m.add_child(options)

	var gl_lbl := label(options, "Ваш гладиатор", 24)
	gl_lbl.add_theme_font_override("font", hud.serif)
	if net.slot >= 0 and net.slot < lobby.slots.size() and lobby.slots[net.slot] is Dictionary:
		var own: Dictionary = lobby.slots[net.slot]
		var hcard := HBoxContainer.new()
		hcard.add_theme_constant_override("separation", 12)
		options.add_child(hcard)
		var hport := TextureRect.new()
		hport.custom_minimum_size = Vector2(72, 72)
		hport.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		hport.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		var hpfile = hero_by_id.get(own.hero, {}).get("portrait")
		media.set_portrait(hport, hpfile if hpfile is String else portrait_path(own.hero))
		hcard.add_child(hport)
		var hinfo := VBoxContainer.new()
		hinfo.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		hcard.add_child(hinfo)
		if manual_pick:
			var hdef: Dictionary = hero_by_id.get(own.hero, {})
			var hn := label(hinfo, hero_name(own.hero), 22)
			hn.add_theme_font_override("font", hud.serif)
			if not hdef.is_empty():
				var hmeta := label(hinfo, "%s · %s" % [LobbyRules.MODES[int(settings.mode) - 1], "Дальний бой" if int(hdef.get("range", 100)) > 200 else "Ближний бой"], 12)
				hmeta.add_theme_color_override("font_color", Color("#ddbc7a"))
				label(hinfo, "HP %d   ·   Мана %d" % [int(hdef.get("hp", 0)), int(hdef.get("mp", 0))], 12)
		else:
			label(hinfo, "Выбор в турнире" if settings.mode == 3 else "Случайный выбор при старте", 16)
		if manual_pick and not own.ready:
			button(options, "Выбрать героя   →", func(): open_panel("Герои"))
		label(options, "%s · %s" % [LobbyRules.MODES[int(settings.mode) - 1], LobbyRules.DIFFICULTIES[int(settings.difficulty) - 1]], 14).add_theme_color_override("font_color", Color("#c5cec0"))
		button(options, "Правила карты", func(): open_panel("Правила"))
		var act_row := HBoxContainer.new()
		act_row.add_theme_constant_override("separation", 8)
		options.add_child(act_row)
		var rdy := button(act_row, "Отменить готовность" if own.ready else "Готов", func(): net.send({"t": "ready", "ready": not own.ready}))
		rdy.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		if net.slot == lobby.owner:
			var seats: Array = lobby.slots.filter(func(s): return s is Dictionary)
			var start := button(act_row, "Начать игру   →", func(): net.send({"t": "start"}))
			start.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			start.add_theme_stylebox_override("normal", hud.style(Color("#344939"), Color("#d6bd7a")))
			if settings.mode == 2 and seats.size() < 2:
				start.tooltip_text = "Для битвы кланов нужны хотя бы два участника"
			elif settings.mode == 3 and seats.size() not in [4, 6]:
				start.tooltip_text = "Для турнира нужны четыре или шесть участников"
			elif not seats.all(func(s): return s.online and s.ready):
				start.tooltip_text = "Все участники должны подключиться и подтвердить готовность"
			start.disabled = not start.tooltip_text.is_empty()

	_layout_top_bar()
	_layout_panel.call_deferred()

func show_draft() -> void:
	var view := {"draft": state.draft, "players": state.players, "seat": me}
	if mode == "draft" and draft_view == view:
		return
	draft_view = view
	mode = "draft"
	_close_dialog()
	hud.hide()
	journal_panel.hide()
	menu_shade.show()
	top_bar.show()
	panel.show()
	clear(body)
	var h2 := label(body, "Турнир кланов · " + ("Запрет героев" if state.draft.ban else "Выбор героев"), 26)
	h2.add_theme_font_override("font", hud.serif)
	var teams := HBoxContainer.new()
	teams.add_theme_constant_override("separation", 20)
	body.add_child(teams)
	var active := PackedStringArray()
	for side in 2:
		var column := VBoxContainer.new()
		column.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		teams.add_child(column)
		label(column, ["Клан Света", "Клан Тьмы"][side], 17).add_theme_color_override("font_color", Color("#ddbc7a"))
		var half := floori(state.players.size() / 2.0)
		for player in state.players.slice(side * half, (side + 1) * half):
			label(column, player.name + (" · " + hero_name(player.hero) if player.get("hero") else ""), 14)
			if player.turn:
				active.append(player.name)
	var bans := PackedStringArray()
	for id in state.draft.banned:
		bans.append(hero_name(id))
	if not bans.is_empty():
		var b_lbl := label(body, "Запрещены · " + ", ".join(bans), 13)
		b_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		b_lbl.add_theme_color_override("font_color", Color("#c1cabd"))
	if not person().get("turn", false):
		label(body, "Ход · " + ", ".join(active) if not active.is_empty() else "Ожидание следующего хода")
		_layout_panel.call_deferred()
		return
	label(body, "Ваш ход", 16).add_theme_color_override("font_color", Color("#82e9ba"))
	var query := entry(body, "Найти героя")
	var scroll := ScrollContainer.new()
	scroll.custom_minimum_size.y = minf(240, screen.size.y * 0.32)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	body.add_child(scroll)
	var grid := GridContainer.new()
	grid.columns = 3
	grid.add_theme_constant_override("h_separation", 6)
	grid.add_theme_constant_override("v_separation", 6)
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(grid)
	for id in state.draft.available:
		var pick := button(grid, hero_name(id), func(): order("draft", {"id": id}))
		pick.clip_text = true
		pick.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var pfile = hero_by_id.get(id, {}).get("portrait")
		media.set_icon(pick, pfile if pfile is String else portrait_path(id))
		pick.add_theme_constant_override("icon_max_width", 26)
	query.text_changed.connect(func(value):
		for pick in grid.get_children():
			pick.visible = pick.text.containsn(value.strip_edges())
		scroll.scroll_vertical = 0)
	_layout_panel.call_deferred()

func show_notice(message: String) -> void:
	if dialog.visible and is_instance_valid(dialog_notice):
		dialog_notice.text = message
		dialog_notice.show()
		return
	status.text = message
	status_panel.show()
	_layout_status()
	_layout_status.call_deferred()
	if mode == "match":
		hide_notice_later(message)

func hide_notice_later(message: String) -> void:
	await get_tree().create_timer(3.2).timeout
	if mode == "match" and status.text == message:
		status_panel.hide()

func build_toolbar() -> void:
	hud.show()
	status_panel.hide()
	wave.hide()

func person() -> Dictionary:
	return state.players[me] if me >= 0 and me < state.get("players", []).size() else {}

func update_hud() -> void:
	var p := person()
	if not p.has("uid"):
		return
	tactician = {}
	for prop in state.props:
		if prop.form == "tactician":
			tactician = prop
			break
	if active_dialog == "Тактик" and tactician.is_empty():
		_close_dialog()
	if not aim.is_empty():
		if p.get("dead", false):
			cancel_aim()
		elif aim == "cast":
			var sk := aimed_skill()
			if sk.is_empty() or sk.get("passive", false) or float(sk.get("cd", 0)) > 0.1:
				cancel_aim()
	hud.update_snapshot(state, p)
	if active_dialog == "Лавки":
		var wallet_txt := "◆ %d    ✧ %d" % [int(p.gold), int(p.souls)]
		if is_instance_valid(shop_wallet_lbl) and shop_wallet_lbl.text != wallet_txt:
			shop_wallet_lbl.text = wallet_txt
			_fill_shop_detail()
		if dialog_body.has_node("QuickBuy"):
			dialog_body.get_node("QuickBuy").text = "Быстрая сборка · " + ("вкл." if p.quick else "выкл.")
	if p.get("dead", false) and not previously_dead:
		speak("death")
	previously_dead = p.get("dead", false)
	var cur_lv := int(p.get("level", 1))
	if prev_hero_level > 0 and cur_lv > prev_hero_level:
		sound.sfx_levelup()
		if world.rows.has(int(p.get("uid", -1))):
			var hr: Dictionary = world.rows[int(p.uid)]
			overlay.spawn_float(Vector2(float(hr.x), float(hr.y)), "УРОВЕНЬ %d!" % cur_lv, Color("#ffe082"), 17)
	prev_hero_level = cur_lv
	if prior_phase != state.phase and state.phase == "battle":
		sound.tone(142, 0.30)
	prior_phase = state.phase
	var delivery := false
	for effect in state.fx:
		if int(effect.id) <= last_sound_event:
			continue
		last_sound_event = int(effect.id)
		var fpos := Vector2(float(effect.get("x", 0.0)), float(effect.get("y", 0.0)))
		var kind: String = str(effect.get("kind", ""))
		if kind == "spell":
			var scol: String = str(effect.get("color", ""))
			if scol == "phone":
				delivery = true
			sound.sfx_spell(scol)
			if scol in ["busSlam", "fire", "lightning"]:
				world.add_shake(0.28 if scol == "busSlam" else 0.18)
		elif kind == "hit":
			var dmg := int(effect.get("color", 0))
			var tid := int(effect.get("target", 0))
			world.trigger_hit_flash(tid)
			if tid == int(p.get("uid", -1)):
				sound.hit()
				if dmg > 0:
					overlay.spawn_float(fpos, "-%d" % dmg, Color("#ff7e6b"), 14)
			elif dmg > 0:
				var is_big := dmg >= 120
				overlay.spawn_float(fpos, "%d!" % dmg if is_big else str(dmg), Color("#ffe282") if is_big else Color("#f4f0dc"), 16 if is_big else 13)
		elif kind == "heal":
			var hval := int(effect.get("color", 0))
			if hval > 0:
				overlay.spawn_float(fpos, "+%d" % hval, Color("#74f09e"), 14)
		elif kind == "gold":
			var gval := int(effect.get("color", 0))
			if gval > 0 and int(effect.get("target", 0)) == int(p.get("uid", -1)):
				overlay.spawn_float(fpos, "+%d ◆" % gval, Color("#f2d072"), 13)
		elif kind == "slash":
			if str(effect.get("color", "")) == "hero":
				sound.sfx_slash()
		elif kind == "bolt":
			sound.sfx_arrow()
		elif kind == "barrelBreak":
			if str(effect.get("color", "")) == "powder":
				sound.sfx_explosion()
				world.add_shake(0.55)
			else:
				sound.sfx_wood()
	if delivery:
		sound.ring()

	var lines := PackedStringArray()
	for log in state.logs:
		if log.recipients.any(func(recipient): return int(recipient) in [-1, me]):
			lines.append(log.text.left(95))
	var log_txt := "\n".join(lines.slice(maxi(0, lines.size() - 3)))
	if p.get("bet") and state.get("fighters"):
		var side := int(p.bet.side)
		var choice: String = state.fighters[side - 1] if side in [1, 2] else "Боец не выбран"
		var bet_line := "Ставка · %s / %s · %s · %d золота" % [state.fighters[0], state.fighters[1], choice, p.bet.gold]
		log_txt = bet_line if log_txt.is_empty() else (log_txt + "\n" + bet_line)
	journal.text = log_txt
	journal_panel.visible = not log_txt.is_empty()
	if journal_panel.visible:
		_layout_journal.call_deferred()

	if p.get("dialog") and p.dialog.id != last_dialog_id:
		last_dialog_id = int(p.dialog.id)
		open_panel("Выбор")
	if state.get("result") and active_dialog != "Итоги":
		open_panel("Итоги")

func order(kind: String, fields := {}) -> void:
	var command := {"t": "input", "kind": kind}
	command.merge(fields)
	net.send(command)

func _grouped_shops() -> Array:
	var groups := {}
	var order_keys: Array = []
	for shop in state.get("shops", []):
		var sname := str(shop.get("name", "Лавка")).strip_edges()
		if sname.is_empty():
			sname = "Лавка"
		var key := sname.to_lower()
		if not groups.has(key):
			groups[key] = {"key": key, "name": sname, "items": [], "seen": {}}
			order_keys.append(key)
		var g: Dictionary = groups[key]
		for id in shop.get("items", []):
			if not g.seen.has(id):
				g.seen[id] = true
				g.items.append(id)
	var out: Array = []
	for key in order_keys:
		out.append(groups[key])
	return out

func _refresh_shop_tabs() -> void:
	if not is_instance_valid(shop_tabs_box):
		return
	clear(shop_tabs_box)
	var all_tab := button(shop_tabs_box, "Все", func():
		shop_cat = "all"
		_refresh_shop_tabs()
		_fill_shop_list())
	if shop_cat == "all":
		all_tab.add_theme_stylebox_override("normal", hud.style(Color("#364535"), Color("#ccb477")))
	for g in _grouped_shops():
		var gkey: String = g.key
		var tb := button(shop_tabs_box, "%s (%d)" % [g.name, g.items.size()], func():
			shop_cat = gkey
			_refresh_shop_tabs()
			_fill_shop_list())
		if shop_cat == gkey:
			tb.add_theme_stylebox_override("normal", hud.style(Color("#364535"), Color("#ccb477")))

func _fill_shop_list() -> void:
	if not is_instance_valid(shop_list_box):
		return
	clear(shop_list_box)
	var q := shop_query.strip_edges().to_lower()
	var seen := {}
	var first_id := ""
	var p := person()
	var my_gold := int(p.get("gold", 0))
	var my_souls := int(p.get("souls", 0))
	var entries: Array = []
	for g in _grouped_shops():
		if shop_cat != "all" and g.key != shop_cat:
			continue
		for id in g.items:
			if seen.has(id):
				continue
			seen[id] = true
			var item: Dictionary = catalog.get("items", {}).get(id, {})
			if not item.has("name"):
				continue
			if not q.is_empty() and not item.name.to_lower().contains(q) and not item.get("desc", "").to_lower().contains(q):
				continue
			if first_id.is_empty():
				first_id = id
			entries.append({"id": id, "item": item, "shop_name": g.name})
	if shop_selected.is_empty() or not seen.has(shop_selected):
		shop_selected = first_id
	for entry_data in entries:
		var id: String = entry_data.id
		var item: Dictionary = entry_data.item
		var g_cost := int(item.get("gold", 0))
		var s_cost := int(item.get("souls", 0))
		var price_txt := "✧ %d душ" % s_cost if s_cost > 0 else "◆ %d" % g_cost
		var item_name := str(item.get("name", ""))
		var has_price: bool = s_cost == 0 and item_name.contains("(%d)" % g_cost)
		var btn_txt: String = item_name if has_price else "%s   ·   %s" % [item_name, price_txt]
		var row_btn := button(shop_list_box, btn_txt, func():
			var now := Time.get_ticks_msec()
			if shop_last_click_id == id and now - shop_last_click_ms <= 420:
				shop_last_click_id = ""
				sound.sfx_coin()
				order("buy", {"id": id, "bag": shop_bag})
			else:
				shop_last_click_id = id
				shop_last_click_ms = now
			if shop_selected != id:
				shop_selected = id
				_fill_shop_list()
			else:
				_fill_shop_detail())
		row_btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
		row_btn.clip_text = true
		row_btn.icon = icons.texture_for(item.name, false)
		row_btn.add_theme_constant_override("icon_max_width", 30)
		row_btn.add_theme_font_size_override("font_size", 14)
		row_btn.tooltip_text = item.get("desc", "")
		var can_afford := my_gold >= g_cost and my_souls >= s_cost
		if id == shop_selected:
			row_btn.add_theme_stylebox_override("normal", hud.style(Color("#324a3d"), Color("#e3c991"), 3, 2))
		elif not can_afford:
			row_btn.add_theme_color_override("font_color", Color("#939d94"))
	if shop_list_box.get_child_count() == 0:
		var msg := "Лавки открыты в перерывах между волнами (фаза подготовки)" if state.get("shops", []).is_empty() else "Предметы не найдены"
		var empty_lbl := label(shop_list_box, msg, 14)
		empty_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		empty_lbl.add_theme_color_override("font_color", Color("#9eb0a5"))
	_fill_shop_detail()

func _fill_shop_detail() -> void:
	if not is_instance_valid(shop_detail_box):
		return
	clear(shop_detail_box)
	if shop_selected.is_empty():
		label(shop_detail_box, "Выберите предмет слева, чтобы увидеть характеристики и описание", 14).autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		return
	var item: Dictionary = catalog.get("items", {}).get(shop_selected, {})
	if item.is_empty():
		return
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 12)
	shop_detail_box.add_child(h)
	var icon_r := TextureRect.new()
	icon_r.custom_minimum_size = Vector2(48, 48)
	icon_r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	icon_r.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	icon_r.texture = icons.texture_for(item.name, false)
	h.add_child(icon_r)
	var title_col := VBoxContainer.new()
	title_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_col.add_theme_constant_override("separation", 2)
	h.add_child(title_col)
	var t := label(title_col, item.name, 22)
	t.add_theme_font_override("font", hud.serif)
	t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var kind_tag := "Активный предмет" if item.get("active", false) else ("Рецепт" if item.name.to_lower().contains("рецепт") else "Пассивный предмет")
	label(title_col, kind_tag, 12).add_theme_color_override("font_color", Color("#9ab8a8"))

	var p := person()
	var g_cost := int(item.get("gold", 0))
	var s_cost := int(item.get("souls", 0))
	var price := "✧ %d душ" % s_cost if s_cost > 0 else "◆ %d золота" % g_cost
	var can_afford := int(p.get("gold", 0)) >= g_cost and int(p.get("souls", 0)) >= s_cost
	var price_lbl := label(shop_detail_box, "Цена: " + price, 15)
	price_lbl.add_theme_color_override("font_color", Color("#e5c986") if can_afford else Color("#e07b6b"))

	var desc_txt := str(item.get("desc", "")).strip_edges()
	if desc_txt.is_empty():
		desc_txt = "Описание отсутствует."
	var d := label(shop_detail_box, desc_txt, 14)
	d.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	d.add_theme_color_override("font_color", Color("#dce3d6"))

	var buy_txt := ("Купить · " + price) if can_afford else ("Не хватает " + ("душ" if s_cost > int(p.get("souls", 0)) else "золота"))
	var buy_b := button(shop_detail_box, buy_txt, func():
		sound.sfx_coin()
		order("buy", {"id": shop_selected, "bag": shop_bag}))
	buy_b.disabled = not can_afford
	buy_b.add_theme_font_size_override("font_size", 15)
	if can_afford:
		buy_b.add_theme_stylebox_override("normal", hud.style(Color("#344939"), Color("#d6bd7a"), 4, 2))
	var owned_count := 0
	for slot_item in p.get("inv", []):
		if slot_item is Dictionary and str(slot_item.get("id", "")) == shop_selected:
			owned_count += 1
	for bag_item in p.get("bag", []):
		if bag_item is Dictionary and str(bag_item.get("id", "")) == shop_selected:
			owned_count += 1
	if owned_count > 0:
		var own_lbl := label(shop_detail_box, "✓ Уже есть у вас (%d шт.)" % owned_count, 13)
		own_lbl.add_theme_color_override("font_color", Color("#79e09b"))
	var tip := label(shop_detail_box, "Подсказка: клик по предмету показывает описание, двойной клик или эта кнопка — покупает.", 11)
	tip.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	tip.add_theme_color_override("font_color", Color("#8fa397"))

func open_panel(title: String) -> void:
	if not aim.is_empty():
		cancel_aim()
	hud.hide_skill_tooltip()
	rmb_held = false
	panning_camera = false
	minimap_dragging = false
	active_dialog = title
	dialog_title.text = title
	dialog_eyebrow.text = {
		"Герои": "ВЫБОР ГЛАДИАТОРА",
		"Правила": "ПАРАМЕТРЫ ЛОББИ",
		"Лавки": "СНАРЯЖЕНИЕ",
		"Исследования": "ПАНЕЛЬ ГЛАДИАТОРА",
		"Навыки": "РАЗВИТИЕ ГЕРОЯ",
		"Рюкзак": "ИНВЕНТАРЬ",
		"Управление": "ГОРЯЧИЕ КЛАВИШИ",
	}.get(title, "ЖИЗНЬ НА АРЕНЕ")
	clear(dialog_body)
	dialog_notice = label(dialog_body, "", 13)
	dialog_notice.add_theme_color_override("font_color", Color("#f6dfa4"))
	dialog_notice.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	dialog_notice.hide()
	var p := person()
	match title:
		"Герои":
			picker = preload("res://HeroPicker.gd").new()
			dialog_body.add_child(picker)
			picker.setup(self)
		"Сведения о волне":
			label(dialog_body, "Волна %d · %s" % [int(state.wave), str(state.waveName)], 20).add_theme_font_override("font", hud.serif)
			var descriptions: Array = catalog.get("waveDescriptions", [])
			if int(state.wave) >= 1 and int(state.wave) <= descriptions.size():
				var details := label(dialog_body, descriptions[int(state.wave) - 1], 14)
				details.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		"Правила":
			rules_panel = LobbyRules.new()
			dialog_body.add_child(rules_panel)
			rules_panel.setup(self)
		"Управление":
			var grid := GridContainer.new()
			grid.columns = 2
			grid.add_theme_constant_override("h_separation", 18)
			grid.add_theme_constant_override("v_separation", 8)
			dialog_body.add_child(grid)
			for row in [
				["ПКМ (клик / удержание)", "Идти к точке, атаковать врага или подобрать предмет"],
				["Ctrl + ПКМ", "Повернуться на месте в сторону курсора, не сходя с позиции"],
				["Alt (удерживать)", "Показать радиус атаки героя и полоски здоровья всех бойцов"],
				["Q W E R → ЛКМ", "Выбрать способность клавишей и указать цель мышью (мгновенные срабатывают сразу)"],
				["ПКМ / Esc", "Отменить прицеливание способности или предмета"],
				["Alt + Q W E R", "Применить способность на себя"],
				["1–6 → ЛКМ", "Использовать предмет из инвентаря"],
				["A + ЛКМ / S / H / P + ЛКМ", "Атака с движением / стоп / держать позицию / патруль"],
				["M + ЛКМ / Alt + ПКМ", "Только движение — идти в точку, не ломая бочки и не атакуя врагов"],
				["ЛКМ / рамка / 2×ЛКМ", "Выбрать бойца, отряд или всех бойцов одного типа"],
				["Shift + приказ", "Добавить приказ в очередь"],
				["СКМ (зажать) / Колесо / F1", "Сдвинуть камеру / масштаб / вернуться к герою"],
				["K / B / F8", "Изучить навык / открыть лавку / улучшения за души"],
				["Ctrl+1–9 / Alt+1–9", "Назначить и выбрать контрольную группу"],
				["Пробел / Tab / Enter / Esc", "Готов к волне / таблица матча / чат / меню"]
			]:
				var k := label(grid, row[0], 13)
				k.add_theme_color_override("font_color", Color("#ddbc7a"))
				var v := label(grid, row[1], 13)
				v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				v.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		"Чат":
			chat = entry(dialog_body, "Сообщение или команда карты")
			chat.text_submitted.connect(func(value): order("chat", {"text": value}); _close_dialog())
		"Навыки":
			label(dialog_body, "Свободные очки: %d" % int(p.get("points", 0)), 14).add_theme_color_override("font_color", Color("#ddbc7a"))
			for skill in p.get("learn", []):
				var definition: Dictionary = {}
				for candidate in hero_by_id.get(p.hero, {}).get("skills", []):
					if candidate.id == skill.id:
						definition = candidate
						break
				var sname: String = str(definition.get("name", skill.id))
				var is_passive: bool = bool(skill.get("passive", definition.get("passive", false)))
				var hk: String = str(definition.get("key", "")).strip_edges()
				var kind_tag: String = "[Пассивная]" if is_passive else ("[Активная · %s]" % hk if not hk.is_empty() else "[Активная]")
				var learn_button := button(dialog_body, "%s  %s   %d/%d   ·   изучить" % [kind_tag, sname, skill.level, skill.max], func(): order("learn", {"id": skill.id}); _close_dialog())
				learn_button.alignment = HORIZONTAL_ALIGNMENT_LEFT
				learn_button.icon = icons.texture_for(sname, true)
				learn_button.add_theme_constant_override("icon_max_width", 26)
				if is_passive:
					learn_button.add_theme_stylebox_override("normal", hud.style(Color("#192632"), Color("#6e93b099"), 6, 1))
					learn_button.add_theme_stylebox_override("hover", hud.style(Color("#223444"), Color("#8ec5ebcc"), 6, 1))
				else:
					learn_button.add_theme_stylebox_override("normal", hud.style(Color("#1f352c"), Color("#c9b37888"), 3, 1))
					learn_button.add_theme_stylebox_override("hover", hud.style(Color("#2b483c"), Color("#e5cb85bb"), 3, 1))
				var kind_desc: String = "Пассивная способность" if is_passive else "Активная способность"
				learn_button.tooltip_text = "%s · %s\n%s\nТребуемый уровень: %d" % [sname, kind_desc, str(definition.get("desc", "")), skill.req]
				learn_button.disabled = p.points <= 0 or p.level < skill.req or skill.level >= skill.max
			var learned_skills: Array = p.get("skills", [])
			if not learned_skills.is_empty():
				var learned_hdr := label(dialog_body, "Изученные способности", 14)
				learned_hdr.add_theme_color_override("font_color", Color("#b8c2ad"))
				for skill in learned_skills:
					var is_passive: bool = bool(skill.get("passive", false))
					var hk: String = str(skill.get("key", "")).strip_edges()
					var kind_tag: String = "[Пассивная]" if is_passive else ("[Активная · %s]" % hk if not hk.is_empty() else "[Активная]")
					var btn_txt: String = "%s  %s  ·  ранг %d" % [kind_tag, skill.name, int(skill.get("l", 1))]
					if not is_passive:
						btn_txt += "  ·  применить"
					var cb := button(dialog_body, btn_txt, func():
						if not is_passive:
							choose_cast(skill))
					cb.alignment = HORIZONTAL_ALIGNMENT_LEFT
					cb.icon = icons.texture_for(skill.name, true)
					cb.add_theme_constant_override("icon_max_width", 24)
					if is_passive:
						var p_st := hud.style(Color("#182430"), Color("#6e93b0aa"), 6, 1)
						cb.add_theme_stylebox_override("normal", p_st)
						cb.add_theme_stylebox_override("hover", hud.style(Color("#203142"), Color("#8ec5ebcc"), 6, 1))
						cb.add_theme_stylebox_override("pressed", p_st)
						cb.mouse_default_cursor_shape = Control.CURSOR_ARROW
					else:
						cb.add_theme_stylebox_override("normal", hud.style(Color("#21382f"), Color("#c9b37899"), 3, 1))
						cb.add_theme_stylebox_override("hover", hud.style(Color("#2d4c3f"), Color("#e5cb85cc"), 3, 1))
					var tip := "%s · ранг %d\n%s\n%s" % [skill.name, int(skill.get("l", 1)), "Пассивная способность" if is_passive else "Активная способность", str(skill.get("desc", ""))]
					if not is_passive:
						tip += "\nМана %d · Дальность %d" % [int(skill.get("mp", 0)), int(skill.get("range", 0))]
						if float(skill.get("cooldown", 0)) > 0.0:
							tip += " · Перезарядка %s с" % str(skill.cooldown)
					cb.tooltip_text = tip
		"Лавки":
			var top := HBoxContainer.new()
			top.add_theme_constant_override("separation", 10)
			dialog_body.add_child(top)
			var search := entry(top, "Найти товар или рецепт", shop_query)
			search.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			shop_wallet_lbl = label(top, "◆ %d    ✧ %d" % [int(p.get("gold", 0)), int(p.get("souls", 0))], 14)
			shop_wallet_lbl.add_theme_color_override("font_color", Color("#e5c986"))

			var opts_row := HBoxContainer.new()
			opts_row.add_theme_constant_override("separation", 8)
			dialog_body.add_child(opts_row)
			var quick := button(opts_row, "Быстрая сборка · " + ("вкл." if p.quick else "выкл."), func(): order("quickbuy"))
			quick.name = "QuickBuy"
			var bag_btn := button(opts_row, "Доставка в хранилище" if shop_bag else "Доставка герою", func(): pass)
			bag_btn.pressed.connect(func():
				shop_bag = not shop_bag
				bag_btn.text = "Доставка в хранилище" if shop_bag else "Доставка герою")

			shop_tabs_box = HFlowContainer.new()
			shop_tabs_box.add_theme_constant_override("h_separation", 6)
			shop_tabs_box.add_theme_constant_override("v_separation", 6)
			dialog_body.add_child(shop_tabs_box)
			_refresh_shop_tabs()

			var split := HBoxContainer.new()
			split.add_theme_constant_override("separation", 14)
			dialog_body.add_child(split)
			var list_scroll := ScrollContainer.new()
			list_scroll.custom_minimum_size = Vector2(360, 310)
			list_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			list_scroll.size_flags_stretch_ratio = 1.35
			list_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
			split.add_child(list_scroll)
			shop_list_box = VBoxContainer.new()
			shop_list_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			shop_list_box.add_theme_constant_override("separation", 5)
			list_scroll.add_child(shop_list_box)

			shop_detail_box = VBoxContainer.new()
			shop_detail_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			shop_detail_box.size_flags_stretch_ratio = 1.05
			shop_detail_box.add_theme_constant_override("separation", 8)
			split.add_child(shop_detail_box)

			search.text_changed.connect(func(v): shop_query = v; _fill_shop_list())
			_fill_shop_list()
		"Исследования":
			label(dialog_body, "Ваши души: ✧ %d" % int(p.get("souls", 0)), 16).add_theme_color_override("font_color", Color("#91d7ce"))
			var souls_info := label(dialog_body, "Откуда берутся души: выдаются за завершение волн, убийство боссов и победы в дуэлях. Тратьте их здесь на постоянные улучшения героя.", 13)
			souls_info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			souls_info.add_theme_color_override("font_color", Color("#b8cac0"))
			for research in p.get("research", []):
				var card := PanelContainer.new()
				card.add_theme_stylebox_override("panel", hud.style(Color("#1b2e26"), Color("#788f7955"), 4, 1))
				dialog_body.add_child(card)
				var cm := MarginContainer.new()
				for side in ["left", "right"]:
					cm.add_theme_constant_override("margin_" + side, 10)
				for side in ["top", "bottom"]:
					cm.add_theme_constant_override("margin_" + side, 7)
				card.add_child(cm)
				var row := HBoxContainer.new()
				row.add_theme_constant_override("separation", 10)
				cm.add_child(row)
				var ic := TextureRect.new()
				ic.custom_minimum_size = Vector2(36, 36)
				ic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
				ic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
				ic.texture = icons.texture_for(research.name, false)
				row.add_child(ic)
				var info_col := VBoxContainer.new()
				info_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				info_col.add_theme_constant_override("separation", 2)
				row.add_child(info_col)
				var title_l := label(info_col, "%s   (%d / %d)" % [research.name, research.level, research.max], 14)
				title_l.add_theme_color_override("font_color", Color("#f2eee0"))
				var desc_l := label(info_col, str(research.get("desc", "")), 12)
				desc_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				desc_l.add_theme_color_override("font_color", Color("#b4c4b8"))
				var b := button(row, "✧ %d" % research.cost if research.level < research.max else "Макс.", func(): order("research", {"id": research.id}); _close_dialog())
				b.custom_minimum_size = Vector2(76, 36)
				b.disabled = research.locked or research.level >= research.max or research.cost > p.souls
		"Рюкзак":
			for bag in [false, true]:
				var hdr := label(dialog_body, "Хранилище" if bag else "Герой", 15)
				hdr.add_theme_color_override("font_color", Color("#ddbc7a"))
				var slots: Array = p.bag if bag else p.inv
				for i in slots.size():
					if slots[i] == null:
						continue
					var iname: String = str(catalog.items[slots[i].id].name)
					var row := HBoxContainer.new()
					row.add_theme_constant_override("separation", 6)
					dialog_body.add_child(row)
					var ic := TextureRect.new()
					ic.custom_minimum_size = Vector2(24, 24)
					ic.texture = icons.texture_for(iname, false)
					row.add_child(ic)
					var il := label(row, iname, 14)
					il.size_flags_horizontal = Control.SIZE_EXPAND_FILL
					il.clip_text = true
					if not bag:
						button(row, "Использовать", func(): _close_dialog(); use_item(i))
					for kind in ["transfer", "drop", "sell"]:
						button(row, {"transfer": "Переложить", "drop": "Бросить", "sell": "Продать"}[kind], func(): order(kind, {"slot": i, "bag": bag}); _close_dialog())
		"Тактик":
			label(dialog_body, "Позиция союзников ИИ", 20).add_theme_font_override("font", hud.serif)
			for area in tactician.get("areas", []):
				var seller_id := int(tactician.id)
				var pick_area := button(dialog_body, area.name, func(): order("tactic", {"target": seller_id, "id": area.id}); _close_dialog())
				var title_area: String = area.name
				if title_area.ends_with(")") and title_area.length() >= 3:
					var event := InputEventKey.new()
					event.physical_keycode = OS.find_keycode_from_string(title_area.substr(title_area.length() - 2, 1))
					pick_area.shortcut = Shortcut.new()
					pick_area.shortcut.events = [event]
		"Таблица", "Итоги":
			if state.get("result"):
				var outcome: String = "Победа" if state.result == "victory" else "Поражение"
				if state.get("clans") is Array:
					outcome = ["Ничья", "Победа клана Света", "Победа клана Тьмы"][int(state.winningClan)]
				var out_lbl := label(dialog_body, outcome, 30)
				out_lbl.add_theme_font_override("font", hud.serif)
				var wave_title: String = "Волна %d" % state.wave if state.get("clans") is Array else "Волна %d из 30" % state.wave
				label(dialog_body, wave_title + " · " + state.waveName)
			if state.get("clans") is Array:
				label(dialog_body, "Свет %d · Тьма %d" % [state.clans[0], state.clans[1]])
			if state.get("board"):
				label(dialog_body, state.board.title, 15).add_theme_color_override("font_color", Color("#ddbc7a"))
				for line in state.board.rows:
					label(dialog_body, "   ".join(line), 13)
			elif title == "Таблица":
				for seat in state.get("players", []):
					label(dialog_body, "%s · %s" % [seat.name, hero_name(seat.hero)])
			if title == "Итоги":
				for seat in state.players:
					label(dialog_body, "%s · %s · ур. %d" % [seat.name, hero_name(seat.hero), seat.get("level", 0)])
				button(dialog_body, "Главное меню", func(): net.leave(); state = {}; _close_dialog(); menu())
			if title == "Итоги" and lobby.owner == net.slot:
				button(dialog_body, "Вернуться в лобби", func(): net.send({"t": "reset"}); _close_dialog())
		"Выбор":
			label(dialog_body, p.dialog.title, 16)
			for choice in p.dialog.buttons:
				button(dialog_body, choice.text, func(): order("dialog", {"button": choice.id}); _close_dialog())
		"Меню":
			button(dialog_body, "Продолжить", _close_dialog)
			button(dialog_body, "Таблица матча · Tab", func(): open_panel("Таблица"))
			button(dialog_body, "Управление", func(): open_panel("Управление"))
			button(dialog_body, "Звук включён" if sound.enabled else "Звук выключен", func(): sound.toggle(); open_panel(title))
			button(dialog_body, "Во весь экран", _toggle_fullscreen)
			button(dialog_body, "Вернуться в главное меню", func(): net.leave(); state = {}; _close_dialog(); menu())

	dialog_backdrop.show()
	dialog.show()
	_layout_dialog()
	if title == "Чат" and is_instance_valid(chat):
		chat.grab_focus()

func active_caster_id() -> int:
	if not world.selected.is_empty():
		var first := int(world.selected.front())
		if world.rows.has(first):
			return first
	return world.hero_id

func active_skills() -> Array:
	var actor: Dictionary = world.rows.get(active_caster_id(), {})
	if actor.get("control") is Dictionary:
		return actor.control.skills
	return person().get("skills", [])

func aimed_skill() -> Dictionary:
	if aim != "cast" or cast_id.is_empty():
		return {}
	for skill in active_skills():
		if str(skill.get("id", "")) == cast_id:
			return skill
	return {}

func set_aim(kind: String, skill_id := "", slot := -1) -> void:
	aim = kind
	cast_id = skill_id
	aimed_slot = slot
	world.aiming_cast = kind in ["cast", "use"]
	world._refresh_rings()
	if DisplayServer.get_name() != "headless":
		Input.set_default_cursor_shape(Input.CURSOR_CROSS if not kind.is_empty() else Input.CURSOR_ARROW)
	if mode == "match" and state.has("players"):
		hud.update_snapshot(state, person())

func cancel_aim() -> void:
	set_aim("", "", -1)

func begin_aim(kind: String) -> void:
	set_aim(kind, "", -1)

func choose_cast(skill: Dictionary, self_cast := false) -> void:
	var p := person()
	if p.get("dead", false):
		show_notice("Герой пал")
		return
	var caster_id := active_caster_id()
	var actor: Dictionary = world.rows.get(caster_id, {})
	var available_mana: float = actor.control.mp if actor.get("control") is Dictionary else float(p.get("mp", 0))
	if skill.get("passive", false):
		return
	if float(skill.get("cd", 0)) > 0.1:
		show_notice("Перезарядка · %d с" % ceili(float(skill.cd)))
		return
	if available_mana < float(skill.get("mp", 0)):
		show_notice("Не хватает маны")
		return
	_close_dialog()
	var is_dir := bool(skill.get("direction", false))
	var skill_range := float(skill.get("range", 0))
	var point_mode = skill.get("point")
	var order_name := str(skill.get("order", ""))
	var is_instant := not is_dir and (skill_range <= 0.0 or (point_mode != null and int(point_mode) == 0) or order_name in ["mirrorimage", "animatedead", "manashield"])
	if is_instant:
		cancel_aim()
		if str(skill.get("key", "")).to_upper() == "R":
			speak("ultimate")
		order("cast", {"id": skill.id, "actor": caster_id if caster_id > 0 else 0})
		if world.targets.has(caster_id):
			world.effects.emit_cast_ping(world.targets[caster_id])
		return
	if self_cast and caster_id > 0 and world.rows.has(caster_id):
		cancel_aim()
		if str(skill.get("key", "")).to_upper() == "R":
			speak("ultimate")
		var r: Dictionary = world.rows[caster_id]
		order("cast", {"id": skill.id, "actor": caster_id, "target": caster_id, "x": r.x, "y": r.y})
		if world.targets.has(caster_id):
			world.effects.emit_cast_ping(world.targets[caster_id])
		return
	set_aim("cast", str(skill.id), -1)

func _close_dialog() -> void:
	dialog.hide()
	dialog_backdrop.hide()
	active_dialog = ""

func _process(delta: float) -> void:
	if mode != "match" or not rmb_held:
		return
	if dialog.visible or not aim.is_empty() or not Input.is_mouse_button_pressed(MOUSE_BUTTON_RIGHT):
		rmb_held = false
		return
	rmb_repeat_timer -= delta
	rmb_ping_timer -= delta
	if rmb_repeat_timer > 0.0:
		return
	rmb_repeat_timer = 0.12
	var pt := screen.get_local_mouse_position()
	if overlay.map_box.has_point(pt):
		return
	if hud and hud.parts.has("bottom") and is_instance_valid(hud.parts.bottom) and hud.parts.bottom.get_global_rect().has_point(pt):
		return
	var map := world.ground_point(pt)
	group_order("moveOnly", {"x": map.x, "y": map.y}, false, true)
	if rmb_ping_timer <= 0.0:
		rmb_ping_timer = 0.34
		var click_pos := Vector3(map.x / world.SCALE, world.floor_height(map.x, map.y), -map.y / world.SCALE)
		world.effects.emit_click(click_pos, false)

func _unhandled_input(event: InputEvent) -> void:
	if dialog.visible:
		if event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
			_close_dialog()
		return
	if mode != "match":
		return
	if event is InputEventMouseMotion:
		if panning_camera:
			world.pan_camera(event.relative)
			return
		if minimap_dragging and overlay.map_box.has_point(event.position):
			var map_pt := overlay.minimap_to_world(event.position)
			world.focus_on(Vector3(map_pt.x / world.SCALE, world.floor_height(map_pt.x, map_pt.y), -map_pt.y / world.SCALE), false)
			return
	if event is InputEventMouseButton:
		var point: Vector2 = event.position
		var queue: bool = event.shift_pressed
		if overlay.map_box.has_point(point) and event.pressed:
			var map_pt := overlay.minimap_to_world(point)
			if event.button_index == MOUSE_BUTTON_LEFT:
				if aim in ["attackMove", "moveOnly", "patrol"]:
					group_order(aim, {"x": map_pt.x, "y": map_pt.y}, queue)
					world.effects.emit_click(Vector3(map_pt.x / world.SCALE, world.floor_height(map_pt.x, map_pt.y), -map_pt.y / world.SCALE), aim == "attackMove")
					cancel_aim()
					return
				if aim == "cast":
					var sk := aimed_skill()
					var is_unit_only: bool = sk.get("point") != null and int(sk.get("point")) == 1
					if not sk.is_empty() and not is_unit_only:
						var caster_id := active_caster_id()
						if str(sk.get("key", "")).to_upper() == "R":
							speak("ultimate")
						order("cast", {"id": cast_id, "actor": caster_id if caster_id > 0 else 0, "x": map_pt.x, "y": map_pt.y})
						world.effects.emit_cast_ping(Vector3(map_pt.x / world.SCALE, world.floor_height(map_pt.x, map_pt.y), -map_pt.y / world.SCALE))
						cancel_aim()
						return
				world.focus_on(Vector3(map_pt.x / world.SCALE, world.floor_height(map_pt.x, map_pt.y), -map_pt.y / world.SCALE), false)
				minimap_dragging = true
				return
			elif event.button_index == MOUSE_BUTTON_RIGHT:
				if not aim.is_empty():
					cancel_aim()
				group_order("move", {"x": map_pt.x, "y": map_pt.y}, queue)
				world.effects.emit_click(Vector3(map_pt.x / world.SCALE, world.floor_height(map_pt.x, map_pt.y), -map_pt.y / world.SCALE), false)
				return
		match event.button_index:
			MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN:
				world.zoom = clampf(world.zoom + (-1.5 if event.button_index == MOUSE_BUTTON_WHEEL_UP else 1.5), 9, 34)
			MOUSE_BUTTON_MIDDLE:
				panning_camera = event.pressed
			MOUSE_BUTTON_RIGHT:
				if event.pressed:
					if not aim.is_empty():
						cancel_aim()
					if event.ctrl_pressed:
						issue_at(point, "face", false)
						rmb_held = false
					else:
						issue_at(point, "moveOnly" if event.alt_pressed else "move", queue)
						if last_move_was_ground and not queue:
							rmb_held = true
							rmb_repeat_timer = 0.16
							rmb_ping_timer = 0.34
						else:
							rmb_held = false
				else:
					rmb_held = false
			MOUSE_BUTTON_LEFT:
				if event.pressed:
					pressed_at = point
					dragging = true
					if not aim.is_empty():
						var keep_aim := issue_at(point, aim, queue)
						if not keep_aim:
							cancel_aim()
						dragging = false
					elif event.double_click:
						var id := world.nearest(point, true, me)
						if id > 0:
							world.selected.clear()
							for other in world.rows:
								if world.controllable(other, me) and world.rows[other].t == world.rows[id].t:
									world.selected.append(other)
							world._refresh_rings()
						dragging = false
				else:
					minimap_dragging = false
					if dragging:
						dragging = false
						var picked: Array = []
						if point.distance_to(pressed_at) < 6:
							var id := world.nearest(point, true, me)
							if id > 0:
								picked.append(id)
						else:
							var rect := Rect2(pressed_at, point - pressed_at).abs()
							for id in world.rows:
								if world.controllable(id, me) and rect.has_point(world.screen_position(id)) and id not in picked:
									picked.append(id)
						if not picked.is_empty():
							if not queue:
								world.selected.clear()
							for id in picked:
								if id not in world.selected:
									world.selected.append(id)
							world._refresh_rings()
						elif world.selected.is_empty() and world.hero_id > 0 and world.rows.has(world.hero_id):
							world.selected.assign([world.hero_id])
							world._refresh_rings()
	if event is InputEventKey and not event.echo:
		var key: int = event.physical_keycode
		var arrows := {KEY_LEFT: "LEFT", KEY_RIGHT: "RIGHT", KEY_UP: "UP", KEY_DOWN: "DOWN"}
		if key in arrows and person().get("bet"):
			order("betKey", {"key": arrows[key], "held": event.pressed})
			return
		if not event.pressed:
			return
		if key >= KEY_1 and key <= KEY_9:
			var number := key - KEY_1 + 1
			if event.ctrl_pressed:
				groups[number] = world.selected.duplicate()
			elif event.alt_pressed:
				var valid_group: Array = groups.get(number, []).filter(func(id): return world.controllable(id, me))
				if not valid_group.is_empty():
					world.selected.assign(valid_group)
					world._refresh_rings()
			elif number <= 6:
				use_item(number - 1)
			return
		match key:
			KEY_F1:
				world.center_on_hero()
			KEY_S:
				if not aim.is_empty():
					cancel_aim()
				rmb_held = false
				group_order("stop", {}, event.shift_pressed)
			KEY_H:
				if not aim.is_empty():
					cancel_aim()
				rmb_held = false
				group_order("hold", {}, event.shift_pressed)
			KEY_A:
				begin_aim("attackMove")
			KEY_M:
				begin_aim("moveOnly")
			KEY_P:
				begin_aim("patrol")
			KEY_SPACE:
				order("skip")
			KEY_K:
				open_panel("Навыки")
			KEY_B:
				open_panel("Лавки")
			KEY_F8:
				open_panel("Исследования")
			KEY_TAB:
				open_panel("Таблица")
			KEY_ENTER:
				open_panel("Чат")
			KEY_ESCAPE:
				if aim.is_empty():
					open_panel("Меню")
				else:
					cancel_aim()
			_:
				if key in arrows and world.rows.has(world.hero_id):
					var r: Dictionary = world.rows[world.hero_id]
					var d: Vector2 = {KEY_LEFT: Vector2.LEFT, KEY_RIGHT: Vector2.RIGHT, KEY_UP: Vector2.DOWN, KEY_DOWN: Vector2.UP}[key]
					group_order("move", {"x": r.x + d.x * 180, "y": r.y + d.y * 180}, event.shift_pressed)
				else:
					var key_name := OS.get_keycode_string(key).to_upper()
					if not key_name.is_empty():
						for skill in active_skills():
							if not skill.get("passive", false) and str(skill.get("key", "")).to_upper() == key_name:
								choose_cast(skill, event.alt_pressed)
								break

func issue_at(point: Vector2, kind: String, queue: bool) -> bool:
	last_move_was_ground = false
	var map := world.ground_point(point)
	var fields := {"x": map.x, "y": map.y}
	var units_only := kind in ["cast", "use"]
	var target := -1 if kind in ["moveOnly", "face"] else world.nearest(point, false, me, kind == "move", units_only)
	if kind == "move" and target == tactician.get("id", 0):
		open_panel("Тактик")
		return false
	if target > 0 and kind in ["move", "cast", "use"]:
		fields.target = target
	var click_pos := Vector3(map.x / world.SCALE, world.floor_height(map.x, map.y), -map.y / world.SCALE)
	if target > 0 and world.targets.has(target):
		click_pos = world.targets[target]
	if kind == "use":
		fields.slot = aimed_slot
		order(kind, fields)
		world.effects.emit_cast_ping(click_pos)
		return false
	elif kind == "cast":
		var sk := aimed_skill()
		var is_unit_only: bool = sk.get("point") != null and int(sk.get("point")) == 1
		if is_unit_only and target <= 0:
			show_notice("Укажите бойца для способности")
			return true
		if str(sk.get("key", "")).to_upper() == "R":
			speak("ultimate")
		var caster_id := active_caster_id()
		fields.id = cast_id
		fields.actor = caster_id if caster_id > 0 else 0
		order(kind, fields)
		world.effects.emit_cast_ping(click_pos)
		return false
	else:
		last_move_was_ground = (kind in ["move", "moveOnly"] and target <= 0)
		group_order(kind, fields, queue)
		var is_enemy := kind == "attackMove" or (target > 0 and world.is_enemy_row(world.rows.get(target, {}), me))
		world.effects.emit_click(click_pos, is_enemy)
		return false

func group_order(kind: String, fields: Dictionary, queue: bool, silent := false) -> void:
	if not silent:
		if kind == "attackMove" or (fields.has("target") and world.is_enemy_row(world.rows.get(fields.target, {}), me)):
			speak("attack", 2)
		else:
			speak("order", 3)
	for id in world.selected if world.selected.size() else [world.hero_id]:
		if world.controllable(id, me):
			var payload := fields.duplicate()
			payload.merge({"actor": id, "queue": queue})
			order(kind, payload)

func use_item(slot: int) -> void:
	var p := person()
	if not p.has("inv") or slot < 0 or slot >= p.inv.size() or p.inv[slot] == null:
		return
	var entry_item: Dictionary = p.inv[slot]
	if float(entry_item.get("cd", 0)) > 0.1:
		show_notice("Перезарядка · %d с" % ceili(float(entry_item.cd)))
		return
	if catalog.get("items", {}).get(entry_item.id, {}).get("aimed", false):
		set_aim("use", "", slot)
	else:
		if not aim.is_empty():
			cancel_aim()
		order("use", {"slot": slot})
