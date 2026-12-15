import { MODULE_ID } from "../constants.mjs";
import * as Data from "../data.mjs";
import { typeInfo } from "../types.mjs";
import { buildMatchups } from "../matchups.mjs";
import { getPinned, canShow, unpinEntry, clearPinned, addTargets, MONITOR_MAX } from "../monitor.mjs";
import { PokedexApp } from "./pokedex-app.mjs";
import { HOST_ID, partSettings } from "../../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);

export class MonitorApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static instance = null;

  static DEFAULT_OPTIONS = {
    id: "pokerole-pokedex-monitor",
    classes: ["pokerole-pokedex", "pdx-monitor-window"],
    position: { width: 330, height: 440 },
    window: {
      title: "POKEDEX.Monitor.Title",
      icon: "fa-solid fa-shield-halved",
      resizable: true
    },
    actions: {
      addTargets: MonitorApp.#onAddTargets,
      openPokedex: MonitorApp.#onOpenPokedex,
      remove: MonitorApp.#onRemove,
      clearAll: MonitorApp.#onClearAll,
      toggleIcons: MonitorApp.#onToggleIcons
    }
  };

  static PARTS = {
    main: { template: `modules/${HOST_ID}/parts/pokedex/templates/monitor.hbs`, scrollable: [".pdx-monitor-list"] }
  };

  static async open() {
    const app = (MonitorApp.instance ??= new MonitorApp());
    await app.render({ force: true });
    app.bringToFront();
    return app;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await Data.loadEntries();
    const entries = getPinned().map(key => {
      const entry = Data.getEntryByKey(key);
      const base = { key, number: Data.numberLabel(entry), img: entry.img };
      if (!canShow(key)) return { ...base, visible: false, name: "???" };
      return {
        ...base,
        visible: true,
        name: entry.name,
        types: entry.types.map(typeInfo),
        matchups: buildMatchups(entry)
      };
    });
    return Object.assign(context, {
      entries,
      hasEntries: entries.length > 0,
      iconsOnly: __settings.get("monitorIconsOnly"),
      countText: t("POKEDEX.Monitor.Count", { count: entries.length, max: MONITOR_MAX })
    });
  }

  static async #onAddTargets() {
    await addTargets();
    this.render();
  }

  static #onOpenPokedex() {
    return PokedexApp.open();
  }

  static async #onRemove(event, target) {
    await unpinEntry(target.dataset.key);
    this.render();
  }

  static async #onToggleIcons() {
    await __settings.set("monitorIconsOnly", !__settings.get("monitorIconsOnly"));
    this.render();
  }

  static async #onClearAll() {
    await clearPinned();
    this.render();
  }
}
