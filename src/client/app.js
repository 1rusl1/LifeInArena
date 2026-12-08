import { createScene } from "./scene.js";
const $ = (selector) => document.querySelector(selector);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const catalog = await fetch("/api/catalog").then((r) => r.json());
const info = await fetch("/api/info").then((r) => r.json());
const scene = createScene($("#world"), catalog);
const heroMap = new Map(catalog.heroes.map((h) => [h.id, h]));
const attributes = { STR: "Сила", AGI: "Ловкость", INT: "Разум" };
const tips = new WeakMap();
const teamColors = [
  "#78c7ac",
  "#83a9e3",
  "#e2c47f",
  "#d89ac0",
  "#b9ce82",
  "#dc9a7d",
];
let socket,
  room,
  slot = -1,
  roster = [],
  state,
  endpoint = "",
  manual = false,
  hosted = false,
  hostTicket = "",
  index = -1,
  modal = "",
  heroChoice,
  shopId,
  shopCat,
  search = "",
  heroFilter = "",
  toastTimer,
  retry = 0,
  reconnectTimer,
  sound = localStorage.getItem("lia.audio") !== "off",
  audioCtx,
  aim = "",
  selectedActor = 0,
  lastMouse = { x: innerWidth / 2, y: innerHeight / 2 },
  selectedInventory = { slot: 0, bag: false },
  lastPhase = "",
  soundStamp = 0,
  ended = false;
const show = (n, on) => n.classList.toggle("hidden", !on);
const act = (kind, more = {}) =>
  send({ t: "input", kind, actor: selectedActor, ...more });
const send = (m) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m));
};
const current = () => state?.players[index];
let selection = new Set();
const groups = new Map();
const ownUnits = () => state?.units?.filter((u) =>
  u.p === index && !u.dead && (u.id === current()?.uid || u.control),
) || [];
function selectUnits(units) {
  selection = new Set(units.map((u) => u.id));
  scene.selected = selection;
  const primary = units.find((u) => u.id === current()?.uid) || units[0];
  selectedActor = primary?.control ? primary.id : 0;
  scene.followId = selectedActor;
}
function issue(kind, args = {}, queue = false) {
  const live = ownUnits().filter((u) => selection.has(u.id));
  if (!live.length || live.some((u) => u.id === current()?.uid)) {
    const target = state?.units.find((u) => u.id === args.target);
    if (kind === "attack" || (kind === "move" && target?.p >= 8))
      playVoice(current()?.hero, "attack", 2);
    else playVoice(current()?.hero, "order", 3);
  }
  if (!live.length) return act(kind, { ...args, actor: 0, queue });
  for (const u of live) act(kind, { ...args, actor: u.id, queue });
}
const controlled = () =>
  state?.units?.find((u) => u.id === selectedActor && u.p === index && !u.dead)
    ?.control || current();
