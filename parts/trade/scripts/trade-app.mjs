import { Trade, ownedPokemon, trainerOf, inActiveCombat, setting } from "./main.mjs";
import { HOST_ID } from "../../../scripts/merged/shared.mjs";

const MODULE_ID = "pokerole-trade";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const RANKS = ["none", "starter", "rookie", "standard", "advanced", "expert", "ace", "master", "champion"];
const rankIndex = (r) => Math.max(0, RANKS.indexOf(r));

function typeLabel(t) {
  const key = CONFIG.POKEROLE?.i18n?.types?.[t];
  return key ? game.i18n.localize(key) : t;
}
function rankLabel(r) {
  const key = `POKEROLE.Rank${r.charAt(0).toUpperCase()}${r.slice(1)}`;
  return game.i18n.has(key) ? game.i18n.localize(key) : r;
}
const GENDER = { male: "♂", female: "♀" };
const isVideo = (src) => /\.(webm|mp4|m4v)$/i.test(src ?? "");

function decorate(p, { myRank = null } = {}) {
  return {
    ...p,
    video: isVideo(p.img),
    genderIcon: GENDER[p.gender] ?? "",
    rankLabel: p.rank && p.rank !== "none" ? rankLabel(p.rank) : null,
    typeList: p.types.map(t => ({ key: t, label: typeLabel(t) })),
    rankWarning: myRank !== null && rankIndex(p.rank) > myRank
  };
}

export class TradeApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "pokerole-trade-app",
    classes: ["pokerole-trade"],
    tag: "div",
    window: { title: "POKEROLE_TRADE.Title", icon: "fa-solid fa-right-left", resizable: true },
    position: { width: 900, height: "auto" },
    actions: {
      togglePokemon: TradeApp.#onToggle,
      ready: TradeApp.#onReady,
      unready: TradeApp.#onUnready,
      cancel: TradeApp.#onCancel
    }
  };

  static PARTS = {
    main: { template: `modules/${HOST_ID}/parts/trade/templates/trade.hbs`, scrollable: [".ptr-box"] }
  };

  async _prepareContext() {
    const t = Trade.current;
    if (!t) return { none: true };
    const me = game.user.id, other = Trade.otherId;
    const otherUser = game.users.get(other);
    const myTrainer = trainerOf(game.user);
    const otherTrainer = trainerOf(otherUser);
    const myOffer = t.offers[me], theirOffer = t.offers[other];
    const offeredIds = new Set(myOffer.pokemon.map(p => p.id));
    const max = setting("maxPerSide");
    const block = setting("blockInCombat");
    const myRank = setting("rankWarning") && myTrainer ? rankIndex(myTrainer.system.rank) : null;

    const box = ownedPokemon(game.user).map(a => {
      const locked = block && inActiveCombat(a);
      return {
        id: a.id, name: a.name, img: a.img, video: isVideo(a.img),
        selected: offeredIds.has(a.id),
        locked,
        disabled: locked || (!offeredIds.has(a.id) && offeredIds.size >= max)
      };
    });

    return {
      status: t.status,
      pending: t.status === "pending",
      active: t.status === "active",
      executing: t.status === "executing",
      myName: myTrainer?.name ?? game.user.name,
      otherName: otherTrainer?.name ?? otherUser?.name ?? "?",
      otherUserName: otherUser?.name,
      box,
      max,
      count: offeredIds.size,
      myOffer: myOffer.pokemon.map(p => decorate(p)),
      theirOffer: theirOffer.pokemon.map(p => decorate(p, { myRank })),
      myMoney: myOffer.money,
      theirMoney: theirOffer.money,
      allowMoney: setting("allowMoney") && !!myTrainer,
      showTheirMoney: setting("allowMoney") && theirOffer.money > 0,
      walletMoney: myTrainer?.system.money ?? 0,
      meReady: Trade.isReady(me),
      otherReady: Trade.isReady(other),
      bothReady: Trade.isReady(me) && Trade.isReady(other),
      bondsNote: setting("adjustBonds")
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const input = this.element.querySelector("input[name='money']");
    input?.addEventListener("change", (ev) => {
      const max = trainerOf(game.user)?.system.money ?? 0;
      const v = Math.min(max, Math.max(0, Math.floor(Number(ev.currentTarget.value) || 0)));
      Trade.setMyOffer({ money: v });
    });
  }

  async close(options = {}) {
    if (!options.tradeFinished && Trade.current?.status === "executing") {
      ui.notifications.info(game.i18n.localize("POKEROLE_TRADE.App.Executing"));
      return this;
    }
    if (!options.tradeFinished && Trade.current) {
      Trade.app = null;
      Trade.cancel();
    }
    return super.close(options);
  }

  static #onToggle(event, target) {
    const id = target.dataset.actorId;
    const t = Trade.current;
    if (!t || t.status !== "active" || !id) return;
    const ids = t.offers[game.user.id].pokemon.map(p => p.id);
    const i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1);
    else if (ids.length < setting("maxPerSide")) ids.push(id);
    else return;
    Trade.setMyOffer({ actorIds: ids });
  }

  static #onReady() { Trade.setReady(true); }
  static #onUnready() { Trade.setReady(false); }
  static #onCancel() { this.close(); }
}
