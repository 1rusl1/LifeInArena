extends Control

var arena
var parts := {}
var text := {}
var health := ProgressBar.new()
var mana := ProgressBar.new()
var boss_bar := ProgressBar.new()
var party := VBoxContainer.new()
var spells := HBoxContainer.new()
var items := HBoxContainer.new()
var portrait_rect := TextureRect.new()
var portrait_id := ""
var spell_key := ""
var item_key := ""
var party_key := ""
var wave_info := Button.new()
var tactic_button: Button
var ready_button: Button
var skill_button: Button
var hold_button: Button
var hold_badge: Label
var summon_badge: Label
var aim_hint_panel := PanelContainer.new()
var level_choice_panel := PanelContainer.new()
var level_choice_box := HBoxContainer.new()
var level_choice_key := ""
var skill_tip_panel := PanelContainer.new()
var skill_tip_title := Label.new()
var skill_tip_rank := Label.new()
var skill_tip_kind := Label.new()
var skill_tip_desc := Label.new()
var skill_tip_meta := Label.new()
var skill_tip_state := Label.new()
var hovered_skill_id := ""
var hovered_skill_btn: Button = null
var skill_buttons := {}
var skill_slot_data := {}
var serif := preload("res://fonts/CormorantGaramond.ttf")

func reset_match() -> void:
	portrait_id = ""
	spell_key = ""
	item_key = ""
	party_key = ""
	level_choice_key = ""
	hovered_skill_id = ""
	hovered_skill_btn = null
	skill_buttons.clear()
	skill_slot_data.clear()
	skill_tip_panel.hide()
	aim_hint_panel.hide()
	level_choice_panel.hide()

static func style(fill: Color, edge: Color, radius := 4, border := 1) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = fill
	box.border_color = edge
	box.set_border_width_all(border)
	box.set_corner_radius_all(radius)
	return box

static func create_theme() -> Theme:
	var theme := Theme.new()
	theme.default_font = preload("res://fonts/Inter.ttf")
	theme.default_font_size = 15
	theme.set_stylebox("panel", "PanelContainer", style(Color("#162822f2"), Color("#afad895c")))
	theme.set_stylebox("panel", "Panel", style(Color("#152520f2"), Color("#afad895c")))
	for pair in [["normal", "#1f332b", "#a99b6f66"], ["hover", "#2f463b", "#cbb67d99"], ["pressed", "#3e523d", "#e3c991cc"], ["disabled", "#15231e", "#5b645344"]]:
		var button_style := style(Color(pair[1]), Color(pair[2]), 3, 1)
		button_style.content_margin_left = 10
		button_style.content_margin_right = 10
		button_style.content_margin_top = 5
		button_style.content_margin_bottom = 5
		theme.set_stylebox(pair[0], "Button", button_style)
	var line_normal := style(Color("#111e1b"), Color("#86947866"), 3, 1)
	line_normal.content_margin_left = 9
	line_normal.content_margin_right = 9
	line_normal.content_margin_top = 5
	line_normal.content_margin_bottom = 5
	theme.set_stylebox("normal", "LineEdit", line_normal)
	var line_focus := style(Color("#142420"), Color("#d6bd7acc"), 3, 1)
	line_focus.content_margin_left = 9
	line_focus.content_margin_right = 9
	line_focus.content_margin_top = 5
	line_focus.content_margin_bottom = 5
	theme.set_stylebox("focus", "LineEdit", line_focus)
	theme.set_color("font_color", "Label", Color("#f2eee0"))
	theme.set_color("font_color", "Button", Color("#eee9db"))
	theme.set_color("font_disabled_color", "Button", Color("#8a9588"))
	theme.set_color("font_color", "LineEdit", Color("#f2eee0"))
	theme.set_color("font_placeholder_color", "LineEdit", Color("#8d9c90"))
	return theme

func caption(parent: Control, key: String, font_size: int, color := Color("#edeade"), title := false) -> Label:
	var node := Label.new()
	node.mouse_filter = Control.MOUSE_FILTER_IGNORE
	node.add_theme_font_size_override("font_size", font_size)
	node.add_theme_color_override("font_color", color)
	if title:
		node.add_theme_font_override("font", serif)
	parent.add_child(node)
	text[key] = node
	return node

