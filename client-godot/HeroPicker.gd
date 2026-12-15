extends VBoxContainer

const ATTRIBUTES := {"STR": "Сила", "AGI": "Ловкость", "INT": "Разум"}
const HERO_GUIDES := {
	"H00M": {"strength": "Контроль и выживаемость в узком проходе", "tip": "Волна 1: выбей 1 бочку, встань на H, оглушай Q и подбирай отскочивший учебник."},
	"H018": {"strength": "Мощный рывок по линии, отбрасывание и оглушение", "tip": "Волна 1: собери стаю в кучу и проедь сквозь неё на Q, целясь в дальних магов."},
	"E00C": {"strength": "Кислотный урон по площади и ослепление конусом", "tip": "Волна 1: плевок Q тратит 10% текущего HP — не забывай зелье, на 2 ур. бери ауру или ослепление."},
	"E00S": {"strength": "Мгновенный прыжок за спину и высокий урон в цель", "tip": "Волна 1: прыгай на Q прямо к дальним магам, чтобы снять их раньше стаи."},
	"H00R": {"strength": "Призывы принимают урон, сильный конус на 2 ур.", "tip": "Волна 1: призови био-голубей заранее и держись за их спинами или за бочками."},
	"H00F": {"strength": "Защита отряда аурой, буксир и дымовое ослепление", "tip": "Волна 1: держись в проходе под бронёй и уклонением Q; на 2 ур. бери дым E для слепоты."},
	"H01I": {"strength": "Взрывной ближний бой, отбрасывание и срез брони", "tip": "Волна 1: прожми Q перед контактом для запаса HP и урона, затем кайть магов."},
	"H024": {"strength": "Дальний AoE-урон, ослепление и спасение от смерти", "tip": "Волна 1: сбрасывай чёрный пакет Q по скоплению и на 2 ур. выбери E («Запасной пакет») или W."},
	"H017": {"strength": "Обездвиживание мёдом, прыжок и сильная регенерация", "tip": "Волна 1: заливай стаю мёдом Q в проходе и держи дистанцию, пока враги в корнях."},
	"N0A3": {"strength": "Гиря по площади и круговой урон в ближнем бою", "tip": "Волна 1: кидай гирю Q в плотную группу или в магов; на 2 ур. бери круговой размах W."},
}
var arena
var query := LineEdit.new()
var attr := OptionButton.new()
var reach := OptionButton.new()
var choices := GridContainer.new()
var card := VBoxContainer.new()
var selected := ""

func setup(owner_arena) -> void:
	arena = owner_arena
	selected = arena.lobby.slots[arena.net.slot].hero
	add_theme_constant_override("separation", 10)
	var filters := HBoxContainer.new()
	filters.add_theme_constant_override("separation", 8)
	add_child(filters)
	query.placeholder_text = "Найти героя или имя"
	query.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	filters.add_child(query)
	filters.add_child(attr)
	attr.add_item("Все характеристики")
	for title in ATTRIBUTES.values():
		attr.add_item(title)
	filters.add_child(reach)
	for title in ["Любая дальность", "Ближний бой", "Дальний бой"]:
		reach.add_item(title)

	var columns := HBoxContainer.new()
	columns.add_theme_constant_override("separation", 18)
	columns.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(columns)

	var scroll := ScrollContainer.new()
	scroll.custom_minimum_size = Vector2(360, 320)
	scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.size_flags_stretch_ratio = 1.05
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	columns.add_child(scroll)
	choices.columns = 2
	choices.add_theme_constant_override("h_separation", 6)
	choices.add_theme_constant_override("v_separation", 6)
	choices.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(choices)

	var card_scroll := ScrollContainer.new()
	card_scroll.custom_minimum_size = Vector2(320, 320)
	card_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card_scroll.size_flags_stretch_ratio = 1.0
	card_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	columns.add_child(card_scroll)
	card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card.add_theme_constant_override("separation", 8)
	card_scroll.add_child(card)

	query.text_changed.connect(func(_value): refresh())
	attr.item_selected.connect(func(_index): refresh())
	reach.item_selected.connect(func(_index): refresh())
	refresh()

func refresh() -> void:
	arena.clear(choices)
	var matched := PackedStringArray()
	var text := query.text.strip_edges().to_lower()
	for id in arena.lobby.heroPool:
		var hero: Dictionary = arena.hero_by_id.get(id, {})
		if hero.is_empty():
			continue
		if attr.selected > 0 and hero.attr != ATTRIBUTES.keys()[attr.selected - 1]:
			continue
		if reach.selected > 0 and (hero.range > 200) != (reach.selected == 2):
			continue
		if not text.is_empty() and not (hero.name + " " + hero.person).to_lower().contains(text):
			continue
		matched.append(id)
		var b: Button = arena.button(choices, hero.name, func(): selected = id; refresh())
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.clip_text = true
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.custom_minimum_size = Vector2(0, 42)
		if id == selected:
			b.add_theme_stylebox_override("normal", arena.hud.style(Color("#364535"), Color("#ccb477")))
		var portrait = hero.get("portrait")
		arena.media.set_icon(b, portrait if portrait is String else arena.portrait_path(id))
		b.add_theme_constant_override("icon_max_width", 30)
	if selected not in matched:
		selected = matched[0] if not matched.is_empty() else ""
	draw_card()

