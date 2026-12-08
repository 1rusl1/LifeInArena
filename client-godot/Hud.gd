extends Control

var arena
var parts := {}
var text := {}
var health := ProgressBar.new()
var mana := ProgressBar.new()
var party := VBoxContainer.new()
var spells := HBoxContainer.new()
var items := HBoxContainer.new()
var spell_key := ""
var item_key := ""
var party_key := ""
var wave_info:=Button.new()
var tactic_button: Button
var ready_button: Button
var skill_button: Button
var serif := preload("res://fonts/CormorantGaramond.ttf")

static func style(fill: Color, edge: Color) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = fill
	box.border_color = edge
	box.set_border_width_all(1)
	box.set_corner_radius_all(4)
	return box

static func create_theme() -> Theme:
	var theme := Theme.new()
	theme.default_font = preload("res://fonts/Inter.ttf")
	theme.default_font_size = 14
	theme.set_stylebox("panel","PanelContainer",style(Color("#192b26f7"),Color("#7e846655")))
	theme.set_stylebox("panel","Panel",style(Color("#172823f4"),Color("#aaa78266")))
	for pair in [["normal","#21352d"],["hover","#354a3c"],["pressed","#43533d"],["disabled","#192821"]]:
		var button_style := style(Color(pair[1]),Color("#a99b6f66"))
		button_style.content_margin_left=8
		button_style.content_margin_right=8
		button_style.content_margin_top=3
		button_style.content_margin_bottom=3
		theme.set_stylebox(pair[0],"Button",button_style)
	theme.set_color("font_color","Label",Color("#f2eee0"))
	theme.set_color("font_color","Button",Color("#eee9db"))
	return theme

func block(key: String) -> Panel:
	var node := Panel.new()
	parts[key]=node
	add_child(node)
	return node

func caption(parent: Control, key: String, font_size: int, color := Color("#edeade"), title := false) -> Label:
	var node := Label.new()
	node.mouse_filter=Control.MOUSE_FILTER_IGNORE
	node.add_theme_font_size_override("font_size",font_size)
	node.add_theme_color_override("font_color",color)
	if title: node.add_theme_font_override("font",serif)
	node.clip_text=true
	parent.add_child(node)
	text[key]=node
	return node

func place(node: Control, x: float,y: float,w: float,h: float) -> void:
	node.position=Vector2(x,y)
	node.size=Vector2(w,h)

func _ready() -> void:
	mouse_filter=Control.MOUSE_FILTER_IGNORE
	var wave := block("wave")
	caption(wave,"phase",10,Color("#ddbc7a"))
	caption(wave,"wave",29,Color("#f2eee0"),true)
	caption(wave,"goal",12)
	wave.add_child(wave_info)
	wave_info.flat=true
	wave_info.focus_mode=Control.FOCUS_NONE
	wave_info.mouse_default_cursor_shape=Control.CURSOR_POINTING_HAND
	wave_info.tooltip_text="Сведения о волне"
	wave_info.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	wave_info.pressed.connect(func(): arena.open_panel("Сведения о волне"))
	var wallet := block("wallet")
	caption(wallet,"coins",14,Color("#e5c986"))
	var menu: Button = arena.button(wallet,"☰",func(): arena.open_panel("Меню"))
	place(menu,157,5,28,25)
	add_child(party)
	var vitals := block("vitals")
	caption(vitals,"name",22,Color("#f2eee0"),true)
	caption(vitals,"level",11,Color("#ddbc7a"))
	caption(vitals,"stats",10)
	for progress in [health,mana]:
		vitals.add_child(progress)
		progress.show_percentage=false
		progress.mouse_filter=Control.MOUSE_FILTER_IGNORE
		progress.add_theme_stylebox_override("background",style(Color("#0d1b19"),Color("#53614c")))
		progress.add_theme_stylebox_override("fill",style(Color("#73a873") if progress==health else Color("#6098b2"),Color.TRANSPARENT))
		var value := caption(progress,"hp" if progress==health else "mp",9)
		value.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		value.horizontal_alignment=HORIZONTAL_ALIGNMENT_CENTER
		value.vertical_alignment=VERTICAL_ALIGNMENT_CENTER
	var actions := block("actions")
	actions.add_child(spells)
	spells.add_theme_constant_override("separation",4)
	skill_button=arena.button(actions,"",func(): arena.open_panel("Навыки"))
	var inventory := block("inventory")
	inventory.add_child(items)
	items.add_theme_constant_override("separation",4)
	var bag: Button = arena.button(inventory,"Предметы · Инвентарь",func(): arena.open_panel("Рюкзак"))
	place(bag,8,5,175,20)
	var utility := VBoxContainer.new()
	parts.utility=utility
	add_child(utility)
	for pair in [["Лавка   B","Лавки"],["Улучшения   F8","Исследования"]]:
		var b: Button = arena.button(utility,pair[0],func(): arena.open_panel(pair[1]))
		b.add_theme_font_size_override("font_size",10)
		b.clip_text=true
		b.size_flags_vertical=Control.SIZE_EXPAND_FILL
	tactic_button=arena.button(self,"Тактик · область ИИ",func(): arena.open_panel("Тактик"))
	tactic_button.hide()
	ready_button=arena.button(self,"Готов к волне",func(): arena.order("skip"))
	resized.connect(layout)
	layout.call_deferred()