func _make_badge(parent: Control, txt: String, corner_bottom := true, right_align := false, tint := Color("#eee9db"), bg := Color("#0c1613d6")) -> Label:
	var lbl := Label.new()
	lbl.text = txt
	lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lbl.add_theme_font_size_override("font_size", 10)
	lbl.add_theme_color_override("font_color", tint)
	lbl.add_theme_stylebox_override("normal", style(bg, Color.TRANSPARENT, 2, 0))
	if corner_bottom and not right_align:
		lbl.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
		lbl.offset_left = 2
		lbl.offset_bottom = -2
	elif not corner_bottom and right_align:
		lbl.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
		lbl.offset_right = -2
		lbl.offset_top = 2
	elif corner_bottom and right_align:
		lbl.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT)
		lbl.offset_right = -2
		lbl.offset_bottom = -2
	else:
		lbl.set_anchors_and_offsets_preset(Control.PRESET_TOP_LEFT)
		lbl.offset_left = 2
		lbl.offset_top = 2
	parent.add_child(lbl)
	return lbl

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE

	# Top-left Wave card (auto-sizes & wraps waveName cleanly)
	var wave_panel := PanelContainer.new()
	parts.wave = wave_panel
	add_child(wave_panel)
	var wave_margin := MarginContainer.new()
	for side in ["left", "right"]:
		wave_margin.add_theme_constant_override("margin_" + side, 16)
	for side in ["top", "bottom"]:
		wave_margin.add_theme_constant_override("margin_" + side, 9)
	wave_panel.add_child(wave_margin)
	var wave_vbox := VBoxContainer.new()
	wave_vbox.add_theme_constant_override("separation", 2)
	wave_margin.add_child(wave_vbox)
	var phase_lbl := caption(wave_vbox, "phase", 10, Color("#ddbc7a"))
	phase_lbl.uppercase = true
	var wave_lbl := caption(wave_vbox, "wave", 25, Color("#f2eee0"), true)
	wave_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var goal_lbl := caption(wave_vbox, "goal", 12, Color("#c7cdbc"))
	goal_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	wave_panel.add_child(wave_info)
	wave_info.flat = true
	wave_info.focus_mode = Control.FOCUS_NONE
	wave_info.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	wave_info.tooltip_text = "Сведения о волне"
	wave_info.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	wave_info.pressed.connect(func(): arena.open_panel("Сведения о волне"))

	# Top-center Wave Countdown banner (visible during prep phase)
	var cd_panel := PanelContainer.new()
	parts.countdown = cd_panel
	cd_panel.add_theme_stylebox_override("panel", style(Color("#1a2f27f2"), Color("#d9be7bcc"), 6, 2))
	cd_panel.hide()
	add_child(cd_panel)
	var cd_margin := MarginContainer.new()
	for side in ["left", "right"]:
		cd_margin.add_theme_constant_override("margin_" + side, 18)
	for side in ["top", "bottom"]:
		cd_margin.add_theme_constant_override("margin_" + side, 7)
	cd_panel.add_child(cd_margin)
	var cd_vbox := VBoxContainer.new()
	cd_vbox.add_theme_constant_override("separation", 2)
	cd_margin.add_child(cd_vbox)
	var cd_main := caption(cd_vbox, "countdown_main", 22, Color("#f7e3a8"), true)
	cd_main.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var cd_sub := caption(cd_vbox, "countdown_sub", 12, Color("#c7d6cb"))
	cd_sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var cd_threat := caption(cd_vbox, "countdown_threat", 12, Color("#ffd18a"))
	cd_threat.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	cd_threat.hide()

	# Top-center Boss bar
	var boss_panel := PanelContainer.new()
	parts.bossbar = boss_panel
	boss_panel.hide()
	add_child(boss_panel)
	var boss_margin := MarginContainer.new()
	for side in ["left", "right"]:
		boss_margin.add_theme_constant_override("margin_" + side, 14)
	for side in ["top", "bottom"]:
		boss_margin.add_theme_constant_override("margin_" + side, 6)
	boss_panel.add_child(boss_margin)
	var boss_vbox := VBoxContainer.new()
	boss_vbox.add_theme_constant_override("separation", 4)
	boss_margin.add_child(boss_vbox)
	var boss_lbl := caption(boss_vbox, "boss", 12, Color("#ffd4a8"))
	boss_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	boss_bar.custom_minimum_size = Vector2(210, 8)
	boss_bar.show_percentage = false
	boss_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	boss_bar.add_theme_stylebox_override("background", style(Color("#121a19"), Color("#5f4c43")))
	boss_bar.add_theme_stylebox_override("fill", style(Color("#c96b57"), Color.TRANSPARENT, 2, 0))
	boss_vbox.add_child(boss_bar)

	# Top-right Wallet + action buttons
	var top_right := VBoxContainer.new()
	parts.top_right = top_right
	top_right.alignment = BoxContainer.ALIGNMENT_BEGIN
	top_right.add_theme_constant_override("separation", 8)
	top_right.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(top_right)

	var wallet := PanelContainer.new()
	parts.wallet = wallet
	top_right.add_child(wallet)
	var wallet_margin := MarginContainer.new()
	for side in ["left", "right"]:
		wallet_margin.add_theme_constant_override("margin_" + side, 10)
	for side in ["top", "bottom"]:
		wallet_margin.add_theme_constant_override("margin_" + side, 5)
	wallet.add_child(wallet_margin)
	var wallet_row := HBoxContainer.new()
	wallet_row.add_theme_constant_override("separation", 10)
	wallet_margin.add_child(wallet_row)
	var gold_lbl := caption(wallet_row, "gold", 16, Color("#e5c986"))
	gold_lbl.mouse_filter = Control.MOUSE_FILTER_STOP
	gold_lbl.tooltip_text = "Золото (◆) — даётся за убийство врагов и завершение волн. Тратится в лавке (B)."
	var souls_lbl := caption(wallet_row, "souls", 16, Color("#91d7ce"))
	souls_lbl.mouse_filter = Control.MOUSE_FILTER_STOP
	souls_lbl.tooltip_text = "Души (✧) — особая валюта. Даются за завершение волн, убийство боссов и победы в дуэлях. Тратьте их в Улучшениях (F8)."
	var help_btn: Button = arena.button(wallet_row, "?", func(): arena.open_panel("Управление"))
	help_btn.tooltip_text = "Управление и горячие клавиши"
	help_btn.custom_minimum_size = Vector2(28, 26)
	var menu_btn: Button = arena.button(wallet_row, "☰", func(): arena.open_panel("Меню"))
	menu_btn.tooltip_text = "Меню матча (Esc)"
	menu_btn.custom_minimum_size = Vector2(28, 26)

	var right_btns := HBoxContainer.new()
	right_btns.alignment = BoxContainer.ALIGNMENT_END
	right_btns.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top_right.add_child(right_btns)
	ready_button = arena.button(right_btns, "Готов к волне", func(): arena.order("skip"))
	ready_button.add_theme_color_override("font_color", Color("#e3d09d"))
	var tactic_row := HBoxContainer.new()
	tactic_row.alignment = BoxContainer.ALIGNMENT_END
	tactic_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top_right.add_child(tactic_row)
	tactic_button = arena.button(tactic_row, "Тактик · область ИИ", func(): arena.open_panel("Тактик"))
	tactic_button.hide()

	# Left Party column
	party.add_theme_constant_override("separation", 4)
	party.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(party)

	# Aim hint banner above bottom bar
	aim_hint_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	aim_hint_panel.add_theme_stylebox_override("panel", style(Color("#15231ee8"), Color("#ccb47788")))
	var hint_margin := MarginContainer.new()
	for side in ["left", "right"]:
		hint_margin.add_theme_constant_override("margin_" + side, 12)
	for side in ["top", "bottom"]:
		hint_margin.add_theme_constant_override("margin_" + side, 5)
	aim_hint_panel.add_child(hint_margin)
	var aim_lbl := caption(hint_margin, "aimhint", 12, Color("#eee3c5"))
	aim_lbl.autowrap_mode = TextServer.AUTOWRAP_OFF
	aim_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	aim_hint_panel.hide()
	add_child(aim_hint_panel)

	# Inline non-blocking level-up choice prompt (e.g. Latfullin level 2 W vs E)
	level_choice_panel.add_theme_stylebox_override("panel", style(Color("#182b24f4"), Color("#e0c478cc"), 5, 1))
	var lc_margin := MarginContainer.new()
	for side in ["left", "right"]:
		lc_margin.add_theme_constant_override("margin_" + side, 10)
	for side in ["top", "bottom"]:
		lc_margin.add_theme_constant_override("margin_" + side, 5)
	level_choice_panel.add_child(lc_margin)
	level_choice_box.add_theme_constant_override("separation", 8)
	lc_margin.add_child(level_choice_box)
	level_choice_panel.hide()
	add_child(level_choice_panel)

	# Rich hover tooltip card for learned skills
	skill_tip_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	skill_tip_panel.z_index = 20
	skill_tip_panel.add_theme_stylebox_override("panel", style(Color("#101d1af5"), Color("#d6bd7acc"), 5, 1))
	var tip_margin := MarginContainer.new()
	tip_margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	for side in ["left", "right"]:
		tip_margin.add_theme_constant_override("margin_" + side, 12)
	for side in ["top", "bottom"]:
		tip_margin.add_theme_constant_override("margin_" + side, 9)
	skill_tip_panel.add_child(tip_margin)
	var tip_col := VBoxContainer.new()
	tip_col.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tip_col.add_theme_constant_override("separation", 4)
	tip_margin.add_child(tip_col)
	var tip_head := HBoxContainer.new()
	tip_head.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tip_head.add_theme_constant_override("separation", 8)
	tip_col.add_child(tip_head)
	skill_tip_title.mouse_filter = Control.MOUSE_FILTER_IGNORE
	skill_tip_title.add_theme_font_override("font", serif)
	skill_tip_title.add_theme_font_size_override("font_size", 18)
	skill_tip_title.add_theme_color_override("font_color", Color("#f4efe0"))
	skill_tip_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tip_head.add_child(skill_tip_title)
	skill_tip_rank.mouse_filter = Control.MOUSE_FILTER_IGNORE
	skill_tip_rank.add_theme_font_size_override("font_size", 11)
	skill_tip_rank.add_theme_color_override("font_color", Color("#ddbc7a"))
	tip_head.add_child(skill_tip_rank)
	skill_tip_kind.mouse_filter = Control.MOUSE_FILTER_IGNORE
	skill_tip_kind.add_theme_font_size_override("font_size", 10)
	tip_col.add_child(skill_tip_kind)
	skill_tip_desc.mouse_filter = Control.MOUSE_FILTER_IGNORE
	skill_tip_desc.add_theme_font_size_override("font_size", 12)
	skill_tip_desc.add_theme_color_override("font_color", Color("#d6dfd2"))
	skill_tip_desc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	skill_tip_desc.custom_minimum_size = Vector2(310, 0)
	tip_col.add_child(skill_tip_desc)
	skill_tip_meta.mouse_filter = Control.MOUSE_FILTER_IGNORE
	skill_tip_meta.add_theme_font_size_override("font_size", 11)
	skill_tip_meta.add_theme_color_override("font_color", Color("#b8c9bc"))
	tip_col.add_child(skill_tip_meta)
	skill_tip_state.mouse_filter = Control.MOUSE_FILTER_IGNORE
	skill_tip_state.add_theme_font_size_override("font_size", 11)
	tip_col.add_child(skill_tip_state)
	skill_tip_panel.hide()
	add_child(skill_tip_panel)

	# Bottom Console (4 responsive blocks inside HBoxContainer)
	var bottom := HBoxContainer.new()
	parts.bottom = bottom
	bottom.add_theme_constant_override("separation", 5)
	add_child(bottom)

	# 1. Vitals block (Portrait + Name/Level + HP/MP + Stats)
	var vitals := PanelContainer.new()
	parts.vitals = vitals
	vitals.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vitals.size_flags_stretch_ratio = 1.15
	bottom.add_child(vitals)
	var vitals_margin := MarginContainer.new()
	for side in ["left", "right", "top", "bottom"]:
		vitals_margin.add_theme_constant_override("margin_" + side, 8)
	vitals.add_child(vitals_margin)
	var vitals_row := HBoxContainer.new()
	vitals_row.add_theme_constant_override("separation", 9)
	vitals_margin.add_child(vitals_row)
	portrait_rect.custom_minimum_size = Vector2(64, 64)
	portrait_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	portrait_rect.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	portrait_rect.mouse_filter = Control.MOUSE_FILTER_STOP
	portrait_rect.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	portrait_rect.tooltip_text = "Вернуться к герою (F1)"
	portrait_rect.gui_input.connect(func(ev: InputEvent):
		if ev is InputEventMouseButton and ev.pressed and ev.button_index == MOUSE_BUTTON_LEFT:
			arena.world.center_on_hero())
	vitals_row.add_child(portrait_rect)
	var vitals_col := VBoxContainer.new()
	vitals_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vitals_col.add_theme_constant_override("separation", 3)
	vitals_row.add_child(vitals_col)
	var name_row := HBoxContainer.new()
	name_row.add_theme_constant_override("separation", 6)
	vitals_col.add_child(name_row)
	caption(name_row, "level", 13, Color("#ddbc7a"))
	var hero_lbl := caption(name_row, "name", 21, Color("#f2eee0"), true)
	hero_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hero_lbl.clip_text = true
	for progress in [health, mana]:
		vitals_col.add_child(progress)
		progress.custom_minimum_size = Vector2(0, 18 if progress == health else 15)
		progress.show_percentage = false
		progress.mouse_filter = Control.MOUSE_FILTER_IGNORE
		progress.add_theme_stylebox_override("background", style(Color("#0d1b19"), Color("#53614c"), 2, 1))
		progress.add_theme_stylebox_override("fill", style(Color("#559969") if progress == health else Color("#528bad"), Color.TRANSPARENT, 2, 0))
		var value := caption(progress, "hp" if progress == health else "mp", 11, Color.WHITE)
		value.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		value.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		value.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	var stats_lbl := caption(vitals_col, "stats", 12, Color("#d4ded0"))
	stats_lbl.clip_text = true

	# 2. Actions block (Abilities + quick attack/orders)
	var actions := PanelContainer.new()
	parts.actions = actions
	actions.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	actions.size_flags_stretch_ratio = 1.45
	bottom.add_child(actions)
	var act_margin := MarginContainer.new()
	for side in ["left", "right", "top", "bottom"]:
		act_margin.add_theme_constant_override("margin_" + side, 8)
	actions.add_child(act_margin)
	var act_col := VBoxContainer.new()
	act_col.add_theme_constant_override("separation", 5)
	act_margin.add_child(act_col)
	var act_head := HBoxContainer.new()
	act_head.add_theme_constant_override("separation", 6)
	act_col.add_child(act_head)
	var sp_title := caption(act_head, "sp_title", 11, Color("#b8c2ad"))
	sp_title.text = "Способности"
	skill_button = arena.button(act_head, "Навыки K", func(): arena.open_panel("Навыки"))
	skill_button.flat = true
	skill_button.add_theme_font_size_override("font_size", 11)
	skill_button.add_theme_color_override("font_color", Color("#ddbc7a"))
	hold_badge = caption(act_head, "hold_badge", 10, Color("#7ef5e2"))
	hold_badge.text = "H · УДЕРЖАНИЕ"
	hold_badge.hide()
	summon_badge = caption(act_head, "summon_badge", 10, Color("#b6e6d8"))
	summon_badge.hide()
	var orders_row := HBoxContainer.new()
	orders_row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	orders_row.alignment = BoxContainer.ALIGNMENT_END
	orders_row.add_theme_constant_override("separation", 3)
	act_head.add_child(orders_row)
	for ord_spec in [["⚔ A", "Атака с движением (A + ЛКМ) · ПКМ по врагу атакует напрямую", func(): arena.begin_aim("attackMove")], ["M", "Только движение (M + ЛКМ или Alt + ПКМ) · идти в точку, не ломая бочки и не атакуя врагов", func(): arena.begin_aim("moveOnly")], ["S", "Стоп (S)", func(): arena.group_order("stop", {}, false)], ["H", "Держать позицию (H)", func(): arena.group_order("hold", {}, false)], ["P", "Патруль (P + ЛКМ)", func(): arena.begin_aim("patrol")]]:
		var ob: Button = arena.button(orders_row, ord_spec[0], ord_spec[2])
		ob.tooltip_text = ord_spec[1]
		ob.add_theme_font_size_override("font_size", 10)
		var ost := style(Color("#1b2e26"), Color("#7d8b6f55"), 2, 1)
		ost.content_margin_left = 5
		ost.content_margin_right = 5
		ost.content_margin_top = 1
		ost.content_margin_bottom = 1
		ob.add_theme_stylebox_override("normal", ost)
		if ord_spec[0] == "H":
			hold_button = ob
	spells.add_theme_constant_override("separation", 4)
	act_col.add_child(spells)

	# 3. Inventory block
	var inventory := PanelContainer.new()
	parts.inventory = inventory
	inventory.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	inventory.size_flags_stretch_ratio = 1.15
	bottom.add_child(inventory)
	var inv_margin := MarginContainer.new()
	for side in ["left", "right", "top", "bottom"]:
		inv_margin.add_theme_constant_override("margin_" + side, 8)
	inventory.add_child(inv_margin)
	var inv_col := VBoxContainer.new()
	inv_col.add_theme_constant_override("separation", 5)
	inv_margin.add_child(inv_col)
	var inv_head := HBoxContainer.new()
	inv_head.add_theme_constant_override("separation", 6)
	inv_col.add_child(inv_head)
	var inv_title := caption(inv_head, "inv_title", 11, Color("#b8c2ad"))
	inv_title.text = "Предметы"
	var bag: Button = arena.button(inv_head, "Инвентарь", func(): arena.open_panel("Рюкзак"))
	bag.flat = true
	bag.add_theme_font_size_override("font_size", 11)
	bag.add_theme_color_override("font_color", Color("#ddbc7a"))
	items.add_theme_constant_override("separation", 4)
	inv_col.add_child(items)

	# 4. Utility buttons
	var utility := VBoxContainer.new()
	parts.utility = utility
	utility.add_theme_constant_override("separation", 4)
	utility.custom_minimum_size = Vector2(124, 0)
	bottom.add_child(utility)
	for pair in [["Лавка   B", "Лавки"], ["Улучшения   F8", "Исследования"]]:
		var b: Button = arena.button(utility, pair[0], func(): arena.open_panel(pair[1]))
		b.add_theme_font_size_override("font_size", 13)
		b.clip_text = true
		b.size_flags_vertical = Control.SIZE_EXPAND_FILL

	resized.connect(layout)
	layout.call_deferred()