func draw_card() -> void:
	arena.clear(card)
	if selected.is_empty():
		arena.label(card, "Герои не найдены")
		return
	var hero: Dictionary = arena.hero_by_id[selected]
	arena.world.set_preview(true, selected)
	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation", 12)
	card.add_child(header)
	var portrait := TextureRect.new()
	portrait.custom_minimum_size = Vector2(84, 84)
	portrait.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	portrait.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	header.add_child(portrait)
	var file = hero.get("portrait")
	arena.media.set_portrait(portrait, file if file is String else arena.portrait_path(hero.id))
	var stats := VBoxContainer.new()
	stats.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header.add_child(stats)
	var title_lbl: Label = arena.label(stats, hero.name + " · " + hero.person, 20)
	title_lbl.add_theme_font_override("font", arena.hud.serif)
	title_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var role: String = hero.get("role", "") if hero.get("role") else ""
	var role_lbl: Label = arena.label(stats, (role + " · " if role else "") + ATTRIBUTES.get(hero.attr, "") + " · " + ("Дальний бой" if hero.range > 200 else "Ближний бой"), 12)
	role_lbl.add_theme_color_override("font_color", Color("#ddbc7a"))
	arena.label(stats, "Сила %d   Ловкость %d   Разум %d" % [hero.str, hero.agi, hero.int], 13)
	arena.label(stats, "Здоровье %d   Мана %d   Дальность %d" % [hero.hp, hero.mp, hero.range], 13)
	var guide: Dictionary = HERO_GUIDES.get(selected, {})
	if not guide.is_empty():
		var str_lbl: Label = arena.label(card, "Сильная сторона: " + str(guide.strength), 12)
		str_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		str_lbl.add_theme_color_override("font_color", Color("#82e9ba"))
		var tip_lbl: Label = arena.label(card, str(guide.tip), 12)
		tip_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		tip_lbl.add_theme_color_override("font_color", Color("#e5cf94"))
	var act_btns := HBoxContainer.new()
	act_btns.add_theme_constant_override("separation", 8)
	card.add_child(act_btns)
	var confirm: Button = arena.button(act_btns, "Выбрать героя", func():
		arena.speak("select", 3, selected)
		arena.net.send({"t": "hero", "hero": selected})
		arena._close_dialog())
	confirm.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	confirm.add_theme_stylebox_override("normal", arena.hud.style(Color("#394d3b"), Color("#d6bd7a")))
	var preview_btn: Button = arena.button(act_btns, "Показать действие", func():
		arena.world.preview_action("attack"))
	preview_btn.tooltip_text = "Проиграть боевую анимацию героя на арене"
	var story: String = hero.get("story", "").get_slice("\n", 0)
	if not story.is_empty():
		var lore: Label = arena.label(card, story, 12)
		lore.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		lore.add_theme_color_override("font_color", Color("#c1cabd"))
	if arena.lobby.settings.get("options", {}).get("pick", 1) != 3:
		for seat in arena.lobby.slots:
			if seat is Dictionary and int(seat.id) != arena.net.slot and seat.hero == selected:
				confirm.disabled = true
				confirm.text = "Уже выбран · " + seat.name
	var keys := ["Q", "W", "E", "R", "D"]
	for i in hero.skills.size():
		var skill: Dictionary = hero.skills[i]
		var is_passive := bool(skill.get("passive", false))
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 8)
		card.add_child(row)
		var icon_rect := TextureRect.new()
		icon_rect.custom_minimum_size = Vector2(24, 24)
		icon_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		icon_rect.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		if skill.get("modIcon"):
			arena.media.set_portrait(icon_rect, skill.modIcon)
		else:
			icon_rect.texture = arena.icons.texture_for_id(str(skill.get("id", "")), str(skill.name), true)
		row.add_child(icon_rect)
		var badge_txt: String = "ПАСС." if is_passive else (str(skill.get("key", "")) if not str(skill.get("key", "")).is_empty() else (str(keys[i]) if i < keys.size() else "АКТ."))
		var k_lbl: Label = arena.label(row, badge_txt, 10)
		k_lbl.custom_minimum_size = Vector2(36, 0)
		k_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		k_lbl.add_theme_color_override("font_color", Color("#8ec5eb") if is_passive else Color("#ddbc7a"))
		k_lbl.add_theme_stylebox_override("normal", arena.hud.style(Color("#152330") if is_passive else Color("#24362c"), Color("#6e93b088") if is_passive else Color("#c9b37888"), 4 if is_passive else 2, 1))
		var name_label: Label = arena.label(row, skill.name, 14)
		name_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		name_label.clip_text = true
		name_label.mouse_filter = Control.MOUSE_FILTER_PASS
		name_label.tooltip_text = "%s · %s\n%s" % [skill.name, "Пассивная способность" if is_passive else "Активная способность", str(skill.get("desc", ""))]
