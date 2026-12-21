import { MODULE_ID } from "../constants.mjs";
import * as Data from "../data.mjs";
import { enabledRegions, regionLabel, regionIncludes } from "../regions.mjs";
import { typeInfo } from "../types.mjs";
import { buildMatchups } from "../matchups.mjs";
import { exportToFile, importFromFile } from "../transfer.mjs";
import { postEntryCard } from "../card.mjs";
import { checkPokedex } from "../access.mjs";
import { HOST_ID, partHandle, partSettings } from "../../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");
const __part = partHandle("pokedex");

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const TPL = `modules/${HOST_ID}/parts/pokedex/templates`;
const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);

const BALL_ICON = `modules/${HOST_ID}/parts/pokedex/assets/pokeball.png`;
const formatNumber = n => n ? Number(n).toLocaleString(game.i18n.lang) : "?";

export class PokedexApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static instance = null;

  static DEFAULT_OPTIONS = {
    id: "pokerole-pokedex-app",
    classes: ["pokerole-pokedex"],
    position: { width: 900, height: 700 },
    window: {
      title: "POKEDEX.App.Title",
      icon: "fa-solid fa-book-open",
      resizable: true
    },
    actions: {
      selectEntry: PokedexApp.#onSelectEntry,
      setScope: PokedexApp.#onSetScope,
      scan: PokedexApp.#onScan,
      toggleCaught: PokedexApp.#onToggleCaught,
      sendToChat: PokedexApp.#onSendToChat,
      addToMonitor: PokedexApp.#onAddToMonitor,
      resetAll: PokedexApp.#onResetAll,
      exportData: PokedexApp.#onExport,
      importData: PokedexApp.#onImport,
      unlock: PokedexApp.#onUnlock,
      forget: PokedexApp.#onForget
    }
  };

  static PARTS = {
    header: { template: `${TPL}/pokedex-header.hbs` },
    list: { template: `${TPL}/pokedex-list.hbs`, scrollable: [".pdx-grid"] },
    detail: { template: `${TPL}/pokedex-detail.hbs`, scrollable: [".pdx-detail-body"] }
  };

  #scope = null;
  #selected = null;
  #search = "";
  #onlyKnown = false;
  #onlyCaught = false;
  #region = "all";
  #type = "";
  #sort = "number";
  #scrollPending = false;

  static async open({ select } = {}) {
    if (!checkPokedex()) return null;
    const app = (PokedexApp.instance ??= new PokedexApp());
    if (select) app.select(select);
    await app.render({ force: true });
    app.bringToFront();
    return app;
  }

  setViewUser(id) {
    const mode = Data.getMode();
    this.#scope = id ? `user:${id}` : (mode === "shared" ? "shared" : "personal");
    return this.render();
  }

  #editUser() {
    return Data.scopeUser(this.#scope);
  }

  #canEdit() {
    return this.#scope === "shared" ? !game.user.isGM : !!this.#editUser();
  }

  #canReset() {
    if (this.#scope === "shared") return false;
    if (this.#scope.startsWith("user:")) return game.user.isGM && !!this.#editUser();
    return game.user.isGM || __settings.get("playerReset");
  }

  setRegion(id) {
    this.#region = id;
    return this.render();
  }

  async setSort(id) {
    this.#sort = id;
    await this.render({ parts: ["list"] });
    const grid = this.element?.querySelector(".pdx-grid");
    if (grid) grid.scrollTop = 0;
  }

  select(key) {
    const entry = Data.getEntryByKey(key);
    if (this.#region !== "all" && !(entry && regionIncludes(entry, this.#region))) this.#region = "all";
    this.#selected = key;
    this.#scrollPending = true;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const entries = await Data.loadEntries();

    const mode = Data.getMode();
    const viewUser = this.#scope?.startsWith("user:") ? game.users.get(this.#scope.slice(5)) : null;
    if (!(viewUser && game.user.isGM && !viewUser.isGM)) {
      if (mode === "personal") this.#scope = "personal";
      else if (mode === "shared") this.#scope = "shared";
      else if (!this.#scope || this.#scope.startsWith("user:")) this.#scope = "personal";
    }
    const isUserView = this.#scope.startsWith("user:");
    const isGroup = this.#scope === "shared";

    const regions = enabledRegions({ hasOwn: Data.hasCustomEntries() });
    if (this.#region !== "all" && !regions.some(r => r.id === this.#region)) this.#region = "all";
    const regionOptions = [
      { id: "all", label: t("POKEDEX.Region.All"), selected: this.#region === "all" },
      ...regions.map(r => ({
        id: r.id,
        label: r.from ? `${regionLabel(r.id)} (#${r.from}–${r.to})` : regionLabel(r.id),
        selected: this.#region === r.id
      }))
    ];
    const view = this.#region === "all" ? entries : entries.filter(e => regionIncludes(e, this.#region));

    const known = Data.getScopeData(this.#scope);
    let knownCount = 0;
    let caughtCount = 0;
    let ordered = view;
    if (this.#sort !== "number") {
      const discovered = view.filter(e => known[e.key]);
      const hidden = view.filter(e => !known[e.key]);
      if (this.#sort === "name") discovered.sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
      else discovered.sort((a, b) => (known[b.key].at ?? 0) - (known[a.key].at ?? 0));
      ordered = [...discovered, ...hidden];
    }

    const tiles = ordered.map(e => {
      const isKnown = !!known[e.key];
      if (isKnown) knownCount++;
      const isCaught = isKnown && !!known[e.key].caught;
      if (isCaught) caughtCount++;
      return {
        key: e.key,
        number: Data.numberLabel(e),
        known: isKnown,
        caught: isCaught,
        name: isKnown ? e.name : "???",
        img: e.img,
        selected: e.key === this.#selected,
        types: isKnown ? e.types.join(" ") : "",
        search: isKnown ? `${e.name.toLowerCase()} ${e.dexId}` : String(e.dexId)
      };
    });

    let selected = this.#selected ? Data.getEntryByKey(this.#selected) : null;
    if (selected && !view.includes(selected)) selected = null;

    const texts = selected && known[selected.key] ? await Data.getLocalizedTexts(selected) : null;

    return Object.assign(context, {
      isGM: game.user.isGM,
      monitorEnabled: __settings.get("monitor"),
      showScopeSwitch: mode === "both",
      isPersonal: this.#scope === "personal",
      isShared: isGroup,
      isUserView,
      scopeLabel: isUserView ? t("POKEDEX.View.OfPlayer", { name: viewUser.name })
        : t(isGroup ? "POKEDEX.App.Scope.Shared" : "POKEDEX.App.Scope.Personal"),
      userOptions: game.user.isGM ? [
        { id: "", label: t("POKEDEX.View.Tabs"), selected: !isUserView },
        ...Data.playerUsers().map(u => ({ id: u.id, label: u.name, selected: isUserView && viewUser?.id === u.id }))
      ] : [],
      canEdit: this.#canEdit(),
      gmCanEdit: game.user.isGM && this.#canEdit(),
      gmGroupHint: game.user.isGM && isGroup,
      canReset: this.#canReset(),
      progressText: t("POKEDEX.App.Progress", { count: knownCount, total: view.length }),
      caughtText: t("POKEDEX.App.ProgressCaught", { count: caughtCount }),
      ballIcon: BALL_ICON,
      percent: view.length ? Math.round((knownCount / view.length) * 100) : 0,
      regionOptions,
      sortOptions: ["number", "name", "date"].map(id => ({
        id, label: t(`POKEDEX.Sort.${id}`), selected: this.#sort === id
      })),
      typeOptions: [
        { id: "", label: t("POKEDEX.TypeFilter.All"), selected: this.#type === "" },
        ...[...new Set(entries.flatMap(e => e.types))]
          .map(id => ({ ...typeInfo(id), selected: this.#type === id }))
          .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang))
      ],
      search: this.#search,
      onlyKnown: this.#onlyKnown,
      onlyCaught: this.#onlyCaught,
      tiles,
      detail: selected ? this.#buildDetail(selected, known[selected.key], texts) : null
    });
  }

  #buildDetail(entry, knownInfo, texts) {
    const detail = {
      key: entry.key,
      number: Data.numberLabel(entry),
      known: !!knownInfo,
      img: entry.img
    };
    if (!knownInfo) return detail;

    const fmtDate = ts => ts ? new Date(ts).toLocaleDateString(game.i18n.lang) : "?";
    const date = fmtDate(knownInfo.at);
    const caught = knownInfo.caught;
    const group = this.#scope === "shared";
    const mine = Data.getPersonal(this.#editUser() ?? game.user)[entry.key];
    return Object.assign(detail, {
      caught: !!caught,
      caughtMine: !!mine?.caught,
      caughtText: !caught ? ""
        : group && knownInfo.caughtBy?.length
          ? t("POKEDEX.Detail.CaughtByMany", { users: knownInfo.caughtBy.join(", "), date: fmtDate(caught.at) })
          : t("POKEDEX.Detail.CaughtBy", { user: caught.by ?? "?", date: fmtDate(caught.at) }),
      sourcesText: group
        ? t("POKEDEX.Detail.Sources", { names: (knownInfo.sources ?? []).join(", ") })
        : "",
      name: entry.name,
      category: texts?.category ?? entry.category,
      description: texts?.description ?? entry.description,
      types: entry.types.map(typeInfo),
      height: formatNumber(entry.height),
      weight: formatNumber(entry.weight),
      matchups: buildMatchups(entry),
      scanText: t("POKEDEX.Detail.ScannedBy", { user: knownInfo.by ?? "?", date }),
      placeText: knownInfo.place ? t("POKEDEX.Detail.Place", { place: knownInfo.place }) : ""
    });
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;

    const search = root.querySelector("input[name=search]");
    if (search && !search.dataset.bound) {
      search.dataset.bound = "1";
      search.addEventListener("input", ev => {
        this.#search = ev.target.value;
        this.#applyFilter();
      });
    }
    const onlyKnown = root.querySelector("input[name=onlyKnown]");
    if (onlyKnown && !onlyKnown.dataset.bound) {
      onlyKnown.dataset.bound = "1";
      onlyKnown.addEventListener("change", ev => {
        this.#onlyKnown = ev.target.checked;
        this.#applyFilter();
      });
    }

    const viewUser = root.querySelector("select[name=viewUser]");
    if (viewUser && !viewUser.dataset.bound) {
      viewUser.dataset.bound = "1";
      viewUser.addEventListener("change", ev => this.setViewUser(ev.target.value));
    }

    const region = root.querySelector("select[name=region]");
    if (region && !region.dataset.bound) {
      region.dataset.bound = "1";
      region.addEventListener("change", ev => this.setRegion(ev.target.value));
    }

    const sort = root.querySelector("select[name=sort]");
    if (sort && !sort.dataset.bound) {
      sort.dataset.bound = "1";
      sort.addEventListener("change", ev => this.setSort(ev.target.value));
    }

    const type = root.querySelector("select[name=type]");
    if (type && !type.dataset.bound) {
      type.dataset.bound = "1";
      type.addEventListener("change", ev => {
        this.#type = ev.target.value;
        this.#applyFilter();
      });
    }

    const onlyCaught = root.querySelector("input[name=onlyCaught]");
    if (onlyCaught && !onlyCaught.dataset.bound) {
      onlyCaught.dataset.bound = "1";
      onlyCaught.addEventListener("change", ev => {
        this.#onlyCaught = ev.target.checked;
        this.#applyFilter();
      });
    }

    this.#applyFilter();

    if (this.#scrollPending) {
      this.#scrollPending = false;
      root.querySelector(".pdx-tile.selected")?.scrollIntoView({ block: "center" });
    }
  }

  #applyFilter() {
    const grid = this.element?.querySelector(".pdx-grid");
    if (!grid) return;
    const q = this.#search.trim().toLowerCase().replace(/^#/, "");
    for (const tile of grid.querySelectorAll(".pdx-tile")) {
      const matches = !q || tile.dataset.search.includes(q);
      const visible = matches
        && (!this.#onlyKnown || tile.dataset.known === "1")
        && (!this.#onlyCaught || tile.dataset.caught === "1")
        && (!this.#type || tile.dataset.types.split(" ").includes(this.#type));
      tile.hidden = !visible;
    }
  }

  static #onSelectEntry(event, target) {
    this.#selected = target.dataset.key;
    this.element.querySelectorAll(".pdx-tile.selected").forEach(el => el.classList.remove("selected"));
    target.classList.add("selected");
    this.render({ parts: ["detail"] });
  }

  static #onSetScope(event, target) {
    this.#scope = target.dataset.scope;
    this.render();
  }

  static #onScan() {
    return __part.api.scan();
  }

  static async #onSendToChat() {
    const key = this.#selected;
    const entry = key ? Data.getEntryByKey(key) : null;
    const known = key ? Data.getScopeData(this.#scope)[key] : null;
    if (!entry || !known) return;
    await postEntryCard(entry, known);
    ui.notifications.info(t("POKEDEX.Detail.SentToChat"));
  }

  static async #onAddToMonitor() {
    const key = this.#selected;
    if (!key || !Data.getScopeData(this.#scope)[key]) return;
    await __part.api.monitorPin(key);
  }

  static async #onToggleCaught() {
    const key = this.#selected;
    const known = key ? Data.getScopeData(this.#scope)[key] : null;
    if (!known || !this.#canEdit()) return;
    const user = this.#editUser();
    const caught = !Data.getPersonal(user)[key]?.caught;
    await Data.setPersonalCaught(key, caught, { create: true, place: Data.currentPlace(), user });
    this.render();
  }

  static #onExport() {
    exportToFile();
  }

  static async #onImport() {
    await importFromFile();
    this.render();
  }

  static async #onUnlock() {
    const key = this.#selected;
    if (!key || !game.user.isGM || !this.#canEdit()) return;
    const user = this.#editUser();
    const info = { by: user.name, at: Date.now() };
    const place = Data.currentPlace();
    if (place) info.place = place;
    await Data.addPersonal(key, info, user);
    this.render();
  }

  static async #onForget() {
    const key = this.#selected;
    if (!key || !game.user.isGM || !this.#canEdit()) return;
    await Data.removePersonal(key, this.#editUser());
    this.render();
  }

  static async #onResetAll() {
    if (!this.#canReset()) return;
    const user = this.#editUser();
    const count = Object.keys(Data.getPersonal(user)).length;
    if (!count) {
      ui.notifications.info(t("POKEDEX.Reset.Empty", { name: user.name }));
      return;
    }
    const esc = x => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const { DialogV2 } = foundry.applications.api;
    const sure = await DialogV2.confirm({
      window: { title: t("POKEDEX.Reset.Title") },
      content: `<p>${t("POKEDEX.Reset.Sure", { count, name: esc(user.name) })}</p><p><em>${t("POKEDEX.Reset.Hint")}</em></p>`,
      yes: { label: t("POKEDEX.Reset.Yes"), icon: "fa-solid fa-trash-can" },
      no: { label: t("POKEDEX.Reset.No"), icon: "fa-solid fa-xmark", default: true },
      rejectClose: false
    });
    if (!sure) return;
    await Data.resetPersonal(user);
    ui.notifications.info(t("POKEDEX.Reset.Done", { name: user.name }));
    this.render();
  }
}