func layout() -> void:
	if size.x <= 0 or size.y <= 0:
		return
	var compact := size.y <= 720 or size.x <= 1040
	var pad := 14.0 if compact else 22.0

	# Wave card top-left
	parts.wave.position = Vector2(pad, 16)
	parts.wave.custom_minimum_size = Vector2(minf(310, size.x * 0.30), 0)
	parts.wave.size = Vector2(minf(360, size.x * 0.34), parts.wave.get_combined_minimum_size().y)

	# Wallet + ready + tactician top-right
	parts.top_right.size = parts.top_right.get_combined_minimum_size()
	parts.top_right.position = Vector2(size.x - parts.top_right.size.x - pad, 16)

	# Countdown & Boss bar top-center (drop slightly if narrow viewport would crowd side panels)
	for center_panel: Control in [parts.countdown, parts.bossbar]:
		center_panel.size = center_panel.get_combined_minimum_size()
		var cx: float = (size.x - center_panel.size.x) * 0.5
		var overlaps_left: bool = cx < parts.wave.position.x + parts.wave.size.x + 10.0
		var overlaps_right: bool = cx + center_panel.size.x > parts.top_right.position.x - 10.0
		var cy: float = 16.0 if not (overlaps_left or overlaps_right) else maxf(parts.wave.position.y + parts.wave.size.y, parts.top_right.position.y + parts.top_right.size.y) + 8.0
		center_panel.position = Vector2(cx, cy)

	# Party below wave card
	var wave_bottom: float = parts.wave.position.y + parts.wave.size.y + 10.0
	party.position = Vector2(pad, wave_bottom)
	party.custom_minimum_size = Vector2(132 if compact else 164, 0)
	party.size.x = 132 if compact else 164

	# Bottom bar centered and strictly bounded within viewport
	var max_w := minf(1240.0, size.x - pad * 2.0)
	parts.utility.custom_minimum_size.x = 128 if compact else 144
	parts.bottom.custom_minimum_size = Vector2(max_w, 0)
	var min_h := maxf(102.0 if compact else 116.0, parts.bottom.get_combined_minimum_size().y)
	parts.bottom.size = Vector2(max_w, min_h)
	parts.bottom.position = Vector2((size.x - max_w) * 0.5, size.y - min_h - 12.0)

	# Aim hint right above bottom bar
	aim_hint_panel.custom_minimum_size = Vector2.ZERO
	aim_hint_panel.reset_size()
	var hint_size := aim_hint_panel.get_combined_minimum_size()
	hint_size.x = minf(hint_size.x, size.x - 32.0)
	aim_hint_panel.size = hint_size
	aim_hint_panel.position = Vector2((size.x - hint_size.x) * 0.5, parts.bottom.position.y - hint_size.y - 8.0)

	# Level-up inline choice prompt above bottom bar (stacked above aim hint if both visible)
	if level_choice_panel.visible:
		level_choice_panel.custom_minimum_size = Vector2.ZERO
		level_choice_panel.reset_size()
		var lc_size := level_choice_panel.get_combined_minimum_size()
		lc_size.x = minf(lc_size.x, size.x - 32.0)
		level_choice_panel.size = lc_size
		var lc_bottom: float = aim_hint_panel.position.y - 6.0 if aim_hint_panel.visible else parts.bottom.position.y - 8.0
		level_choice_panel.position = Vector2((size.x - lc_size.x) * 0.5, lc_bottom - lc_size.y)
	if skill_tip_panel.visible:
		_position_skill_tooltip()