const nameOf = () => localStorage.getItem("lia.name") || "Гладиатор";
function toast(msg) {
  $("#toast").textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").textContent = ""), 3400);
}
function tone(hz = 380, duration = 0.08, volume = 0.05, shape = "sine") {
  if (!sound) return;
  try {
    audioCtx ??= new AudioContext();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    const o = audioCtx.createOscillator(),
      g = audioCtx.createGain();
    o.type = shape;
    o.frequency.setValueAtTime(hz, audioCtx.currentTime);
    o.frequency.exponentialRampToValueAtTime(
      Math.max(32, hz * 0.65),
      audioCtx.currentTime + duration,
    );
    g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(volume, audioCtx.currentTime + 0.012);
    g.gain.exponentialRampToValueAtTime(
      0.0001,
      audioCtx.currentTime + duration,
    );
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + duration + 0.01);
  } catch {}
}
function soundLabel() {
  $("#sound").textContent = "Звук " + (sound ? "вкл." : "выкл.");
}
soundLabel();
$("#sound").onclick = () => {
  sound = !sound;
  localStorage.setItem("lia.audio", sound ? "on" : "off");
  soundLabel();
  tone();
};
$("#full").onclick = () => {
  if (window.desktop) window.desktop.fullscreen();
  else if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
};
const modPath = (file) => "/mods/" + file.split("/").map(encodeURIComponent).join("/");
let voicePlayer, lastVoice = 0, voiceIndex = 0, selectionTime = 0, selectionClicks = 0;
function playVoice(hero, action, variations = 1) {
  const directory = heroMap.get(hero)?.voice;
  const now = performance.now();
  if (action === "select") {
    selectionClicks = now - selectionTime < 1300 ? selectionClicks + 1 : 1;
    selectionTime = now;
    if (selectionClicks >= 3) action = "annoyed";
  }
  if (!sound || !directory || now - lastVoice < 380) return;
  const suffix = variations > 1 ? "-" + (voiceIndex++ % variations + 1) : "";
  const src = modPath(`${directory}/${action}${suffix}.ogg`);
  voicePlayer?.pause();
  voicePlayer = new Audio(src);
  voicePlayer.volume = 0.6;
  lastVoice = now;
  voicePlayer.play().catch(() => {});
}
function art(o, cls = "sloticon", kind = "") {
  if (o?.portrait || o?.modIcon)
    return `<img class="${cls}" src="${esc(modPath(o.portrait || o.modIcon))}" alt="">`;
  if (o?.icon)
    return `<img class="${cls}" src="/assets/icons/${esc(o.icon)}" alt="">`;
  if (o?.id && heroMap.has(o.id)) {
    const model = catalog.models.heroes[o.id];
    const portraits = { Skeleton_Mage: "Mage", Skeleton_Minion: "Barbarian", Skeleton_Rogue: "Rogue", Skeleton_Warrior: "Knight" };
    const f = model?.external
      ? { STR: "Knight", INT: "Mage", AGI: "Rogue" }[o.attr] || "Knight"
      : model?.file?.replace(/\.glb$/, "");
    if (f)
      return `<img class="${cls}" src="/assets/portraits/${esc(portraits[f] || f)}.png" alt="">`;
  }
  const n = String(o?.name || "").toLowerCase();
  const symbol =
    kind === "skill"
      ? "✧"
      : /меч|клин|когт|секир|топор|кинжал|оруж/.test(n)
        ? "⚔"
        : /сапог|скорост|перчат/.test(n)
          ? "➶"
          : /щит|брон|досп|шлем|защит/.test(n)
            ? "⬟"
            : /посох|сфер|амул|маг|разум/.test(n)
              ? "✧"
              : /зель|элик|жизн|здоров/.test(n)
                ? "✚"
                : "◇";
  return `<span class="${cls}" aria-hidden="true">${symbol}</span>`;
}
function button(id, txt, cls = "primary") {
  return `<button id="${id}" class="${cls}">${txt}</button>`;
}
function dialog(key, title, eyebrow, html, wide = false) {
  modal = key;
  $("#dialogtitle").textContent = title;
  $("#eyebrow").textContent = eyebrow;
  $("#dialogbody").innerHTML = html;
  $(".dialog").classList.toggle("wide", wide);
  show($("#overlay"), true);
  show($("#tip"), false);
  $("#dismiss").focus({ preventScroll: true });
}
function close() {
  modal = "";
  show($("#overlay"), false);
  show($("#tip"), false);
}
$("#dismiss").onclick = close;
$("#overlay").onmousedown = (e) => {
  if (e.target === $("#overlay")) close();
};
function help() {
  dialog(
    "help",
    "Управление",
    "ЖИЗНЬ НА АРЕНЕ",
    `<div class="keyhelp"><kbd>ЛКМ / F1</kbd><span>Выбрать бойца, выделить рамкой или вернуться к герою</span><kbd>Двойной ЛКМ</kbd><span>Выбрать своих бойцов того же типа</span><kbd>A / P + ЛКМ</kbd><span>Атака с движением / патруль</span><kbd>H / Shift</kbd><span>Держать позицию / добавить приказ в очередь</span><kbd>Ctrl / Alt + 1–9</kbd><span>Назначить / выбрать группу</span><kbd>Tab</kbd><span>Таблица матча</span><kbd>ПКМ</kbd><span>Идти, атаковать врага или подобрать предмет</span><kbd>← ↑ ↓ →</kbd><span>Движение героя</span><kbd>Q W E R</kbd><span>Применить способность под курсор</span><kbd>K</kbd><span>Изучить способность за очко уровня</span><kbd>1–6</kbd><span>Использовать предмет</span><kbd>B / F8</kbd><span>Лавка / улучшения за души</span><kbd>Пробел</kbd><span>Подтвердить готовность к волне</span><kbd>S</kbd><span>Остановиться</span><kbd>Колесо</kbd><span>Изменить масштаб</span><kbd>Enter / Esc</kbd><span>Чат / меню</span></div>`,
  );
}
$("#help").onclick = help;
function stage(mode) {
  document.body.classList.toggle("playing", mode === "game");
  document.body.classList.toggle("lobbying", mode === "lobby");
  show($("#home"), mode === "home");
  show($("#lobby"), mode === "lobby");
  show($("#hud"), mode === "game");
  scene.setMode(mode);
}
function normalizeEndpoint(value) {
  const str = value.trim();
  if (!str) throw Error("Введите IP или имя компьютера ведущего");
  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(str) ? str : "ws://" + str);
  } catch {
    throw Error("Проверьте адрес хоста");
  }
  if (
    !["http:", "https:", "ws:", "wss:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    !url.hostname
  )
    throw Error("Проверьте адрес хоста");
  return (
    (url.protocol === "https:" || url.protocol === "wss:"
      ? "wss://"
      : "ws://") +
    url.hostname +
    ":" +
    (url.port || 47630) +
    "/arena"
  );
}
function connectionDialog(create) {
  dialog(
    create ? "host" : "join",
    create ? "Создать лобби" : "Присоединиться",
    create ? "СВОЯ ИГРА" : "СЕТЕВАЯ ИГРА",
    `<form id="connectform"><label class="field">Имя гладиатора<input id="nick" maxlength="24" required value="${esc(nameOf())}" autocomplete="off"></label>${create ? `<label class="field">Порт сервера<input id="port" type="number" min="1024" max="65535" required value="${window.desktop ? 47630 : location.port || 47630}"></label>` : `<label class="field">Адрес хоста<input id="address" spellcheck="false" required value="${esc(localStorage.getItem("lia.address") || (!info.uiOnly ? location.host : ""))}" placeholder="192.168.1.10:47630"></label>`}<p class="small">${create ? "Адрес для друзей появится в лобби. Состав отряда — до шести игроков." : "Введите адрес из лобби ведущего. Для игры через интернет подойдёт публичный адрес или адрес общей VPN-сети."}</p>${button("connectgo", create ? "Открыть лобби" : "Подключиться")}</form>`,
  );
  $("#connectform").onsubmit = async (ev) => {
    ev.preventDefault();
    const nick = $("#nick").value.trim();
    if (!nick) return;
    localStorage.setItem("lia.name", nick);
    const go = $("#connectgo");
    go.disabled = true;
    go.textContent = "Подключение…";
    try {
      let address;
      if (create && window.desktop) {
        const r = await window.desktop.host(Number($("#port").value));
        hosted = true;
        hostTicket = r.ticket;
        address = "127.0.0.1:" + r.port;
      } else if (create) address = location.host;
      else {
        address = $("#address").value;
        localStorage.setItem("lia.address", address);
      }
      connect(normalizeEndpoint(address));
    } catch (e) {
      go.disabled = false;
      go.textContent = create ? "Открыть лобби" : "Подключиться";
      toast(
        /EADDRINUSE/.test(e.message)
          ? "Этот порт уже занят. Выберите другой порт."
          : e.message,
      );
    }
  };
}
$("#create").onclick = () => connectionDialog(true);
$("#join").onclick = () => connectionDialog(false);
function connect(url, resume = false) {
  clearTimeout(reconnectTimer);
  manual = false;
  endpoint = url;
  const ws = new WebSocket(url);
  const old = socket;
  socket = ws;
  old?.close();
  let accepted = false,
    reason = "";
  const timeout = setTimeout(() => {
    if (!accepted) {
      reason = "Хост не отвечает";
      ws.close();
    }
  }, 7500);
  ws.onopen = () =>
    ws.send(
      JSON.stringify({
        t: "join",
        v: 1,
        name: nameOf(),
        ...(hosted && url === endpoint && new URL(url).hostname === "127.0.0.1"
          ? { hostTicket }
          : {}),
        token: sessionStorage.getItem("lia.token." + url) || "",
      }),
    );
  ws.onerror = () => {};
  ws.onmessage = (ev) => {
    if (ws !== socket) return;
    const m = JSON.parse(ev.data);
    if (m.t === "welcome") {
      clearTimeout(timeout);
      accepted = true;
      retry = 0;
      slot = m.slot;
      sessionStorage.setItem("lia.token." + url, m.token);
      if (window.desktop && !hosted)
        window.desktop
          .saveGuest({ url, token: m.token, name: nameOf() })
          .catch(() => {});
      sessionStorage.setItem("lia.last", url);
      close();
      if (!resume) tone(420);
    }
    if (m.t === "error") {
      reason = m.message;
      toast(m.message);
    }
    if (m.t === "lobby") {
      const poolChanged = room?.settings.showAllHeroes !== m.settings.showAllHeroes;
      room = m;
      if (poolChanged && modal === "heroes") close();
      if (!m.started) {
        if (state) {
          state = null;
          ended = false;
          lastPhase = "";
          aim = "";
          close();
        }
        stage("lobby");
        drawLobby();
      }
    }
    if (m.t === "start") {
      selectUnits([]);
      if (!state) groups.clear();
      roster = m.roster;
      index = roster.indexOf(slot);
      stage("game");
      close();
    }
    if (m.t === "state") {
      const wasAlive = current() && !current().dead;
      state = m.s;
      if (wasAlive && current()?.dead) playVoice(current().hero, "death");
      if (state.fx?.some((fx) => fx.color === "phone")) {
        tone(525, 0.11, 0.05, "triangle");
        setTimeout(() => tone(690, 0.13, 0.04, "triangle"), 135);
      }
      if (state.phase === "draft") {
        stage("draft");
        drawDraft();
        return;
      }
      if (modal === "draft") close();
      if (
        selectedActor &&
        !state.units.some((u) => u.id === selectedActor && !u.dead)
      )
        selectUnits(ownUnits().filter((u) => selection.has(u.id)));
      scene.followId = selectedActor;
      stage("game");
      scene.update(state, index);
      drawHud();
      if (state.phase !== lastPhase) {
        if (lastPhase && state.phase === "battle") {
          tone(142, 0.3, 0.09, "triangle");
        }
        lastPhase = state.phase;
      } else if (
        state.fx.some((f) => f.kind === "hit" && f.target === current()?.uid) &&
        performance.now() - soundStamp > 390
      ) {
        tone(85, 0.1, 0.032, "triangle");
        soundStamp = performance.now();
      }
      if (state.result && !ended) {
        ended = true;
        results();
      }
    }
  };
  ws.onclose = (event) => {
    clearTimeout(timeout);
    if (ws !== socket || manual) return;
    if (event.reason === "reconnected") {
      home(false);
      toast("Игрок вернулся в лобби через другое окно");
      return;
    }
    if ((accepted || resume) && retry < 10) {
      retry++;
      toast("Связь потеряна. Переподключение…");
      reconnectTimer = setTimeout(
        () => connect(url, true),
        Math.min(4500, 600 * retry),
      );
      return;
    }
    if (!accepted && !resume) {
      const go = $("#connectgo");
      if (go) {
        go.disabled = false;
        go.textContent = "Попробовать снова";
      }
      toast(reason || "Не удалось подключиться к хосту");
    } else {
      home(false);
      toast(reason || "Связь с хостом потеряна");
    }
  };
}
async function home(stopHost) {
  manual = true;
  clearTimeout(reconnectTimer);
  if (socket) {
    if (socket.readyState === WebSocket.OPEN) send({ t: "leave" });
    socket.close();
    socket = null;
  }
  if (stopHost && hosted && window.desktop) {
    await window.desktop.closeHost();
    hosted = false;
  }
  sessionStorage.removeItem("lia.last");
  if (!state || state.result || stopHost) {
    sessionStorage.removeItem("lia.token." + endpoint);
    if (!hosted && !stopHost && window.desktop)
      window.desktop.saveGuest(null).catch(() => {});
  }
  room = null;
  state = null;
  ended = false;
  aim = "";
  close();
  stage("home");
}
function leave() {
  if (state && !state.result) {
    dialog(
      "leave",
      "Покинуть арену?",
      "МАТЧ ИДЁТ",
      `<p>${hosted ? "Сервер на этом компьютере завершит матч для всего отряда." : "Ваш герой останется в текущем матче. Вернуться можно с этого устройства, пока место зарезервировано."}</p>${button("leaveyes", hosted ? "Завершить матч и выйти" : "Отключиться")}`,
    );
    $("#leaveyes").onclick = () => home(hosted);
  } else home(hosted);
}
$("#leaveLobby").onclick = leave;
const ownSlot = () => room?.slots[slot];
function drawLobby() {
  if (!room) return;
  const me = ownSlot();
  if (!me) return;
  const owner = room.owner === slot;
  const people = room.slots.filter(Boolean);
  $("#capacity").textContent = people.length + " / 6";
  $("#seats").innerHTML = room.slots
    .map((p, i) => {
      if (!p)
        return `<div class="seat empty"><span class="sloticon">+</span>Свободное место</div>`;
      const h = heroMap.get(p.hero);
      return `<div class="seat">${art(h)}<div><strong>${esc(p.name)}${i === slot ? " · вы" : ""}</strong><small>${esc(h.name)}${room.owner === i ? " · ведущий" : ""}</small></div><span class="status ${p.ready ? "yes" : ""}">${p.bot ? "ИИ" : p.ready ? "Готов" : "Выбор героя"}</span>${owner && p.bot ? `<button class="quiet" data-rm="${i}" title="Убрать ИИ">×</button>` : ""}</div>`;
    })
    .join("");
  $("#seats")
    .querySelectorAll("[data-rm]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          send({ t: "removeBot", slot: Number(b.dataset.rm) })),
    );
  const h = heroMap.get(me.hero);
  $("#selection").innerHTML =
    `<div class="selectionTitle">${art(h, "portrait")}<div><small>${esc(h.person)}</small><h3>${esc(h.name)}</h3><span class="role">${h.role ? esc(h.role) + " · " : ""}${attributes[h.attr]} · ${h.range > 200 ? "дальний" : "ближний"} бой</span></div></div><div class="traitgrid"><span>Здоровье <b>${h.hp}</b></span><span>Мана <b>${h.mp}</b></span></div>`;
  $("#difficulty").value = room.settings.difficulty;
  $("#difficulty").disabled = !owner;
  $("#gameMode").value = room.settings.mode;
  $("#gameMode").disabled = !owner;
  $("#heroes").disabled =
    me.ready ||
    room.settings.mode === 3 ||
    [2, 4].includes(room.settings.options?.pick);
  $("#ready").textContent = me.ready ? "Отменить готовность" : "Я готов";
  show($("#bot"), owner && people.length < 6);
  show($("#start"), owner);
  $("#start").disabled = !people.every((p) => p.ready && p.online);
  const remote = new URL(endpoint),
    select = $("#networkAddress");
  const addresses = [
    ...new Set([
      ...(remote.hostname === "127.0.0.1" || remote.hostname === "localhost"
        ? []
        : [remote.host]),
      ...(room.addresses || []),
    ]),
  ];
  if (!addresses.length) addresses.push(remote.host);
  const previous = select.value;
  select.replaceChildren(
    ...addresses.map((address) => new Option(address, address)),
  );
  if (addresses.includes(previous)) select.value = previous;
  show(select, addresses.length > 1);
  $("#copy").textContent = addresses.length > 1 ? "Скопировать" : select.value;
}
$("#ready").onclick = () => send({ t: "ready", ready: !ownSlot().ready });
$("#start").onclick = () => send({ t: "start" });
$("#bot").onclick = () => send({ t: "bot" });
$("#difficulty").onchange = (e) =>
  send({ t: "settings", difficulty: Number(e.target.value) });
