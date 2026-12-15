extends RefCounted

var cache := {}

const SKILL_ID_GLYPHS := {
	# Капитан Халяпов (H018)
	"KH01": "liaz_dash",
	"KH02": "liaz_ride",
	"KH03": "liaz_slam",
	"KH04": "liaz_ult",
	# Таня Забраева (H00M)
	"A0JI": "textbook",
	"TZ01": "silent_aura",
	"TZ02": "maternity",
	"TZ03": "mother_guard",
	# Pono Sina (E00C)
	"A06I": "acid_spit",
	"PS01": "pono_aura",
	"PS02": "hairstyle",
	"PS03": "oriflame",
	# Джонни Наркоман (E00S)
	"JN01": "johnny_blink",
	"JN02": "johnny_invis",
	"JN03": "johnny_pill",
	"JN04": "johnny_dodge",
	# Сибагат (H00R)
	"SB01": "pigeon",
	"SB02": "labour_book",
	"SB03": "sanitar",
	"SB04": "frenzy",
	# Трактор Закиров (H00F)
	"ZK01": "tractor_wheel",
	"ZK02": "tow_hook",
	"ZK03": "diesel_smoke",
	"ZK04": "horn",
	# Сунь Хуй Ляо (H01I)
	"SL01": "flask",
	"SL02": "drunk_fist",
	"SL03": "armor_crack",
	"SL04": "guitar",
	# Латфуллин Нечистый (H024)
	"LN01": "black_bag",
	"LN02": "mud_spit",
	"LN03": "spare_bag",
	"LN04": "zhiguli",
	# Сержант Аглиев (H017)
	"SA01": "honey_barrel",
	"SA02": "exo_leap",
	"SA03": "village_regen",
	"SA04": "honey_hose",
	# Антоха Васильевский (N0A3)
	"AV01": "kettlebell",
	"AV02": "barbell_cleave",
	"AV03": "yard_rally",
	"AV04": "barbell_ult",
	# Бонус характеристик
	"A001": "stats_plus",
}

func _circle(img: Image, cx: float, cy: float, r: float, col: Color) -> void:
	var r2 := r * r
	for y in range(maxi(0, floori(cy - r)), mini(img.get_height(), ceili(cy + r) + 1)):
		for x in range(maxi(0, floori(cx - r)), mini(img.get_width(), ceili(cx + r) + 1)):
			var dx := x - cx + 0.5
			var dy := y - cy + 0.5
			if dx * dx + dy * dy <= r2:
				img.set_pixel(x, y, col)

func _ring(img: Image, cx: float, cy: float, r_out: float, r_in: float, col: Color) -> void:
	var ro2 := r_out * r_out
	var ri2 := r_in * r_in
	for y in range(maxi(0, floori(cy - r_out)), mini(img.get_height(), ceili(cy + r_out) + 1)):
		for x in range(maxi(0, floori(cx - r_out)), mini(img.get_width(), ceili(cx + r_out) + 1)):
			var dx := x - cx + 0.5
			var dy := y - cy + 0.5
			var d2 := dx * dx + dy * dy
			if d2 <= ro2 and d2 >= ri2:
				img.set_pixel(x, y, col)

func _rect(img: Image, x0: int, y0: int, w: int, h: int, col: Color) -> void:
	for y in range(maxi(0, y0), mini(img.get_height(), y0 + h)):
		for x in range(maxi(0, x0), mini(img.get_width(), x0 + w)):
			img.set_pixel(x, y, col)

func _line(img: Image, a: Vector2, b: Vector2, width: float, col: Color) -> void:
	var steps := maxi(1, ceili(a.distance_to(b) * 2.0))
	for i in range(steps + 1):
		var p := a.lerp(b, float(i) / steps)
		_circle(img, p.x, p.y, width * 0.5, col)

func _diamond(img: Image, cx: float, cy: float, rx: float, ry: float, col: Color) -> void:
	for y in range(maxi(0, floori(cy - ry)), mini(img.get_height(), ceili(cy + ry) + 1)):
		for x in range(maxi(0, floori(cx - rx)), mini(img.get_width(), ceili(cx + rx) + 1)):
			var nx := absf(x - cx + 0.5) / maxf(0.1, rx)
			var ny := absf(y - cy + 0.5) / maxf(0.1, ry)
			if nx + ny <= 1.0:
				img.set_pixel(x, y, col)