func show_skill_tooltip(skill: Dictionary, anchor: Button, cur_mp: float, cur_hp := 0.0) -> void:
	hovered_skill_id = str(skill.get("id", ""))
	hovered_skill_btn = anchor
	var is_passive := bool(skill.get("passive", false))
	var rank := int(skill.get("l", 0))
	var max_lv := int(skill.get("max", 3))
	var req_lv := int(skill.get("req", 1))
	var can_learn := bool(skill.get("can_learn", false))
	skill_tip_panel.add_theme_stylebox_override("panel", style(Color("#101b24f6") if is_passive else Color("#101d1af6"), Color("#7aa8cccc") if is_passive else Color("#d6bd7acc"), 5, 1))
	skill_tip_title.text = str(skill.get("name", ""))
	if rank > 0:
		skill_tip_rank.text = "Ранг %d / %d" % [rank, max_lv] if max_lv > 0 else "Ранг %d" % rank
		skill_tip_rank.show()
	else:
		skill_tip_rank.text = "Не изучено · ур. %d" % req_lv
		skill_tip_rank.show()
	if is_passive:
		skill_tip_kind.text = "ПАССИВНАЯ СПОСОБНОСТЬ"
		skill_tip_kind.add_theme_color_override("font_color", Color("#8ec5eb"))
	else:
		var hk := str(skill.get("key", "")).strip_edges()
		skill_tip_kind.text = "АКТИВНАЯ СПОСОБНОСТЬ · клавиша %s" % hk if not hk.is_empty() else "АКТИВНАЯ СПОСОБНОСТЬ"
		skill_tip_kind.add_theme_color_override("font_color", Color("#e5c986"))
	var desc_txt := str(skill.get("desc", "")).strip_edges()
	skill_tip_desc.text = desc_txt if not desc_txt.is_empty() else "Описание отсутствует."
	var meta_parts := PackedStringArray()
	var mp_cost := int(skill.get("mp", 0))
	if not is_passive and mp_cost > 0:
		meta_parts.append("Мана %d" % mp_cost)
	var hp_pct := float(skill.get("hpCostPct", 0.0))
	if hp_pct > 0.0 and cur_hp > 0.0:
		meta_parts.append("Цена %d HP (10%% тек.)" % maxi(1, int(round(cur_hp * hp_pct))))
	var cool := float(skill.get("cooldown", 0))
	if cool > 0.0:
		meta_parts.append("Перезарядка %s с" % str(int(cool) if is_equal_approx(cool, roundf(cool)) else snappedf(cool, 0.1)))
	if not is_passive:
		var rng := int(skill.get("range", 0))
		meta_parts.append("Мгновенная" if rng <= 0 else "Дальность %d" % rng)
	skill_tip_meta.text = "  ·  ".join(meta_parts)
	skill_tip_meta.visible = not meta_parts.is_empty()

	var cd_left := float(skill.get("cd", 0))
	if rank <= 0:
		if can_learn:
			var hk_l := str(skill.get("key", "")).strip_edges()
			skill_tip_state.text = "Нажмите «+» или Ctrl+%s для изучения" % hk_l if not hk_l.is_empty() else "Нажмите «+» для изучения"
			skill_tip_state.add_theme_color_override("font_color", Color("#ffe082"))
		else:
			skill_tip_state.text = "Откроется на %d уровне героя" % req_lv
			skill_tip_state.add_theme_color_override("font_color", Color("#9aa8a0"))
		skill_tip_state.show()
	elif cd_left > 0.1:
		skill_tip_state.text = "Перезарядка: ещё %d с" % ceili(cd_left)
		skill_tip_state.add_theme_color_override("font_color", Color("#f09a7a"))
		skill_tip_state.show()
	elif is_passive and cool > 0.0:
		skill_tip_state.text = "Готово к срабатыванию"
		skill_tip_state.add_theme_color_override("font_color", Color("#79e8a4"))
		skill_tip_state.show()
	elif not is_passive and cur_mp < float(mp_cost):
		skill_tip_state.text = "Недостаточно маны (%d / %d)" % [int(cur_mp), mp_cost]
		skill_tip_state.add_theme_color_override("font_color", Color("#7eb8e8"))
		skill_tip_state.show()
	elif can_learn:
		var hk_u := str(skill.get("key", "")).strip_edges()
		skill_tip_state.text = "Доступно улучшение: «+» или Ctrl+%s" % hk_u if not hk_u.is_empty() else "Доступно улучшение («+»)"
		skill_tip_state.add_theme_color_override("font_color", Color("#ffe082"))
		skill_tip_state.show()
	else:
		skill_tip_state.hide()
	skill_tip_panel.show()
	_position_skill_tooltip()
	_position_skill_tooltip.call_deferred()

