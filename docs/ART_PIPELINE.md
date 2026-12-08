# Анимации персонажей команды

Подборка для пяти состояний AnimationTree. Версии одноимённых движений различаются по motion ID. Из Adobe Mixamo получено 11 FBX Binary без меша, 30 кадров/с. Из них запечены 18 библиотек для 16 базовых героев и двух обликов. [Кадры проверки в Godot](../test/evidence/godot-mixamo.jpg).

## Pono Sina · E00C

| Состояние | Движение в Mixamo | Motion ID |
|---|---|---|
| idle | [Bored](https://www.mixamo.com/#/?type=Motion&query=Bored) | `c9c79d1f-b96c-11e4-a802-0aaa78deedf9` |
| walk | [Swagger Walk](https://www.mixamo.com/#/?type=Motion&query=Swagger%20Walk) | `c9c8a862-b96c-11e4-a802-0aaa78deedf9` |
| attack | [Right Hook](https://www.mixamo.com/#/?type=Motion&query=Right%20Hook) | `c9c9b7c5-b96c-11e4-a802-0aaa78deedf9` |
| cast | [Casting Spell](https://www.mixamo.com/#/?type=Motion&query=Casting%20Spell) | `c9c7a014-b96c-11e4-a802-0aaa78deedf9` |
| death | [Falling Back Death](https://www.mixamo.com/#/?type=Motion&query=Falling%20Back%20Death) | `c9cdb40b-b96c-11e4-a802-0aaa78deedf9` |

## Таня Забраева · H00M

| Состояние | Движение в Mixamo | Motion ID |
|---|---|---|
| idle | [Breathing Idle](https://www.mixamo.com/#/?type=Motion&query=Breathing%20Idle) | `c9c6d0d5-b96c-11e4-a802-0aaa78deedf9` |
| walk | [Female Tough Walk](https://www.mixamo.com/#/?type=Motion&query=Female%20Tough%20Walk) | `c9c68f62-b96c-11e4-a802-0aaa78deedf9` |
| attack | [Standing Melee Attack Downward](https://www.mixamo.com/#/?type=Motion&query=Standing%20Melee%20Attack%20Downward) | `c9ced340-b96c-11e4-a802-0aaa78deedf9` |
| cast | [Throw](https://www.mixamo.com/#/?type=Motion&query=Throw) | `c9cb09fa-b96c-11e4-a802-0aaa78deedf9` |
| death | [Falling Back Death](https://www.mixamo.com/#/?type=Motion&query=Falling%20Back%20Death) | `c9cdb348-b96c-11e4-a802-0aaa78deedf9` |

При запекании для Pono берётся отрезок Casting Spell от 4,90 до 5,85 с с замахом и выбросом рук. Долгое восстановление после жеста визуально скрыло бы следующий серверный приказ. Для Тани Throw даёт бросок одной рукой из стойки. Модели обоих командных обликов лежат в `client-godot/art/heroes/`. Текстуры лиц взяты из JPEG-портретов. У Тани обе головы следуют за костью головы, учебник — за правой кистью, а форма живота плавно меняется по серверному параметру `belly`. [Сравнение с портретами](../test/evidence/godot-team-heroes.jpg).

Для ходьбы использовать In Place. Зацикливать idle и walk. Бросок, удар и падение проигрывать однократно. Исходные FBX хранятся в приватном art/mixamo.

[Каталог Adobe Mixamo](https://www.mixamo.com/) · [Индекс названий и ID](https://huggingface.co/datasets/Linzhan/Mixamo-Animations-Characters/blob/main/metadata.csv)

## Сборка анимаций

Экспортируйте клипы на одном стандартном персонаже Mixamo в формате FBX Binary с костями, без меша, 30 fps. Имена файлов соответствуют motion ID из `client-godot/art/motions.json`. Для остальных человекоподобных моделей используется профиль default. Укажите приватную папку через MIXAMO_DIR или положите исходники в art/mixamo. После подготовки проекта выполните из корня:

```sh
godot --headless --path client-godot --script res://art/BakeMotions.gd
```

Чтобы запечь конкретных героев, добавьте после имени скрипта `-- E00C H00M`. Для обликов и их базовых моделей создаются отдельные библиотеки. Импортёр читает FBX, сопоставляет кости корпуса, рук, ног и головы, запекает вращения с учётом исходной позы обоих скелетов и сохраняет AnimationLibrary для конкретного героя в content/motions. Высота таза переносится пропорционально скелету, поэтому при падении тело опускается до земли. Горизонтальное перемещение определяют серверные координаты. В игре Motion.gd смешивает состояния с переходом 0,09 с. Для атаки коэффициент воспроизведения вычисляется по длительности клипа и полю attackPeriod. Если требуется индивидуальная доводка силуэта, откройте импорт модели в Godot, проверьте BoneMap и положения костей в позе покоя. [Ретаргетинг в Godot](https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/retargeting_3d_skeletons.html).

## Источники движений волновых существ · В-21

Для арахнида, зверя, энта, голема и гидры используются процедурные формы и позы в Creatures.gd и World.gd. Для GLB указан источник встроенных клипов KayKit. Таблица составлена по фактическим ID §4.3 и assets/models.json.

| Волна | Существо | ID и источник |
|---|---|---|
| 1 | Хрустальный арахнид | n008 — arachnid, n009 — arachnid, n05J — arachnid |
| 2 | Иглогрив | n00D — beast, n00E — beast |
| 3 | Молодой драконид | n00F — hydra, n00G — hydra, n05I — hydra |
| 5 | Мегабосс — Шалун | n00K — beast |
| 7 | Чумной энт | n00N — treant, n00O — treant, n05N — treant |
| 9 | Дух Океана | n00R — golem, n00V — golem, n073 — golem |
| 10 | Мегабосс — Безликий | n00Z — golem |
| 11 | Адский охотник | n015 — beast, n016 — beast |
| 12 | Беорн | n019 — beast, n01A — beast, n075 — beast |
| 13 | Каменный голем | n01B — golem, n01C — golem, n076 — golem |
| 14 | Саламандра | n01D — hydra, n01E — hydra, n077 — hydra |
| 15 | Мегабосс — Гуль | n017 — Skeleton_Warrior.glb |
| 18 | Морской дракон | n02B — hydra, n02C — hydra |
| 20 | Мегабосс — Аскерус | u00G — Skeleton_Mage.glb |
| 22 | Осадный голем | n023 — golem, n02I — golem |
| 23 | Воин неруба | n067 — arachnid, n06J — arachnid |
| 24 | Мутанты | n06E — golem, n01X — golem |
| 25 | Мегабосс — Эреб | n0AW — Mage.glb |
| 27 | Болотная Гидра | n0AQ — hydra, n0AR — hydra, n02H — hydra |
| 28 | Эфирный Охотник | n0AS — hydra, n0AT — hydra, n02J — hydra |
| 30 | Финальный босс — Орн | O006 — Barbarian.glb |
