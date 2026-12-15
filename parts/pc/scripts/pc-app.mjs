import {
  MODULE_ID, PARTY_SIZE, BOX_SIZE, WALLPAPERS, setting, posKey, t, moveMany, reslotBox,
  getOwnedPokemon, buildLayout, diffUpdates, moveTo, placementFor, getBoxConfigs, countParty
} from "./storage.mjs";
import { getFolderSetup, isSetupComplete, openFolderSetup, syncUserFolders, getPCPokemon } from "./folders.mjs";
import {
  MARKS, profileData, ballIcon, ballLabel, markLabel, toggleMark, saveNote, editCaught, defaultCaught
} from "./profile.mjs";
import {
  getPersonalStorage, getSharedStorages, storageInfo, storageMembers, isStorableItem, itemQuantity,
  requestGM, askQuantity, openStorageDialog, canUseStorage, canEditItemsOf, moveItem, changeQuantity
} from "./item-storage.mjs";
import { HOST_ID } from "../../../scripts/merged/shared.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

const esc = str => String(str ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function monData(actor) {
  const s = actor.system ?? {};
  const P = CONFIG.POKEROLE ?? {};
  const max = Number(s.hp?.max) || 0;
  const value = Number(s.hp?.value) || 0;
  const pct = max > 0 ? Math.clamp((value / max) * 100, 0, 100) : 0;
  const types = [s.type1, s.type2, s.hasThirdType ? s.type3 : null]
    .filter(t => t && t !== "none")
    .map(t => ({
      key: t,
      label: game.i18n.localize(P.i18n?.types?.[t] ?? t),
      icon: P.typeMatchups?.[t]?.image ?? "",
      color: P.typeMatchups?.[t]?.color1 ?? "#888"
    }));
  const willMax = Number(s.will?.max) || 0;
  const willValue = Number(s.will?.value) || 0;
  const pip = (value, max) => ({ value: Number(value) || 0, max: Math.clamp(Number(max) || 5, 1, 10) });
  const attr = key => pip(s.attributes?.[key]?.value, s.attributes?.[key]?.max);
  const rank = s.rank && s.rank !== "none" ? game.i18n.localize(P.i18n?.ranks?.[s.rank] ?? s.rank) : "";
  const species = s.species || "";
  const profile = profileData(actor);
  return {
    id: actor.id,
    name: actor.name,
    img: actor.img,
    species,
    dex: s.pokedexId ? String(s.pokedexId).padStart(3, "0") : "",
    rank,
    gender: { male: "♂", female: "♀" }[s.gender] ?? "",
    genderKey: s.gender ?? "neutral",
    types,
    hp: { value, max, pct, state: pct > 50 ? "good" : pct > 20 ? "warn" : "bad" },
    will: { value: willValue, max: willMax, pct: willMax > 0 ? Math.clamp((willValue / willMax) * 100, 0, 100) : 0 },
    stats: [
      { label: "Strength", ...attr("strength") },
      { label: "Dexterity", ...attr("dexterity") },
      { label: "Vitality", ...attr("vitality") },
      { label: "Special", ...attr("special") },
      { label: "Insight", ...attr("insight") },
      { label: "Happiness", ...pip(s.extra?.happiness?.value, s.extra?.happiness?.max), extra: true },
      { label: "Loyalty", ...pip(s.extra?.loyalty?.value, s.extra?.loyalty?.max), extra: true }
    ],
    fainted: max > 0 && value <= 0,
    ailments: (s.ailments ?? [])
      .map(a => P.getAilments?.()?.[a.type])
      .filter(Boolean)
      .map(a => ({ label: a.label, icon: a.icon, tint: a.tint ?? "#666" })),
    profile,
    ballHtml: profile.caught?.ball ? ballIcon(profile.caught.ball) : "",
    markSymbols: profile.marks.map(m => MARKS[m]).join(""),
    search: [actor.name, species, ...types.map(t => t.label), ...types.map(t => t.key), profile.search].join(" ").toLowerCase(),
    pos: null
  };
}

const STAT_CHANGE_KEYS = ["strength", "dexterity", "special", "def", "spDef"];

function healUpdate(actor) {
  const s = actor.system ?? {};
  const update = { _id: actor.id };
  const hpMax = Number(s.hp?.max) || 0;
  const willMax = Number(s.will?.max) || 0;

  if ((Number(s.hp?.value) || 0) !== hpMax) update["system.hp.value"] = hpMax;
  if ((Number(s.will?.value) || 0) !== willMax) update["system.will.value"] = willMax;
  if (s.ailments?.length) update["system.ailments"] = [];
  if (s.painPenalty && s.painPenalty !== "none") update["system.painPenalty"] = "none";
  for (const key of STAT_CHANGE_KEYS) {
    for (const dir of ["plus", "minus"]) {
      if (s.statChanges?.[key]?.[dir]) update[`system.statChanges.${key}.${dir}`] = 0;
    }
  }
  for (const dir of ["plus", "minus"]) {
    if (s.accuracyMod?.[dir]) update[`system.accuracyMod.${dir}`] = 0;
  }
  return Object.keys(update).length > 1 ? update : null;
}

export class PCBoxApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static #instance = null;

  static DEFAULT_OPTIONS = {
    id: "pokerole-pc-app",
    classes: ["pokerole-pc"],
    window: { title: "POKEROLE_PC.Title", icon: "fa-solid fa-box-archive", resizable: true },
    position: { width: 1080, height: 700 },
    actions: {
      prevBox: PCBoxApp.#onPrevBox,
      nextBox: PCBoxApp.#onNextBox,
      openSheet: PCBoxApp.#onOpenSheet,
      setupFolders: PCBoxApp.#onSetupFolders,
      healAll: PCBoxApp.#onHealAll,
      switchTab: PCBoxApp.#onSwitchTab,
      selectStorage: PCBoxApp.#onSelectStorage,
      createStorage: PCBoxApp.#onCreateStorage,
      editStorage: PCBoxApp.#onEditStorage,
      setPocket: PCBoxApp.#onSetPocket,
      openItem: PCBoxApp.#onOpenItem,
      itemStep: PCBoxApp.#onItemStep,
      itemDelete: PCBoxApp.#onItemDelete,
      toggleMark: PCBoxApp.#onToggleMark,
      editCaught: PCBoxApp.#onEditCaught,
      releaseMon: PCBoxApp.#onRelease,
      sortBox: PCBoxApp.#onSortBox,
      clearSelection: PCBoxApp.#onClearSelection
    }
  };

  static PARTS = {
    body: { template: `modules/${HOST_ID}/parts/pc/templates/pc-box.hbs` }
  };

  static open({ userId } = {}) {
    PCBoxApp.#instance ??= new PCBoxApp();
    const app = PCBoxApp.#instance;
    if (userId && userId !== app.viewUserId) {
      app.viewUserId = userId;
      app.boxIndex = 0;
      app.selectedId = null;
    }
    app.render({ force: true });
    return app;
  }

  static refresh = foundry.utils.debounce(() => {
    const app = PCBoxApp.#instance;
    if (app?.rendered && !app.#dragging) app.render();
  }, 120);

  viewUserId = null;
  boxIndex = 0;
  selectedId = null;
  search = "";
  tab = "pokemon";
  storageId = null;
  pocket = "all";
  itemSearch = "";
  #requestedPersonal = new Set();

  #layout = new Map();
  #mons = new Map();
  #boxNames = [];
  #boxCount = 8;
  #hoverTimer = null;
  #normalizing = false;
  #dragging = false;
  #dragId = null;
  #dragIds = [];
  #multi = new Set();
  #hoverSlot = null;
  #prompted = new Set();
  #settingUp = false;

  async _prepareContext(options) {
    const context = await this.#prepareMain(options);
    return { ...context, tab: this.tab };
  }

  async #prepareMain(options) {
    const isGM = game.user.isGM;
    const players = game.users.filter(u => !u.isGM);

    let user = isGM ? game.users.get(this.viewUserId) : game.user;
    if (!user || user.isGM) user = players.find(u => u.character) ?? players[0] ?? null;
    this.viewUserId = user?.id ?? null;
    if (!user) return { isGM, noUser: true };

    const playerOptions = players.map(u => ({
      id: u.id, label: u.character ? `${u.name} (${u.character.name})` : u.name, selected: u.id === user.id
    }));
    const trainer = user.character;
    const res = r => {
      const max = Number(r?.max) || 0;
      const value = Number(r?.value) || 0;
      const pct = max > 0 ? Math.clamp((value / max) * 100, 0, 100) : 0;
      return { value, max, pct, state: pct > 50 ? "good" : pct > 20 ? "warn" : "bad" };
    };
    const trainerInfo = {
      id: trainer?.id ?? null,
      name: trainer?.name ?? user.name,
      img: trainer?.img ?? user.avatar,
      player: user.name,
      hp: trainer?.system?.hp ? res(trainer.system.hp) : null,
      will: trainer?.system?.will ? res(trainer.system.will) : null
    };

    if (this.tab === "items") return this.#prepareItems({ isGM, players: playerOptions, trainer: trainerInfo, user });

    if (!isSetupComplete(user.id)) {
      return { isGM, needsSetup: true, players: playerOptions, trainer: trainerInfo, viewUserId: user.id };
    }
    const folderSetup = getFolderSetup(user.id);
    const partyFolderId = folderSetup?.mode === "folders" ? folderSetup.party : null;

    const boxCount = this.#boxCount = setting("boxCount");
    this.boxIndex = Math.clamp(this.boxIndex, 0, boxCount - 1);

    const actors = getPCPokemon(user);
    const { layout, overflow } = buildLayout(actors, boxCount, partyFolderId);
    this.#layout = layout;
    this.#normalize(layout);

    this.#mons = new Map(actors.map(a => [a.id, monData(a)]));
    const at = new Map();
    for (const [id, pos] of layout) {
      const mon = this.#mons.get(id);
      mon.pos = pos;
      at.set(posKey(pos), mon);
    }
    if (this.selectedId && !layout.has(this.selectedId)) this.selectedId = null;
    for (const id of this.#multi) if (!layout.has(id)) this.#multi.delete(id);
    if (this.#multi.size <= 1) this.#multi.clear();

    const configs = getBoxConfigs(user, boxCount);
    this.#boxNames = configs.map(c => c.name);

    const party = Array.from({ length: PARTY_SIZE }, (_, slot) => ({ slot, mon: at.get(`p:${slot}`) ?? null }));
    const boxes = configs.map((cfg, index) => {
      const slots = Array.from({ length: BOX_SIZE }, (_, slot) => ({ slot, mon: at.get(`b:${index}:${slot}`) ?? null }));
      return { index, ...cfg, active: index === this.boxIndex, count: slots.filter(s => s.mon).length, slots };
    });

    return {
      isGM,
      players: playerOptions,
      trainer: trainerInfo,
      party,
      partyCount: countParty(layout),
      boxes,
      activeBox: boxes[this.boxIndex],
      wallpapers: Object.keys(WALLPAPERS).map(key => ({ key, label: t(`Wallpaper.${key}`) })),
      total: actors.length,
      capacity: boxCount * BOX_SIZE + PARTY_SIZE,
      overflow: overflow.map(a => a.name).join(", "),
      search: this.search,
      empty: actors.length === 0,
      canHeal: actors.length > 0 && (isGM || setting("playerHeal"))
    };
  }

  #normalize(layout) {
    if (this.#normalizing || this.#settingUp) return;
    const updates = diffUpdates(layout).filter(u => game.actors.get(u._id)?.isOwner);
    if (!updates.length) return;
    this.#normalizing = true;
    Actor.implementation.updateDocuments(updates, { pokerolePc: true })
      .catch(err => console.error(`${MODULE_ID} |`, err))
      .finally(() => { this.#normalizing = false; });
  }

  _onRender(context, options) {
    const el = this.element;

    el.querySelector(".pc-user-select")?.addEventListener("change", ev => {
      this.viewUserId = ev.target.value;
      this.boxIndex = 0;
      this.selectedId = null;
      this.#multi.clear();
      this.storageId = null;
      this.render();
    });

    if (context.items) {
      this.#bindItems(el);
      return;
    }

    for (const mon of el.querySelectorAll(".pc-mon")) {
      const id = mon.dataset.actorId;
      mon.addEventListener("dragstart", this.#onDragStart.bind(this));
      mon.addEventListener("dragend", this.#onDragEnd.bind(this));
      mon.addEventListener("mouseenter", () => this.#showInfo(id));
      mon.addEventListener("mouseleave", () => this.#showInfo(this.selectedId));
      mon.addEventListener("click", ev => this.#select(id, ev.ctrlKey || ev.metaKey || ev.shiftKey));
      mon.addEventListener("dblclick", () => game.actors.get(id)?.sheet.render({ force: true }));
    }

    const shell = el.querySelector(".pc-shell");
    shell?.addEventListener("dragover", ev => {
      const slot = this.#dropSlot(ev);
      if (!slot) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.dataTransfer.dropEffect = this.#dragId ? "move" : "copy";
      this.#setHover(slot);
    });
    shell?.addEventListener("dragleave", ev => {
      if (!shell.contains(ev.relatedTarget)) this.#setHover(null);
    });
    shell?.addEventListener("drop", ev => this.#onDrop(ev));

    for (const btn of el.querySelectorAll(".pc-nav")) {
      const dir = btn.dataset.action === "prevBox" ? -1 : 1;
      btn.addEventListener("dragover", ev => {
        ev.preventDefault();
        ev.stopPropagation();
        if (this.#hoverTimer) return;
        btn.classList.add("drop-hover");
        this.#hoverTimer = setTimeout(() => {
          this.#hoverTimer = null;
          this.#switchBox(this.boxIndex + dir);
        }, 550);
      });
      btn.addEventListener("dragleave", () => {
        btn.classList.remove("drop-hover");
        this.#clearHoverTimer();
      });
    }

    el.querySelector(".pc-box-name")?.addEventListener("change", ev => {
      this.#saveBox(this.boxIndex, { name: ev.target.value.trim() });
    });
    el.querySelector(".pc-wallpaper")?.addEventListener("change", ev => {
      const box = el.querySelector(`.pc-box[data-box="${this.boxIndex}"]`);
      box?.classList.remove(`wp-${box.dataset.wallpaper}`);
      box?.classList.add(`wp-${ev.target.value}`);
      if (box) box.dataset.wallpaper = ev.target.value;
      this.#saveBox(this.boxIndex, { wallpaper: ev.target.value });
    });
    el.querySelector(".pc-box-jump")?.addEventListener("change", ev => this.#switchBox(Number(ev.target.value)));
    el.querySelector(".pc-search")?.addEventListener("input", ev => {
      this.search = ev.target.value;
      this.#applySearch();
    });

    if (context.needsSetup) {
      const user = game.users.get(context.viewUserId);
      if (context.isGM && user && !this.#prompted.has(user.id)) {
        this.#prompted.add(user.id);
        this.#runSetup(user);
      }
      return;
    }

    this.#applySearch();
    this.#markSelected();
    this.#showInfo(this.selectedId);
  }

  async #runSetup(user) {
    if (this.#settingUp) return;
    this.#settingUp = true;
    try {
      if (!(await openFolderSetup(user))) return;
      await syncUserFolders(user);
      await this.render();
    } finally {
      this.#settingUp = false;
    }
  }

  #switchBox(index) {
    const n = this.#boxCount;
    this.boxIndex = ((index % n) + n) % n;
    const el = this.element;
    let active = null;
    for (const box of el.querySelectorAll(".pc-box")) {
      const on = Number(box.dataset.box) === this.boxIndex;
      box.classList.toggle("active", on);
      if (on) active = box;
    }
    if (!active) return;
    el.querySelector(".pc-box-name").value = active.dataset.name;
    el.querySelector(".pc-wallpaper").value = active.dataset.wallpaper;
    el.querySelector(".pc-box-jump").value = String(this.boxIndex);
    el.querySelector(".pc-box-count").textContent = `${active.dataset.count} / ${BOX_SIZE}`;
  }

  #select(id, additive = false) {
    if (additive) {
      if (!this.#multi.size && this.selectedId) this.#multi.add(this.selectedId);
      if (this.#multi.has(id)) this.#multi.delete(id);
      else this.#multi.add(id);
      this.selectedId = this.#multi.has(id) ? id : [...this.#multi].at(-1) ?? null;
      if (this.#multi.size <= 1) this.#multi.clear();
    } else {
      this.#multi.clear();
      this.selectedId = this.selectedId === id ? null : id;
    }
    this.#markSelected();
    this.#showInfo(this.selectedId);
  }

  #markSelected() {
    for (const mon of this.element.querySelectorAll(".pc-mon")) {
      const id = mon.dataset.actorId;
      mon.classList.toggle("selected", id === this.selectedId && !this.#multi.size);
      mon.classList.toggle("multi", this.#multi.has(id));
    }
  }

  #applySearch() {
    const q = this.search.trim().toLowerCase();
    const hits = new Map();
    for (const el of this.element.querySelectorAll(".pc-mon")) {
      const mon = this.#mons.get(el.dataset.actorId);
      const hit = !q || mon?.search.includes(q);
      el.classList.toggle("dim", !hit);
      const box = el.closest(".pc-box")?.dataset.box;
      if (q && hit && box !== undefined) hits.set(box, (hits.get(box) ?? 0) + 1);
    }
    for (const opt of this.element.querySelectorAll(".pc-box-jump option")) {
      const n = hits.get(opt.value);
      opt.textContent = q && n ? `${opt.dataset.label} (${t("SearchHits", { n })})` : opt.dataset.label;
    }
  }

  #showInfo(id) {
    const panel = this.element?.querySelector(".pc-info-body");
    if (!panel) return;
    if (panel.contains(document.activeElement) && document.activeElement.matches("textarea")) return;

    if (this.#multi.size > 1) {
      panel.innerHTML = `
        <p class="pc-info-empty">${t("Multi.Selected", { n: this.#multi.size })}</p>
        <button type="button" data-action="clearSelection"><i class="fa-solid fa-xmark"></i> ${t("Multi.Clear")}</button>`;
      return;
    }
    const mon = id ? this.#mons.get(id) : null;
    if (!mon) {
      panel.innerHTML = `<p class="pc-info-empty">${t("Info.Empty")}</p>`;
      return;
    }
    const where = mon.pos?.location === "party"
      ? t("Info.InParty", { slot: mon.pos.slot + 1 })
      : t("Info.InBox", { box: esc(this.#boxNames[mon.pos?.box] ?? "Box"), slot: (mon.pos?.slot ?? 0) + 1 });
    const types = mon.types.map(t => `
      <span class="pc-type" style="--type-color:${esc(t.color)}">
        ${t.icon ? `<img src="${esc(t.icon)}" alt="">` : ""}${esc(t.label)}
      </span>`).join("");
    const bar = (label, res, cls) => `
      <div class="pc-res">
        <div class="pc-res-head"><span>${label}</span><span>${res.value} / ${res.max}</span></div>
        <div class="pc-bar ${cls}"><span style="width:${res.pct}%"></span></div>
      </div>`;
    const stats = mon.stats.map(st => `
      <div class="pc-stat ${st.extra ? "extra" : ""}">
        <span>${st.label}</span>
        <span class="pc-pip-row" data-tooltip="${st.value} / ${st.max}">${
          Array.from({ length: st.max }, (_, i) => `<i class="${i < st.value ? "on" : ""}"></i>`).join("")
        }</span>
      </div>`).join("");

    panel.innerHTML = `
      <div class="pc-info-portrait ${mon.fainted ? "fainted" : ""}"><img src="${esc(mon.img)}" alt=""></div>
      <h2 class="pc-info-name">${esc(mon.name)} <span class="pc-gender ${esc(mon.genderKey)}">${mon.gender}</span></h2>
      <p class="pc-info-species">${mon.dex ? `#${mon.dex} ` : ""}${esc(mon.species)}${mon.rank ? `, ${esc(mon.rank)}` : ""}</p>
      <div class="pc-types">${types}</div>
      ${bar(mon.fainted ? t("Info.Fainted") : t("HP"), mon.hp, `pc-hp ${mon.hp.state}`)}
      ${bar(t("Will"), mon.will, "pc-will")}
      <div class="pc-stats">${stats}</div>
      ${this.#profileHtml(mon)}
      <p class="pc-info-where">${where}</p>
      <div class="pc-info-actions">
        <button type="button" data-action="openSheet" data-actor-id="${mon.id}">
          <i class="fa-solid fa-id-card"></i> ${t("Info.OpenSheet")}
        </button>
        ${game.actors.get(mon.id)?.isOwner ? `
        <button type="button" class="pc-release" data-action="releaseMon" data-actor-id="${mon.id}" data-tooltip="${esc(t("Release.Button"))}">
          <i class="fa-solid fa-dove"></i>
        </button>` : ""}
      </div>`;

    panel.querySelector(".pc-note")?.addEventListener("change", ev => {
      saveNote(game.actors.get(mon.id), ev.target.value).catch(err => console.error(`${MODULE_ID} |`, err));
    });
  }

  #profileHtml(mon) {
    const editable = !!game.actors.get(mon.id)?.isOwner;
    const p = mon.profile;
    const marks = Object.entries(MARKS).map(([key, sym]) => {
      const on = p.marks.includes(key);
      return editable
        ? `<button type="button" class="pc-mark ${on ? "on" : ""}" data-action="toggleMark" data-actor-id="${mon.id}" data-mark="${key}" data-tooltip="${esc(markLabel(key))}">${sym}</button>`
        : `<span class="pc-mark ${on ? "on" : ""}">${sym}</span>`;
    }).join("");

    const c = p.caught;
    const caughtText = c
      ? [c.place ? esc(c.place) : "", c.dateLabel ? esc(c.dateLabel) : ""].filter(Boolean).join(" · ")
      : `<em>${t("Caught.Unknown")}</em>`;
    const caught = `
      <div class="pc-caught">
        ${c?.ball ? ballIcon(c.ball, "large") : `<i class="fa-solid fa-circle-question pc-caught-unknown"></i>`}
        <div class="pc-caught-text">
          <span>${caughtText}</span>
          ${c?.ball ? `<small>${esc(ballLabel(c.ball))}</small>` : ""}
        </div>
        ${editable ? `<button type="button" class="pc-icon-btn" data-action="editCaught" data-actor-id="${mon.id}" data-tooltip="${esc(t("Caught.Edit"))}"><i class="fa-solid fa-pen"></i></button>` : ""}
      </div>`;

    const note = editable
      ? `<textarea class="pc-note" rows="2" maxlength="500" placeholder="${esc(t("Note.Placeholder"))}">${esc(p.note)}</textarea>`
      : (p.note ? `<p class="pc-note-text">${esc(p.note)}</p>` : "");

    return `<div class="pc-profile"><div class="pc-marks">${marks}</div>${caught}${note}</div>`;
  }

  #onDragStart(event) {
    event.stopPropagation();
    const id = event.currentTarget.dataset.actorId;
    const actor = game.actors.get(id);
    if (!actor) return;
    event.dataTransfer.setData("text/plain", JSON.stringify(actor.toDragData()));
    event.dataTransfer.effectAllowed = "copyMove";
    this.#dragIds = this.#multi.size > 1 && this.#multi.has(id) ? [...this.#multi] : [id];
    for (const dragged of this.#dragIds) {
      this.element.querySelector(`.pc-mon[data-actor-id="${dragged}"]`)?.closest(".pc-slot")?.classList.add("lifted");
    }
    this.#dragId = id;
    this.#dragging = true;
  }

  #onDragEnd() {
    this.#dragId = null;
    this.#dragIds = [];
    this.#dragging = false;
    this.#clearHoverTimer();
    this.#setHover(null);
    for (const el of this.element?.querySelectorAll(".lifted, .drop-hover") ?? []) {
      el.classList.remove("lifted", "drop-hover");
    }
  }

  #clearHoverTimer() {
    clearTimeout(this.#hoverTimer);
    this.#hoverTimer = null;
  }

  #dropSlot(event) {
    const t = event.target instanceof Element ? event.target : event.target?.parentElement;
    return t?.closest(".pc-slot") ?? t?.closest(".pc-party")?.querySelector(".pc-party-slot:not(:has(.pc-mon))") ?? null;
  }

  #setHover(slot) {
    if (this.#hoverSlot === slot) return;
    this.#hoverSlot?.classList.remove("drop-hover");
    this.#hoverSlot = slot;
    slot?.classList.add("drop-hover");
  }

  async #onDrop(event) {
    const slot = this.#dropSlot(event);
    if (!slot) return;
    event.preventDefault();
    event.stopPropagation();

    const draggedId = this.#dragId;
    const draggedIds = this.#dragIds;
    this.#dragId = null;
    this.#dragIds = [];
    this.#dragging = false;
    this.#setHover(null);

    const target = slot.dataset.location === "party"
      ? { location: "party", slot: Number(slot.dataset.slot) }
      : { location: "box", box: Number(slot.dataset.box), slot: Number(slot.dataset.slot) };

    try {
      if (draggedIds.length > 1) return await this.#moveGroup(draggedIds, target);
      if (draggedId && this.#layout.has(draggedId)) return await this.#move(draggedId, target);

      let data;
      try { data = JSON.parse(event.dataTransfer.getData("text/plain")); } catch { return; }
      if (data?.type !== "Actor" || !data.uuid) return;
      const actor = await fromUuid(data.uuid);
      if (!actor) return;
      if (actor.type !== "pokemon") return ui.notifications.warn(t("Warn.OnlyPokemon"));

      const inWorld = !actor.pack && !actor.isToken;
      if (inWorld && this.#layout.has(actor.id)) return await this.#move(actor.id, target);
      if (inWorld && actor.isOwner && actor.testUserPermission(game.users.get(this.viewUserId), "OWNER")) {
        return await this.#bringIntoPC(actor, target);
      }
      if (game.user.isGM) return await this.#transfer(actor, target);
      ui.notifications.warn(t("Warn.NotYours", { name: actor.name }));
    } catch (err) {
      console.error(`${MODULE_ID} | Drop failed`, err);
      ui.notifications.error(t("Error.MoveFailed", { error: err.message }));
    }
  }

  async #move(actorId, target) {
    const result = moveTo(this.#layout, actorId, target, this.#boxCount);
    if (result.error) return ui.notifications.warn(t(result.error));
    const updates = diffUpdates(result.layout);
    if (!updates.length) return;
    if (updates.some(u => !game.actors.get(u._id)?.isOwner)) {
      return ui.notifications.warn(t("Warn.NoPermission"));
    }
    this.#layout = result.layout;
    await Actor.implementation.updateDocuments(updates, { pokerolePc: true });
    this.render();
  }

  async #moveGroup(ids, target) {
    const result = moveMany(this.#layout, ids, target, this.#boxCount);
    if (result.error) return ui.notifications.warn(t(result.error));
    await this.#applyLayout(result.layout);
  }

  async #applyLayout(layout) {
    const updates = diffUpdates(layout);
    if (!updates.length) return;
    if (updates.some(u => !game.actors.get(u._id)?.isOwner)) return ui.notifications.warn(t("Warn.NoPermission"));
    this.#layout = layout;
    await Actor.implementation.updateDocuments(updates, { pokerolePc: true });
    this.render();
  }

  async #sortActiveBox() {
    const box = this.boxIndex;
    const ids = [...this.#layout].filter(([, p]) => p.location === "box" && p.box === box).map(([id]) => id);
    if (ids.length < 2) return;

    const key = await DialogV2.wait({
      window: { title: t("Sort.Title", { box: this.#boxNames[box] ?? "" }), icon: "fa-solid fa-arrow-down-wide-short" },
      content: `<p>${t("Sort.Text")}</p>`,
      buttons: ["dex", "name", "type", "rank", "caught"].map((action, i) => ({
        action, label: t(`Sort.${action}`), default: i === 0
      })),
      rejectClose: false
    });
    if (!key) return;

    const ranks = CONFIG.POKEROLE?.ranks ?? [];
    const val = id => {
      const a = game.actors.get(id);
      const mon = this.#mons.get(id);
      switch (key) {
        case "dex": return Number(a?.system?.pokedexId) || 9999;
        case "type": return a?.system?.type1 ?? "";
        case "rank": return -ranks.indexOf(a?.system?.rank ?? "none");
        case "caught": return mon?.profile.caught?.date || "9999";
        default: return "";
      }
    };
    const byName = (a, b) => (this.#mons.get(a)?.name ?? "").localeCompare(this.#mons.get(b)?.name ?? "", game.i18n.lang);
    ids.sort((a, b) => {
      const va = val(a), vb = val(b);
      const cmp = typeof va === "number" ? va - vb : String(va).localeCompare(String(vb));
      return cmp || byName(a, b);
    });
    await this.#applyLayout(reslotBox(this.#layout, box, ids));
  }

  async #release(actorId) {
    const actor = game.actors.get(actorId);
    if (!actor?.isOwner) return;
    const pos = this.#layout.get(actorId);
    if (pos?.location === "party" && [...this.#layout.values()].filter(p => p.location === "party").length === 1) {
      return ui.notifications.warn(t("Error.PartyMinimum"));
    }
    const ok = await DialogV2.confirm({
      window: { title: t("Release.Title"), icon: "fa-solid fa-dove" },
      content: `<p>${t("Release.Confirm", { name: esc(actor.name) })}</p><p class="hint">${t("Release.Hint")}</p>`,
      rejectClose: false
    });
    if (!ok) return;
    try {
      await requestGM("release", { actorId });
      if (this.selectedId === actorId) this.selectedId = null;
      ui.notifications.info(t("Release.Done", { name: actor.name }));
    } catch (err) {
      ui.notifications.error(err.message);
    }
  }

  async #bringIntoPC(actor, target) {
    const pos = placementFor(this.#layout, target, this.#boxCount);
    if (!pos) return ui.notifications.warn(t("Error.PCFull"));
    const setup = getFolderSetup(this.viewUserId);
    const update = { [`flags.${HOST_ID}.storage`]: pos };
    if (setup?.mode === "folders") {
      if (!game.user.isGM) {
        return ui.notifications.warn(t("Warn.OtherFolder", { name: actor.name }));
      }
      update.folder = pos.location === "party" ? setup.party : setup.box;
    }
    await actor.update(update, { pokerolePc: true });
  }

  async #transfer(actor, target) {
    const user = game.users.get(this.viewUserId);
    if (!user) return;
    const copy = !!(actor.pack || actor.isToken);
    const ok = await DialogV2.confirm({
      window: { title: t("Transfer.Title") },
      content: `<p>${t("Transfer.Content", { actor: esc(actor.name), user: esc(user.name) })}</p>`
        + (copy ? `<p>${t("Transfer.Copy")}</p>` : ""),
      rejectClose: false
    });
    if (!ok) return;

    const pos = placementFor(this.#layout, target, this.#boxCount);
    if (!pos) return ui.notifications.warn(t("Error.PCFull"));
    const OWNER = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
    const setup = getFolderSetup(user.id);
    const folder = setup?.mode === "folders" ? (pos.location === "party" ? setup.party : setup.box) : null;

    if (copy) {
      const data = actor.pack ? game.actors.fromCompendium(actor) : actor.toObject();
      delete data._id;
      data.folder = folder;
      data.ownership = { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, [user.id]: OWNER };
      foundry.utils.setProperty(data, `flags.${HOST_ID}.storage`, pos);
      foundry.utils.setProperty(data, "prototypeToken.actorLink", true);
      await Actor.implementation.create(data);
    } else {
      const update = { [`ownership.${user.id}`]: OWNER, [`flags.${HOST_ID}.storage`]: pos };
      if (folder) update.folder = folder;
      if (!actor.getFlag(HOST_ID, "caught")) update[`flags.${HOST_ID}.caught`] = defaultCaught();
      await actor.update(update, { pokerolePc: true });
    }
    ui.notifications.info(t("Transfer.Done", { actor: actor.name, user: user.name }));
  }

  #prepareItems({ isGM, players, trainer, user }) {
    const personal = getPersonalStorage(user.id);
    if (!personal && !this.#requestedPersonal.has(user.id)) {
      this.#requestedPersonal.add(user.id);
      requestGM("ensurePersonal", { userId: user.id }).catch(err => ui.notifications.warn(err.message));
    }

    const stores = [personal, ...getSharedStorages(user)].filter(Boolean);
    if (!stores.some(s => s.id === this.storageId)) this.storageId = stores[0]?.id ?? null;
    const store = game.actors.get(this.storageId) ?? null;
    const bag = user.character ?? null;

    const pocketNames = CONFIG.POKEROLE?.itemCategory ?? {};
    const toData = item => {
      const pocket = item.system?.pocket || "item";
      return {
        uuid: item.uuid,
        name: item.name,
        img: item.img,
        qty: itemQuantity(item),
        editable: canEditItemsOf(item.parent),
        pocket,
        pocketLabel: pocketNames[pocket] ?? pocket,
        search: item.name.toLowerCase()
      };
    };
    const list = actor => actor.items.filter(isStorableItem).map(toData)
      .sort((a, b) => a.pocketLabel.localeCompare(b.pocketLabel) || a.name.localeCompare(b.name, game.i18n.lang));
    const storeItems = store ? list(store) : [];
    const bagItems = bag ? list(bag) : [];

    const present = new Set([...storeItems, ...bagItems].map(i => i.pocket));
    if (this.pocket !== "all" && !present.has(this.pocket)) this.pocket = "all";
    const pocketChips = [
      { key: "all", label: t("Storage.AllPockets"), active: this.pocket === "all" },
      ...[...present]
        .map(key => ({ key, label: pocketNames[key] ?? key, active: this.pocket === key }))
        .sort((a, b) => a.label.localeCompare(b.label))
    ];

    const storages = stores.map(s => {
      const info = storageInfo(s);
      const own = info.kind === "personal";
      return {
        id: s.id,
        name: own ? t("Storage.Personal") : s.name,
        icon: own ? "fa-user" : info.icon,
        subtitle: own ? t("Storage.PersonalHint") : storageMembers(s).map(u => u.character?.name ?? u.name).join(", "),
        count: s.items.filter(isStorableItem).reduce((n, i) => n + itemQuantity(i), 0),
        active: s.id === this.storageId,
        editable: !own && canUseStorage(s)
      };
    });

    return {
      isGM, players, trainer,
      items: true,
      storages,
      store: store ? { id: store.id, name: storages.find(s => s.id === store.id)?.name ?? store.name } : null,
      storeItems,
      bagItems,
      hasBag: !!bag,
      pocketChips,
      itemSearch: this.itemSearch,
      waitingPersonal: !personal
    };
  }

  #bindItems(el) {
    for (const input of el.querySelectorAll(".pc-qty-input")) {
      input.addEventListener("click", ev => ev.stopPropagation());
      input.addEventListener("dragstart", ev => { ev.preventDefault(); ev.stopPropagation(); });
      input.addEventListener("keydown", ev => {
        if (ev.key === "Enter") { ev.preventDefault(); input.blur(); }
        if (ev.key === "Escape") { input.value = input.defaultValue; input.blur(); }
      });
      input.addEventListener("change", () => this.#queueQuantity(input.dataset.uuid, input.value, 0));
    }

    for (const tile of el.querySelectorAll(".pc-item")) {
      tile.addEventListener("dragstart", ev => {
        ev.stopPropagation();
        ev.dataTransfer.setData("text/plain", JSON.stringify({ type: "PokerolePCItem", uuid: tile.dataset.uuid }));
        ev.dataTransfer.effectAllowed = "move";
        tile.classList.add("lifted");
        this.#dragging = true;
      });
      tile.addEventListener("dragend", () => {
        tile.classList.remove("lifted");
        this.#dragging = false;
        this.#setHover(null);
      });
    }
    for (const zone of el.querySelectorAll(".pc-drop-zone")) {
      zone.addEventListener("dragover", ev => {
        ev.preventDefault();
        ev.stopPropagation();
        this.#setHover(zone);
      });
      zone.addEventListener("dragleave", ev => {
        if (!zone.contains(ev.relatedTarget)) this.#setHover(null);
      });
      zone.addEventListener("drop", ev => this.#onItemDrop(ev, zone));
    }
    el.querySelector(".pc-item-search")?.addEventListener("input", ev => {
      this.itemSearch = ev.target.value;
      this.#applyItemFilter();
    });
    this.#applyItemFilter();
  }

  #qtyTimers = new Map();

  #queueQuantity(uuid, value, delay = 350) {
    const qty = Math.max(0, Math.floor(Number(value) || 0));
    for (const tile of this.element.querySelectorAll(`.pc-item[data-uuid="${CSS.escape(uuid)}"]`)) {
      const input = tile.querySelector(".pc-qty-input");
      if (input) input.value = qty;
      const badge = tile.querySelector(".pc-qty");
      if (badge) badge.textContent = qty;
      const bagQty = tile.querySelector(".pc-bag-qty");
      if (bagQty) bagQty.textContent = `×${qty}`;
    }
    clearTimeout(this.#qtyTimers.get(uuid));
    this.#qtyTimers.set(uuid, setTimeout(() => {
      this.#qtyTimers.delete(uuid);
      this.#setQuantity(uuid, qty);
    }, delay));
  }

  async #setQuantity(uuid, qty) {
    try {
      const item = await fromUuid(uuid);
      if (!canEditItemsOf(item?.parent)) return ui.notifications.warn(t("Warn.NoPermission"));
      if (qty <= 0) {
        const deleted = await this.#deleteItem(item);
        if (!deleted) this.render();
        return;
      }
      if (qty !== itemQuantity(item)) await changeQuantity(item, qty);
    } catch (err) {
      console.error(`${MODULE_ID} | Quantity change failed`, err);
      ui.notifications.error(t("Storage.MoveFailed", { error: err.message }));
      this.render();
    }
  }

  async #deleteItem(item, { skipConfirm = false } = {}) {
    if (!canEditItemsOf(item?.parent)) {
      ui.notifications.warn(t("Warn.NoPermission"));
      return false;
    }
    if (!skipConfirm) {
      const ok = await DialogV2.confirm({
        window: { title: t("Storage.DeleteItem"), icon: "fa-solid fa-trash" },
        content: `<p>${t("Storage.DeleteItemConfirm", { name: esc(item.name), qty: itemQuantity(item) })}</p>`,
        rejectClose: false
      });
      if (!ok) return false;
    }
    try {
      await changeQuantity(item, 0);
    } catch (err) {
      ui.notifications.error(t("Storage.MoveFailed", { error: err.message }));
      return false;
    }
    return true;
  }

  #applyItemFilter() {
    const q = this.itemSearch.trim().toLowerCase();
    for (const tile of this.element.querySelectorAll(".pc-item")) {
      const hide = (this.pocket !== "all" && tile.dataset.pocket !== this.pocket) || (q && !tile.dataset.search.includes(q));
      tile.classList.toggle("hidden", !!hide);
    }
    for (const chip of this.element.querySelectorAll(".pc-pocket")) {
      chip.classList.toggle("active", chip.dataset.pocket === this.pocket);
    }
  }

  async #onItemDrop(event, zone) {
    event.preventDefault();
    event.stopPropagation();
    this.#setHover(null);
    this.#dragging = false;

    const user = game.users.get(this.viewUserId);
    const target = zone.dataset.zone === "store" ? game.actors.get(this.storageId) : user?.character;
    if (!target) return;

    let data;
    try { data = JSON.parse(event.dataTransfer.getData("text/plain")); } catch { return; }
    if (!["PokerolePCItem", "Item"].includes(data?.type) || !data.uuid) return;

    try {
      const item = await fromUuid(data.uuid);
      if (!isStorableItem(item)) return ui.notifications.warn(t("Storage.OnlyItems"));
      if (item.parent?.id === target.id) return;
      if (!canEditItemsOf(target) || (item.parent && !canEditItemsOf(item.parent))) return ui.notifications.warn(t("Warn.NoPermission"));
      if (!item.parent && !game.user.isGM) return ui.notifications.warn(t("Storage.OnlyFromActors"));

      const qty = event.shiftKey ? await askQuantity(item) : itemQuantity(item);
      if (!qty) return;
      await moveItem(item, target, qty);
    } catch (err) {
      console.error(`${MODULE_ID} | Item transfer failed`, err);
      ui.notifications.error(t("Storage.MoveFailed", { error: err.message }));
    }
  }

  async #healAll() {
    if (!game.user.isGM && !setting("playerHeal")) return;
    const user = game.users.get(this.viewUserId);
    const actors = [...this.#layout.keys()].map(id => game.actors.get(id)).filter(a => a?.isOwner);
    const updates = actors.map(healUpdate).filter(Boolean);
    if (!updates.length) return ui.notifications.info(t("Heal.AllFit"));

    const ok = await DialogV2.confirm({
      window: { title: t("Heal.Title"), icon: "fa-solid fa-kit-medical" },
      content: `<p>${t(updates.length === 1 ? "Heal.ConfirmOne" : "Heal.ConfirmMany", {
        count: updates.length, name: esc(user?.character?.name ?? user?.name)
      })}</p><p>${t("Heal.Details")}</p>`,
      rejectClose: false
    });
    if (!ok) return;

    const fainted = new Set(actors.filter(a => a.system?.ailments?.some(x => x.type === "fainted")).map(a => a.id));
    await Actor.implementation.updateDocuments(updates, { pokerolePc: true });
    await this.#reviveCombatants(fainted);
    ui.notifications.info(t(updates.length === 1 ? "Heal.DoneOne" : "Heal.DoneMany", { count: updates.length }));
  }

  async #reviveCombatants(actorIds) {
    if (!actorIds.size) return;
    for (const combat of game.combats ?? []) {
      const changes = combat.combatants
        .filter(c => c.defeated && actorIds.has(c.actorId) && c.isOwner)
        .map(c => ({ _id: c.id, defeated: false }));
      if (!changes.length) continue;
      try {
        await combat.updateEmbeddedDocuments("Combatant", changes);
      } catch (err) {
        console.warn(`${MODULE_ID} | Could not update combatants`, err);
      }
    }
  }

  async #saveBox(index, patch) {
    const user = game.users.get(this.viewUserId);
    if (!user) return;
    const configs = getBoxConfigs(user, this.#boxCount);
    Object.assign(configs[index], patch);
    try {
      await user.setFlag(HOST_ID, "boxes", configs);
    } catch (err) {
      console.error(`${MODULE_ID} |`, err);
      ui.notifications.error(t("Error.BoxSave"));
    }
  }

  static #onPrevBox() { this.#switchBox(this.boxIndex - 1); }
  static #onNextBox() { this.#switchBox(this.boxIndex + 1); }
  static #onHealAll() { this.#healAll(); }

  static #onSwitchTab(event, target) {
    if (this.tab === target.dataset.tab) return;
    this.tab = target.dataset.tab;
    this.render();
  }

  static #onSelectStorage(event, target) {
    this.storageId = target.dataset.storageId;
    this.render();
  }

  static async #onCreateStorage() {
    const id = await openStorageDialog(null, game.users.get(this.viewUserId));
    if (typeof id === "string" && id !== "deleted") this.storageId = id;
    this.render();
  }

  static async #onEditStorage(event, target) {
    event.stopPropagation();
    const actor = game.actors.get(target.dataset.storageId);
    if (!actor) return;
    await openStorageDialog(actor, game.users.get(this.viewUserId));
    this.render();
  }

  static #onSetPocket(event, target) {
    this.pocket = target.dataset.pocket;
    this.#applyItemFilter();
  }

  static #onItemStep(event, target) {
    const uuid = target.dataset.uuid;
    const input = target.closest(".pc-item")?.querySelector(".pc-qty-input");
    const step = Number(target.dataset.step) * (event.shiftKey ? 10 : 1);
    this.#queueQuantity(uuid, Math.max(0, (Number(input?.value) || 0) + step));
  }

  static async #onItemDelete(event, target) {
    const item = await fromUuid(target.dataset.uuid);
    await this.#deleteItem(item, { skipConfirm: event.shiftKey });
  }

  static async #onOpenItem(event, target) {
    const item = await fromUuid(target.dataset.uuid);
    item?.sheet.render({ force: true });
  }

  static async #onToggleMark(event, target) {
    await toggleMark(game.actors.get(target.dataset.actorId), target.dataset.mark);
  }

  static async #onEditCaught(event, target) {
    await editCaught(game.actors.get(target.dataset.actorId));
  }

  static #onRelease(event, target) { this.#release(target.dataset.actorId); }

  static #onSortBox() { this.#sortActiveBox(); }

  static #onClearSelection() {
    this.#multi.clear();
    this.selectedId = null;
    this.#markSelected();
    this.#showInfo(null);
  }

  static #onSetupFolders() {
    const user = game.users.get(this.viewUserId);
    if (user) this.#runSetup(user);
  }
  static #onOpenSheet(event, target) {
    game.actors.get(target.dataset.actorId)?.sheet.render({ force: true });
  }
}
