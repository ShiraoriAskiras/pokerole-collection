import { TradeApp } from "./trade-app.mjs";
import { playTradeAnimation } from "./animation.mjs";
import { findTradeEvolution } from "./trade-evolutions.mjs";
import { Gift } from "./gift.mjs";
import { HOST_ID, partHandle, partSettings, partSocket, partHandleById } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("trade");
const __part = partHandle("trade");
const __socket = partSocket("trade");

const delKey = (path, key) => {
  const F = foundry.data.operators?.ForcedDeletion;
  return F ? { [`${path}.${key}`]: new F() } : { [`${path}.-=${key}`]: null };
};

export const MODULE_ID = "pokerole-trade";
const SOCKET = `module.${HOST_ID}`;
const OWNER = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
const { DialogV2 } = foundry.applications.api;

const L = (k) => game.i18n.localize(`POKEROLE_TRADE.${k}`);
const F = (k, d) => game.i18n.format(`POKEROLE_TRADE.${k}`, d);
export const setting = (k) => __settings.get(k);

Hooks.once("init", () => {
  const world = (key, type, def, extra = {}) => __settings.register(key, {
    name: `POKEROLE_TRADE.Settings.${key}.Name`,
    hint: `POKEROLE_TRADE.Settings.${key}.Hint`,
    scope: "world", config: true, type, default: def, ...extra
  });

  world("enabled", Boolean, true, { requiresReload: true });
  world("gmApproval", Boolean, false);
  world("adjustBonds", Boolean, true);
  world("originalTrainer", Boolean, true);
  world("tradeEvolution", String, "gm", {
    choices: {
      off: "POKEROLE_TRADE.Settings.tradeEvolution.Off",
      gm: "POKEROLE_TRADE.Settings.tradeEvolution.Gm",
      public: "POKEROLE_TRADE.Settings.tradeEvolution.Public"
    }
  });
  world("allowMoney", Boolean, true);
  world("maxPerSide", Number, 6, { range: { min: 1, max: 6, step: 1 } });
  world("blockInCombat", Boolean, true);
  world("rankWarning", Boolean, true);
  world("moveFolder", Boolean, true);
  world("giftAccept", Boolean, true);
  world("addToTeam", Boolean, true);

  __settings.register("animation", {
    name: "POKEROLE_TRADE.Settings.animation.Name",
    hint: "POKEROLE_TRADE.Settings.animation.Hint",
    scope: "client", config: true, type: Boolean, default: true
  });
});

