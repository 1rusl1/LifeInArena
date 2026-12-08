"use strict";
const yesNo = ["Да", "Нет"];
const definitions = [
  ["altars", "Алтари возрождения", "Yc", yesNo, [1, 1, 2, 2]],
  ["gold", "Делить золото поровну", "Sc", yesNo, [1, 2, 2, 2]],
  ["mages", "Маги в волнах", "tc", yesNo, [2, 1, 1, 1]],
  ["runes", "Руны", "Tc", yesNo, [1, 1, 2, 2]],
  ["explosives", "Взрывные бочки", "uc", yesNo, [1, 1, 2, 2]],
  [
    "barrels",
    "Защитные бочки",
    "Uc",
    ["Атакуют", "Не атакуют", "Разрушены"],
    [2, 2, 1, 3],
  ],
  ["curse", "Проклятие", "zc", yesNo, [2, 2, 2, 1]],
  ["acolyte", "Бонусы послушника", "wc", yesNo, [1, 2, 2, 2]],
  ["center", "Возврат в центр после раунда", "yc", yesNo, [1, 1, 1, 1]],
  [
    "shops",
    "Расположение лавок",
    "Wc",
    ["Стандартное", "Компактное"],
    [1, 1, 1, 1],
  ],
  [
    "pick",
    "Выбор героев",
    "sc",
    [
      "Свободный",
      "Случайный",
      "Разрешить одинаковых",
      "Один случайный на всех",
    ],
    [1, 1, 1, 1],
  ],
];
const rules = definitions.map(([id, label, variable, choices, presets]) => ({
  id,
  label,
  variable,
  choices,
  presets,
}));
function validOptions(input) {
  const result = {};
  for (const r of rules) {
    const v = input?.[r.id];
    if (Number.isInteger(v) && v >= 1 && v <= r.choices.length)
      result[r.id] = v;
  }
  return result;
}
module.exports = { rules, validOptions };
