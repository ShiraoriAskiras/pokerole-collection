import { MODULE_ID, BALL_ICON, ballsOf, itemQuantity, rollPool, ownerUserOf } from "./rules.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("catch");

const t = (key, data) => data ? game.i18n.format(`POKECATCH.${key}`, data) : game.i18n.localize(`POKECATCH.${key}`);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const PAIN = { none: 0, minus1: 1, minus2: 2, minus3: 3 };

function trainerChoices() {
  const list = [];
  const add = a => { if (a?.type === "trainer" && a.isOwner && !list.includes(a)) list.push(a); };
  for (const token of canvas?.tokens?.controlled ?? []) add(token.actor);
  add(game.user.character);
  if (game.user.isGM) {
    for (const user of game.users) if (!user.isGM) add(user.character);
  } else {
    for (const actor of game.actors) if (actor.type === "trainer" && actor.testUserPermission(game.user, "OWNER")) add(actor);
  }
  return list;
}

function targetChoices() {
  return [...game.user.targets].filter(token => {
    const actor = token.actor;
    if (!actor) return true;
    return actor.type === "pokemon" && !ownerUserOf(actor);
  });
}

export async function openThrowDialog({ trainer = null, target = null } = {}) {
  if (!game.user.isGM && !__settings.get("playersMayThrow")) {
    return ui.notifications.warn(t("Warn.PlayersDisabled"));
  }
  if (!game.users.activeGM) return ui.notifications.warn(t("Warn.NoGM"));

  const trainers = trainer ? [trainer] : trainerChoices();
  if (!trainers.length) return ui.notifications.warn(t("Warn.NoTrainer"));

  const targetTokens = target ? [target.object ?? target] : targetChoices();
  if (!targetTokens.length) return ui.notifications.warn(t("Warn.NoTarget"));

  const ballLists = new Map(trainers.map(tr => [tr.id, ballsOf(tr)]));
  if (![...ballLists.values()].some(l => l.length)) return ui.notifications.warn(t("Warn.NoBalls"));

  const darkness = Number(canvas?.scene?.environment?.darknessLevel ?? canvas?.scene?.darkness ?? 0);
  const context = {
    trainers: trainers.map(tr => ({ id: tr.id, name: tr.name })),
    targets: targetTokens.map(tok => ({ id: tok.document.uuid, name: tok.document.name })),
    night: darkness >= 0.5,
    pain: trainers[0]?.system?.painPenalty ?? "none",
    painOptions: Object.keys(PAIN).map(k => ({ key: k, label: k === "none" ? "0" : `−${PAIN[k]}` }))
  };
  const content = await foundry.applications.handlebars.renderTemplate(`modules/${HOST_ID}/parts/catch/templates/throw-dialog.hbs`, context);

  const { DialogV2 } = foundry.applications.api;
  const data = await DialogV2.wait({
    window: { title: t("Dialog.Title"), icon: "fa-solid fa-circle-dot" },
    classes: ["pokerole-catch-dialog"],
    position: { width: 420 },
    content,
    render: (event, dialog) => wireDialog(dialog.element, trainers, ballLists),
    buttons: [
      {
        action: "throw",
        label: t("Dialog.Throw"),
        icon: "fa-solid fa-baseball",
        default: true,
        callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
      },
      { action: "cancel", label: t("Dialog.Cancel"), icon: "fa-solid fa-xmark" }
    ],
    rejectClose: false
  });
  if (!data || typeof data !== "object") return null;

  const chosenTrainer = trainers.find(tr => tr.id === data.trainer) ?? trainers[0];
  const ball = ballLists.get(chosenTrainer.id)?.find(b => b.item.id === data.ball);
  if (!ball) return ui.notifications.warn(t("Warn.NoBalls"));
  return throwBall({
    trainer: chosenTrainer,
    targetUuid: data.target || context.targets[0].id,
    ball,
    attribute: data.attribute === "strength" ? "strength" : "dexterity",
    diceMod: Number(data.diceMod) || 0,
    pain: PAIN[data.pain] ?? 0,
    sealMod: Number(data.sealMod) || 0,
    cave: !!data.cave,
    night: !!data.night
  });
}

