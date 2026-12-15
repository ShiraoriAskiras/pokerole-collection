import { MODULE_ID, DEFAULT_RULES, RANKS, BALL_RULES, getRules } from "./rules.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("catch");

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const t = key => game.i18n.localize(`POKECATCH.${key}`);

export class CatchRulesConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "pokerole-catch-rules",
    tag: "form",
    classes: ["pokerole-catch", "pkc-rules"],
    window: { title: "POKECATCH.Rules.Title", icon: "fa-solid fa-circle-dot", resizable: true },
    position: { width: 860, height: 640 },
    form: { handler: CatchRulesConfig.#onSubmit, closeOnSubmit: true },
    actions: {
      addBall: CatchRulesConfig.#onAddBall,
      removeBall: CatchRulesConfig.#onRemoveBall,
      resetDefaults: CatchRulesConfig.#onReset
    }
  };

  static PARTS = {
    form: { template: `modules/${HOST_ID}/parts/catch/templates/rules-config.hbs`, scrollable: [".pkc-rules-scroll"] }
  };

  #state = null;

  async _prepareContext() {
    this.#state ??= foundry.utils.deepClone(getRules());
    return {
      ranks: RANKS.map(rank => ({
        rank,
        label: game.i18n.localize(`POKEROLE.Rank${rank.charAt(0).toUpperCase()}${rank.slice(1)}`),
        value: this.#state.required[rank]
      })),
      balls: this.#state.balls.map((b, index) => ({
        ...b,
        index,
        rules: BALL_RULES.map(r => ({ key: r, label: t(`Rule.${r}`), selected: r === b.rule }))
      }))
    };
  }

  #readForm() {
    const data = foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(this.element).object);
    this.#state = CatchRulesConfig.#normalize(data);
  }

  static #normalize(data) {
    const required = {};
    for (const rank of RANKS) {
      const n = Number(data.required?.[rank]);
      required[rank] = Number.isFinite(n) ? Math.max(0, Math.round(n)) : DEFAULT_RULES.required[rank];
    }
    const balls = Object.values(data.balls ?? {}).map((b, i) => ({
      id: String(b.id || "").trim() || `ball${i + 1}`,
      names: String(b.names ?? "").trim(),
      potency: Math.max(0, Number(b.potency) || 0),
      rule: BALL_RULES.includes(b.rule) ? b.rule : "none",
      happiness: Number(b.happiness) || 0,
      types: String(b.types ?? "").trim(),
      bonus: Number(b.bonus) || 0
    })).filter(b => b.names);
    return { required, balls };
  }

  static async #onSubmit(event, form, formData) {
    await __settings.set("rules", CatchRulesConfig.#normalize(foundry.utils.expandObject(formData.object)));
    ui.notifications.info(t("Rules.Saved"));
  }

  static #onAddBall() {
    this.#readForm();
    this.#state.balls.push({ id: `ball${this.#state.balls.length + 1}`, names: t("Rules.NewBall"), potency: 4, rule: "none", happiness: 0, types: "", bonus: 0 });
    this.render();
  }

  static #onRemoveBall(event, target) {
    this.#readForm();
    this.#state.balls.splice(Number(target.dataset.index), 1);
    this.render();
  }

  static async #onReset() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: t("Rules.Reset") },
      content: `<p>${t("Rules.ResetConfirm")}</p>`,
      rejectClose: false
    });
    if (!ok) return;
    this.#state = foundry.utils.deepClone(DEFAULT_RULES);
    this.render();
  }
}

export function registerSettings() {
  __settings.registerMenu("rulesMenu", {
    name: "POKECATCH.Rules.MenuName",
    label: "POKECATCH.Rules.MenuLabel",
    hint: "POKECATCH.Rules.MenuHint",
    icon: "fa-solid fa-circle-dot",
    type: CatchRulesConfig,
    restricted: true
  });
  __settings.register("rules", {
    scope: "world", config: false, type: Object, default: foundry.utils.deepClone(DEFAULT_RULES)
  });

  const bool = (key, def, extra = {}) => __settings.register(key, {
    name: `POKECATCH.Settings.${key}.Name`,
    hint: `POKECATCH.Settings.${key}.Hint`,
    scope: "world", config: true, type: Boolean, default: def, ...extra
  });

  bool("playersMayThrow", true, { onChange: () => ui.controls?.render() });
  bool("reactionStep", false);
  bool("revealDetails", false);
  bool("consumeBall", true);
  bool("removeToken", true);
  bool("addToTeam", true);
  bool("countVolatile", false);
  bool("hpStack", false);
  __settings.register("critThreshold", {
    name: "POKECATCH.Settings.critThreshold.Name",
    hint: "POKECATCH.Settings.critThreshold.Hint",
    scope: "world", config: true, type: Number, default: 3,
    range: { min: 1, max: 10, step: 1 }
  });
}
