import { MODULE_ID } from "./storage.mjs";
import { partyContext } from "./monitor.mjs";
import { toggleSummon } from "./summon.mjs";
import { PCBoxApp } from "./pc-app.mjs";
import { HOST_ID } from "../../../scripts/merged/shared.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class TeamOverview extends HandlebarsApplicationMixin(ApplicationV2) {
  static #instance = null;

  static DEFAULT_OPTIONS = {
    id: "pokerole-pc-overview",
    classes: ["pokerole-pc-monitor", "pokerole-pc-overview"],
    window: { title: "POKEROLE_PC.Overview.Title", icon: "fa-solid fa-table-columns", resizable: true },
    position: { width: 820, height: "auto" },
    actions: {
      openSheet: TeamOverview.#onOpenSheet,
      openPC: TeamOverview.#onOpenPC,
      toggleSummon: TeamOverview.#onToggleSummon
    }
  };

  static PARTS = {
    body: { template: `modules/${HOST_ID}/parts/pc/templates/overview.hbs` }
  };

  static open() {
    if (!game.user.isGM) return null;
    TeamOverview.#instance ??= new TeamOverview();
    TeamOverview.#instance.render({ force: true });
    return TeamOverview.#instance;
  }

  static refresh = foundry.utils.debounce(() => {
    const app = TeamOverview.#instance;
    if (app?.rendered) app.render();
  }, 200);

  async _prepareContext(options) {
    const teams = game.users
      .filter(u => !u.isGM)
      .map(u => partyContext(u))
      .sort((a, b) => a.trainer.name.localeCompare(b.trainer.name, game.i18n.lang));
    return { teams, empty: !teams.length };
  }

  _onRender(context, options) {
    for (const row of this.element.querySelectorAll(".pcm-mon")) {
      row.addEventListener("dragstart", ev => {
        ev.stopPropagation();
        const actor = game.actors.get(row.dataset.actorId);
        if (actor) ev.dataTransfer.setData("text/plain", JSON.stringify(actor.toDragData()));
      });
    }
  }

  static #onOpenSheet(event, target) {
    game.actors.get(target.dataset.actorId)?.sheet.render({ force: true });
  }

  static #onOpenPC(event, target) {
    PCBoxApp.open({ userId: target.dataset.userId });
  }

  static #onToggleSummon(event, target) {
    toggleSummon(target.dataset.actorId);
  }
}
