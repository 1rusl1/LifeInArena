extends RefCounted

var cache := {}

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
	var kind := _classify(label, is_skill)
	var variant := absi(label.hash()) % 5
	var cache_key := "%s_%d" % [kind, variant]
	if cache.has(cache_key):
		return cache[cache_key]
	var img := Image.create(48, 48, false, Image.FORMAT_RGBA8)
	var bg_map := {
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
	var dark := fg.darkened(0.35)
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
