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
	if n.contains("рецепт"):
		return "scroll"
	if n.contains("зель") or n.contains("элик") or n.contains("отвар") or n.contains("фласк"):
		return "potion"
	if n.contains("огон") or n.contains("огнен") or n.contains("плам") or n.contains("пепел") or n.contains("жар") or n.contains("жгуч"):
		return "fire"
	if n.contains("лед") or n.contains("лёд") or n.contains("холод") or n.contains("мороз") or n.contains("хлад"):
		return "ice"
	if n.contains("яд") or n.contains("кисл") or n.contains("понос") or n.contains("дресн"):
		return "poison"
	if n.contains("леч") or n.contains("благод") or n.contains("реген") or n.contains("здоров") or n.contains("жизн"):
		return "heal"
	if n.contains("щит") or n.contains("брон") or n.contains("досп") or n.contains("шлем") or n.contains("защит") or n.contains("панцир") or n.contains("заслон"):
		return "shield"
	if n.contains("лук") or n.contains("стрел") or n.contains("выстрел") or n.contains("сапог") or n.contains("скорост"):
		return "bow"
	if n.contains("меч") or n.contains("клин") or n.contains("когт") or n.contains("секир") or n.contains("топор") or n.contains("кинжал") or n.contains("удар") or n.contains("вихр") or n.contains("гарпун"):
		return "blade"
	if n.contains("смерт") or n.contains("мертв") or n.contains("тень") or n.contains("теней") or n.contains("вампир") or n.contains("страх"):
		return "dark"
	if n.contains("свет") or n.contains("неб") or n.contains("молит") or n.contains("неуязв") or n.contains("мать"):
		return "light"
	if n.contains("аур") or n.contains("причёс") or n.contains("подруг") or n.contains("кольц") or n.contains("перчат") or n.contains("дух"):
		return "aura"
	if n.contains("учеб") or n.contains("долг") or n.contains("орифл") or n.contains("достав"):
		return "book"
	return "arcane" if is_skill else "relic"

func texture_for(label: String, is_skill := false) -> ImageTexture:
	var kind := _classify(label, is_skill)
	if cache.has(kind):
		return cache[kind]
	var img := Image.create(32, 32, false, Image.FORMAT_RGBA8)
	var bg_map := {
		"fire": [Color("#3b1d17"), Color("#ff7c3a")],
		"ice": [Color("#182f3c"), Color("#7de2ff")],
		"poison": [Color("#1f331c"), Color("#9ae04a")],
		"heal": [Color("#193426"), Color("#74eb9b")],
		"shield": [Color("#243138"), Color("#a7c8d9")],
		"bow": [Color("#263322"), Color("#c7db7d")],
		"blade": [Color("#302624"), Color("#e8c87e")],
		"dark": [Color("#291e33"), Color("#b882eb")],
		"light": [Color("#362f1c"), Color("#ffe082")],
		"aura": [Color("#222f34"), Color("#6ce3c6")],
		"book": [Color("#2f2230"), Color("#e3a36d")],
		"potion": [Color("#1a322d"), Color("#56dbaf")],
		"scroll": [Color("#332c20"), Color("#e4c986")],
		"arcane": [Color("#1c263b"), Color("#7ea8ff")],
		"relic": [Color("#262f28"), Color("#d6be7a")],
	}
	var colors: Array = bg_map.get(kind, [Color("#223029"), Color("#ddbc7a")])
	var bg: Color = colors[0]
	var fg: Color = colors[1]
	var hi := fg.lightened(0.35)
	for y in 32:
		for x in 32:
			var edge := mini(mini(x, 31 - x), mini(y, 31 - y))
			var shade := 1.0 - (absf(x - 16.0) + absf(y - 16.0)) * 0.012
			var c := bg * shade
			if edge == 0:
				c = fg.darkened(0.45)
			img.set_pixel(x, y, c)
	match kind:
		"blade":
			_line(img, Vector2(7, 25), Vector2(24, 8), 3.0, fg)
			_line(img, Vector2(9, 23), Vector2(24, 8), 1.4, hi)
			_line(img, Vector2(9, 19), Vector2(14, 24), 2.5, Color("#b98a4a"))
		"shield":
			_diamond(img, 16, 15, 8.5, 10.5, fg.darkened(0.2))
			_diamond(img, 16, 15, 6.5, 8.2, fg)
			_line(img, Vector2(16, 8), Vector2(16, 22), 1.6, hi)
		"fire":
			_circle(img, 16, 19, 7.5, fg)
			_diamond(img, 16, 13, 6.5, 9.0, fg)
			_diamond(img, 16, 16, 3.5, 5.5, hi)
		"ice":
			_line(img, Vector2(16, 6), Vector2(16, 26), 2.2, fg)
			_line(img, Vector2(7, 11), Vector2(25, 21), 2.0, fg)
			_line(img, Vector2(7, 21), Vector2(25, 11), 2.0, fg)
			_circle(img, 16, 16, 3.0, hi)
		"poison":
			_circle(img, 16, 19, 6.5, fg)
			_diamond(img, 16, 13, 5.0, 7.5, fg)
			_circle(img, 14, 18, 2.0, hi)
		"heal":
			_rect(img, 13, 7, 6, 18, fg)
			_rect(img, 7, 13, 18, 6, fg)
			_rect(img, 14, 9, 4, 14, hi)
		"bow":
			_line(img, Vector2(10, 7), Vector2(21, 16), 2.2, fg)
			_line(img, Vector2(21, 16), Vector2(10, 25), 2.2, fg)
			_line(img, Vector2(10, 7), Vector2(10, 25), 1.2, hi)
			_line(img, Vector2(8, 16), Vector2(25, 16), 1.8, hi)
		"dark":
			_circle(img, 16, 15, 7.5, fg)
			_circle(img, 19, 13, 6.2, bg)
			_circle(img, 11, 21, 2.0, hi)
		"light":
			_diamond(img, 16, 16, 9.5, 9.5, fg)
			_rect(img, 14, 5, 4, 22, hi)
			_rect(img, 5, 14, 22, 4, hi)
		"aura":
			_circle(img, 16, 16, 9.5, fg)
			_circle(img, 16, 16, 6.8, bg)
			_circle(img, 16, 16, 3.2, hi)
		"book":
			_rect(img, 8, 8, 16, 16, fg)
			_rect(img, 10, 10, 12, 12, bg.lightened(0.15))
			_line(img, Vector2(16, 9), Vector2(16, 23), 1.6, hi)
		"potion":
			_circle(img, 16, 19, 6.5, fg)
			_rect(img, 13, 8, 6, 6, hi)
			_rect(img, 12, 7, 8, 2, Color("#d4b472"))
		"scroll":
			_rect(img, 9, 8, 14, 16, fg)
			_rect(img, 11, 12, 10, 2, bg)
			_rect(img, 11, 16, 10, 2, bg)
			_rect(img, 11, 20, 7, 2, bg)
		_:
			_diamond(img, 16, 16, 8.0, 9.5, fg)
			_diamond(img, 16, 16, 4.0, 5.0, hi)
	var tex := ImageTexture.create_from_image(img)
	cache[kind] = tex
	return tex
