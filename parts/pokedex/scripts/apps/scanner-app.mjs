import { MODULE_ID } from "../constants.mjs";
import { scan, getTargetTokens } from "../scan.mjs";
import { PokedexApp } from "./pokedex-app.mjs";
import { checkPokedex } from "../access.mjs";
import { HOST_ID } from "../../../../scripts/merged/shared.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class ScannerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static instance = null;

  static DEFAULT_OPTIONS = {
    id: "pokerole-pokedex-scanner",
    classes: ["pokerole-pokedex", "pdx-scanner"],
    position: { width: 300, height: "auto" },
    window: {
      title: "POKEDEX.Scanner.Title",
      icon: "fa-solid fa-magnifying-glass",
      resizable: false
    },
    actions: {
      scan: ScannerApp.#onScan,
      openPokedex: ScannerApp.#onOpenPokedex
    }
  };

  static PARTS = {
    main: { template: `modules/${HOST_ID}/parts/pokedex/templates/scanner.hbs` }
  };

  static async open() {
    if (!checkPokedex()) return null;
    const app = (ScannerApp.instance ??= new ScannerApp());
    await app.render({ force: true });
    app.bringToFront();
    return app;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const targets = getTargetTokens().map(token => ({
      name: token.document.name,
      img: token.document.texture?.src ?? ""
    }));
    return Object.assign(context, { targets, hasTargets: targets.length > 0 });
  }

  static async #onScan() {
    await scan();
    this.render();
  }

  static #onOpenPokedex() {
    return PokedexApp.open();
  }
}
