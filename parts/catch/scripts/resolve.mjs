import {
  MODULE_ID, getRules, rankOf, requiredFor, isFainted, bonusFor, potencyFor, outcomeFor, rollPool, ownerUserOf, FALLBACK_BALL
} from "./rules.mjs";
import { HOST_ID, partSettings, partHandleById } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("catch");

const t = (key, data) => data ? game.i18n.format(`POKECATCH.${key}`, data) : game.i18n.localize(`POKECATCH.${key}`);
const busy = new Set();

const flagsOf = message => message.flags?.[HOST_ID] ?? null;
const isActiveGM = () => !!game.users.activeGM?.isSelf;

export function registerResolver() {
  Hooks.on("createChatMessage", message => {
    if (isActiveGM() && flagsOf(message)?.state === "pending") process(message);
  });
  if (isActiveGM()) {
    for (const message of game.messages.contents.slice(-30)) {
      if (flagsOf(message)?.state === "pending") process(message);
    }
  }
}

async function patch(message, data) {
  return message.update({ [`flags.${HOST_ID}`]: data });
}

async function process(message) {
  if (busy.has(message.id)) return;
  busy.add(message.id);
  try {
    const f = flagsOf(message);
    if (f.throw.successes < 1) return await patch(message, { state: "done", eval: { outcome: "miss" } });

    const check = await validateTarget(f);
    if (check.error) return await patch(message, { state: "done", eval: { outcome: "invalid", reason: check.error } });

    if (__settings.get("reactionStep")) return await patch(message, { state: "reaction" });
    await resolveSeal(message);
  } catch (err) {
    console.error(`${MODULE_ID} | Fangversuch fehlgeschlagen`, err);
    ui.notifications.error(t("Error.Failed", { error: err.message }));
  } finally {
    busy.delete(message.id);
  }
}

async function validateTarget(f) {
  const tokenDoc = await fromUuid(f.targetUuid);
  const actor = tokenDoc?.actor;
  if (!tokenDoc || !actor) return { error: "TargetGone" };
  if (actor.type !== "pokemon") return { error: "NotPokemon" };
  if (ownerUserOf(actor)) return { error: "AlreadyOwned" };
  return { tokenDoc, actor };
}

export async function applyReaction(message, reaction) {
  if (!game.user.isGM || flagsOf(message)?.state !== "reaction") return;
  if (busy.has(message.id)) return;
  busy.add(message.id);
  try {
    if (reaction === "dodged") return await patch(message, { state: "done", eval: { outcome: "dodged" } });
    if (reaction === "clashed") return await patch(message, { state: "done", eval: { outcome: "clashed" } });
    await resolveSeal(message);
  } catch (err) {
    console.error(`${MODULE_ID} | Fangversuch fehlgeschlagen`, err);
    ui.notifications.error(t("Error.Failed", { error: err.message }));
  } finally {
    busy.delete(message.id);
  }
}

async function resolveSeal(message) {
  const f = flagsOf(message);
  const check = await validateTarget(f);
  if (check.error) return patch(message, { state: "done", eval: { outcome: "invalid", reason: check.error } });
  const { tokenDoc, actor } = check;

  const def = getRules().balls.find(b => b.id === f.ball.defId) ?? { ...FALLBACK_BALL, rule: f.ball.rule || "none" };
  const rank = rankOf(actor);
  const required = requiredFor(rank);
  const fainted = isFainted(actor);
  const bonus = bonusFor(actor);
  const potency = potencyFor(def, actor, tokenDoc, f.conditions ?? {});

  let seal = { pool: potency.dice, results: [], successes: 0, notes: potency.notes, auto: potency.auto };
  let total;
  let outcome;
  if (potency.auto) {
    total = required;
    outcome = "caught";
  } else {
    const roll = await rollPool(potency.dice);
    seal = { ...seal, results: roll.results, successes: roll.successes };
    total = roll.successes + bonus.total;
    outcome = outcomeFor(total, required);
  }

  const evaluation = { outcome, rank, required, fainted, bonus: bonus.total, bonusParts: bonus.parts, total };
  let result = null;
  if (outcome === "caught") result = await catchPokemon({ f, tokenDoc, actor, fainted, def });

  return patch(message, { state: "done", seal, eval: evaluation, result });
}