function wireDialog(root, trainers, ballLists) {
  const form = root.querySelector("form") ?? root;
  const trainerSel = form.querySelector("[name=trainer]");
  const ballSel = form.querySelector("[name=ball]");

  const fillBalls = () => {
    const tr = trainers.find(x => x.id === trainerSel.value) ?? trainers[0];
    const list = ballLists.get(tr.id) ?? [];
    ballSel.innerHTML = list.length
      ? list.map(b => `<option value="${b.item.id}" data-rule="${b.def.rule}">${esc(b.item.name)} (×${itemQuantity(b.item)})</option>`).join("")
      : `<option value="">${esc(t("Dialog.NoBalls"))}</option>`;
    const attr = form.querySelector("[name=attribute]");
    const dex = tr.system?.attributes?.dexterity?.value ?? 0;
    const str = tr.system?.attributes?.strength?.value ?? 0;
    if (!attr.dataset.touched) attr.value = str > dex ? "strength" : "dexterity";
    const pain = form.querySelector("[name=pain]");
    if (pain && !pain.dataset.touched) pain.value = tr.system?.painPenalty ?? "none";
  };

  const update = () => {
    const tr = trainers.find(x => x.id === trainerSel.value) ?? trainers[0];
    const attr = form.querySelector("[name=attribute]").value;
    const pool = (tr.system?.attributes?.[attr]?.value ?? 0) + (tr.system?.skills?.throw?.value ?? 0) + (Number(form.querySelector("[name=diceMod]").value) || 0);
    form.querySelector(".pkc-pool").textContent = Math.max(0, pool);
    const rule = ballSel.selectedOptions[0]?.dataset.rule ?? "none";
    form.querySelector(".pkc-dusk").hidden = rule !== "dusk";
    const ball = ballSel.selectedOptions[0];
    const img = (ballLists.get(tr.id) ?? []).find(b => b.item.id === ball?.value)?.item.img;
    form.querySelector(".pkc-ball-img").src = img || BALL_ICON;
  };

  trainerSel.addEventListener("change", () => { fillBalls(); update(); });
  for (const name of ["attribute", "pain"]) {
    form.querySelector(`[name=${name}]`)?.addEventListener("change", ev => { ev.target.dataset.touched = "1"; update(); });
  }
  form.addEventListener("change", update);
  form.addEventListener("input", update);
  fillBalls();
  update();
}

export async function throwBall({ trainer, targetUuid, ball, attribute = "dexterity", diceMod = 0, pain = 0, sealMod = 0, cave = false, night = false }) {
  if (!game.users.activeGM) return ui.notifications.warn(t("Warn.NoGM"));
  const { item, def } = ball;

  const attrValue = Number(trainer.system?.attributes?.[attribute]?.value) || 0;
  const skill = Number(trainer.system?.skills?.throw?.value) || 0;
  const pool = Math.max(0, attrValue + skill + diceMod);
  const roll = await rollPool(pool);
  const successes = Math.max(0, roll.successes - pain);

  const itemData = item.toObject();
  delete itemData._id;
  if (__settings.get("consumeBall")) {
    const qty = itemQuantity(item);
    if (qty <= 1) await item.delete();
    else await item.update({ "system.quantity": qty - 1 });
  }

  const owner = game.user.isGM ? ownerUserOf(trainer) : game.user;
  const target = fromUuidSync(targetUuid);

  const flags = {
    state: "pending",
    userId: owner?.id ?? null,
    throwerUuid: trainer.uuid,
    trainerName: trainer.name,
    targetUuid,
    targetName: target?.name ?? "?",
    ball: {
      defId: def.id, name: item.name, img: item.img || BALL_ICON, rule: def.rule,
      happiness: Number(def.happiness) || 0, itemData, itemId: item.id
    },
    conditions: { cave, night, sealMod },
    throw: { attribute, pool, results: roll.results, successes, pain, diceMod }
  };

  return ChatMessage.implementation.create({
    speaker: ChatMessage.getSpeaker({ actor: trainer }),
    content: `<div class="pokerole-catch pkc-root">${esc(t("Card.Throws", { trainer: trainer.name, ball: item.name, target: flags.targetName }))}</div>`,
    flags: { [HOST_ID]: flags }
  });
}