func _classify(label: String, is_skill: bool) -> String:
	var n := label.to_lower()
	if n.contains("рецепт") or n.contains("свиток") or n.contains("свитк"):
		return "scroll"
	if n.contains("зель") or n.contains("элик") or n.contains("отвар") or n.contains("фласк") or n.contains("бутыл") or n.contains("настой"):
		return "potion"
	if n.contains("сапог") or n.contains("ботин") or n.contains("башмак") or n.contains("скороход") or n.contains("поступ"):
		return "boots"
	if n.contains("кольц") or n.contains("перст"):
		return "ring"
	if n.contains("перчат") or n.contains("рукав") or n.contains("наруч") or n.contains("кастет"):
		return "gloves"
	if n.contains("шлем") or n.contains("корон") or n.contains("капюш") or n.contains("шапк") or n.contains("диадем"):
		return "helmet"
	if n.contains("маск") or n.contains("лик") or n.contains("череп"):
		return "mask"
	if n.contains("амулет") or n.contains("талисм") or n.contains("ожерел") or n.contains("кулон") or n.contains("медаль"):
		return "amulet"
	if n.contains("посох") or n.contains("жезл") or n.contains("скипетр") or n.contains("палоч"):
		return "staff"
	if n.contains("секир") or n.contains("топор") or n.contains("алебард") or n.contains("молот") or n.contains("булав") or n.contains("дубин"):
		return "axe"
	if n.contains("когт") or n.contains("клык") or n.contains("когот"):
		return "claw"
	if n.contains("сфер") or n.contains("шар") or n.contains("орб") or n.contains("кристал") or n.contains("камен") or n.contains("самоцвет"):
		return "orb"
	if n.contains("огон") or n.contains("огнен") or n.contains("плам") or n.contains("пепел") or n.contains("жар") or n.contains("жгуч") or n.contains("инферн"):
		return "fire"
	if n.contains("лед") or n.contains("лёд") or n.contains("холод") or n.contains("мороз") or n.contains("хлад") or n.contains("снег"):
		return "ice"
	if n.contains("яд") or n.contains("кисл") or n.contains("понос") or n.contains("дресн") or n.contains("чум"):
		return "poison"
	if n.contains("леч") or n.contains("благод") or n.contains("реген") or n.contains("здоров") or n.contains("жизн") or n.contains("сердц"):
		return "heal"
	if n.contains("досп") or n.contains("кирас") or n.contains("плащ") or n.contains("манти") or n.contains("накид") or n.contains("кольчуг") or n.contains("лат"):
		return "armor"
	if n.contains("щит") or n.contains("брон") or n.contains("защит") or n.contains("панцир") or n.contains("заслон"):
		return "shield"
	if n.contains("лук") or n.contains("стрел") or n.contains("выстрел") or n.contains("арбалет") or n.contains("ружь") or n.contains("копь"):
		return "bow"
	if n.contains("меч") or n.contains("клин") or n.contains("кинжал") or n.contains("удар") or n.contains("вихр") or n.contains("гарпун") or n.contains("сабл") or n.contains("рапир") or n.contains("нож"):
		return "blade"
	if n.contains("смерт") or n.contains("мертв") or n.contains("тень") or n.contains("теней") or n.contains("вампир") or n.contains("страх") or n.contains("тьм"):
		return "dark"
	if n.contains("свет") or n.contains("неб") or n.contains("молит") or n.contains("неуязв") or n.contains("мать") or n.contains("солн"):
		return "light"
	if n.contains("аур") or n.contains("причёс") or n.contains("подруг") or n.contains("дух") or n.contains("скорост"):
		return "aura"
	if n.contains("учеб") or n.contains("долг") or n.contains("орифл") or n.contains("достав") or n.contains("книг") or n.contains("том") or n.contains("гримуар"):
		return "book"
	return "arcane" if is_skill else "relic"

func texture_for(label: String, is_skill := false) -> ImageTexture:
	return texture_for_id("", label, is_skill)