func layout() -> void:
	var compact := size.y <= 720 or size.x <=1000
	var width := minf(1100,size.x*0.94)
	var x := (size.x-width)/2.0
	var height := 95.0 if compact else 101.0
	var y := size.y-height-13
	var vitals_w := width*0.22
	var utility_w := 90 if compact else 116
	var spaces := width-vitals_w-utility_w-12
	var action_w := roundf(spaces*0.545)
	place(parts.vitals,x,y,vitals_w,height)
	place(parts.actions,x+vitals_w+4,y,action_w,height)
	place(parts.inventory,x+vitals_w+action_w+8,y,spaces-action_w,height)
	place(parts.utility,x+width-utility_w,y,utility_w,height)
	var pad := 9 if compact else 13
	place(text.level,pad,6,40,25)
	place(text.name,pad+44,4,vitals_w-pad-48,28)
	place(health,pad,36,vitals_w-pad*2,14)
	place(mana,pad,53,vitals_w-pad*2,12)
	place(text.stats,pad,67,vitals_w-pad*2,17)
	place(skill_button,pad,4,185,20)
	var fy := 31 if compact else 34
	place(spells,pad,fy,action_w-pad*2,35 if compact else 40)
	place(items,pad,fy,spaces-action_w-pad*2,35 if compact else 40)
	place(parts.wave,23,19,350,87)
	place(text.phase,18,8,242,14)
	place(text.wave,18,23,314,35)
	place(text.goal,18,58,314,18)
	place(parts.wallet,size.x-215,19,192,37)
	place(text.coins,11,5,147,26)
	place(ready_button,size.x-159,120,136,28)
	place(tactic_button,size.x-190,154,166,28)
	place(party,23,121,112 if compact else 138,0)

func update_snapshot(state: Dictionary, p: Dictionary) -> void:
	if not p.has("uid"): return
	text.name.text=arena.hero_name(p.hero)
	text.level.text="УР. %d"%p.level
	text.stats.text="Атака %d   ·   Защита %d"%[p.atk,p.armor]
	text.phase.text={"prep":"ПОДГОТОВКА","battle":"СРАЖЕНИЕ","duel":"ДУЭЛЬ"}.get(state.phase,"ИТОГИ")
	text.wave.text="Волна %d · %s"%[state.wave,state.waveName]
	text.goal.text="%d с   ·   Алтари %d"%[state.left,state.altars] if state.phase=="prep" else "Осталось врагов %d   ·   Алтари %d"%[state.remaining,state.altars]
	text.coins.text="◆ %d    ✧ %d"%[p.gold,p.souls]
	tactic_button.visible=not arena.tactician.is_empty()
	ready_button.visible=state.phase=="prep"
	ready_button.disabled=p.ready
	ready_button.text="Вы готовы" if p.ready else "Готов к волне"
	for pair in [[health,"hp","hpMax"],[mana,"mp","mpMax"]]:
		pair[0].max_value=maxf(1,p[pair[2]])
		pair[0].value=p[pair[1]]
		text[pair[1]].text="%d / %d"%[p[pair[1]],p[pair[2]]]
	skill_button.text="Способности    ·    Изучить (%d)"%p.points
	var actor: Dictionary = arena.world.rows.get(arena.world.selected.front(),{}) if not arena.world.selected.is_empty() else {}
	var skills: Array = actor.control.skills if actor.get("control") is Dictionary else p.skills
	var key := ""
	for skill in skills:
		key+=str([skill.id,skill.l,ceili(skill.cd),float(actor.control.mp if actor.get("control") is Dictionary else p.mp)>=skill.mp])
	if key!=spell_key or spells.get_child_count()==0:
		spell_key=key
		arena.clear(spells)
		for skill in skills:
			var b: Button=arena.button(spells,skill.key if not skill.cd else str(ceili(skill.cd)),func(): arena.choose_cast(skill))
			if skill.get("modIcon"): arena.media.set_icon(b,skill.modIcon)
			b.tooltip_text="%s · ранг %d\n%s"%[skill.name,skill.l,skill.desc]
			if not skill.passive:
				b.tooltip_text+="\nМана %d · Дальность %d"%[skill.mp,skill.range]
				if skill.get("cooldown",0)>0: b.tooltip_text+=" · Перезарядка %s с"%str(skill.cooldown)
			b.disabled=skill.passive or skill.cd>0 or float(actor.control.mp if actor.get("control") is Dictionary else p.mp)<skill.mp
			b.custom_minimum_size=Vector2(40,35)
		if skills.is_empty():
			var b: Button=arena.button(spells,"+",func(): arena.open_panel("Навыки"))
			b.custom_minimum_size=Vector2(36,35)
	var next_items := str(p.inv.map(func(item):return [item.id,item.count,ceili(item.cd)] if item is Dictionary else null))
	if next_items!=item_key:
		item_key=next_items
		arena.clear(items)
		for i in p.inv.size():
			var item = p.inv[i]
			var b: Button=arena.button(items,str(i+1) if item==null else arena.catalog.get("items",{}).get(item.id,{}).get("name","").left(2),func(): arena.use_item(i))
			b.custom_minimum_size=Vector2(35,35)
			b.disabled=item==null
			if item is Dictionary: b.tooltip_text=arena.catalog.get("items",{}).get(item.id,{}).get("name","")
	var team := ""
	for seat in state.players: team+=str([seat.name,seat.get("level",0),int(10*seat.get("hp",0)/maxf(1,seat.get("hpMax",1)))])
	if team!=party_key:
		party_key=team
		arena.clear(party)
		for seat in state.players:
			var b: Button=arena.button(party,"%s   %d"%[seat.name,seat.get("level",0)],func(): arena.world.focus=arena.world.targets.get(int(seat.get("uid",0)),arena.world.focus))
			b.add_theme_font_size_override("font_size",10)