func hide_skill_tooltip() -> void:
	hovered_skill_id = ""
	hovered_skill_btn = null
	skill_tip_panel.hide()

func _position_skill_tooltip() -> void:
	if not skill_tip_panel.visible or size.x <= 0 or size.y <= 0:
		return
	var max_tip_w := minf(360.0, size.x - 24.0)
	skill_tip_desc.custom_minimum_size = Vector2(max_tip_w - 24.0, 0)
	skill_tip_panel.custom_minimum_size = Vector2.ZERO
	skill_tip_panel.reset_size()
	var tip_size := skill_tip_panel.get_combined_minimum_size()
	tip_size.x = minf(maxf(tip_size.x, 220.0), max_tip_w)
	skill_tip_panel.size = tip_size
	var anchor_center_x := size.x * 0.5
	if is_instance_valid(hovered_skill_btn) and hovered_skill_btn.is_inside_tree():
		var r := hovered_skill_btn.get_global_rect()
		anchor_center_x = r.position.x + r.size.x * 0.5
	var base_top: float = aim_hint_panel.position.y if aim_hint_panel.visible else parts.bottom.position.y
	var x := clampf(anchor_center_x - tip_size.x * 0.5, 12.0, size.x - tip_size.x - 12.0)
	var y := maxf(12.0, base_top - tip_size.y - 10.0)
	skill_tip_panel.position = Vector2(x, y)

