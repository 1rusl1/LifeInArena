extends VBoxContainer

const MODES := ["Выживание", "Битва кланов", "Турнир кланов"]
const DIFFICULTIES := ["Легко", "Стандарт", "Экстрим", "Кошмар"]

var arena
var settings: Dictionary
var editable: bool
var difficulty: OptionButton
var mode: OptionButton
var full_pool: CheckBox
var controls := {}

func setup(parent_arena) -> void:
	arena = parent_arena
	settings = arena.lobby.settings.duplicate(true)
	editable = arena.net.slot == arena.lobby.owner
	mode = choice("Режим", MODES, settings.mode)
	difficulty = choice("Сложность", DIFFICULTIES, settings.difficulty)
	for rule in arena.catalog.get("rules", []):
		var preset = rule.presets[difficulty.selected]
		controls[rule.id] = choice(rule.label, rule.choices, settings.get("options", {}).get(rule.id, preset))
	difficulty.item_selected.connect(func(index):
		for rule in arena.catalog.rules:
			controls[rule.id].select(int(rule.presets[index]) - 1))
	full_pool = CheckBox.new()
	full_pool.text = "Все герои (96)"
	full_pool.button_pressed = settings.showAllHeroes
	full_pool.disabled = not editable
	add_child(full_pool)
	if editable:
		arena.button(self, "Применить", apply)

func choice(title: String, choices: Array, selected: int) -> OptionButton:
	var row := HBoxContainer.new()
	add_child(row)
	var caption: Label = arena.label(row, title, 14)
	caption.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var field := OptionButton.new()
	row.add_child(field)
	for option in choices:
		field.add_item(option)
	field.select(selected - 1)
	field.disabled = not editable
	return field

func apply() -> void:
	var options := {}
	var changed: bool = mode.selected + 1 != settings.mode or difficulty.selected + 1 != settings.difficulty or full_pool.button_pressed != settings.showAllHeroes
	for rule in arena.catalog.rules:
		var value: int = controls[rule.id].selected + 1
		var previous: int = settings.get("options", {}).get(rule.id, rule.presets[int(settings.difficulty)-1])
		if value != previous: changed = true
		if value != int(rule.presets[difficulty.selected]): options[rule.id] = value
	if changed:
		arena.net.send({"t":"settings", "difficulty":difficulty.selected + 1, "mode":mode.selected + 1,
			"options":options, "showAllHeroes":full_pool.button_pressed})
	arena._close_dialog()
