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
var aim_hint_panel := PanelContainer.new()
var serif := preload("res://fonts/CormorantGaramond.ttf")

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
	theme.default_font_size = 14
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

func _make_badge(parent: Control, txt: String, corner_bottom := true, right_align := false, tint := Color("#eee9db")) -> Label:
	var lbl := Label.new()
	lbl.text = txt
	lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lbl.add_theme_font_size_override("font_size", 9)
	lbl.add_theme_color_override("font_color", tint)
	lbl.add_theme_stylebox_override("normal", style(Color("#0c1613d6"), Color.TRANSPARENT, 2, 0))
	if corner_bottom and not right_align:
		lbl.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
		lbl.offset_left = 2
		lbl.offset_bottom = -2
	elif not corner_bottom and right_align:
		lbl.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
		lbl.offset_right = -2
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
	caption(wallet_row, "gold", 14, Color("#e5c986"))
	caption(wallet_row, "souls", 14, Color("#91d7ce"))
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
	portrait_rect.custom_minimum_size = Vector2(54, 54)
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
	caption(name_row, "level", 11, Color("#ddbc7a"))
	var hero_lbl := caption(name_row, "name", 19, Color("#f2eee0"), true)
	hero_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hero_lbl.clip_text = true
	for progress in [health, mana]:
		vitals_col.add_child(progress)
		progress.custom_minimum_size = Vector2(0, 14 if progress == health else 12)
		progress.show_percentage = false
		progress.mouse_filter = Control.MOUSE_FILTER_IGNORE
		progress.add_theme_stylebox_override("background", style(Color("#0d1b19"), Color("#53614c"), 2, 1))
		progress.add_theme_stylebox_override("fill", style(Color("#559969") if progress == health else Color("#528bad"), Color.TRANSPARENT, 2, 0))
		var value := caption(progress, "hp" if progress == health else "mp", 9, Color.WHITE)
		value.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		value.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		value.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	var stats_lbl := caption(vitals_col, "stats", 10, Color("#c5cec0"))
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
		b.add_theme_font_size_override("font_size", 11)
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
	parts.wave.custom_minimum_size = Vector2(minf(340, size.x * 0.36), 0)
	parts.wave.size = Vector2(minf(430, size.x * 0.42), parts.wave.get_combined_minimum_size().y)

	# Boss bar top-center
	parts.bossbar.size = parts.bossbar.get_combined_minimum_size()
	parts.bossbar.position = Vector2((size.x - parts.bossbar.size.x) * 0.5, 16)

	# Wallet + ready + tactician top-right
	parts.top_right.size = parts.top_right.get_combined_minimum_size()
	parts.top_right.position = Vector2(size.x - parts.top_right.size.x - pad, 16)

	# Party below wave card
	var wave_bottom: float = parts.wave.position.y + parts.wave.size.y + 10.0
	party.position = Vector2(pad, wave_bottom)
	party.custom_minimum_size = Vector2(126 if compact else 156, 0)
	party.size.x = 126 if compact else 156

	# Bottom bar centered and strictly bounded within viewport
	var max_w := minf(1140.0, size.x - pad * 2.0)
	parts.utility.custom_minimum_size.x = 114 if compact else 128
	parts.bottom.custom_minimum_size = Vector2(max_w, 0)
	var min_h := maxf(88.0 if compact else 98.0, parts.bottom.get_combined_minimum_size().y)
	parts.bottom.size = Vector2(max_w, min_h)
	parts.bottom.position = Vector2((size.x - max_w) * 0.5, size.y - min_h - 12.0)

	# Aim hint right above bottom bar
	aim_hint_panel.custom_minimum_size = Vector2.ZERO
	aim_hint_panel.reset_size()
	var hint_size := aim_hint_panel.get_combined_minimum_size()
	hint_size.x = minf(hint_size.x, size.x - 32.0)
	aim_hint_panel.size = hint_size
	aim_hint_panel.position = Vector2((size.x - hint_size.x) * 0.5, parts.bottom.position.y - hint_size.y - 8.0)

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
	text.stats.text = "Герой пал" if p.get("dead", false) else "Атака %d · Броня %d" % [p.atk, p.armor]
	var phase_title: String = {"prep": "ПОДГОТОВКА", "battle": "ВОЛНА", "duel": "ДУЭЛЬ"}.get(state.phase, "ИТОГИ")
	text.phase.text = "%s · %d / 30" % [phase_title, int(state.wave)]
	text.wave.text = "Волна %d · %s" % [int(state.wave), str(state.waveName)]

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
	var skills: Array = actor.control.skills if has_control else p.skills
	var cur_mp := float(actor.control.mp if has_control else p.mp)

	# Aim / unit status banner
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
		var sk_action := "ЛКМ — направление" if sk.get("direction", false) else ("ЛКМ по цели" if sk.get("point") != null and int(sk.get("point")) == 1 else "ЛКМ — применить")
		hint_msg = "%s   ·   %s   ·   ПКМ / Esc — отмена" % [sk_prefix, sk_action]
	elif arena.aim == "use":
		var item_name := "Предмет"
		if arena.aimed_slot >= 0 and arena.aimed_slot < p.inv.size() and p.inv[arena.aimed_slot] is Dictionary:
			item_name = str(arena.catalog.get("items", {}).get(p.inv[arena.aimed_slot].id, {}).get("name", "Предмет"))
		hint_msg = "%d · %s   ·   ЛКМ — применить   ·   ПКМ / Esc — отмена" % [arena.aimed_slot + 1, item_name]
	elif p.get("dead", false):
		hint_msg = "Герой пал · наблюдение за отрядом"
	elif has_control:
		hint_msg = "%s · F1 — вернуться к герою" % str(actor.control.name)
	aim_hint_panel.visible = not hint_msg.is_empty()
	if not hint_msg.is_empty():
		text.aimhint.text = hint_msg

	var sq_size := Vector2(36, 36) if size.y <= 720 or size.x <= 1040 else Vector2(42, 42)
	var key: String = str(sq_size.x) + "|" + str(arena.aim) + "|" + str(arena.cast_id) + "|"
	for skill in skills:
		key += str([skill.id, skill.l, ceili(skill.cd), cur_mp >= skill.mp])
	if key != spell_key or spells.get_child_count() == 0:
		spell_key = key
		arena.clear(spells)
		for skill in skills:
			var b: Button = arena.button(spells, "", func(): arena.choose_cast(skill))
			b.custom_minimum_size = sq_size
			b.expand_icon = true
			b.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
			var is_primed: bool = arena.aim == "cast" and arena.cast_id == skill.id
			b.add_theme_stylebox_override("normal", style(Color("#2f4e45") if is_primed else Color("#243930"), Color("#7ae4f5") if is_primed else Color("#80927566"), 3, 2 if is_primed else 1))
			if skill.get("modIcon"):
				arena.media.set_icon(b, skill.modIcon)
			else:
				b.icon = arena.icons.texture_for(skill.name, true)
			b.tooltip_text = "%s · ранг %d\n%s" % [skill.name, skill.l, skill.desc]
			if not skill.passive:
				b.tooltip_text += "\nМана %d · Дальность %d" % [skill.mp, skill.range]
				if skill.get("cooldown", 0) > 0:
					b.tooltip_text += " · Перезарядка %s с" % str(skill.cooldown)
			b.disabled = skill.passive or skill.cd > 0 or cur_mp < skill.mp
			_make_badge(b, "◆" if skill.passive else str(skill.key), true, false, Color("#7ae4f5") if is_primed else Color("#e5d7ac"))
			if float(skill.cd) > 0.4:
				var cd_lbl := Label.new()
				cd_lbl.text = str(ceili(skill.cd))
				cd_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
				cd_lbl.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
				cd_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
				cd_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
				cd_lbl.add_theme_font_size_override("font_size", 14)
				cd_lbl.add_theme_stylebox_override("normal", style(Color("#0c1a17b8"), Color.TRANSPARENT, 2, 0))
				b.add_child(cd_lbl)
			elif int(skill.l) > 0:
				_make_badge(b, str(int(skill.l)), false, true, Color("#ddbc7a"))
		if skills.is_empty():
			var b: Button = arena.button(spells, "+ Навык", func(): arena.open_panel("Навыки"))
			b.custom_minimum_size = Vector2(76, sq_size.y)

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