func texture_for_id(id: String, label: String, is_skill := false) -> ImageTexture:
	var has_custom := not id.is_empty() and SKILL_ID_GLYPHS.has(id)
	var kind: String = SKILL_ID_GLYPHS[id] if has_custom else _classify(label, is_skill)
	var variant := 2 if has_custom else (absi(label.hash()) % 5)
	var cache_key := "%s_%d" % [kind, variant]
	if cache.has(cache_key):
		return cache[cache_key]
	var img := Image.create(48, 48, false, Image.FORMAT_RGBA8)
	var bg_map := {
		"liaz_dash": [Color("#3b2814"), Color("#f2b84b")],
		"liaz_ride": [Color("#1a3238"), Color("#7ad8f0")],
		"liaz_slam": [Color("#3e2014"), Color("#ff8a3d")],
		"liaz_ult": [Color("#3f1a18"), Color("#ffd25a")],
		"textbook": [Color("#28213d"), Color("#f0c975")],
		"silent_aura": [Color("#2d1f3a"), Color("#b88ae8")],
		"maternity": [Color("#382330"), Color("#f2a6b8")],
		"mother_guard": [Color("#3b3018"), Color("#ffe17d")],
		"acid_spit": [Color("#1f3817"), Color("#a8f042")],
		"pono_aura": [Color("#233616"), Color("#8cd43a")],
		"hairstyle": [Color("#2c1f3b"), Color("#e8a2ff")],
		"oriflame": [Color("#3b2919"), Color("#ffbe5c")],
		"johnny_blink": [Color("#183324"), Color("#6cf08b")],
		"johnny_invis": [Color("#1c2436"), Color("#89b4e8")],
		"johnny_pill": [Color("#361b33"), Color("#ff70d9")],
		"johnny_dodge": [Color("#1c362e"), Color("#6ef2d6")],
		"pigeon": [Color("#22303a"), Color("#c7deeb")],
		"labour_book": [Color("#3c1b1d"), Color("#f06e62")],
		"sanitar": [Color("#1c3330"), Color("#e8f4f0")],
		"frenzy": [Color("#401a16"), Color("#ff6b45")],
		"tractor_wheel": [Color("#1d331d"), Color("#78d474")],
		"tow_hook": [Color("#2f2c20"), Color("#e3c16d")],
		"diesel_smoke": [Color("#242826"), Color("#9cb0a0")],
		"horn": [Color("#382b16"), Color("#ffd166")],
		"flask": [Color("#1f2e38"), Color("#a8d4e8")],
		"drunk_fist": [Color("#402016"), Color("#ff8847")],
		"armor_crack": [Color("#331d26"), Color("#e37b94")],
		"guitar": [Color("#3a2216"), Color("#f0a652")],
		"black_bag": [Color("#221e26"), Color("#8d79a3")],
		"mud_spit": [Color("#2f2418"), Color("#b88d58")],
		"spare_bag": [Color("#1c3024"), Color("#78e39e")],
		"zhiguli": [Color("#381f1c"), Color("#e88c66")],
		"honey_barrel": [Color("#3d2a12"), Color("#ffc23d")],
		"exo_leap": [Color("#2a2f38"), Color("#8cd4f5")],
		"village_regen": [Color("#1a3824"), Color("#72f09c")],
		"honey_hose": [Color("#3b2d14"), Color("#ffe066")],
		"kettlebell": [Color("#29242c"), Color("#d698a6")],
		"barbell_cleave": [Color("#3c1d24"), Color("#ff758f")],
		"yard_rally": [Color("#242d3b"), Color("#8ec5f0")],
		"barbell_ult": [Color("#401924"), Color("#ff5e7e")],
		"stats_plus": [Color("#293320"), Color("#e5d07a")],
		"fire": [Color("#3f1d15"), Color("#ff813a")],
		"ice": [Color("#163040"), Color("#7de6ff")],
		"poison": [Color("#1d361a"), Color("#9ee84a")],
		"heal": [Color("#173828"), Color("#74f09e")],
		"shield": [Color("#24333d"), Color("#aed0e3")],
		"armor": [Color("#263038"), Color("#9ab6c9")],
		"bow": [Color("#273622"), Color("#cde07d")],
		"blade": [Color("#332624"), Color("#efd084")],
		"axe": [Color("#362522"), Color("#e09b6c")],
		"claw": [Color("#361f26"), Color("#eb7d86")],
		"staff": [Color("#24223b"), Color("#a695ff")],
		"boots": [Color("#2e291e"), Color("#d6b26f")],
		"ring": [Color("#203236"), Color("#7be0cf")],
		"gloves": [Color("#332a20"), Color("#dba86b")],
		"helmet": [Color("#293036"), Color("#c4d2db")],
		"mask": [Color("#2e1e30"), Color("#d48ce0")],
		"amulet": [Color("#223038"), Color("#7ad1f0")],
		"orb": [Color("#1d263d"), Color("#7cb2ff")],
		"dark": [Color("#2b1e36"), Color("#be87f2")],
		"light": [Color("#38311a"), Color("#ffe482")],
		"aura": [Color("#1f3136"), Color("#6ce8cc")],
		"book": [Color("#322230"), Color("#e8a872")],
		"potion": [Color("#183630"), Color("#56e3b5")],
		"scroll": [Color("#362e20"), Color("#ebd08b")],
		"arcane": [Color("#1b273e"), Color("#82adff")],
		"relic": [Color("#263128"), Color("#dcc47e")],
	}
	var colors: Array = bg_map.get(kind, [Color("#223029"), Color("#ddbc7a")])
	var hue_shift := (float(variant) - 2.0) * 0.032
	var bg: Color = Color.from_hsv(fposmod(colors[0].h + hue_shift, 1.0), colors[0].s, colors[0].v)
	var fg: Color = Color.from_hsv(fposmod(colors[1].h + hue_shift, 1.0), colors[1].s, colors[1].v)
	var hi := fg.lightened(0.38)
	var dark := fg.darkened(0.38)
	for y in 48:
		for x in 48:
			var edge := mini(mini(x, 47 - x), mini(y, 47 - y))
			var dist_c := Vector2(x - 23.5, y - 23.5).length() / 34.0
			var c := bg.lerp(bg.darkened(0.45), clampf(dist_c, 0.0, 1.0))
			if edge == 0:
				c = fg.darkened(0.55)
			elif edge == 1:
				c = fg.darkened(0.28)
			img.set_pixel(x, y, c)
	match kind:
		"liaz_dash":
			_rect(img, 10, 16, 28, 15, fg)
			_rect(img, 13, 18, 6, 6, Color("#a8e6ff"))
			_rect(img, 21, 18, 6, 6, Color("#a8e6ff"))
			_rect(img, 29, 18, 7, 6, Color("#e8f8ff"))
			_rect(img, 10, 26, 28, 3, Color("#c94c2e"))
			_circle(img, 16, 33, 4.2, Color("#242424"))
			_circle(img, 32, 33, 4.2, Color("#242424"))
			_circle(img, 16, 33, 1.8, hi)
			_circle(img, 32, 33, 1.8, hi)
			_line(img, Vector2(5, 20), Vector2(10, 20), 2.2, hi)
			_line(img, Vector2(4, 26), Vector2(9, 26), 2.0, hi)
		"liaz_ride":
			_rect(img, 10, 22, 28, 13, fg)
			_rect(img, 14, 24, 20, 6, bg.lightened(0.15))
			_circle(img, 24, 15, 4.8, hi)
			_rect(img, 19, 19, 10, 5, hi)
			_circle(img, 16, 36, 3.6, Color("#242424"))
			_circle(img, 32, 36, 3.6, Color("#242424"))
		"liaz_slam":
			_ring(img, 24, 31, 15.0, 11.5, hi)
			_rect(img, 13, 12, 22, 13, fg)
			_rect(img, 16, 15, 16, 5, Color("#d8f0ff"))
			_line(img, Vector2(24, 25), Vector2(24, 34), 3.0, hi)
		"liaz_ult":
			_rect(img, 11, 14, 26, 13, fg)
			_rect(img, 14, 16, 20, 5, Color("#d8f0ff"))
			_circle(img, 16, 29, 3.4, Color("#242424"))
			_circle(img, 32, 29, 3.4, Color("#242424"))
			_line(img, Vector2(11, 36), Vector2(37, 36), 2.6, hi)
			_line(img, Vector2(33, 33), Vector2(38, 36), 2.2, hi)
			_line(img, Vector2(15, 39), Vector2(10, 36), 2.2, hi)
		"textbook":
			_rect(img, 9, 13, 15, 23, fg)
			_rect(img, 24, 13, 15, 23, hi)
			_rect(img, 12, 16, 10, 17, Color("#f7f0dc"))
			_rect(img, 26, 16, 10, 17, Color("#f7f0dc"))
			_rect(img, 23, 13, 2, 23, dark)
			_line(img, Vector2(14, 20), Vector2(20, 20), 1.4, bg)
			_line(img, Vector2(14, 25), Vector2(20, 25), 1.4, bg)
			_line(img, Vector2(28, 20), Vector2(34, 20), 1.4, bg)
			_line(img, Vector2(28, 25), Vector2(34, 25), 1.4, bg)
		"silent_aura":
			_ring(img, 24, 24, 15.5, 12.0, fg)
			_ring(img, 24, 24, 9.5, 7.0, hi)
			_circle(img, 24, 24, 3.5, Color.WHITE)
		"maternity":
			_circle(img, 19, 20, 7.0, fg)
			_circle(img, 29, 20, 7.0, fg)
			_diamond(img, 24, 26, 12.5, 12.0, fg)
			_rect(img, 22, 18, 4, 14, hi)
			_rect(img, 17, 23, 14, 4, hi)
		"mother_guard":
			_diamond(img, 24, 24, 14.0, 16.0, dark)
			_diamond(img, 24, 24, 10.5, 12.5, fg)
			_ring(img, 24, 24, 7.0, 4.5, hi)
		"acid_spit":
			_circle(img, 24, 29, 10.5, fg)
			_diamond(img, 24, 18, 8.5, 12.0, fg)
			_circle(img, 20, 27, 3.2, hi)
			_circle(img, 34, 16, 3.2, hi)
			_circle(img, 13, 18, 2.4, fg)
		"pono_aura":
			_ring(img, 24, 24, 16.0, 12.5, fg)
			_circle(img, 24, 24, 7.0, dark)
			_circle(img, 19, 19, 3.0, hi)
			_circle(img, 29, 27, 3.5, hi)
		"hairstyle":
			_circle(img, 24, 22, 11.5, fg)
			_circle(img, 16, 17, 6.5, hi)
			_circle(img, 32, 18, 6.0, fg)
			_circle(img, 24, 28, 7.0, bg)
			_line(img, Vector2(14, 33), Vector2(34, 33), 2.5, hi)
		"oriflame":
			_rect(img, 12, 16, 24, 21, fg)
			_rect(img, 12, 24, 24, 4, hi)
			_rect(img, 22, 16, 4, 21, hi)
			_circle(img, 19, 13, 4.0, hi)
			_circle(img, 29, 13, 4.0, hi)
		"johnny_blink":
			_line(img, Vector2(10, 35), Vector2(28, 17), 3.6, fg)
			_line(img, Vector2(20, 37), Vector2(37, 13), 4.0, hi)
			_diamond(img, 35, 14, 5.5, 5.5, Color.WHITE)
		"johnny_invis":
			_circle(img, 24, 19, 9.5, fg)
			_rect(img, 14, 21, 20, 15, fg)
			_circle(img, 20, 21, 2.5, bg)
			_circle(img, 28, 21, 2.5, bg)
			_line(img, Vector2(12, 34), Vector2(36, 14), 2.2, hi)
		"johnny_pill":
			_circle(img, 18, 29, 7.5, fg)
			_circle(img, 30, 19, 7.5, hi)
			_line(img, Vector2(18, 29), Vector2(30, 19), 15.0, fg)
			_line(img, Vector2(24, 24), Vector2(30, 19), 15.0, hi)
		"johnny_dodge":
			_ring(img, 24, 24, 14.5, 11.0, fg)
			_line(img, Vector2(14, 24), Vector2(34, 14), 3.2, hi)
			_line(img, Vector2(14, 34), Vector2(34, 24), 3.2, hi)
		"pigeon":
			_circle(img, 29, 19, 6.0, hi)
			_diamond(img, 21, 26, 11.0, 7.5, fg)
			_line(img, Vector2(14, 22), Vector2(9, 13), 4.0, hi)
			_line(img, Vector2(24, 21), Vector2(17, 11), 3.5, fg)
			_diamond(img, 36, 19, 3.5, 2.0, Color("#f2c864"))
		"labour_book":
			_rect(img, 12, 9, 24, 30, fg)
			_rect(img, 15, 12, 18, 24, dark)
			_rect(img, 18, 16, 12, 4, Color("#f2d072"))
			_rect(img, 18, 24, 12, 2, hi)
			_rect(img, 18, 28, 9, 2, hi)
		"sanitar":
			_rect(img, 11, 11, 26, 26, fg)
			_rect(img, 20, 14, 8, 20, Color("#d94a4a"))
			_rect(img, 14, 20, 20, 8, Color("#d94a4a"))
		"frenzy":
			for off in [-8, 0, 8]:
				_line(img, Vector2(10 + off * 0.3, 37), Vector2(35 + off * 0.3, 11), 3.5, fg)
				_line(img, Vector2(15 + off * 0.3, 32), Vector2(35 + off * 0.3, 11), 1.5, hi)
		"tractor_wheel":
			_ring(img, 24, 24, 15.0, 8.5, fg)
			_circle(img, 24, 24, 4.5, hi)
			for ang_i in 8:
				var ang := TAU * float(ang_i) / 8.0
				_circle(img, 24.0 + cos(ang) * 15.5, 24.0 + sin(ang) * 15.5, 2.4, dark)
		"tow_hook":
			_line(img, Vector2(11, 35), Vector2(28, 18), 3.8, fg)
			_ring(img, 31, 15, 7.5, 4.2, hi)
			_circle(img, 11, 35, 4.0, dark)
		"diesel_smoke":
			_circle(img, 18, 28, 8.0, dark)
			_circle(img, 27, 25, 9.5, fg)
			_circle(img, 23, 17, 7.5, hi)
			_circle(img, 33, 16, 5.5, fg)
		"horn":
			_line(img, Vector2(11, 29), Vector2(27, 20), 4.5, fg)
			_diamond(img, 31, 18, 8.5, 11.0, hi)
			_line(img, Vector2(38, 12), Vector2(41, 10), 2.0, Color.WHITE)
			_line(img, Vector2(39, 19), Vector2(42, 19), 2.0, Color.WHITE)
			_line(img, Vector2(38, 25), Vector2(41, 27), 2.0, Color.WHITE)
		"flask":
			_rect(img, 14, 15, 20, 23, fg)
			_rect(img, 17, 18, 14, 17, hi)
			_rect(img, 20, 9, 8, 7, dark)
			_rect(img, 18, 8, 12, 3, Color("#d6bd7a"))
		"drunk_fist":
			_rect(img, 13, 17, 22, 16, fg)
			for fx in [14, 19, 24, 29]:
				_rect(img, fx, 12, 4, 7, hi)
			_rect(img, 10, 22, 5, 8, hi)
			_line(img, Vector2(8, 36), Vector2(38, 36), 3.0, Color("#ffd070"))
		"armor_crack":
			_diamond(img, 24, 24, 13.0, 15.0, fg)
			_line(img, Vector2(22, 11), Vector2(26, 22), 2.6, bg)
			_line(img, Vector2(26, 22), Vector2(20, 30), 2.6, bg)
			_line(img, Vector2(20, 30), Vector2(26, 38), 2.6, bg)
		"guitar":
			_circle(img, 17, 32, 8.5, fg)
			_circle(img, 22, 26, 6.0, fg)
			_circle(img, 18, 30, 3.0, bg)
			_line(img, Vector2(23, 24), Vector2(37, 10), 3.4, Color("#e8c88c"))
			_rect(img, 34, 8, 6, 5, hi)
		"black_bag":
			_rect(img, 13, 18, 22, 20, Color("#15141a"))
			_rect(img, 15, 20, 18, 16, Color("#24212e"))
			_line(img, Vector2(15, 18), Vector2(17, 10), 3.2, Color("#181620"))
			_line(img, Vector2(33, 18), Vector2(31, 10), 3.2, Color("#181620"))
			_line(img, Vector2(17, 10), Vector2(21, 18), 2.2, fg)
			_line(img, Vector2(31, 10), Vector2(27, 18), 2.2, fg)
			_circle(img, 24, 28, 4.5, hi)
		"mud_spit":
			_circle(img, 28, 24, 9.5, fg)
			_circle(img, 16, 29, 6.0, dark)
			_circle(img, 36, 15, 4.0, hi)
			_circle(img, 14, 16, 3.2, fg)
		"spare_bag":
			_rect(img, 13, 18, 22, 19, Color("#1d2a24"))
			_line(img, Vector2(16, 18), Vector2(18, 11), 3.0, fg)
			_line(img, Vector2(32, 18), Vector2(30, 11), 3.0, fg)
			_rect(img, 22, 21, 4, 13, hi)
			_rect(img, 17, 25, 14, 4, hi)
		"zhiguli":
			_rect(img, 10, 21, 28, 12, fg)
			_rect(img, 14, 14, 20, 8, hi)
			_rect(img, 16, 16, 16, 5, Color("#c7e6f5"))
			_circle(img, 14, 27, 3.0, Color("#fff2a8"))
			_circle(img, 34, 27, 3.0, Color("#fff2a8"))
			_rect(img, 19, 26, 10, 4, Color("#242424"))
		"honey_barrel":
			_circle(img, 24, 25, 12.5, fg)
			_rect(img, 12, 19, 24, 3, dark)
			_rect(img, 12, 29, 24, 3, dark)
			_circle(img, 24, 14, 5.5, hi)
			_circle(img, 32, 17, 3.2, hi)
		"exo_leap":
			_line(img, Vector2(11, 35), Vector2(24, 14), 3.5, fg)
			_line(img, Vector2(24, 14), Vector2(37, 32), 3.5, hi)
			_ring(img, 35, 34, 6.5, 4.0, hi)
		"village_regen":
			_rect(img, 19, 10, 10, 28, fg)
			_rect(img, 10, 19, 28, 10, fg)
			_ring(img, 24, 24, 16.0, 13.5, hi)
		"honey_hose":
			_ring(img, 20, 26, 10.0, 6.5, fg)
			_line(img, Vector2(27, 22), Vector2(37, 13), 4.0, hi)
			_circle(img, 37, 13, 3.5, Color("#fff2a8"))
		"kettlebell":
			_ring(img, 24, 15, 7.5, 4.2, hi)
			_circle(img, 24, 28, 11.0, fg)
			_circle(img, 20, 25, 3.5, hi)
		"barbell_cleave":
			_ring(img, 24, 24, 15.5, 12.5, hi)
			_line(img, Vector2(11, 24), Vector2(37, 24), 3.4, fg)
			_rect(img, 10, 17, 5, 14, dark)
			_rect(img, 33, 17, 5, 14, dark)
		"yard_rally":
			_diamond(img, 24, 24, 13.5, 15.5, dark)
			_diamond(img, 24, 24, 10.0, 12.0, fg)
			_line(img, Vector2(24, 14), Vector2(24, 34), 2.8, hi)
			_line(img, Vector2(17, 21), Vector2(24, 14), 2.6, hi)
			_line(img, Vector2(31, 21), Vector2(24, 14), 2.6, hi)
		"barbell_ult":
			_line(img, Vector2(9, 24), Vector2(39, 24), 4.0, hi)
			_rect(img, 8, 14, 6, 20, fg)
			_rect(img, 34, 14, 6, 20, fg)
			_rect(img, 14, 17, 3, 14, hi)
			_rect(img, 31, 17, 3, 14, hi)
		"stats_plus":
			_rect(img, 20, 10, 8, 28, fg)
			_rect(img, 10, 20, 28, 8, fg)
			_rect(img, 22, 12, 4, 24, hi)
			_rect(img, 12, 22, 24, 4, hi)
		"blade":
			_line(img, Vector2(10, 38), Vector2(36, 12), 4.6, fg)
			_line(img, Vector2(13, 35), Vector2(36, 12), 2.0, hi)
			_line(img, Vector2(13, 28), Vector2(21, 36), 3.6, Color("#c7934c"))
			_circle(img, 10, 38, 2.4, hi)
		"axe":
			_line(img, Vector2(12, 38), Vector2(33, 14), 3.2, Color("#a87b48"))
			_diamond(img, 32, 16, 10.0, 9.0, fg)
			_diamond(img, 34, 15, 5.5, 5.0, hi)
		"claw":
			for off in [-6, 0, 6]:
				_line(img, Vector2(11 + off * 0.4, 36 + off * 0.3), Vector2(35 + off * 0.3, 12 + off * 0.5), 3.0, fg)
				_line(img, Vector2(15 + off * 0.4, 32 + off * 0.3), Vector2(35 + off * 0.3, 12 + off * 0.5), 1.3, hi)
		"staff":
			_line(img, Vector2(11, 38), Vector2(33, 16), 3.2, Color("#b08654"))
			_circle(img, 34, 14, 6.8, fg)
			_circle(img, 34, 14, 3.4, hi)
		"boots":
			_rect(img, 15, 11, 11, 18, fg)
			_rect(img, 15, 25, 21, 10, fg)
			_rect(img, 15, 33, 22, 4, dark)
			_rect(img, 17, 13, 4, 14, hi)
		"ring":
			_ring(img, 24, 26, 12.0, 7.5, fg)
			_diamond(img, 24, 13, 6.0, 6.0, hi)
			_diamond(img, 24, 13, 3.0, 3.0, Color.WHITE)
		"gloves":
			_rect(img, 14, 21, 18, 15, fg)
			for fx in [14, 19, 24, 29]:
				_rect(img, fx, 11, 4, 11, fg)
			_rect(img, 12, 24, 4, 8, hi)
			_rect(img, 15, 34, 16, 4, dark)
		"helmet":
			_circle(img, 24, 23, 12.5, fg)
			_rect(img, 12, 23, 24, 13, fg)
			_rect(img, 17, 25, 14, 4, bg.darkened(0.3))
			_rect(img, 22, 10, 4, 18, hi)
		"mask":
			_diamond(img, 24, 24, 13.0, 15.0, fg)
			_circle(img, 18, 21, 3.0, bg)
			_circle(img, 30, 21, 3.0, bg)
			_circle(img, 18, 21, 1.4, hi)
			_circle(img, 30, 21, 1.4, hi)
			_rect(img, 19, 30, 10, 3, bg)
		"amulet":
			_ring(img, 24, 18, 10.0, 7.8, Color("#d4b472"))
			_diamond(img, 24, 30, 8.5, 10.0, fg)
			_diamond(img, 24, 30, 4.2, 5.2, hi)
		"orb":
			_circle(img, 24, 24, 13.0, dark)
			_circle(img, 24, 24, 11.0, fg)
			_circle(img, 20, 19, 4.5, hi)
			_circle(img, 19, 18, 2.0, Color.WHITE)
		"armor":
			_rect(img, 14, 13, 20, 22, fg)
			_rect(img, 9, 13, 7, 10, dark)
			_rect(img, 32, 13, 7, 10, dark)
			_diamond(img, 24, 22, 6.0, 7.0, hi)
		"shield":
			_diamond(img, 24, 23, 13.0, 16.0, dark)
			_diamond(img, 24, 23, 10.0, 12.5, fg)
			_line(img, Vector2(24, 12), Vector2(24, 34), 2.4, hi)
			_line(img, Vector2(16, 22), Vector2(32, 22), 2.2, hi)
		"fire":
			_circle(img, 24, 29, 11.0, fg)
			_diamond(img, 24, 19, 9.5, 13.5, fg)
			_diamond(img, 24, 24, 5.2, 8.2, hi)
		"ice":
			_line(img, Vector2(24, 9), Vector2(24, 39), 3.2, fg)
			_line(img, Vector2(11, 16), Vector2(37, 32), 3.0, fg)
			_line(img, Vector2(11, 32), Vector2(37, 16), 3.0, fg)
			_circle(img, 24, 24, 4.5, hi)
		"poison":
			_circle(img, 24, 29, 10.0, fg)
			_diamond(img, 24, 19, 7.5, 11.0, fg)
			_circle(img, 21, 27, 3.0, hi)
		"heal":
			_rect(img, 19, 10, 10, 28, fg)
			_rect(img, 10, 19, 28, 10, fg)
			_rect(img, 21, 13, 6, 22, hi)
			_rect(img, 13, 21, 22, 6, hi)
		"bow":
			_line(img, Vector2(15, 10), Vector2(32, 24), 3.2, fg)
			_line(img, Vector2(32, 24), Vector2(15, 38), 3.2, fg)
			_line(img, Vector2(15, 10), Vector2(15, 38), 1.6, hi)
			_line(img, Vector2(11, 24), Vector2(38, 24), 2.6, hi)
		"dark":
			_circle(img, 24, 23, 11.5, fg)
			_circle(img, 29, 19, 9.5, bg)
			_circle(img, 16, 32, 3.0, hi)
		"light":
			_diamond(img, 24, 24, 14.0, 14.0, fg)
			_rect(img, 21, 7, 6, 34, hi)
			_rect(img, 7, 21, 34, 6, hi)
		"aura":
			_ring(img, 24, 24, 14.5, 10.5, fg)
			_circle(img, 24, 24, 5.2, hi)
		"book":
			_rect(img, 11, 11, 26, 26, fg)
			_rect(img, 14, 14, 20, 20, bg.lightened(0.15))
			_line(img, Vector2(24, 13), Vector2(24, 35), 2.4, hi)
		"potion":
			_circle(img, 24, 29, 10.0, fg)
			_circle(img, 21, 26, 3.2, hi)
			_rect(img, 20, 12, 8, 9, hi)
			_rect(img, 18, 10, 12, 3, Color("#d4b472"))
		"scroll":
			_rect(img, 13, 11, 22, 26, fg)
			_rect(img, 11, 10, 26, 4, dark)
			_rect(img, 11, 34, 26, 4, dark)
			_rect(img, 17, 18, 14, 2, bg)
			_rect(img, 17, 23, 14, 2, bg)
			_rect(img, 17, 28, 10, 2, bg)
		_:
			_diamond(img, 24, 24, 12.0, 14.5, fg)
			_diamond(img, 24, 24, 6.0, 7.5, hi)
	var tex := ImageTexture.create_from_image(img)
	cache[cache_key] = tex
	return tex
