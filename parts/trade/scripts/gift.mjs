import { ownedPokemon, trainerOf, inActiveCombat, summarize, setting, emit } from "./main.mjs";
import { playTradeAnimation } from "./animation.mjs";

const { DialogV2 } = foundry.applications.api;
const L = (k) => game.i18n.localize(`POKEROLE_TRADE.${k}`);
const F = (k, d) => game.i18n.format(`POKEROLE_TRADE.${k}`, d);
const esc = (s) => foundry.utils.escapeHTML(s ?? "");
const isVideo = (src) => /\.(webm|mp4|m4v)$/i.test(src ?? "");
const media = (src) => isVideo(src) ? `<video src="${src}" autoplay loop muted playsinline></video>` : `<img src="${src}" alt="">`;
const RANKS = ["none", "starter", "rookie", "standard", "advanced", "expert", "ace", "master", "champion"];

const userLabel = (u) => {
  const tr = trainerOf(u);
  return tr ? `${tr.name} (${u.name})` : u?.name ?? "?";
};

export const Gift = {
  pending: new Map(),
  async start(preselectId = null) {
    if (!setting("enabled")) return;
    if (game.user.isGM) return ui.notifications.info(L("Notify.GmOnly"));
    if (!game.users.activeGM) return ui.notifications.warn(L("Notify.NoGm"));

    const mons = ownedPokemon(game.user);
    if (!mons.length) return ui.notifications.warn(L("Gift.NoPokemon"));
    const partners = game.users.filter(u => u.active && !u.isGM && u.id !== game.user.id);
    if (!partners.length) return ui.notifications.warn(L("Notify.NoPartner"));

    const max = setting("maxPerSide");
    const block = setting("blockInCombat");
    const slots = mons.map(a => {
      const locked = block && inActiveCombat(a);
      const checked = a.id === preselectId && !locked ? "checked" : "";
      return `<label class="ptr-gift-slot ${locked ? "locked" : ""}" data-tooltip="${esc(a.name)}">
        <input type="checkbox" name="actor" value="${a.id}" ${checked} ${locked ? "disabled" : ""}>
        ${media(a.img)}<span>${esc(a.name)}</span></label>`;
    }).join("");
    const options = partners.map(u => `<option value="${u.id}">${esc(userLabel(u))}</option>`).join("");

    const result = await DialogV2.prompt({
      window: { title: L("Gift.Title"), icon: "fa-solid fa-gift" },
      position: { width: 520 },
      classes: ["pokerole-trade", "ptr-gift-dialog"],
      content: `
        <div class="form-group"><label>${L("Gift.Recipient")}</label><select name="partner">${options}</select></div>
        <p class="ptr-gift-hint">${F("Gift.PickHint", { max })}</p>
        <div class="ptr-gift-grid">${slots}</div>`,
      ok: {
        label: L("Gift.Send"), icon: "fa-solid fa-gift",
        callback: (ev, button) => ({
          partner: button.form.elements.partner.value,
          actorIds: [...button.form.querySelectorAll("input[name='actor']:checked")].map(i => i.value)
        })
      },
      rejectClose: false
    });
    if (!result) return;
    if (!result.actorIds.length) return ui.notifications.warn(L("Gift.NothingChosen"));
    if (result.actorIds.length > max) return ui.notifications.warn(F("Error.TooMany", { max }));

    const giftId = foundry.utils.randomID();
    this.pending.set(giftId, { role: "giver", actorIds: result.actorIds, to: result.partner });

    if (setting("giftAccept")) {
      const pokemon = result.actorIds.map(id => summarize(game.actors.get(id)));
      emit({ type: "giftOffer", giftId, from: game.user.id, to: result.partner, pokemon });
      ui.notifications.info(F("Gift.Sent", { name: userLabel(game.users.get(result.partner)) }));
    } else {
      this.requestExecute(giftId, game.user.id, result.partner, result.actorIds);
    }
  },

  requestExecute(giftId, giverId, receiverId, actorIds) {
    emit({
      type: "execute", tradeId: giftId, gift: true, from: game.user.id,
      sides: [
        { userId: giverId, actorIds, money: 0 },
        { userId: receiverId, actorIds: [], money: 0 }
      ]
    });
  },

  onOffer(msg) {
    const from = game.users.get(msg.from);
    const myTrainer = trainerOf(game.user);
    const myRank = setting("rankWarning") && myTrainer ? RANKS.indexOf(myTrainer.system.rank) : null;
    const cards = msg.pokemon.map(p => {
      const warn = myRank !== null && RANKS.indexOf(p.rank) > myRank;
      return `<div class="ptr-gift-card">
        <div class="ptr-sprite">${media(p.img)}</div>
        <div><strong>${esc(p.name)}</strong>${p.species ? `<br><small>${esc(p.species)}</small>` : ""}
        ${warn ? `<p class="ptr-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${L("App.RankWarning")}</p>` : ""}</div>
      </div>`;
    }).join("");

    let answered = false;
    const respond = (accepted) => {
      if (answered) return;
      answered = true;
      emit({ type: "giftResponse", giftId: msg.giftId, from: game.user.id, to: msg.from, accepted });
      if (accepted) {
        this.pending.set(msg.giftId, { role: "receiver", actorIds: msg.pokemon.map(p => p.id) });
        this.requestExecute(msg.giftId, msg.from, game.user.id, msg.pokemon.map(p => p.id));
      }
    };

    const dlg = new DialogV2({
      window: { title: L("Gift.Title"), icon: "fa-solid fa-gift" },
      classes: ["pokerole-trade", "ptr-gift-dialog"],
      content: `<p>${F("Gift.Incoming", { name: esc(userLabel(from)) })}</p><div class="ptr-gift-cards">${cards}</div>`,
      buttons: [
        { action: "accept", label: L("Gift.Accept"), icon: "fa-solid fa-check", default: true },
        { action: "decline", label: L("Dialog.Decline"), icon: "fa-solid fa-xmark" }
      ],
      submit: async (r) => respond(r === "accept")
    });
    dlg.addEventListener("close", () => respond(false));
    dlg.render({ force: true });
  },

  onResponse(msg) {
    const p = this.pending.get(msg.giftId);
    if (!p) return;
    if (!msg.accepted) {
      this.pending.delete(msg.giftId);
      ui.notifications.info(F("Gift.Declined", { name: userLabel(game.users.get(msg.from)) }));
    }
  },

  onResult(msg) {
    const p = this.pending.get(msg.tradeId);
    if (!p) return false;
    this.pending.delete(msg.tradeId);
    if (!msg.success) {
      ui.notifications.error(msg.error || L("Notify.Failed"));
      return true;
    }
    const me = game.user.id;
    const sent = msg.transfers.filter(x => x.from === me);
    const received = msg.transfers.filter(x => x.to === me);
    if (setting("animation")) playTradeAnimation({ sent, received, gift: true });
    ui.notifications.info(L(p.role === "giver" ? "Gift.DoneGiver" : "Gift.DoneReceiver"));
    return true;
  },

  onUserGone(userId) {
    for (const [id, p] of this.pending) {
      if (p.role === "giver" && p.to === userId) {
        this.pending.delete(id);
        ui.notifications.info(F("Gift.Gone", { name: game.users.get(userId)?.name ?? "?" }));
      }
    }
  }
};