func update_snapshot(state: Dictionary, p: Dictionary) -> void:
	if not p.has("uid"):
		return
	var hero_id_str: String = str(p.get("hero", ""))
	if hero_id_str != portrait_id and not hero_id_str.is_empty():
		portrait_id = hero_id_str
		var hdef: Dictionary = arena.hero_by_id.get(hero_id_str, {})
		var pfile = hdef.get("portrait")
		arena.media.set_portrait(portrait_rect, pfile if pfile is String else arena.portrait_path(hero_id_str))

	text.name.text = arena.hero_name(hero_id_str)
	text.level.text = "Ур. %d" % p.level
	var atk_range := int(p.get("range", arena.hero_by_id.get(hero_id_str, {}).get("range", 100)))
	text.stats.text = "Герой пал" if p.get("dead", false) else "Атака %d · Броня %d · Дальн. %d" % [p.atk, p.armor, atk_range]
	var phase_title: String = {"prep": "ПОДГОТОВКА", "battle": "ВОЛНА", "duel": "ДУЭЛЬ"}.get(state.phase, "ИТОГИ")
	text.phase.text = "%s · %d / 30" % [phase_title, int(state.wave)]
	text.wave.text = "Волна %d · %s" % [int(state.wave), str(state.waveName)]

	var left_sec := maxi(0, int(state.left))
	if state.phase == "prep":
		parts.countdown.show()
		var mins := left_sec / 60
		var secs := left_sec % 60
		text.countdown_main.text = "Волна %d через %d:%02d" % [int(state.wave), mins, secs]
		text.countdown_main.add_theme_color_override("font_color", Color("#ff9c66") if left_sec <= 8 else Color("#f7e3a8"))
		text.countdown_sub.text = "Вы готовы — ожидание остальных" if p.ready else "Подготовка · Пробел — начать раньше"
		var rmap: Dictionary = state.get("rules", {})
		var has_mages := bool(rmap.get("mages", true))
		var barrel_rule := int(rmap.get("barrels", 2))
		var threat_msg := ""
		if int(state.wave) == 1 and has_mages and barrel_rule != 3:
			threat_msg = "Проход сдержит стаю. Маги достают через бочки"
		elif left_sec <= 8:
			var tags := PackedStringArray()
			if has_mages:
				tags.append("дальние маги")
			if int(state.wave) % 5 == 0:
				tags.append("мегабосс")
			if barrel_rule == 3:
				tags.append("без защитных бочек")
			elif barrel_rule == 1:
				tags.append("враги ломают бочки")
			if not tags.is_empty():
				threat_msg = "Скоро волна · " + ", ".join(tags)
		text.countdown_threat.text = threat_msg
		text.countdown_threat.visible = not threat_msg.is_empty()
	else:
		parts.countdown.hide()
		text.countdown_threat.hide()

	var goal := "%d с · Алтари %d" % [int(state.left), int(state.altars)] if state.phase == "prep" else "Врагов %d · Алтари %d" % [int(state.remaining), int(state.altars)]
	if int(state.wave) == 26 and state.phase == "battle" and state.get("portals") is Array:
		var closed := 0
		for pt in state.portals:
			if pt.closed:
				closed += 1
		goal = "Подтолкните глыбы к порталам · %d / 3" % closed
	elif state.get("safeZone") is Dictionary:
		goal = "Кладбище · перейдите в зелёный сектор"
	elif state.get("pulses"):
		goal = "Аскерус · уклоняйтесь от волн"
	if state.get("clans") is Array:
		goal += " · Свет %d / Тьма %d" % [int(state.clans[0]), int(state.clans[1])]
	text.goal.text = goal

	text.gold.text = "◆ %d" % int(p.gold)
	text.souls.text = "✧ %d" % int(p.souls)
	tactic_button.visible = not arena.tactician.is_empty()
	ready_button.visible = state.phase == "prep"
	ready_button.disabled = p.ready
	ready_button.text = "Вы готовы" if p.ready else "Готов к волне  ␣"

	# Boss bar
	var top_boss: Dictionary = {}
	for u in state.get("units", []):
		if u.get("boss", false) and int(u.get("p", 0)) >= 8 and not u.get("dead", false):
			if top_boss.is_empty() or float(u.get("m", 0)) > float(top_boss.get("m", 0)):
				top_boss = u
	if not top_boss.is_empty() and state.phase == "battle":
		parts.bossbar.show()
		var bname: String = arena.hero_name(top_boss.t) if arena.hero_by_id.has(top_boss.t) else str(state.waveName)
		text.boss.text = "%s · %d / %d" % [bname, int(top_boss.h), int(top_boss.m)]
		boss_bar.max_value = maxf(1.0, float(top_boss.m))
		boss_bar.value = float(top_boss.h)
	else:
		parts.bossbar.hide()

	for pair in [[health, "hp", "hpMax"], [mana, "mp", "mpMax"]]:
		pair[0].max_value = maxf(1.0, float(p[pair[2]]))
		pair[0].value = float(p[pair[1]])
		text[pair[1]].text = "%d / %d" % [int(p[pair[1]]), int(p[pair[2]])]
	skill_button.text = "Изучить +%d" % int(p.points) if int(p.points) > 0 else "Навыки K"

	var actor: Dictionary = arena.world.rows.get(arena.world.selected.front(), {}) if not arena.world.selected.is_empty() else {}
	var has_control := actor.get("control") is Dictionary
	var is_holding := bool(actor.get("hold", false)) if has_control else bool(p.get("hold", false))
	if is_instance_valid(hold_button):
		var h_st := style(Color("#1f4d43") if is_holding else Color("#1b2e26"), Color("#7ef5e2") if is_holding else Color("#7d8b6f55"), 2, 2 if is_holding else 1)
		h_st.content_margin_left = 5
		h_st.content_margin_right = 5
		h_st.content_margin_top = 1
		h_st.content_margin_bottom = 1
		hold_button.add_theme_stylebox_override("normal", h_st)
		hold_button.add_theme_color_override("font_color", Color("#9effef") if is_holding else Color("#eee9db"))
		hold_button.tooltip_text = "Удержание позиции АКТИВНО (H) · атака без погони, навыки без подхода" if is_holding else "Держать позицию (H)"
	hold_badge.visible = is_holding

	# Sibagat (H00R) active summons counter + remaining TTL
	if hero_id_str == "H00R" and not has_control:
		var pigeons := 0
		var pigeon_ttl := 0
		var orderlies := 0
		var orderly_ttl := 0
		for u in state.get("units", []):
			if int(u.get("p", -1)) == arena.me and not u.get("dead", false):
				var f := str(u.get("form", ""))
				if f == "bio_pigeon":
					pigeons += 1
					pigeon_ttl = maxi(pigeon_ttl, ceili(float(u.get("ttl", 0))))
				elif f == "sanitar":
					orderlies += 1
					orderly_ttl = maxi(orderly_ttl, ceili(float(u.get("ttl", 0))))
		var sparts := PackedStringArray()
		if pigeons > 0:
			sparts.append("Голуби %d (%dс)" % [pigeons, pigeon_ttl])
		if orderlies > 0:
			sparts.append("Санитары %d (%dс)" % [orderlies, orderly_ttl])
		summon_badge.text = " · ".join(sparts)
		summon_badge.visible = not sparts.is_empty()
	else:
		summon_badge.hide()

	var cur_mp := float(actor.control.mp if has_control else p.mp)
	var cur_hp := float(p.get("hp", 0))
	var display_slots: Array = []
	if has_control:
		for s in actor.control.skills:
			var sc: Dictionary = s.duplicate()
			sc["learned"] = true
			sc["can_learn"] = false
			display_slots.append(sc)
	else:
		var learned_map := {}
		for s in p.get("skills", []):
			learned_map[str(s.id)] = s
		var learn_map := {}
		var learn_order: Array = []
		for lrow in p.get("learn", []):
			var lid := str(lrow.id)
			learn_map[lid] = lrow
			learn_order.append(lid)
		var cat_map := {}
		var cat_order: Array = []
		for cs in arena.hero_by_id.get(hero_id_str, {}).get("skills", []):
			var cid := str(cs.id)
			cat_map[cid] = cs
			cat_order.append(cid)
		var slot_ids: Array = []
		var primary_order: Array = learn_order if not learn_order.is_empty() else cat_order
		for lid in primary_order:
			if lid not in slot_ids:
				slot_ids.append(lid)
		for s in p.get("skills", []):
			var sid := str(s.id)
			if sid not in slot_ids:
				slot_ids.append(sid)
		var fallback_keys := ["Q", "W", "E", "R", "D"]
		var hero_points := int(p.get("points", 0))
		var hero_lv := int(p.get("level", 1))
		for idx in slot_ids.size():
			var sid: String = slot_ids[idx]
			var ls: Dictionary = learned_map.get(sid, {})
			var lr: Dictionary = learn_map.get(sid, {})
			var cs: Dictionary = cat_map.get(sid, {})
			var is_attr_bonus := sid == "A001"
			var is_learned := not ls.is_empty()
			var lv := int(ls.get("l", lr.get("level", 0)))
			var req := int(lr.get("req", cs.get("req", 1)))
			var max_lv := int(lr.get("max", cs.get("max", 3)))
			var is_passive := bool(ls.get("passive", lr.get("passive", cs.get("passive", false))))
			var hk := str(ls.get("key", lr.get("key", cs.get("key", "")))).strip_edges()
			if hk.is_empty() and idx < 4 and not is_attr_bonus:
				hk = fallback_keys[idx]
			var can_learn := hero_points > 0 and hero_lv >= req and lv < max_lv and not lr.is_empty()
			var merged := {
				"id": sid,
				"name": str(ls.get("name", cs.get("name", "+ Характеристики" if is_attr_bonus else sid))),
				"desc": str(ls.get("desc", cs.get("desc", "+2 ко всем характеристикам" if is_attr_bonus else ""))),
				"l": lv,
				"req": req,
				"max": max_lv,
				"passive": is_passive or is_attr_bonus,
				"attr_bonus": is_attr_bonus,
				"key": hk,
				"mp": int(ls.get("mp", cs.get("mp", 0))),
				"cooldown": float(ls.get("cooldown", cs.get("cooldown", 0))),
				"cd": float(ls.get("cd", 0)),
				"range": float(ls.get("range", 0)),
				"area": float(ls.get("area", 0)),
				"order": str(ls.get("order", "")),
				"direction": bool(ls.get("direction", false)),
				"point": ls.get("point", null),
				"modIcon": ls.get("modIcon", cs.get("modIcon", null)),
				"hpCostPct": float(ls.get("hpCostPct", 0.1 if sid == "A06I" else 0.0)),
				"learned": is_learned,
				"can_learn": can_learn,
				"raw": ls,
			}
			display_slots.append(merged)

	# Latfullin (H024) Level 2 non-blocking choice prompt: W (blind) vs E (cheat death)
	var show_ln_choice := false
	if hero_id_str == "H024" and not has_control and int(p.get("level", 1)) >= 2 and int(p.get("points", 0)) > 0 and not p.get("dead", false):
		var ln2_lv := 0
		var ln3_lv := 0
		for lr in p.get("learn", []):
			if str(lr.id) == "LN02":
				ln2_lv = int(lr.level)
			elif str(lr.id) == "LN03":
				ln3_lv = int(lr.level)
		if ln2_lv == 0 and ln3_lv == 0:
			show_ln_choice = true
	var next_lc_key := "LN23" if show_ln_choice else ""
	if next_lc_key != level_choice_key:
		level_choice_key = next_lc_key
		arena.clear(level_choice_box)
		if show_ln_choice:
			var lcap := Label.new()
			lcap.text = "Очко навыка (ур. 2):"
			lcap.add_theme_font_size_override("font_size", 11)
			lcap.add_theme_color_override("font_color", Color("#e5c986"))
			level_choice_box.add_child(lcap)
			var bw: Button = arena.button(level_choice_box, "W · ослепить группу", func(): arena.order("learn", {"id": "LN02"}))
			bw.add_theme_font_size_override("font_size", 11)
			bw.add_theme_stylebox_override("normal", style(Color("#243d32"), Color("#c9b378"), 3, 1))
			var be: Button = arena.button(level_choice_box, "E · пережить смертельный удар", func(): arena.order("learn", {"id": "LN03"}))
			be.add_theme_font_size_override("font_size", 11)
			be.add_theme_stylebox_override("normal", style(Color("#1b3440"), Color("#78e39e"), 3, 1))
	level_choice_panel.visible = show_ln_choice

	# Aim / unit status banner (spectate ONLY when someone is alive to watch!)
	var hint_msg := ""
	if arena.aim == "attackMove":
		hint_msg = "A · Атака с движением   ·   ЛКМ — цель   ·   ПКМ / Esc — отмена"
	elif arena.aim == "moveOnly":
		hint_msg = "M · Только движение   ·   ЛКМ — точка (не ломает бочки)   ·   ПКМ / Esc — отмена"
	elif arena.aim == "patrol":
		hint_msg = "P · Патруль   ·   ЛКМ — точка   ·   ПКМ / Esc — отмена"
	elif arena.aim == "cast":
		var sk: Dictionary = arena.aimed_skill()
		var sk_prefix := ("%s · %s" % [str(sk.get("key", "")), str(sk.get("name", "Способность"))]).strip_edges() if not sk.is_empty() else "Способность"
		var sk_action := "ЛКМ — направление" if sk.get("direction", false) else ("ЛКМ по союзнику" if str(sk.get("targetFilter", "")) == "ally" else ("ЛКМ по цели" if sk.get("point") != null and int(sk.get("point")) == 1 else "ЛКМ — применить"))
		var hp_note := "  ·  -10% тек. HP" if float(sk.get("hpCostPct", 0.0)) > 0.0 else ""
		hint_msg = "%s%s   ·   %s   ·   ПКМ / Esc — отмена" % [sk_prefix, hp_note, sk_action]
	elif arena.aim == "use":
		var item_name := "Предмет"
		if arena.aimed_slot >= 0 and arena.aimed_slot < p.inv.size() and p.inv[arena.aimed_slot] is Dictionary:
			item_name = str(arena.catalog.get("items", {}).get(p.inv[arena.aimed_slot].id, {}).get("name", "Предмет"))
		hint_msg = "%d · %s   ·   ЛКМ — применить   ·   ПКМ / Esc — отмена" % [arena.aimed_slot + 1, item_name]
	elif p.get("dead", false) and not state.get("result"):
		var has_living_ally := false
		for seat in state.get("players", []):
			if int(seat.get("uid", -1)) != int(p.get("uid", -2)) and not seat.get("dead", false):
				has_living_ally = true
				break
		if has_living_ally:
			hint_msg = "Герой пал · наблюдение за отрядом"
		elif int(state.get("altars", 0)) > 0:
			hint_msg = "Герой пал · возрождение у алтаря…"
	elif has_control:
		var ttl_s := ceili(float(actor.get("ttl", 0.0)))
		hint_msg = "%s%s · F1 — вернуться к герою" % [str(actor.control.name), (" (%d с)" % ttl_s) if ttl_s > 0 else ""]
	aim_hint_panel.visible = not hint_msg.is_empty()
	if not hint_msg.is_empty():
		text.aimhint.text = hint_msg

	var sq_size := Vector2(44, 44) if size.y <= 720 or size.x <= 1040 else Vector2(50, 50)
	var key: String = str(sq_size.x) + "|" + str(arena.aim) + "|" + str(arena.cast_id) + "|" + str(has_control) + "|"
	for skill in display_slots:
		key += str([skill.id, skill.l, skill.learned, skill.can_learn, skill.passive, ceili(skill.cd), cur_mp >= skill.mp, int(cur_hp * skill.get("hpCostPct", 0.0))])
	if key != spell_key or spells.get_child_count() == 0:
		spell_key = key
		skill_buttons.clear()
		skill_slot_data.clear()
		arena.clear(spells)
		for skill in display_slots:
			var sid := str(skill.id)
			var is_passive := bool(skill.get("passive", false))
			var is_learned := bool(skill.get("learned", false))
			var can_learn := bool(skill.get("can_learn", false))
			var is_attr_bonus := bool(skill.get("attr_bonus", false))
			var raw_skill: Dictionary = skill.get("raw", skill)
			var slot_col := VBoxContainer.new()
			slot_col.add_theme_constant_override("separation", 2)
			slot_col.alignment = BoxContainer.ALIGNMENT_END
			spells.add_child(slot_col)
			if can_learn:
				var up_btn: Button = arena.button(slot_col, "+", func(): arena.order("learn", {"id": sid}))
				up_btn.custom_minimum_size = Vector2(sq_size.x if not is_attr_bonus else 34.0, 18.0)
				up_btn.add_theme_font_size_override("font_size", 12)
				up_btn.add_theme_color_override("font_color", Color("#172419"))
				var up_st := style(Color("#f0cd67"), Color("#fff3bd"), 3, 1)
				up_st.content_margin_left = 2
				up_st.content_margin_right = 2
				up_st.content_margin_top = 0
				up_st.content_margin_bottom = 0
				up_btn.add_theme_stylebox_override("normal", up_st)
				var up_hov := style(Color("#ffe285"), Color("#ffffff"), 3, 1)
				up_hov.content_margin_left = 2
				up_hov.content_margin_right = 2
				up_hov.content_margin_top = 0
				up_hov.content_margin_bottom = 0
				up_btn.add_theme_stylebox_override("hover", up_hov)
				var hk_s := str(skill.get("key", ""))
				up_btn.tooltip_text = "Изучить %s%s" % [skill.name, (" (Ctrl+%s)" % hk_s) if not hk_s.is_empty() else ""]
			var b: Button = arena.button(slot_col, "", func():
				if is_learned and not is_passive and not is_attr_bonus:
					arena.choose_cast(raw_skill)
				elif can_learn:
					arena.order("learn", {"id": sid}))
			b.custom_minimum_size = Vector2(34.0, sq_size.y) if is_attr_bonus else sq_size
			b.expand_icon = true
			b.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
			b.tooltip_text = ""
			var is_primed: bool = is_learned and not is_passive and arena.aim == "cast" and arena.cast_id == sid
			var oom: bool = is_learned and not is_passive and cur_mp < float(skill.mp)
			if not is_learned:
				var u_norm := style(Color("#121d1a"), Color("#d6bd7a88") if can_learn else Color("#4a574c55"), 6 if is_passive else 3, 1)
				b.add_theme_stylebox_override("normal", u_norm)
				b.add_theme_stylebox_override("hover", style(Color("#1c2b26"), Color("#f0d382cc"), 6 if is_passive else 3, 1))
				b.add_theme_stylebox_override("disabled", u_norm)
				b.disabled = false
				b.modulate = Color(0.72, 0.76, 0.74, 0.85) if not can_learn else Color(0.92, 0.94, 0.90, 1.0)
				b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND if can_learn else Control.CURSOR_ARROW
			elif is_passive:
				var p_cd := float(skill.cd) > 0.4
				var p_norm := style(Color("#141e28") if p_cd else Color("#182430"), Color("#56708588") if p_cd else Color("#6e93b0cc"), 10, 2)
				var p_hov := style(Color("#203142"), Color("#8ec5ebee"), 10, 2)
				b.add_theme_stylebox_override("normal", p_norm)
				b.add_theme_stylebox_override("hover", p_hov)
				b.add_theme_stylebox_override("pressed", p_hov)
				b.disabled = false
				b.mouse_default_cursor_shape = Control.CURSOR_ARROW
			else:
				var a_norm := style(Color("#2f4e45") if is_primed else (Color("#172638") if oom else Color("#243d32")), Color("#7ae4f5") if is_primed else (Color("#558cc288") if oom else Color("#c9b37899")), 3, 2 if is_primed else 1)
				var a_hov := style(Color("#34594d") if is_primed else Color("#315444"), Color("#99f0ff") if is_primed else Color("#e5cb85cc"), 3, 2 if is_primed else 1)
				var a_dis := style(Color("#152332") if oom else Color("#16241f"), Color("#4b7aa866") if oom else Color("#63705e55"), 3, 1)
				b.add_theme_stylebox_override("normal", a_norm)
				b.add_theme_stylebox_override("hover", a_hov)
				b.add_theme_stylebox_override("disabled", a_dis)
				b.disabled = float(skill.cd) > 0.1 or oom
				b.mouse_default_cursor_shape = Control.CURSOR_ARROW if b.disabled else Control.CURSOR_POINTING_HAND
			if skill.get("modIcon"):
				arena.media.set_icon(b, skill.modIcon)
			else:
				b.icon = arena.icons.texture_for_id(sid, str(skill.name), true)
			skill_buttons[sid] = b
			skill_slot_data[sid] = skill
			b.mouse_entered.connect(func():
				show_skill_tooltip(skill, b, cur_mp, cur_hp))
			b.mouse_exited.connect(func():
				if hovered_skill_btn == b:
					hide_skill_tooltip())
			# Bottom-left badge: hotkey or ПАСС
			if is_attr_bonus:
				_make_badge(b, "+", true, false, Color("#e5d07a"), Color("#0c1714e6"))
			elif is_passive:
				_make_badge(b, "ПАСС", true, false, Color("#9bc4e2"), Color("#0c1722eb"))
			elif not str(skill.key).is_empty():
				_make_badge(b, str(skill.key), true, false, Color("#7ae4f5") if is_primed else Color("#f0d78c"), Color("#0c1714e6"))
			# Bottom-right badge: mana cost (or HP cost for Pono Q, or ready dot for passive CD like LN03)
			if is_learned and not is_passive and int(skill.mp) > 0:
				_make_badge(b, str(int(skill.mp)), true, true, Color("#ff8a7a") if oom else Color("#8ad0ff"), Color("#0a1622e6"))
			elif is_learned and float(skill.get("hpCostPct", 0.0)) > 0.0:
				_make_badge(b, "-10%", true, true, Color("#a8f052"), Color("#0c1c12e6"))
			elif is_learned and is_passive and float(skill.cooldown) > 0.0 and float(skill.cd) <= 0.1:
				_make_badge(b, "✓", true, true, Color("#79f0a4"), Color("#0c2016e6"))
			# Center overlay: cooldown (for BOTH active and passive skills!) or required level if unlearned
			if not is_learned and not can_learn and int(skill.req) > 1:
				var req_lbl := Label.new()
				req_lbl.text = "Ур.%d" % int(skill.req)
				req_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
				req_lbl.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
				req_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
				req_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
				req_lbl.add_theme_font_size_override("font_size", 10)
				req_lbl.add_theme_color_override("font_color", Color("#c2ccc4"))
				req_lbl.add_theme_stylebox_override("normal", style(Color("#0c1614a8"), Color.TRANSPARENT, 2, 0))
				b.add_child(req_lbl)
			elif is_learned and float(skill.cd) > 0.4:
				var cd_lbl := Label.new()
				cd_lbl.text = str(ceili(skill.cd))
				cd_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
				cd_lbl.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
				cd_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
				cd_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
				cd_lbl.add_theme_font_size_override("font_size", 14)
				cd_lbl.add_theme_stylebox_override("normal", style(Color("#0c1a17c4"), Color.TRANSPARENT, 2, 0))
				b.add_child(cd_lbl)
			# Top-right badge: current rank
			if int(skill.l) > 0:
				_make_badge(b, str(int(skill.l)), false, true, Color("#9bc4e2") if is_passive else Color("#ddbc7a"))
		if display_slots.is_empty():
			var b: Button = arena.button(spells, "+ Навык", func(): arena.open_panel("Навыки"))
			b.custom_minimum_size = Vector2(76, sq_size.y)
			hide_skill_tooltip()

	if not hovered_skill_id.is_empty():
		if not skill_slot_data.has(hovered_skill_id) or not skill_buttons.has(hovered_skill_id):
			hide_skill_tooltip()
		else:
			show_skill_tooltip(skill_slot_data[hovered_skill_id], skill_buttons[hovered_skill_id], cur_mp, cur_hp)

	var next_items: String = str(sq_size.x) + "|" + str(arena.aim) + "|" + str(arena.aimed_slot) + "|" + str(p.inv.map(func(item): return [item.id, item.count, ceili(item.cd)] if item is Dictionary else null))
	if next_items != item_key:
		item_key = next_items
		arena.clear(items)
		for i in p.inv.size():
			var item = p.inv[i]
			var b: Button = arena.button(items, "", func(): arena.use_item(i))
			b.custom_minimum_size = sq_size
			b.expand_icon = true
			b.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
			if item is Dictionary:
				var item_def: Dictionary = arena.catalog.get("items", {}).get(item.id, {})
				var item_name: String = str(item_def.get("name", ""))
				b.icon = arena.icons.texture_for(item_name, false)
				b.tooltip_text = "%s\n%s" % [item_name, str(item_def.get("desc", ""))]
				var item_primed: bool = arena.aim == "use" and arena.aimed_slot == i
				b.add_theme_stylebox_override("normal", style(Color("#3a4b38") if item_primed else Color("#243930"), Color("#f5d47a") if item_primed else Color("#80927566"), 3, 2 if item_primed else 1))
				if int(item.get("count", 1)) > 1:
					_make_badge(b, str(int(item.count)), false, true, Color("#f2eee0"))
				if float(item.get("cd", 0)) > 0.4:
					var cd_lbl := Label.new()
					cd_lbl.text = str(ceili(item.cd))
					cd_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
					cd_lbl.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
					cd_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
					cd_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
					cd_lbl.add_theme_stylebox_override("normal", style(Color("#0c1a17b8"), Color.TRANSPARENT, 2, 0))
					b.add_child(cd_lbl)
			else:
				b.disabled = true
				b.add_theme_stylebox_override("disabled", style(Color("#15251f83"), Color("#65765c44"), 3, 1))
				b.tooltip_text = "Пустая ячейка"
			_make_badge(b, str(i + 1), true, false, Color("#c5ba93"))

	var team := ""
	for seat in state.players:
		team += str([seat.name, seat.get("level", 0), seat.get("dead", false), int(15 * seat.get("hp", 0) / maxf(1.0, float(seat.get("hpMax", 1))))])
	if team != party_key:
		party_key = team
		arena.clear(party)
		for idx in state.players.size():
			var seat: Dictionary = state.players[idx]
			var row_panel := PanelContainer.new()
			row_panel.modulate.a = 0.58 if seat.get("dead", false) else 1.0
			party.add_child(row_panel)
			var row_btn := Button.new()
			row_btn.flat = true
			row_btn.focus_mode = Control.FOCUS_NONE
			row_btn.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
			var target_uid := int(seat.get("uid", 0))
			row_btn.pressed.connect(func():
				if arena.world.targets.has(target_uid):
					arena.world.focus_on(arena.world.targets[target_uid], target_uid == arena.world.hero_id))
			row_panel.add_child(row_btn)
			var m := MarginContainer.new()
			m.mouse_filter = Control.MOUSE_FILTER_IGNORE
			for side in ["left", "right"]:
				m.add_theme_constant_override("margin_" + side, 7)
			for side in ["top", "bottom"]:
				m.add_theme_constant_override("margin_" + side, 4)
			row_panel.add_child(m)
			var vb := VBoxContainer.new()
			vb.mouse_filter = Control.MOUSE_FILTER_IGNORE
			vb.add_theme_constant_override("separation", 3)
			m.add_child(vb)
			var top_line := HBoxContainer.new()
			top_line.mouse_filter = Control.MOUSE_FILTER_IGNORE
			vb.add_child(top_line)
			var n_lbl := Label.new()
			n_lbl.text = str(seat.name)
			n_lbl.clip_text = true
			n_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			n_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
			n_lbl.add_theme_font_size_override("font_size", 11)
			top_line.add_child(n_lbl)
			var lv_lbl := Label.new()
			lv_lbl.text = "†" if seat.get("dead", false) else str(int(seat.get("level", 1)))
			lv_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
			lv_lbl.add_theme_font_size_override("font_size", 11)
			lv_lbl.add_theme_color_override("font_color", Color("#ddbc7a"))
			top_line.add_child(lv_lbl)
			var hp_mini := ProgressBar.new()
			hp_mini.custom_minimum_size = Vector2(0, 3)
			hp_mini.show_percentage = false
			hp_mini.mouse_filter = Control.MOUSE_FILTER_IGNORE
			hp_mini.max_value = maxf(1.0, float(seat.get("hpMax", 1)))
			hp_mini.value = float(seat.get("hp", 0))
			hp_mini.add_theme_stylebox_override("background", style(Color("#0d1a17"), Color.TRANSPARENT, 1, 0))
			hp_mini.add_theme_stylebox_override("fill", style(arena.world.TEAM[idx % arena.world.TEAM.size()], Color.TRANSPARENT, 1, 0))
			vb.add_child(hp_mini)
	layout.call_deferred()