export function ownedPokemon(user) {
  return game.actors.filter(a => a.type === "pokemon" && a.ownership?.[user.id] === OWNER)
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

export function trainerOf(user) {
  const c = user?.character;
  return c?.type === "trainer" ? c : null;
}

export function inActiveCombat(actor) {
  return game.combats.some(c => c.started && c.combatants.some(cb => cb.actorId === actor.id));
}

function heldItemOf(actor) {
  const id = actor.system.activeItem;
  return actor.items.get(id) ?? actor.items.find(i => i.type === "item") ?? null;
}

export function summarize(actor) {
  const s = actor.system;
  const ability = actor.items.get(s.activeAbility) ?? actor.items.find(i => i.type === "ability");
  return {
    id: actor.id,
    name: actor.name,
    img: actor.img,
    species: s.species || "",
    dex: Number(s.pokedexId) || 0,
    rank: s.rank ?? "none",
    gender: s.gender ?? "neutral",
    types: [s.type1, s.type2, s.hasThirdType ? s.type3 : null].filter(t => t && t !== "none"),
    heldItem: heldItemOf(actor)?.name ?? null,
    ability: ability?.name ?? null,
    happiness: s.extra?.happiness?.value ?? null,
    loyalty: s.extra?.loyalty?.value ?? null,
    originalTrainer: actor.getFlag(HOST_ID, "originalTrainer") ?? null
  };
}

export function emit(msg) {
  __socket.emit(msg);
}

export const Trade = {
  current: null,
  app: null,
  inviteDialog: null,

  get me() { return game.user.id; },
  get otherId() {
    const t = this.current;
    return t ? (t.initiator === this.me ? t.partner : t.initiator) : null;
  },

  render() { this.app?.render(); },

  async start() {
    if (!setting("enabled")) return;
    if (game.user.isGM) return ui.notifications.info(L("Notify.GmOnly"));
    if (this.current) return this.app?.render({ force: true });
    if (!game.users.activeGM) return ui.notifications.warn(L("Notify.NoGm"));
    if (!ownedPokemon(game.user).length && !trainerOf(game.user)) {
      return ui.notifications.warn(L("Notify.NothingToTrade"));
    }

    const partners = game.users.filter(u => u.active && !u.isGM && u.id !== this.me);
    if (!partners.length) return ui.notifications.warn(L("Notify.NoPartner"));

    const options = partners.map(u => {
      const tr = trainerOf(u);
      const label = tr ? `${tr.name} (${u.name})` : u.name;
      return `<option value="${u.id}">${foundry.utils.escapeHTML(label)}</option>`;
    }).join("");

    const partnerId = await DialogV2.prompt({
      window: { title: L("Title"), icon: "fa-solid fa-right-left" },
      content: `<div class="form-group"><label>${L("Dialog.ChoosePartner")}</label>
        <select name="partner">${options}</select></div>`,
      ok: { label: L("Dialog.SendRequest"), icon: "fa-solid fa-paper-plane",
        callback: (ev, button) => button.form.elements.partner.value },
      rejectClose: false
    });
    if (!partnerId) return;

    this.current = {
      id: foundry.utils.randomID(),
      initiator: this.me, partner: partnerId, status: "pending",
      offers: { [this.me]: { pokemon: [], money: 0, rev: 0 }, [partnerId]: { pokemon: [], money: 0, rev: 0 } },
      ready: {}
    };
    emit({ type: "invite", tradeId: this.current.id, from: this.me, to: partnerId });
    this.openApp();
  },

  openApp() {
    this.app ??= new TradeApp();
    this.app.render({ force: true });
  },

  closeApp() {
    const app = this.app;
    this.app = null;
    app?.close({ tradeFinished: true });
  },

  setMyOffer({ actorIds, money }) {
    const t = this.current;
    if (!t || t.status !== "active") return;
    const mine = t.offers[this.me];
    if (actorIds) {
      mine.pokemon = actorIds.map(id => game.actors.get(id)).filter(Boolean).map(summarize);
    }
    if (money !== undefined) mine.money = Math.max(0, Math.floor(Number(money) || 0));
    mine.rev++;
    t.ready = {};
    emit({ type: "update", tradeId: t.id, from: this.me, to: this.otherId, offer: mine });
    this.render();
  },

  revs() {
    const t = this.current;
    return { [t.initiator]: t.offers[t.initiator].rev, [t.partner]: t.offers[t.partner].rev };
  },

  isReady(userId) {
    const t = this.current;
    const r = t?.ready?.[userId];
    if (!r) return false;
    const now = this.revs();
    return r[t.initiator] === now[t.initiator] && r[t.partner] === now[t.partner];
  },

  setReady(flag) {
    const t = this.current;
    if (!t || t.status !== "active") return;
    const offers = Object.values(t.offers);
    if (flag && !offers.some(o => o.pokemon.length || o.money)) {
      return ui.notifications.warn(L("Notify.EmptyTrade"));
    }
    t.ready[this.me] = flag ? this.revs() : null;
    emit({ type: "ready", tradeId: t.id, from: this.me, to: this.otherId, ready: t.ready[this.me] });
    this.checkComplete();
    this.render();
  },

  checkComplete() {
    const t = this.current;
    if (!t || t.status !== "active") return;
    if (!(this.isReady(t.initiator) && this.isReady(t.partner))) return;
    t.status = "executing";
    if (t.initiator === this.me) {
      emit({
        type: "execute", tradeId: t.id, from: this.me,
        sides: [t.initiator, t.partner].map(uid => ({
          userId: uid,
          actorIds: t.offers[uid].pokemon.map(p => p.id),
          money: t.offers[uid].money
        }))
      });
    }
    this.render();
  },

  cancel({ notify = true, reason = null } = {}) {
    const t = this.current;
    if (!t) return;
    if (notify) emit({ type: "cancel", tradeId: t.id, from: this.me, to: this.otherId });
    this.current = null;
    this.closeApp();
    if (reason) ui.notifications.info(reason);
  }
};

async function onSocket(msg) {
  if (msg.type === "execute") {
    if (game.users.activeGM?.isSelf) return gmExecute(msg);
    return;
  }
  if (msg.type === "result") {
    if (Gift.onResult(msg)) return;
    return onResult(msg);
  }
  if (msg.to !== game.user.id) return;
  if (msg.type === "giftOffer") return setting("enabled") && Gift.onOffer(msg);
  if (msg.type === "giftResponse") return Gift.onResponse(msg);

  const t = Trade.current;
  const fromName = game.users.get(msg.from)?.name ?? "?";

  switch (msg.type) {
    case "invite": {
      if (t || !setting("enabled")) {
        return emit({ type: "inviteResponse", tradeId: msg.tradeId, from: game.user.id, to: msg.from, accepted: false, busy: true });
      }
      return showInvite(msg);
    }
    case "inviteResponse": {
      if (!t || t.id !== msg.tradeId) return;
      if (!msg.accepted) {
        return Trade.cancel({ notify: false, reason: F(msg.busy ? "Notify.Busy" : "Notify.Declined", { name: fromName }) });
      }
      t.status = "active";
      return Trade.render();
    }
    case "update": {
      if (!t || t.id !== msg.tradeId) return;
      t.offers[msg.from] = msg.offer;
      t.ready = {};
      return Trade.render();
    }
    case "ready": {
      if (!t || t.id !== msg.tradeId) return;
      t.ready[msg.from] = msg.ready;
      Trade.checkComplete();
      return Trade.render();
    }
    case "cancel": {
      if (Trade.inviteDialog && Trade.inviteDialog.tradeId === msg.tradeId) {
        Trade.inviteDialog.answered = true;
        Trade.inviteDialog.close();
        Trade.inviteDialog = null;
      }
      if (!t || t.id !== msg.tradeId) return;
      return Trade.cancel({ notify: false, reason: F("Notify.Cancelled", { name: fromName }) });
    }
  }
}

function showInvite(msg) {
  const from = game.users.get(msg.from);
  const tr = trainerOf(from);
  const who = tr ? `${tr.name} (${from.name})` : from?.name;
  const respond = (accepted) => {
    emit({ type: "inviteResponse", tradeId: msg.tradeId, from: game.user.id, to: msg.from, accepted });
    if (!accepted) return;
    Trade.current = {
      id: msg.tradeId, initiator: msg.from, partner: game.user.id, status: "active",
      offers: { [msg.from]: { pokemon: [], money: 0, rev: 0 }, [game.user.id]: { pokemon: [], money: 0, rev: 0 } },
      ready: {}
    };
    Trade.openApp();
  };

  const dlg = new DialogV2({
    window: { title: L("Title"), icon: "fa-solid fa-right-left" },
    content: `<p>${F("Dialog.Invite", { name: foundry.utils.escapeHTML(who ?? "?") })}</p>`,
    buttons: [
      { action: "accept", label: L("Dialog.Accept"), icon: "fa-solid fa-check", default: true },
      { action: "decline", label: L("Dialog.Decline"), icon: "fa-solid fa-xmark" }
    ],
    submit: async (result) => { dlg.answered = true; Trade.inviteDialog = null; respond(result === "accept"); }
  });
  dlg.tradeId = msg.tradeId;
  dlg.answered = false;
  dlg.addEventListener("close", () => {
    if (!dlg.answered) { dlg.answered = true; Trade.inviteDialog = null; respond(false); }
  });
  Trade.inviteDialog = dlg;
  dlg.render({ force: true });
}

function onResult(msg) {
  const t = Trade.current;
  if (!t || t.id !== msg.tradeId) return;
  if (!msg.success) {
    t.status = "active";
    t.ready = {};
    Trade.render();
    return ui.notifications.error(msg.error || L("Notify.Failed"));
  }
  const me = game.user.id;
  const sent = msg.transfers.filter(x => x.from === me);
  const received = msg.transfers.filter(x => x.to === me);
  Trade.current = null;
  Trade.closeApp();
  if (setting("animation")) playTradeAnimation({ sent, received });
  ui.notifications.info(L("Notify.Done"));
}

async function gmExecute(msg) {
  const fail = (error) => emit({ type: "result", tradeId: msg.tradeId, success: false, error });
  const [A, B] = msg.sides ?? [];
  const uA = game.users.get(A?.userId), uB = game.users.get(B?.userId);
  if (!uA || !uB) return fail(L("Error.Users"));

  for (const side of [A, B]) {
    const user = game.users.get(side.userId);
    if (side.actorIds.length > setting("maxPerSide")) return fail(F("Error.TooMany", { max: setting("maxPerSide") }));
    for (const id of side.actorIds) {
      const a = game.actors.get(id);
      if (!a || a.type !== "pokemon") return fail(L("Error.Missing"));
      if (a.ownership?.[user.id] !== OWNER) return fail(F("Error.NotOwner", { name: a.name, user: user.name }));
      if (setting("blockInCombat") && inActiveCombat(a)) return fail(F("Error.InCombat", { name: a.name }));
    }
    if (side.money > 0) {
      if (!setting("allowMoney")) return fail(L("Error.NoMoney"));
      const tr = trainerOf(user);
      if (!tr) return fail(F("Error.NoTrainer", { user: user.name }));
      if ((tr.system.money ?? 0) < side.money) return fail(F("Error.NotEnoughMoney", { name: tr.name }));
    }
  }
  if (!A.actorIds.length && !B.actorIds.length && !A.money && !B.money) return fail(L("Notify.EmptyTrade"));

  if (setting("gmApproval")) {
    const line = (side, user) => {
      const names = side.actorIds.map(id => game.actors.get(id).name);
      if (side.money) names.push(`${side.money} ₽`);
      return `<li><strong>${foundry.utils.escapeHTML(user.name)}</strong>: ${names.map(n => foundry.utils.escapeHTML(n)).join(", ") || "—"}</li>`;
    };
    const ok = await DialogV2.confirm({
      window: { title: L("Dialog.ApprovalTitle"), icon: "fa-solid fa-right-left" },
      content: `<p>${L("Dialog.ApprovalText")}</p><ul>${line(A, uA)}${line(B, uB)}</ul>`,
      rejectClose: false
    });
    if (!ok) return fail(L("Error.Denied"));
  }

  try {
    const transfers = [];
    const evolutions = [];
    const dexOf = (ids) => ids.map(id => Number(game.actors.get(id)?.system.pokedexId) || 0);
    const dexA = dexOf(A.actorIds), dexB = dexOf(B.actorIds);

    for (const [giver, receiver, side, partnerDex] of [[uA, uB, A, dexB], [uB, uA, B, dexA]]) {
      const folderId = setting("moveFolder") ? targetFolder(receiver) : null;
      const giverTrainer = trainerOf(giver);
      for (const id of side.actorIds) {
        const actor = game.actors.get(id);
        const update = {
          ...delKey(`ownership`, giver.id),
          [`ownership.${receiver.id}`]: OWNER
        };
        const place = pcPlacement(receiver);
        if (place) {
          update["flags.pokerole-collection.storage"] = place.storage;
          if (place.folder) update.folder = place.folder;
          else if (folderId !== null && folderId !== actor.folder?.id) update.folder = folderId;
        } else {
          if (pcActive()) Object.assign(update, delKey(`flags.pokerole-collection`, 'storage'));
          if (folderId !== null && folderId !== actor.folder?.id) update.folder = folderId;
        }
        if (setting("adjustBonds")) {
          for (const k of ["happiness", "loyalty"]) {
            const f = actor.system.extra?.[k];
            const value = Number(f?.value);
            if (!Number.isFinite(value)) continue;
            const min = Number.isFinite(Number(f.min)) ? Number(f.min) : 0;
            const max = Number.isFinite(Number(f.max)) ? Number(f.max) : 5;
            update[`system.extra.${k}`] = { ...f, value: Math.max(min, value - 1), min, max };
          }
        }
        if (setting("originalTrainer") && !actor.getFlag(HOST_ID, "originalTrainer")) {
          update[`flags.${HOST_ID}.originalTrainer`] = giverTrainer?.name ?? giver.name;
        }
        const history = foundry.utils.deepClone(actor.getFlag(HOST_ID, "history") ?? []);
        history.push({ date: Date.now(), from: giver.id, to: receiver.id,
          fromName: giverTrainer?.name ?? giver.name, toName: trainerOf(receiver)?.name ?? receiver.name });
        update[`flags.${HOST_ID}.history`] = history.slice(-20);

        const evo = msg.gift ? null : findTradeEvolution(actor.system.pokedexId, heldItemOf(actor)?.name, partnerDex);
        await actor.update(update, { pokerolePc: true });
        await moveTeamEntry(actor, trainerOf(receiver));
        transfers.push({ actorId: actor.id, name: actor.name, img: actor.img, from: giver.id, to: receiver.id });
        if (evo) evolutions.push({ actor, evo, receiver });
      }
    }

    for (const [giver, receiver, side] of [[uA, uB, A], [uB, uA, B]]) {
      if (!side.money) continue;
      const g = trainerOf(giver), r = trainerOf(receiver);
      await g.update({ "system.money": (g.system.money ?? 0) - side.money });
      if (r) await r.update({ "system.money": (r.system.money ?? 0) + side.money });
    }

    await postSummary(uA, uB, A, B, transfers, !!msg.gift);
    await postEvolutions(evolutions);

    const result = { tradeId: msg.tradeId, success: true, transfers,
      money: { [uA.id]: A.money, [uB.id]: B.money } };
    Hooks.callAll("pokeroleTrade.completed", result);
    emit({ type: "result", ...result });
  } catch (err) {
    console.error(`${MODULE_ID} |`, err);
    fail(L("Notify.Failed"));
  }
}

const pcApi = () => {
  const mod = partHandleById("pokerole-pc");
  return mod?.active ? mod.api ?? null : null;
};
const pcActive = () => typeof pcApi()?.findPlacement === "function";
function pcPlacement(user) {
  try { return pcApi()?.findPlacement?.(user, { preferParty: true }) ?? null; }
  catch (err) { console.warn(`${MODULE_ID} | pokerole-pc placement`, err); return null; }
}

async function moveTeamEntry(pokemon, receiverTrainer) {
  const uuid = pokemon.uuid;
  for (const tr of game.actors) {
    if (tr.type !== "trainer" || tr === receiverTrainer) continue;
    const team = tr.system.team;
    if (!Array.isArray(team) || !team.includes(uuid)) continue;
    await tr.update({ "system.team": team.filter(u => u !== uuid) });
  }
  if (!setting("addToTeam") || !receiverTrainer) return;
  const team = receiverTrainer.system.team;
  if (!Array.isArray(team) || team.includes(uuid) || team.length >= 6) return;
  await receiverTrainer.update({ "system.team": [...team, uuid] });
}

function targetFolder(user) {
  const counts = new Map();
  for (const a of ownedPokemon(user)) {
    if (!a.folder) continue;
    counts.set(a.folder.id, (counts.get(a.folder.id) ?? 0) + 1);
  }
  if (counts.size) return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return trainerOf(user)?.folder?.id ?? null;
}

async function postSummary(uA, uB, A, B, transfers, gift = false) {
  const side = (u, s) => ({
    name: trainerOf(u)?.name ?? u.name,
    items: transfers.filter(t => t.from === u.id).map(t => ({ name: t.name, img: t.img })),
    money: s.money || 0
  });
  const data = { kind: "summary", gift, a: side(uA, A), b: side(uB, B), bonds: setting("adjustBonds") && transfers.length > 0 };
  await ChatMessage.create({
    content: renderChat(data),
    speaker: { alias: L("Chat.Machine") },
    flags: { [HOST_ID]: data }
  });
}

async function postEvolutions(evolutions) {
  const mode = setting("tradeEvolution");
  if (mode === "off" || !evolutions.length) return;
  const data = { kind: "evo", entries: evolutions.map(({ actor, evo }) => ({ name: actor.name, into: evo.into })) };
  await ChatMessage.create({
    content: renderChat(data),
    speaker: { alias: L("Chat.Machine") },
    whisper: mode === "gm" ? ChatMessage.getWhisperRecipients("GM").map(u => u.id) : [],
    flags: { [HOST_ID]: data }
  });
}

function renderChat(data) {
  const esc = foundry.utils.escapeHTML;
  if (data.kind === "summary") {
    const list = (s) => {
      const items = s.items.map(t => `<li><img src="${t.img}" alt="">${esc(t.name)}</li>`);
      if (s.money) items.push(`<li class="money">${s.money} ₽</li>`);
      return items.length ? `<ul>${items.join("")}</ul>` : `<p class="none">—</p>`;
    };
    if (data.gift) {
      return `<div class="ptr-chat">
        <h3><i class="fa-solid fa-gift"></i> ${L("Chat.GiftTitle")}</h3>
        <p class="ptr-chat-giftline">${F("Chat.GiftLine", { from: esc(data.a.name), to: esc(data.b.name) })}</p>
        ${list(data.a)}
        ${data.bonds ? `<p class="ptr-chat-note">${L("Chat.BondsNote")}</p>` : ""}
      </div>`;
    }
    return `<div class="ptr-chat">
      <h3><i class="fa-solid fa-right-left"></i> ${L("Chat.Title")}</h3>
      <div class="ptr-chat-cols">
        <div><h4>${esc(data.a.name)}</h4>${list(data.a)}</div>
        <div class="ptr-chat-arrow"><i class="fa-solid fa-arrows-left-right"></i></div>
        <div><h4>${esc(data.b.name)}</h4>${list(data.b)}</div>
      </div>
      ${data.bonds ? `<p class="ptr-chat-note">${L("Chat.BondsNote")}</p>` : ""}
    </div>`;
  }
  if (data.kind === "evo") {
    const lang = game.i18n.lang === "de" ? "de" : "en";
    const lines = data.entries.map(e =>
      `<li>${F("Chat.EvoLine", { name: esc(e.name), into: esc(e.into[lang] ?? e.into.en) })}</li>`).join("");
    return `<div class="ptr-chat ptr-evo"><h3><i class="fa-solid fa-dna"></i> ${L("Chat.EvoTitle")}</h3>
      <ul>${lines}</ul><p class="ptr-chat-note">${L("Chat.EvoNote")}</p></div>`;
  }
  return "";
}

Hooks.on("renderChatMessageHTML", (message, html) => {
  const data = message.flags?.[HOST_ID];
  if (!data?.kind) return;
  const content = html.querySelector(".message-content");
  if (content) content.innerHTML = renderChat(data);
  const sender = html.querySelector(".message-sender");
  if (sender) sender.textContent = L("Chat.Machine");
});

Hooks.once("ready", () => {
  if (!setting("enabled")) return;
  __socket.on(onSocket);
  __part.api = {
    open: () => Trade.start(),
    gift: (actorId = null) => Gift.start(actorId),
    cancel: () => Trade.cancel()
  };
});

Hooks.on("userConnected", (user, connected) => {
  if (!connected) Gift.onUserGone(user.id);
  const t = Trade.current;
  if (connected || !t) return;
  if (user.isGM && t.status === "executing" && !game.users.activeGM) {
    t.status = "active";
    t.ready = {};
    Trade.render();
    return ui.notifications.warn(L("Notify.NoGm"));
  }
  if (user.id === Trade.otherId) {
    Trade.cancel({ notify: false, reason: F("Notify.Disconnected", { name: user.name }) });
  }
});

Hooks.on("renderActorDirectory", (app, html) => {
  if (!setting("enabled") || game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html[0];
  if (root.querySelector(".ptr-open-row")) return;
  const make = (icon, label, fn) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ptr-open";
    btn.innerHTML = `<i class="fa-solid ${icon}"></i> ${label}`;
    btn.addEventListener("click", fn);
    return btn;
  };
  const wrap = document.createElement("div");
  wrap.className = "ptr-open-row";
  wrap.append(
    make("fa-right-left", L("Open"), () => Trade.start()),
    make("fa-gift", L("Gift.Menu"), () => Gift.start())
  );
  const target = root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
  target?.append(wrap);
});

Hooks.on("getSceneControlButtons", (controls) => {
  if (!__settings.get("enabled") || game.user.isGM) return;
  const tokens = controls.tokens;
  if (!tokens?.tools) return;
  tokens.tools.pokeroleTrade = {
    name: "pokeroleTrade",
    title: "POKEROLE_TRADE.Open",
    icon: "fa-solid fa-right-left",
    order: Object.keys(tokens.tools).length,
    button: true,
    visible: true,
    onChange: () => Trade.start()
  };
});

const canGift = (actor) => setting("enabled") && !game.user.isGM
  && actor?.type === "pokemon" && actor.ownership?.[game.user.id] === OWNER;

Hooks.on("getActorContextOptions", (app, options) => {
  options.push({
    name: "POKEROLE_TRADE.Gift.Menu",
    icon: '<i class="fa-solid fa-gift"></i>',
    condition: (li) => canGift(game.actors.get(li.dataset.entryId)),
    callback: (li) => Gift.start(li.dataset.entryId)
  });
});

Hooks.on("getHeaderControlsActorSheetV2", (app, controls) => {
  if (!canGift(app.document)) return;
  controls.push({
    action: "pokeroleGift",
    icon: "fa-solid fa-gift",
    label: "POKEROLE_TRADE.Gift.Menu",
    onClick: () => Gift.start(app.document.id)
  });
});