$("#gameMode").onchange = (e) =>
  send({ t: "settings", mode: Number(e.target.value) });
$("#ruleSettings").onclick = () => {
  const owner = room.owner === slot,
    preset = room.settings.difficulty - 1,
    opts = room.settings.options || {};
  dialog(
    "rules",
    "Правила карты",
    "ПАРАМЕТРЫ ЛОББИ",
    '<div class="rulegrid">' +
      catalog.rules
        .map(
          (r) =>
            '<label class="field">' +
            esc(r.label) +
            '<select data-rule="' +
            r.id +
            '" ' +
            (owner ? "" : "disabled") +
            ">" +
            r.choices
              .map(
                (choice, j) =>
                  '<option value="' +
                  (j + 1) +
                  '" ' +
                  ((opts[r.id] || r.presets[preset]) === j + 1
                    ? "selected"
                    : "") +
                  ">" +
                  esc(choice) +
                  "</option>",
              )
              .join("") +
            "</select></label>",
        )
        .join("") +
      "</div>" +
      (owner
        ? `<label class="field"><span><input type="checkbox" id="showAllHeroes" ${room.settings.showAllHeroes ? "checked" : ""}> Все герои (${catalog.heroes.length})</span></label>${button("saveRules", "Применить")}`
        : ""),
    true,
  );
  if (owner)
    $("#saveRules").onclick = () => {
      const options = {};
      $("#dialogbody")
        .querySelectorAll("[data-rule]")
        .forEach((el) => {
          const r = catalog.rules.find((r) => r.id === el.dataset.rule),
            v = Number(el.value);
          if (v !== r.presets[preset]) options[r.id] = v;
        });
      send({ t: "settings", options, showAllHeroes: $("#showAllHeroes").checked });
      close();
    };
};
$("#copy").onclick = async () => {
  const text = $("#networkAddress").value;
  try {
    if (window.desktop) await window.desktop.copy(text);
    else await navigator.clipboard.writeText(text);
    toast("Адрес скопирован");
  } catch {
    toast(text);
  }
};
$("#heroes").onclick = () => {
  heroChoice = ownSlot().hero;
  heroFilter = "";
  search = "";
  const pool = room.heroPool || catalog.heroes.map((h) => h.id);
  dialog(
    "heroes",
    "Выбор гладиатора",
    pool.length + " ГЕРОЕВ",
    `<div class="picklayout"><div><input class="search" id="heroquery" placeholder="Найти героя или имя" autocomplete="off"><div id="herofilters" class="filters"></div><div id="herogrid" class="herogrid"></div></div><div id="herodetail" class="hero-detail"></div></div>`,
    true,
  );
  const draw = () => {
    const list = pool.map((id) => heroMap.get(id)).filter(
      (h) =>
        (!heroFilter || h.attr === heroFilter) &&
        (h.name + " " + h.person).toLowerCase().includes(search.toLowerCase()),
    );
    $("#herofilters").innerHTML = Object.entries({ "": "Все", ...attributes })
      .map(
        ([k, t]) =>
          `<button class="${heroFilter === k ? "active" : ""}" data-k="${k}">${t}</button>`,
      )
      .join("");
    $("#herofilters")
      .querySelectorAll("button")
      .forEach(
        (b) =>
          (b.onclick = () => {
            heroFilter = b.dataset.k;
            draw();
          }),
      );
    $("#herogrid").innerHTML =
      list
        .map(
          (h) =>
            `<button class="herotile ${h.id === heroChoice ? "active" : ""}" data-id="${h.id}" ${room.settings.options?.pick !== 3 && room.slots.some((p) => p && p.id !== slot && p.hero === h.id) ? "disabled" : ""}>${art(h)}<span>${esc(h.name)}</span></button>`,
        )
        .join("") || "<p>Герой не найден</p>";
    $("#herogrid")
      .querySelectorAll("button")
      .forEach(
        (b) =>
          (b.onclick = () => {
            heroChoice = b.dataset.id;
            draw();
          }),
      );
    const h = heroMap.get(heroChoice);
    $("#herodetail").innerHTML =
      `<div class="selectionTitle">${art(h, "portrait")}<div><small>${esc(h.person)}</small><h3>${esc(h.name)}</h3><span class="role">${h.role ? esc(h.role) + " · " : ""}${attributes[h.attr]} · ${h.range > 200 ? "Дальний" : "Ближний"} бой</span></div></div><div class="traitgrid"><span>Сила ${h.str}</span><span>Ловкость ${h.agi}</span><span>Разум ${h.int}</span></div><p class="story">${esc(h.story.split("\n")[0])}</p><div class="smallskills">${h.skills
        .slice(0, 4)
        .map(
          (a, i) =>
            `<span data-tip="${esc(a.desc)}"><em>${["Q", "W", "E", "R"][i]}</em>${esc(a.name)}</span>`,
        )
        .join("")}</div>${button("pickhero", "Выбрать героя")}`;
    $("#pickhero").onclick = () => {
      send({ t: "hero", hero: heroChoice });
      playVoice(heroChoice, "select", 3);
      close();
    };
  };
  $("#heroquery").oninput = (e) => {
    search = e.target.value;
    draw();
  };
  draw();
};
function square(o, key, tag) {
  if (!o)
    return `<button class="sq empty" ${tag} aria-label="Пустая ячейка"><kbd>${key}</kbd></button>`;
  const cooldown = o.cd > 0.1
    ? `<span class="cool" ${o.skill ? `style="--cool:${Math.min(100, 100 * o.cd / Math.max(o.cooldown || o.cd, 0.1))}%"` : ""}>${Math.ceil(o.cd)}</span>`
    : "";
  const rank = o.skill && o.maxLevel > 1 ? `<span class="skillRank">${o.l}/${o.maxLevel}</span>` : "";
  return `<button class="sq" ${tag} aria-label="${esc(o.name)}" data-tip="${esc(o.name + "\n" + (o.desc || ""))}">${art(o, "spellart", o.skill ? "skill" : "")}<kbd>${esc(key)}</kbd>${cooldown}${rank}${o.count > 1 ? `<span class="qty">${o.count}</span>` : ""}</button>`;
}
let lastPortrait = "",
  lastSpells = "",
  lastInv = "",
  lastLog = 0;
