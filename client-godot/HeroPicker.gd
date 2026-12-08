extends VBoxContainer

const ATTRIBUTES := {"STR":"Сила","AGI":"Ловкость","INT":"Разум"}
var arena
var query := LineEdit.new()
var attr := OptionButton.new()
var reach := OptionButton.new()
var choices := VBoxContainer.new()
var card := VBoxContainer.new()
var selected := ""

func setup(owner_arena) -> void:
	arena=owner_arena
	selected=arena.lobby.slots[arena.net.slot].hero
	query.placeholder_text="Найти героя или имя"
	add_child(query)
	var filters:=HBoxContainer.new()
	add_child(filters)
	filters.add_child(attr)
	attr.add_item("Все характеристики")
	for title in ATTRIBUTES.values(): attr.add_item(title)
	filters.add_child(reach)
	for title in ["Любая дальность","Ближний бой","Дальний бой"]: reach.add_item(title)
	var columns:=HBoxContainer.new()
	columns.add_theme_constant_override("separation",16)
	add_child(columns)
	var scroll:=ScrollContainer.new()
	scroll.custom_minimum_size=Vector2(225,280)
	scroll.horizontal_scroll_mode=ScrollContainer.SCROLL_MODE_DISABLED
	columns.add_child(scroll)
	scroll.add_child(choices)
	choices.size_flags_horizontal=Control.SIZE_EXPAND_FILL
	columns.add_child(card)
	card.size_flags_horizontal=Control.SIZE_EXPAND_FILL
	query.text_changed.connect(func(_value): refresh())
	attr.item_selected.connect(func(_index): refresh())
	reach.item_selected.connect(func(_index): refresh())
	refresh()

func refresh() -> void:
	arena.clear(choices)
	var matched:=PackedStringArray()
	var text:=query.text.strip_edges().to_lower()
	for id in arena.lobby.heroPool:
		var hero: Dictionary=arena.hero_by_id.get(id,{})
		if hero.is_empty(): continue
		if attr.selected>0 and hero.attr!=ATTRIBUTES.keys()[attr.selected-1]: continue
		if reach.selected>0 and (hero.range>200)!=(reach.selected==2): continue
		if not text.is_empty() and not (hero.name+" "+hero.person).to_lower().contains(text): continue
		matched.append(id)
		var b: Button=arena.button(choices,hero.name,func(): selected=id; draw_card())
		var portrait=hero.get("portrait")
		arena.media.set_icon(b,portrait if portrait is String else "/assets/portraits/"+id+".png")
		b.add_theme_constant_override("icon_max_width",36)
	if selected not in matched: selected=matched[0] if not matched.is_empty() else ""
	draw_card()

func draw_card() -> void:
	arena.clear(card)
	if selected.is_empty():
		arena.label(card,"Герои не найдены")
		return
	var hero: Dictionary=arena.hero_by_id[selected]
	var header:=HBoxContainer.new()
	header.add_theme_constant_override("separation",12)
	card.add_child(header)
	var portrait:=TextureRect.new()
	portrait.custom_minimum_size=Vector2(88,88)
	portrait.expand_mode=TextureRect.EXPAND_IGNORE_SIZE
	portrait.stretch_mode=TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	header.add_child(portrait)
	var file=hero.get("portrait")
	arena.media.set_portrait(portrait,file if file is String else "/assets/portraits/"+hero.id+".png")
	var stats:=VBoxContainer.new()
	header.add_child(stats)
	arena.label(stats,hero.name+" · "+hero.person,20)
	var role: String=hero.get("role","") if hero.get("role") else ""
	arena.label(stats,(role+" · " if role else "")+ATTRIBUTES.get(hero.attr,"")+" · "+("Дальний бой" if hero.range>200 else "Ближний бой"))
	arena.label(stats,"Сила %d   Ловкость %d   Разум %d"%[hero.str,hero.agi,hero.int])
	arena.label(stats,"Здоровье %d   Мана %d   Дальность %d"%[hero.hp,hero.mp,hero.range])
	var story: String=hero.get("story","").get_slice("\n",0)
	if not story.is_empty():
		var lore: Label=arena.label(card,story,14)
		lore.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
	var confirm: Button=arena.button(card,"Выбрать героя",func():
		arena.speak("select",3,selected)
		arena.net.send({"t":"hero","hero":selected})
		arena._close_dialog())
	if arena.lobby.settings.get("options",{}).get("pick",1)!=3:
		for seat in arena.lobby.slots:
			if seat is Dictionary and int(seat.id)!=arena.net.slot and seat.hero==selected:
				confirm.disabled=true
				confirm.text="Уже выбран · "+seat.name
	for skill in hero.skills:
		var name_label: Label=arena.label(card,skill.name,15)
		name_label.mouse_filter=Control.MOUSE_FILTER_PASS
		name_label.tooltip_text=skill.desc
