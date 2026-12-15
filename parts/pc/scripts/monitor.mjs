import { MODULE_ID, setting, buildLayout, diffUpdates, moveTo, t } from "./storage.mjs";
import { isSetupComplete, getFolderSetup, getPCPokemon } from "./folders.mjs";
import { monData, PCBoxApp } from "./pc-app.mjs";
import { toggleSummon, isOnField, sendLocked, recallLocked } from "./summon.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pc");

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const WIDTH = 250;

function resource(r) {
  const max = Number(r?.max) || 0;
  const value = Number(r?.value) || 0;
  const pct = max > 0 ? (value / max) * 100 : 0;
  return { value, max, state: pct > 50 ? "good" : pct > 20 ? "warn" : "bad" };
}

export function partyContext(user) {
  const trainer = user.character;
  const context = {
    userId: user.id,
    player: user.name,
    color: user.color?.css ?? String(user.color ?? "#888"),
    trainer: {
      id: trainer?.id ?? null,
      name: trainer?.name ?? user.name,
      img: trainer?.img ?? user.avatar,
      hp: trainer?.system?.hp ? resource(trainer.system.hp) : null,
      will: trainer?.system?.will ? resource(trainer.system.will) : null
    }
  };
  if (!isSetupComplete(user.id)) return { ...context, needsSetup: true, party: [], layout: new Map() };

  const setup = getFolderSetup(user.id);
  const { layout } = buildLayout(getPCPokemon(user), setting("boxCount"), setup?.mode === "folders" ? setup.party : null);
  const party = [...layout]
    .filter(([, pos]) => pos.location === "party")
    .sort((a, b) => a[1].slot - b[1].slot)
    .map(([id, pos]) => {
      const mon = monData(game.actors.get(id));
      mon.onField = isOnField(id);
      mon.canSummon = !!canvas?.scene && game.actors.get(id)?.isOwner;
      mon.summonLocked = mon.canSummon && (mon.onField ? recallLocked() : sendLocked());
      mon.summonTip = t(mon.summonLocked
        ? (mon.onField ? "Summon.RecallNotAllowed" : "Summon.NotAllowed")
        : (mon.onField ? "Summon.RecallTip" : "Summon.SendTip"));
      mon.tooltip = [...mon.ailments.map(a => a.label), t("Monitor.DragHint")].join(" | ");
      return { slot: pos.slot, mon };
    });
  return { ...context, party, layout, empty: !party.length };
}

export class TeamMonitor extends HandlebarsApplicationMixin(ApplicationV2) {
  static #instance = null;

  static DEFAULT_OPTIONS = {
    id: "pokerole-pc-monitor",
    classes: ["pokerole-pc-monitor"],
    window: { title: "POKEROLE_PC.Monitor.Title", icon: "fa-solid fa-users", minimizable: true, resizable: false },
    position: { width: WIDTH, height: "auto" },
    actions: {
      openSheet: TeamMonitor.#onOpenSheet,
      openPC: TeamMonitor.#onOpenPC,
      toggleSummon: TeamMonitor.#onToggleSummon,
      openOverview: TeamMonitor.#onOpenOverview
    }
  };

  static PARTS = {
    body: { template: `modules/${HOST_ID}/parts/pc/templates/monitor.hbs` }
  };

  static get isOpen() {
    return !!TeamMonitor.#instance?.rendered;
  }

  static open() {
    if (!TeamMonitor.#instance) {
      const saved = __settings.get("monitorPosition") ?? {};
      const position = { width: WIDTH, height: "auto" };
      if (Number.isFinite(saved.left)) position.left = saved.left;
      if (Number.isFinite(saved.top)) position.top = saved.top;
      TeamMonitor.#instance = new TeamMonitor({ position });
    }
    TeamMonitor.#instance.render({ force: true });
    __settings.set("monitorOpen", true);
    return TeamMonitor.#instance;
  }

  static toggle() {
    if (TeamMonitor.isOpen) TeamMonitor.#instance.close();
    else TeamMonitor.open();
  }