let draftKey = "";
function drawDraft() {
  const d = state.draft,
    turn = current()?.turn,
    active = state.players.filter((p) => p.turn).map((p) => p.name);
  const key = JSON.stringify([
    turn,
    d.ban,
    d.round,
    d.available.length,
    active,
    state.players.map((p) => p.hero),
  ]);
  if (key === draftKey && modal === "draft") return;
  draftKey = key;
  const bans = d.banned.map((id) => heroMap.get(id)?.name).filter(Boolean);
  const teams = [0, 1].map((side) =>
    state.players
      .slice(
        (side * state.players.length) / 2,
        ((side + 1) * state.players.length) / 2,
      )
      .map(
        (p) =>
          esc(p.name) + (p.hero ? " · " + esc(heroMap.get(p.hero)?.name) : ""),
      )
      .join("<br>"),
  );
  const choices = turn
    ? '<input id="draftquery" class="search" placeholder="Найти героя"><div id="draftpicks" class="herogrid"></div>'
    : "";
  dialog(
    "draft",
    d.ban ? "Запрет героев" : "Выбор героев",
    "ТУРНИР КЛАНОВ",
    '<div class="draftteams"><div><strong>Клан Света</strong><p>' +
      teams[0] +
      "</p></div><div><strong>Клан Тьмы</strong><p>" +
      teams[1] +
      "</p></div></div>" +
      '<p class="role">' +
      (turn
        ? "Ваш ход · 20 секунд"
        : active.length
          ? "Ход отряда · " + esc(active.join(", "))
          : "Подготовка следующего этапа") +
      "</p>" +
      (bans.length
        ? '<p class="small">Запрещены · ' + esc(bans.join(", ")) + "</p>"
        : "") +
      choices,
    true,
  );
  if (turn) {
    const grid = $("#draftpicks"),
      query = $("#draftquery");
    const draw = () => {
      grid.innerHTML = d.available
        .map((id) => heroMap.get(id))
        .filter((h) => h.name.toLowerCase().includes(query.value.toLowerCase()))
        .map(
          (h) =>
            '<button class="herotile" data-choice="' +
            esc(h.id) +
            '">' +
            art(h) +
            "<span>" +
            esc(h.name) +
            "</span></button>",
        )
        .join("");
    };
    grid.onclick = (ev) => {
      const cell = ev.target.closest("[data-choice]");
      if (cell) act("draft", { id: cell.dataset.choice });
    };
    query.oninput = draw;
    draw();
  }
}
function drawHud() {
  const u = current();
  if (!u) return;
  $("#phase").textContent =
    (state.phase === "prep"
      ? "ПОДГОТОВКА"
      : state.phase === "duel"
        ? "ДУЭЛЬ"
        : "ВОЛНА") +
    " · " +
    state.wave +
    " / 30";
  $("#wave").textContent = state.waveName;
  $("#objective").textContent =
    state.phase === "prep"
      ? "До выхода на арену · " + state.left + " с"
      : state.phase === "duel"
        ? "Поединок гладиаторов"
        : "Врагов в волне · " +
          state.remaining +
          "   /   Алтарей · " +
          state.altars;
  if (state.wave === 26 && state.phase === "battle" && state.portals)
    $("#objective").textContent =
      "Подтолкните глыбы к порталам · " +
      state.portals.filter((p) => p.closed).length +
      " / 3";
  if (state.safeZone)
    $("#objective").textContent = "Кладбище · перейдите в зелёный сектор";
  if (state.pulses)
    $("#objective").textContent =
      "Аскерус · отойдите к краю и уклоняйтесь от волн";
  if (state.clans)
    $("#objective").textContent +=
      " · Свет " + state.clans[0] + " / Тьма " + state.clans[1];
  $("#gold").textContent = u.gold;
  $("#souls").textContent = u.souls;
  const selected = controlled();
  const actor = state.units.find((v) => v.id === selectedActor && v.control);
  $("#hudhero").textContent = actor ? selected.name : heroMap.get(u.hero)?.name || u.name;
  $("#level").textContent = actor ? "" : "Ур. " + u.level;
  $("#hp").textContent = selected.hp + " / " + selected.hpMax;
  $("#mp").textContent = selected.mp + " / " + selected.mpMax;
  $("#hpbar").style.width = (100 * selected.hp) / Math.max(1, selected.hpMax) + "%";
  $("#mpbar").style.width = (100 * selected.mp) / Math.max(1, selected.mpMax) + "%";
  $("#stats").textContent = selected.dead ? "Герой пал" : `Урон ${selected.atk} · Броня ${selected.armor}`;
  $("#attributes").innerHTML = Object.entries(attributes).map(([id, name]) =>
    `<span ${id === selected.primary ? 'class="primaryAttr"' : ""}>${name} <b>${selected.attrs?.[id] ?? "—"}</b></span>`,
  ).join("");
  $("#learn").textContent = u.points ? "+" + u.points : "K";
  $("#learn").setAttribute("aria-label", u.points ? `Изучить способности (${u.points} очков)` : "Способности · K");
  const portraitType = actor?.t || u.hero;
  if (portraitType !== lastPortrait) {
    lastPortrait = portraitType;
    const portrait = actor ? null : heroMap.get(portraitType)?.portrait;
    show($("#skinPortrait"), !!portrait);
    show($("#unitPortrait"), !portrait);
    if (portrait) $("#skinPortrait").src = modPath(portrait);
    else scene.drawPortrait?.($("#unitPortrait"), portraitType, actor ? "creeps" : "heroes", index);
  }
  $("#skip").textContent = u.ready
    ? "Готов · ожидаем отряд"
    : "Готов к волне  ␣";
  show($("#skip"), state.phase === "prep");
  const spells = Array.from({ length: Math.max(12, selected.skills.length) }, (_, i) => {
    const a = selected.skills[i];
    return a
      ? square({ ...a, skill: true }, a.key || (a.passive ? "◆" : ""), `data-sp="${i}"`)
      : '<span class="sq empty" aria-hidden="true"></span>';
  }).join("");
  if (spells !== lastSpells) {
    lastSpells = spells;
    $("#spells").innerHTML = spells;
    $("#spells")
      .querySelectorAll("[data-sp]")
      .forEach((b) => (b.onclick = () => selectSpell(Number(b.dataset.sp))));
  }
  const inv = u.inv
    .map((it, i) =>
      square(
        it ? { ...catalog.items[it.id], ...it } : null,
        i + 1,
        `data-it="${i}"`,
      ),
    )
    .join("");
  if (inv !== lastInv) {
    lastInv = inv;
    $("#inv").innerHTML = inv;
    $("#inv")
      .querySelectorAll("button")
      .forEach((b) => {
        b.onclick = () => {
          const i = Number(b.dataset.it);
          if (u.inv[i] && catalog.items[u.inv[i].id]?.active) use(i, true);
          else inventory(i, false);
        };
        b.oncontextmenu = (e) => {
          e.preventDefault();
          inventory(Number(b.dataset.it), false);
        };
      });
  }
  $("#team").innerHTML = state.players
    .map(
      (p, i) =>
        `<div class="teamrow ${p.dead ? "dead" : ""}"><b>${p.dead ? "†" : p.level}</b>${esc(p.name)}<span style="width:${(100 * p.hp) / Math.max(1, p.hpMax)}%;background:${teamColors[i]}"></span></div>`,
    )
    .join("");
  const boss = state.units
    .filter((v) => v.boss && v.p >= 8 && !v.dead)
    .sort((a, b) => b.m - a.m)[0];
  $("#bossbar").innerHTML =
    boss && state.phase === "battle"
      ? `Босс · ${boss.h} / ${boss.m}<b style="width:${(100 * boss.h) / boss.m}%"></b>`
      : "";
  const msg = state.logs
    .filter(
      (l) =>
        (l.recipients.includes(-1) || l.recipients.includes(index)) &&
        !/^PLAYER_|^Ваша версия|^-/.test(l.text),
    )
    .at(-1);
  if (msg && msg.id !== lastLog) {
    lastLog = msg.id;
    $("#hudlog").textContent = msg.text.split("\n")[0].slice(0, 160);
  }
  $("#aimhint").textContent = aim
    ? "Выберите цель · ЛКМ     Отмена · Esc"
    : u.dead
      ? "Герой пал · наблюдение за отрядом"
      : selectedActor
        ? controlled().name + " · F1 — герой"
        : "";
  if (u.bet && state.fighters)
    $("#objective").textContent =
      "Ставка · " +
      u.bet.gold +
      " зол. · ← " +
      state.fighters[0] +
      " / " +
      state.fighters[1] +
      " → · ↑↓ сумма";
  if (u.dialog && modal !== "mapdialog") {
    dialog(
      "mapdialog",
      u.dialog.title || "Выбор",
      "АРЕНА",
      u.dialog.buttons
        .map(
          (b) =>
            '<button class="secondary" data-mapbutton="' +
            b.id +
            '">' +
            esc(b.text) +
            "</button>",
        )
        .join(""),
    );
    $("#dialogbody")
      .querySelectorAll("[data-mapbutton]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            act("dialog", { button: Number(b.dataset.mapbutton) });
            close();
          }),
      );
  }
  mini();
  if (modal === "shop") updateWallet();
  if (modal === "learn") drawLearn();
  if (modal === "research") drawResearch();
  if (modal === "inventory") drawInventory();
}
function selectSpell(i) {
  const a = controlled()?.skills[i];
  if (!a) return;
  if (a.passive) {
    toast(a.name + " · пассивная способность");
    return;
  }
  if (a.cd > 0.1 || controlled().mp < a.mp) {
    toast(a.cd ? "Перезарядка · " + Math.ceil(a.cd) + " с" : "Не хватает маны");
    return;
  }
  if (!a.range || a.point === 0) {
    act("cast", { id: a.id });
    if (a.key === "R") playVoice(current()?.hero, "ultimate");
    tone(325);
    return;
  }
  aim = a.id;
  $("#aimhint").textContent = "Выберите цель · ЛКМ     Отмена · Esc";
}
function use(i, fromPanel = false) {
  const item = catalog.items[current()?.inv?.[i]?.id];
  if (fromPanel && item?.aimed) {
    aim = "item:" + i;
    $("#aimhint").textContent = "Выберите цель предмета · ЛКМ";
    return;
  }
  const a = scene.aim(lastMouse.x, lastMouse.y);
  act("use", { slot: i, ...a });
}
function mini() {
  const c = $("#minimap"),
    a = c.getContext("2d");
  a.clearRect(0, 0, c.width, c.height);
  const project = (x, y) => [
    ((x + 4096) / 8192) * c.width,
    ((4096 - y) / 8192) * c.height,
  ];
  a.strokeStyle = "#7d876547";
  a.strokeRect(7, 8, c.width - 14, c.height - 16);
  for (const p of state.portals || []) {
    const [x, y] = project(p.x, p.y);
    a.strokeStyle = p.closed ? "#799e89" : "#efbe79";
    a.strokeRect(x - 2, y - 2, 4, 4);
  }
  for (const u of state.units) {
    if (u.dead) continue;
    const [x, y] = project(u.x, u.y);
    if (u.p < 8) {
      a.fillStyle = teamColors[u.p % 6];
      a.beginPath();
      a.arc(x, y, 2.7, 0, Math.PI * 2);
      a.fill();
    } else {
      a.fillStyle =
        u.form === "ice"
          ? u.locked
            ? "#64ffff"
            : "#b5d7e3"
          : u.boss
            ? "#ffd090"
            : "#b96c63";
      a.fillRect(x, y, u.boss ? 3 : 2, u.boss ? 3 : 2);
    }
  }
}
function learn() {
  dialog(
    "learn",
    "Способности",
    "РАЗВИТИЕ ГЕРОЯ",
    '<div id="skilloptions"></div>',
  );
  drawLearn();
}
let learnKey = "";
function drawLearn() {
  const p = current(),
    container = $("#skilloptions");
  if (!p || !container) return;
  const key = JSON.stringify([p.points, p.level, p.learn]);
  if (container.childElementCount && key === learnKey) return;
  learnKey = key;
  const h = heroMap.get(p.hero);
  container.innerHTML =
    `<p class="small">Свободные очки · ${p.points}</p>` +
    p.learn
      .map((k) => {
        const a = h.skills.find((s) => s.id === k.id) || k;
        return `<button class="skillrow" data-id="${k.id}" data-tip="${esc(a.desc)}" ${!p.points || p.level < k.req || k.level >= k.max ? "disabled" : ""}>${art(a, "sloticon", "skill")}<div><strong>${esc(a.name)}</strong><small>Уровень ${k.level} / ${k.max}</small></div><span class="right">${k.level >= k.max ? "Максимум" : p.level < k.req ? "Ур. " + k.req : "Изучить +"}</span></button>`;
      })
      .join("");
  container.querySelectorAll("button").forEach(
    (b) =>
      (b.onclick = () => {
        act("learn", { id: b.dataset.id });
        tone(530);
      }),
  );
}
$("#learn").onclick = learn;
function research() {
  dialog(
    "research",
    "Улучшения",
    "ПАНЕЛЬ ГЛАДИАТОРА",
    '<div id="researchoptions"></div>',
  );
  drawResearch();
}
let researchKey = "";
function drawResearch() {
  const p = current(),
    el = $("#researchoptions");
  if (!el || !p) return;
  const key = JSON.stringify([
    p.souls,
    p.research.map((a) => [a.level, a.locked]),
  ]);
  if (el.childElementCount && key === researchKey) return;
  researchKey = key;
  el.innerHTML =
    `<p>Души · ${p.souls}</p>` +
    p.research
      .map(
        (a) =>
          `<button class="skillrow" data-id="${a.id}" data-tip="${esc(a.desc)}" ${a.locked || a.level >= a.max || p.souls < a.cost ? "disabled" : ""}>${art(a)}<div><strong>${esc(a.name)}</strong><small>Ур. ${a.level} / ${a.max}</small></div><span class="right">${a.locked ? "Закрыто" : "✧ " + a.cost}</span></button>`,
      )
      .join("");
  el.querySelectorAll("button").forEach(
    (b) => (b.onclick = () => act("research", { id: b.dataset.id })),
  );
}
$("#research").onclick = research;
function shop() {
  if (!state) return;
  shopCat = "all";
  shopId = state.shops[0]?.items[0];
  search = "";
  dialog(
    "shop",
    "Лавка арены",
    "СНАРЯЖЕНИЕ",
    `<div class="row" style="gap:12px"><input class="search" id="shopquery" placeholder="Поиск по предметам и рецептам"><span id="shopwallet" style="white-space:nowrap"></span></div><div id="shops" class="filters"></div><div class="shoplayout"><div class="shoplist"><div id="wares" class="itemgrid"></div></div><div id="ware" class="itemdetail"></div></div>`,
    true,
  );
  $("#shopquery").oninput = (e) => {
    search = e.target.value.toLowerCase();
    drawShop();
  };
  drawShop();
}
function updateWallet() {
  const p = current();
  if ($("#shopwallet") && p)
    $("#shopwallet").textContent = "◆ " + p.gold + "   ✧ " + p.souls;
  const a = catalog.items[shopId];
  if ($("#buy") && a && p)
    $("#buy").disabled = p.gold < a.gold || p.souls < a.souls;
}
function drawShop() {
  const shops = state.shops;
  $("#shops").innerHTML =
    `<button data-cat="all" class="${shopCat === "all" ? "active" : ""}">Все</button>` +
    shops
      .map(
        (s) =>
          `<button class="${shopCat === s.id ? "active" : ""}" data-cat="${s.id}">${esc(s.name)}</button>`,
      )
      .join("");
  $("#shops")
    .querySelectorAll("button")
    .forEach(
      (b) =>
        (b.onclick = () => {
          shopCat = b.dataset.cat;
          shopId = null;
          drawShop();
        }),
    );
  const ids = [
    ...new Set(
      shops
        .filter((s) => shopCat === "all" || s.id === shopCat)
        .flatMap((s) => s.items),
    ),
  ].filter((id) => catalog.items[id]?.name.toLowerCase().includes(search));
  if (!ids.includes(shopId)) shopId = ids[0];
  $("#wares").innerHTML =
    ids
      .map((id) => {
        const a = catalog.items[id];
        return `<button class="itemrow ${id === shopId ? "active" : ""}" data-id="${esc(id)}">${art(a)}<div><strong>${esc(a.name)}</strong><small>${a.souls ? "✧ " + a.souls : "◆ " + a.gold}</small></div></button>`;
      })
      .join("") || "<p>Предметы не найдены</p>";
  $("#wares")
    .querySelectorAll("button")
    .forEach(
      (b) =>
        (b.onclick = () => {
          shopId = b.dataset.id;
          drawShop();
        }),
    );
  const a = catalog.items[shopId];
  $("#ware").innerHTML = a
    ? `<h3>${esc(a.name)}</h3><p>${esc(a.desc)}</p>${button("buy", "Купить · " + (a.souls ? "✧ " + a.souls : "◆ " + a.gold))}<button id="quickbuy" class="smallbutton" style="margin-top:8px">Быстрая сборка · ${current().quick ? "вкл." : "выкл."}</button>`
    : "";
  if (a) {
    $("#buy").onclick = () => {
      act("buy", { id: a.id });
      tone(650);
    };
    $("#quickbuy").onclick = () => {
      act("quickbuy");
      setTimeout(() => {
        if (modal === "shop") drawShop();
      }, 200);
    };
  }
  updateWallet();
}
$("#shop").onclick = shop;
function inventory(slot = 0, bag = false) {
  selectedInventory = { slot, bag };
  dialog("inventory", "Инвентарь", "СНАРЯЖЕНИЕ", '<div id="invcontent"></div>');
  drawInventory();
}
let inventoryKey = "";
function drawInventory() {
  const u = current(),
    el = $("#invcontent");
  if (!el || !u) return;
  const key = JSON.stringify([
    u.inv.map((x) => x?.id),
    u.bag.map((x) => x?.id),
    selectedInventory,
  ]);
  if (el.childElementCount && key === inventoryKey) return;
  inventoryKey = key;
  const pick = selectedInventory,
    it = (pick.bag ? u.bag : u.inv)[pick.slot],
    a = catalog.items[it?.id];
  el.innerHTML =
    [
      ["Герой", u.inv, false],
      ["Панель улучшений", u.bag, true],
    ]
      .map(
        ([name, list, bag]) =>
          `<p>${name}</p><div class="squares">${list.map((it, i) => square(it ? { ...catalog.items[it.id], ...it } : null, i + 1, `data-n="${i}" data-b="${bag ? 1 : 0}"`)).join("")}</div>`,
      )
      .join("") +
    (a
      ? `<h3 style="margin-top:17px">${esc(a.name)}</h3><p class="detailtext">${esc(a.desc)}</p><div class="buttons">${["transfer", "drop", "sell"].map((k, i) => `<button class="smallbutton" data-action="${k}">${[pick.bag ? "Передать герою" : "Переложить в панель", "Выбросить", "Продать"][i]}</button>`).join("")}</div>`
      : "<p>Пустая ячейка</p>");
  el.querySelectorAll("[data-n]").forEach(
    (b) =>
      (b.onclick = () => {
        selectedInventory = {
          slot: Number(b.dataset.n),
          bag: b.dataset.b === "1",
        };
        drawInventory();
      }),
  );
  el.querySelectorAll("[data-action]").forEach(
    (b) => (b.onclick = () => act(b.dataset.action, selectedInventory)),
  );
}
$("#bag").onclick = () => inventory();
$("#skip").onclick = () => act("skip");
function scoreboard() {
  const b = state.board;
  dialog(
    "score",
    "Таблица матча",
    "АРЕНА",
    '<p class="small">' +
      esc(b?.title || "") +
      '</p><div style="overflow:auto"><table class="endtable">' +
      (b?.rows || [])
        .map(
          (r) =>
            "<tr>" + r.map((c) => "<td>" + esc(c) + "</td>").join("") + "</tr>",
        )
        .join("") +
      "</table></div>",
    true,
  );
}
function menu() {
  dialog(
    "menu",
    "Меню матча",
    "АРЕНА",
    `<div class="menuactions">${button("resume", "Продолжить")}${button("scoreboard", "Таблица матча · Tab", "secondary")}${button("controls", "Управление", "secondary")}${button("exitgame", "Покинуть матч", "secondary")}</div>`,
  );
  $("#resume").onclick = close;
  $("#scoreboard").onclick = scoreboard;
  $("#controls").onclick = help;
  $("#exitgame").onclick = leave;
}
$("#ingameMenu").onclick = menu;
function results() {
  dialog(
    "results",
    state.clans
      ? ["Ничья", "Победа клана Света", "Победа клана Тьмы"][
          state.winningClan || 0
        ]
      : state.result === "victory"
        ? "Победа гладиаторов"
        : "Отряд пал",
    "ИТОГИ МАТЧА",
    `<p>Волна ${state.wave} из 30 · ${esc(state.waveName)}</p><table class="endtable"><thead><tr><th>Игрок</th><th>Герой</th><th>Ур.</th></tr></thead><tbody>${state.players.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(heroMap.get(p.hero)?.name)}</td><td>${p.level}</td></tr>`).join("")}</tbody></table><div class="buttons">${room.owner === slot ? button("rematch", "Вернуться в лобби") : ""}${button("exitend", "Главное меню", "secondary")}</div>`,
  );
  if ($("#rematch")) $("#rematch").onclick = () => send({ t: "reset" });
  $("#exitend").onclick = () => home(hosted);
}
function pointer(ev) {
  lastMouse = { x: ev.clientX, y: ev.clientY };
  scene.showAllBars = ev.altKey;
  const target = state && !modal && ev.target === scene.canvas;
  scene.hoveredId = target ? scene.aim(ev.clientX, ev.clientY).target : null;
}
$("#wave").onclick = () => {
  if (!state) return;
  const info = catalog.waveDescriptions[state.wave - 1] || "";
  dialog(
    "wave",
    state.waveName,
    "ВОЛНА " + state.wave + " / 30",
    '<p class="story">' + esc(info) + "</p>",
  );
};
window.addEventListener("pointermove", pointer);
const canvas = scene.canvas;
canvas.addEventListener("contextmenu", (ev) => ev.preventDefault());
const selectionBox = $("#selectionBox");
let drag;
const bounds = (start, end) => ({
  left: Math.min(start.x, end.x),
  right: Math.max(start.x, end.x),
  top: Math.min(start.y, end.y),
  bottom: Math.max(start.y, end.y),
});
function cancelDrag() {
  drag = null;
  show(selectionBox, false);
}
canvas.addEventListener("pointerdown", (ev) => {
  if (!state || modal || !current() || state.phase === "draft") return;
  pointer(ev);
  if (ev.button === 0 && !aim) {
    drag = { ...lastMouse, pointer: ev.pointerId };
    canvas.setPointerCapture(ev.pointerId);
    return;
  }
  const a = scene.aim(ev.clientX, ev.clientY);
  if (aim && ev.button === 0) {
    if (aim.startsWith("order:")) issue(aim.slice(6), a, ev.shiftKey);
    else if (aim.startsWith("item:")) act("use", { slot: Number(aim.slice(5)), ...a });
    else act("cast", { id: aim, ...a });
    aim = "";
    tone(325);
  } else if (ev.button === 2) {
    aim = "";
    issue("move", a, ev.shiftKey);
    scene.effect("click", a.x, a.y);
  }
});
canvas.addEventListener("pointermove", (ev) => {
  if (drag?.pointer !== ev.pointerId) return;
  pointer(ev);
  const rect = bounds(drag, lastMouse);
  show(selectionBox, Math.hypot(lastMouse.x - drag.x, lastMouse.y - drag.y) >= 6);
  Object.assign(selectionBox.style, {
    left: rect.left + "px",
    top: rect.top + "px",
    width: rect.right - rect.left + "px",
    height: rect.bottom - rect.top + "px",
  });
});
canvas.addEventListener("pointerup", (ev) => {
  if (drag?.pointer !== ev.pointerId || ev.button !== 0) return;
  const start = drag;
  cancelDrag();
  if (!state || modal || !current()) return;
  pointer(ev);
  const own = ownUnits();
  if (Math.hypot(lastMouse.x - start.x, lastMouse.y - start.y) >= 6) {
    const { left, right, top, bottom } = bounds(start, lastMouse);
    selectUnits(own.filter((u) => {
      const point = scene.projectUnit(u);
      return point && point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
    }));
    drawHud();
    return;
  }
  const a = scene.aim(ev.clientX, ev.clientY);
  const ally = own.find((u) => u.id === a.target);
  if (ally) {
    selectUnits([ally]);
    if (ally.id === current()?.uid) playVoice(current()?.hero, "select", 3);
    drawHud();
  } else if (a.target) {
    issue("move", a, ev.shiftKey);
    scene.effect("click", a.x, a.y);
  }
});
canvas.addEventListener("pointercancel", cancelDrag);
canvas.addEventListener("lostpointercapture", cancelDrag);
canvas.addEventListener("dblclick", (ev) => {
  if (!state || modal || aim) return;
  const own = ownUnits();
  const target = scene.aim(ev.clientX, ev.clientY).target;
  const ally = own.find((u) => u.id === target);
  if (!ally) return;
  selectUnits(own.filter((u) => u.t === ally.t));
  drawHud();
});
canvas.addEventListener(
  "wheel",
  (ev) => {
    if (state) {
      scene.zoom = Math.min(
        34,
        Math.max(10, scene.zoom + Math.sign(ev.deltaY) * 1.5),
      );
      ev.preventDefault();
    }
  },
  { passive: false },
);
const held = new Set();
window.addEventListener("blur", () => { held.clear(); scene.showAllBars = false; });
window.addEventListener("keyup", (ev) => {
  held.delete(ev.code);
  scene.showAllBars = ev.altKey;
  if (current()?.bet && ev.code.startsWith("Arrow"))
    act("betKey", { key: ev.code.slice(5).toUpperCase(), held: false });
});
window.addEventListener("keydown", (ev) => {
  scene.showAllBars = ev.altKey;
  if (
    ev.code === "Tab" &&
    state &&
    state.phase !== "draft" &&
    !/INPUT|TEXTAREA/.test(ev.target.tagName)
  ) {
    ev.preventDefault();
    if (!ev.repeat) {
      if (modal === "score") close();
      else if (!modal) scoreboard();
    }
    return;
  }
  if (ev.code === "F1" && state) {
    ev.preventDefault();
    selectUnits(ownUnits().filter((u) => u.id === current()?.uid));
    return;
  }
  if (ev.code === "Escape") {
    ev.preventDefault();
    if (!$("#chat").classList.contains("hidden")) {
      show($("#chat"), false);
      $("#chatfield").blur();
    } else if (modal) close();
    else if (aim) aim = "";
    else if (state) menu();
    return;
  }
  if (
    /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName) ||
    modal ||
    !state ||
    !current() ||
    state.phase === "draft"
  )
    return;
  if (ev.code.startsWith("Arrow")) {
    if (current()?.bet) {
      if (!ev.repeat)
        act("betKey", { key: ev.code.slice(5).toUpperCase(), held: true });
    } else held.add(ev.code);
    ev.preventDefault();
    return;
  }
  if (ev.repeat) return;
  if (/^Digit[1-9]$/.test(ev.code) && (ev.ctrlKey || ev.altKey)) {
    ev.preventDefault();
    const key = ev.code.slice(5);
    if (ev.ctrlKey) {
      const ids = selection.size ? [...selection] : [current().uid];
      groups.set(key, ids);
    } else if (groups.has(key)) {
      const ids = groups.get(key);
      selectUnits(ownUnits().filter((u) => ids.includes(u.id)));
      drawHud();
    }
    return;
  }
  const k = ev.code.replace("Key", "");
  if (k === "B") shop();
  else if (k === "K") learn();
  else if (k === "F8") {
    ev.preventDefault();
    research();
  } else if (k === "Enter") {
    ev.preventDefault();
    show($("#chat"), true);
    $("#chatfield").focus();
  } else if (k === "Space") {
    ev.preventDefault();
    if (state.phase === "prep") act("skip");
  } else if (k === "A" || k === "P") {
    aim = k === "A" ? "order:attackMove" : "order:patrol";
    toast(k === "A" ? "Укажите точку атаки с движением" : "Укажите точку патруля");
  } else if (k === "H") issue("hold", {}, ev.shiftKey);
  else if (k === "S") issue("stop", {}, ev.shiftKey);
  else if (/^Digit[1-6]$/.test(k)) use(Number(k.slice(-1)) - 1);
  else {
    const a = controlled().skills.find((s) => s.key === k && !s.passive);
    if (a) {
      const dest = scene.aim(lastMouse.x, lastMouse.y);
      act("cast", { id: a.id, ...dest });
      if (a.key === "R") playVoice(current()?.hero, "ultimate");
      tone(330);
    }
  }
});
setInterval(() => {
  if (!held.size || !state || modal) return;
  const h = state.units.find((u) => u.id === current()?.uid);
  if (!h) return;
  const x = Number(held.has("ArrowRight")) - Number(held.has("ArrowLeft")),
    y = Number(held.has("ArrowUp")) - Number(held.has("ArrowDown"));
  if (x || y) act("move", { x: h.x + x * 100, y: h.y + y * 100 });
}, 95);
$("#chat").onsubmit = (ev) => {
  ev.preventDefault();
  const f = $("#chatfield");
  if (f.value.trim()) act("chat", { text: f.value });
  f.value = "";
  f.blur();
  show($("#chat"), false);
};
document.addEventListener("pointerover", (ev) => {
  const t = ev.target.closest?.("[data-tip]");
  if (!t || !t.dataset.tip) return;
  const el = $("#tip");
  el.textContent = t.dataset.tip.slice(0, 700);
  show(el, true);
  const b = t.getBoundingClientRect();
  el.style.left =
    Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, b.left)) + "px";
  el.style.top = Math.max(8, b.top - el.offsetHeight - 7) + "px";
});
document.addEventListener("pointerout", (ev) => {
  if (ev.target.closest?.("[data-tip]")) show($("#tip"), false);
});
if (window.desktop) {
  const seat = await window.desktop.lastGuest().catch(() => null);
  if (seat?.url && seat.token) {
    sessionStorage.setItem("lia.token." + seat.url, seat.token);
    localStorage.setItem("lia.address", new URL(seat.url).host);
    if (!localStorage.getItem("lia.name"))
      localStorage.setItem("lia.name", seat.name);
  }
}
stage("home");
$("#create").disabled = false;
$("#join").disabled = false;
$(".sys").inert = false;
const previous = sessionStorage.getItem("lia.last");
if (previous) connect(previous, true);
