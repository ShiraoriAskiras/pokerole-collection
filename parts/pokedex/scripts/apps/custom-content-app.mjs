import { MODULE_ID, PACK_ID } from "../constants.mjs";
import { getCustomPackIds, slugify } from "../data.mjs";
import { REGIONS, OWN_REGION, getCustomRegions } from "../regions.mjs";
import { HOST_ID, partSettings } from "../../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);

export class CustomContentApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "pokerole-pokedex-custom",
    classes: ["pokerole-pokedex", "pdx-custom-window"],
    tag: "form",
    position: { width: 560, height: "auto" },
    window: {
      title: "POKEDEX.Custom.Title",
      icon: "fa-solid fa-dragon",
      resizable: true,
      contentClasses: ["standard-form"]
    },
    form: {
      handler: CustomContentApp.#onSubmit,
      closeOnSubmit: false,
      submitOnChange: false
    },
    actions: {
      addRegion: CustomContentApp.#onAddRegion,
      removeRegion: CustomContentApp.#onRemoveRegion
    }
  };

  static PARTS = {
    main: { template: `modules/${HOST_ID}/parts/pokedex/templates/custom-content.hbs` }
  };

  #regions = null;
  #packs = null;

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    this.#regions ??= getCustomRegions().map(r => ({ ...r }));
    this.#packs ??= new Set(getCustomPackIds());

    const found = game.packs
      .filter(p => p.documentName === "Actor" && p.collection !== PACK_ID)
      .map(p => ({ id: p.collection, title: p.title, missing: false }));
    const known = new Set(found.map(p => p.id));
    const missing = [...this.#packs].filter(id => !known.has(id)).map(id => ({ id, title: id, missing: true }));
    const packs = [...found, ...missing]
      .map(p => ({ ...p, checked: this.#packs.has(p.id) }))
      .sort((a, b) => a.title.localeCompare(b.title, game.i18n.lang));

    return Object.assign(context, {
      packs,
      hasPacks: packs.length > 0,
      regions: this.#regions.map((r, index) => ({ ...r, index })),
      hasRegions: this.#regions.length > 0
    });
  }

  #readForm(form) {
    this.#packs = new Set([...form.querySelectorAll("input[name=pack]:checked")].map(i => i.value));
    this.#regions = [...form.querySelectorAll(".pdx-custom-row")].map(row => ({
      id: row.dataset.id ?? "",
      name: row.querySelector("[data-field=name]").value,
      from: row.querySelector("[data-field=from]").value,
      to: row.querySelector("[data-field=to]").value
    }));
  }

  static #onAddRegion() {
    this.#readForm(this.element);
    this.#regions.push({ id: "", name: "", from: "", to: "" });
    this.render();
  }

  static #onRemoveRegion(event, target) {
    this.#readForm(this.element);
    this.#regions.splice(Number(target.dataset.index), 1);
    this.render();
  }

  static async #onSubmit(event, form) {
    this.#readForm(form);

    const regions = [];
    const invalid = [];
    const used = new Set([...REGIONS.map(r => r.id), OWN_REGION]);
    this.#regions.forEach((row, i) => {
      const name = String(row.name ?? "").trim();
      if (!name && !String(row.from).trim() && !String(row.to).trim()) return;
      const from = Number(row.from);
      const to = Number(row.to);
      if (!name || !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) {
        invalid.push(i + 1);
        return;
      }
      let id = row.id && !used.has(row.id) ? row.id : `x-${slugify(name) || "region"}`;
      while (used.has(id)) id += "-x";
      used.add(id);
      regions.push({ id, name: name.slice(0, 50), from, to });
    });

    if (invalid.length) {
      ui.notifications.warn(t("POKEDEX.Custom.InvalidRows", { rows: invalid.join(", ") }));
      return;
    }

    await __settings.set("customPacks", [...this.#packs]);
    await __settings.set("customRegions", regions);
    ui.notifications.info(t("POKEDEX.Custom.Saved"));
    this.close();
  }
}