  static refresh = foundry.utils.debounce(() => {
    const app = TeamMonitor.#instance;
    if (app?.rendered && !app.#dragging) app.render();
  }, 150);

  viewUserId = null;
  #layout = new Map();
  #dragging = false;
  #savePosition = foundry.utils.debounce(pos => {
    __settings.set("monitorPosition", { left: pos.left, top: pos.top });
  }, 500);

  async _prepareContext(options) {
    const isGM = game.user.isGM;
    const players = game.users.filter(u => !u.isGM);
    let user = isGM ? game.users.get(this.viewUserId) : game.user;
    if (!user || user.isGM) user = players.find(u => u.character) ?? players[0] ?? null;
    this.viewUserId = user?.id ?? null;
    if (!user) return { noUser: true };

    const data = partyContext(user);
    this.#layout = data.layout;
    return {
      ...data,
      isGM,
      players: players.map(u => ({ id: u.id, label: u.character?.name ?? u.name, selected: u.id === user.id }))
    };
  }

  _onRender(context, options) {
    const el = this.element;

    el.querySelector(".pcm-user")?.addEventListener("change", ev => {
      this.viewUserId = ev.target.value;
      this.render();
    });

    for (const row of el.querySelectorAll(".pcm-mon")) {
      row.addEventListener("dragstart", ev => {
        ev.stopPropagation();
        const actor = game.actors.get(row.dataset.actorId);
        if (!actor) return;
        ev.dataTransfer.setData("text/plain", JSON.stringify(actor.toDragData()));
        ev.dataTransfer.effectAllowed = "copyMove";
        row.classList.add("lifted");
        this.#dragging = true;
      });
      row.addEventListener("dragend", () => {
        row.classList.remove("lifted");
        this.#dragging = false;
        this.#clearHover();
      });
    }

    const list = el.querySelector(".pcm-party");
    list?.addEventListener("dragover", ev => {
      const slot = ev.target.closest?.(".pcm-slot");
      if (!slot) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.#clearHover();
      slot.classList.add("drop-hover");
    });
    list?.addEventListener("dragleave", ev => {
      if (!list.contains(ev.relatedTarget)) this.#clearHover();
    });
    list?.addEventListener("drop", ev => this.#onDrop(ev));
  }

  #clearHover() {
    for (const s of this.element?.querySelectorAll(".drop-hover") ?? []) s.classList.remove("drop-hover");
  }

  async #onDrop(event) {
    const slot = event.target.closest?.(".pcm-slot");
    if (!slot) return;
    event.preventDefault();
    event.stopPropagation();
    this.#clearHover();
    this.#dragging = false;

    let data;
    try { data = JSON.parse(event.dataTransfer.getData("text/plain")); } catch { return; }
    if (data?.type !== "Actor" || !data.uuid) return;
    const actor = await fromUuid(data.uuid);
    if (!actor || actor.pack || actor.isToken || !this.#layout.has(actor.id)) return;

    const result = moveTo(this.#layout, actor.id, { location: "party", slot: Number(slot.dataset.slot) }, setting("boxCount"));
    if (result.error) return ui.notifications.warn(t(result.error));
    const updates = diffUpdates(result.layout);
    if (!updates.length) return;
    if (updates.some(u => !game.actors.get(u._id)?.isOwner)) return ui.notifications.warn(t("Warn.NoPermission"));
    await Actor.implementation.updateDocuments(updates, { pokerolePc: true });
  }

  setPosition(position) {
    const pos = super.setPosition(position);
    if (this.rendered && pos) this.#savePosition(pos);
    return pos;
  }

  _onClose(options) {
    super._onClose(options);
    if (!options?.keepOpenState) __settings.set("monitorOpen", false);
  }

  static #onOpenSheet(event, target) {
    game.actors.get(target.dataset.actorId)?.sheet.render({ force: true });
  }

  static #onToggleSummon(event, target) {
    toggleSummon(target.dataset.actorId);
  }

  static #onOpenOverview() {
    TeamMonitor.openOverview?.();
  }

  static #onOpenPC() {
    PCBoxApp.open(game.user.isGM ? { userId: this.viewUserId } : {});
  }
}