async function catchPokemon({ f, tokenDoc, actor, fainted, def }) {
  const user = game.users.get(f.userId);
  const happinessBase = fainted ? 0 : 2;
  const loyalty = fainted ? 0 : 1;
  const max = Number(actor.system?.extra?.happiness?.max) || 5;
  const happiness = Math.min(max, happinessBase + (Number(f.ball.happiness ?? def.happiness) || 0));
  const species = actor.system?.species || actor.name;
  const place = tokenDoc.parent ? (tokenDoc.parent.navName || tokenDoc.parent.name) : null;
  const result = { userId: user?.id ?? null, userName: user?.name ?? null, happiness, loyalty, species, actorId: null, placement: null };

  if (!user || user.isGM) return result;

  const dex = partHandleById("pokerole-pokedex");
  if (dex?.active && typeof dex.api?.markCaught === "function") {
    try { result.dex = await dex.api.markCaught(species, { user, place }); } catch (err) { console.warn(`${MODULE_ID} | Pokédex`, err); }
  }

  const pc = partHandleById("pokerole-pc");
  let placement = null;
  if (pc?.active && typeof pc.api?.findPlacement === "function") {
    placement = pc.api.findPlacement(user, { preferParty: true });
    if (placement) {
      const box = placement.storage.box;
      const custom = Number.isInteger(box) ? user.getFlag("pokerole-collection", "boxes")?.[box]?.name?.trim() : null;
      result.placement = { location: placement.storage.location, box: box ?? null, boxName: custom || null };
    } else result.placement = "full";
  }

  const OWNER = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
  const catchFlags = {
    caughtBy: user.id,
    trainer: f.trainerName,
    ball: f.ball.name,
    ballImg: f.ball.img,
    at: Date.now(),
    place,
    fainted
  };
  const extra = foundry.utils.deepClone(actor._source?.system?.extra ?? actor.system?.extra ?? {});
  const trait = (key, value) => ({ min: 0, max: 5, ...(extra[key] ?? {}), value });
  extra.happiness = trait("happiness", happiness);
  extra.loyalty = trait("loyalty", loyalty);
  const sysUpdate = { "system.extra": extra };

  let newActor;
  const base = game.actors.get(actor.id);
  if (tokenDoc.actorLink && base && !base.pack) {
    const update = {
      ...sysUpdate,
      [`ownership.${user.id}`]: OWNER,
      "prototypeToken.disposition": CONST.TOKEN_DISPOSITIONS.FRIENDLY,
      [`flags.${HOST_ID}`]: catchFlags
    };
    if (placement) {
      update["flags.pokerole-collection.storage"] = placement.storage;
      if (placement.folder) update.folder = placement.folder;
    }
    await base.update(update, { pokerolePc: true });
    newActor = base;
  } else {
    const data = actor.toObject();
    delete data._id;
    data.name = tokenDoc.name || data.name;
    data.ownership = { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, [user.id]: OWNER };
    data.folder = placement?.folder ?? null;
    foundry.utils.setProperty(data, "system.extra", extra);
    foundry.utils.setProperty(data, `flags.${HOST_ID}`, catchFlags);
    if (placement) foundry.utils.setProperty(data, "flags.pokerole-collection.storage", placement.storage);
    data.prototypeToken = foundry.utils.mergeObject(data.prototypeToken ?? {}, {
      name: data.name,
      actorLink: true,
      disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY,
      texture: tokenDoc.toObject().texture
    });
    newActor = await Actor.implementation.create(data);
  }
  result.actorId = newActor?.id ?? null;

  if (newActor && __settings.get("addToTeam")) {
    const intoParty = placement ? placement.storage.location === "party" : !(pc?.active);
    const trainer = intoParty ? await fromUuid(f.throwerUuid) : null;
    const team = Array.isArray(trainer?.system?.team) ? trainer.system.team : null;
    if (team && !team.includes(newActor.uuid) && team.length < 6) {
      await trainer.update({ "system.team": [...team, newActor.uuid] });
      result.team = true;
    }
  }

  if (__settings.get("removeToken") && tokenDoc.parent) {
    for (const combat of game.combats) {
      const ids = combat.combatants.filter(c => c.tokenId === tokenDoc.id && c.sceneId === tokenDoc.parent.id).map(c => c.id);
      if (ids.length) await combat.deleteEmbeddedDocuments("Combatant", ids);
    }
    await tokenDoc.delete();
  }
  return result;
}

export async function recoverBall(message) {
  const f = flagsOf(message);
  if (!f || f.recovered) return;
  const trainer = await fromUuid(f.throwerUuid);
  if (!trainer?.isOwner) return ui.notifications.warn(t("Warn.NotYourBall"));
  if (!message.isOwner && !game.user.isGM) return ui.notifications.warn(t("Warn.NotYourBall"));

  await message.update({ [`flags.${HOST_ID}.recovered`]: true });
  const existing = trainer.items.get(f.ball.itemId)
    ?? trainer.items.find(i => i.type === "item" && i.name === f.ball.name);
  if (existing) await existing.update({ "system.quantity": (Number(existing.system?.quantity) || 0) + 1 });
  else {
    const data = foundry.utils.deepClone(f.ball.itemData);
    foundry.utils.setProperty(data, "system.quantity", 1);
    await trainer.createEmbeddedDocuments("Item", [data]);
  }
  ui.notifications.info(t("Card.Recovered", { ball: f.ball.name }));
}
