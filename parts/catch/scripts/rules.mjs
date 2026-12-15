import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("catch");

export const MODULE_ID = "pokerole-catch";
export const BALL_ICON = `modules/${HOST_ID}/parts/catch/assets/ball.svg`;

export const RANKS = ["starter", "rookie", "standard", "advanced", "expert", "ace", "master", "champion"];

export const BALL_RULES = ["none", "dusk", "fast", "heavy", "quick", "type", "master"];

export const DEFAULT_RULES = {
  required: { starter: 3, rookie: 4, standard: 6, advanced: 8, expert: 9, ace: 10, master: 10, champion: 10 },
  balls: [
    { id: "poke",   names: "Poké Ball, Pokéball, Pokeball, Poke Ball",          potency: 4, rule: "none",   happiness: 0, types: "", bonus: 0 },
    { id: "great",  names: "Great Ball, Greatball, Superball, Super Ball",      potency: 6, rule: "none",   happiness: 0, types: "", bonus: 0 },
    { id: "ultra",  names: "Ultra Ball, Ultraball, Hyperball, Hyper Ball",      potency: 8, rule: "none",   happiness: 0, types: "", bonus: 0 },
    { id: "dusk",   names: "Dusk Ball, Duskball, Finsterball",                  potency: 4, rule: "dusk",   happiness: 0, types: "", bonus: 0 },
    { id: "fast",   names: "Fast Ball, Fastball, Turboball",                    potency: 0, rule: "fast",   happiness: 0, types: "", bonus: 0 },
    { id: "heavy",  names: "Heavy Ball, Heavyball, Schwerball",                 potency: 4, rule: "heavy",  happiness: 0, types: "", bonus: 0 },
    { id: "luxury", names: "Luxury Ball, Luxuryball, Luxusball",                potency: 4, rule: "none",   happiness: 1, types: "", bonus: 0 },
    { id: "quick",  names: "Quick Ball, Quickball, Flottball",                  potency: 9, rule: "quick",  happiness: 0, types: "", bonus: 0 },
    { id: "old",    names: "Old Pokéball, Old Poké Ball, Old Ball, Alter Pokéball", potency: 3, rule: "none", happiness: 0, types: "", bonus: 0 },
    { id: "master", names: "Master Ball, Masterball, Meisterball",              potency: 9, rule: "master", happiness: 0, types: "", bonus: 0 }
  ]
};

export const FALLBACK_BALL = { id: "", names: "", potency: 4, rule: "none", happiness: 0, types: "", bonus: 0 };

export function getRules() {
  const stored = __settings.get("rules") ?? {};
  const required = { ...DEFAULT_RULES.required, ...(stored.required ?? {}) };
  const balls = Array.isArray(stored.balls) ? stored.balls : DEFAULT_RULES.balls;
  return { required, balls };
}

const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const splitList = s => String(s ?? "").split(/[,;]/).map(x => x.trim()).filter(Boolean);

export function ballForItem(item) {
  if (!item || item.type !== "item") return null;
  const forced = item.getFlag?.(HOST_ID, "ball");
  const { balls } = getRules();
  if (forced) {
    const def = balls.find(b => b.id === forced);
    if (def) return def;
  }
  const name = norm(item.name);
  for (const def of balls) {
    if (splitList(def.names).some(n => norm(n) === name)) return def;
  }
  if (item.system?.pocket === "pokeball") return FALLBACK_BALL;
  return null;
}

export const itemQuantity = item => Number(item.system?.quantity ?? 1) || 0;

export function ballsOf(trainer) {
  if (!trainer) return [];
  return trainer.items
    .map(item => ({ item, def: ballForItem(item) }))
    .filter(b => b.def && itemQuantity(b.item) > 0)
    .sort((a, b) => a.item.name.localeCompare(b.item.name, game.i18n.lang));
}

export function rankOf(actor) {
  const sys = actor?.system ?? {};
  if (RANKS.includes(sys.rank)) return sys.rank;
  if (RANKS.includes(sys.recommendedRank)) return sys.recommendedRank;
  return "starter";
}

export function requiredFor(rank) {
  const value = Number(getRules().required[rank]);
  return Number.isFinite(value) ? value : 3;
}

export function isFainted(actor) {
  const sys = actor?.system ?? {};
  if (Number(sys.hp?.value) <= 0) return true;
  return (sys.ailments ?? []).some(a => a.type === "fainted");
}

export function bonusFor(actor) {
  const parts = [];
  if (isFainted(actor)) return { total: 0, parts };

  const hp = Number(actor.system?.hp?.value) || 0;
  const max = Number(actor.system?.hp?.max) || 0;
  const stack = __settings.get("hpStack");
  if (max > 0) {
    const half = hp <= max / 2;
    if (hp === 1) {
      parts.push({ key: "OneHp", value: 2 });
      if (stack && half) parts.push({ key: "HalfHp", value: 1 });
    } else if (half) parts.push({ key: "HalfHp", value: 1 });
  }

  const volatile = __settings.get("countVolatile");
  const known = CONFIG.POKEROLE?.getAilments?.() ?? {};
  const seen = new Set();
  for (const ailment of actor.system?.ailments ?? []) {
    const type = ailment?.type;
    if (!type || type === "fainted") continue;
    if (!volatile && known[type]?.volatile) continue;
    const group = /^burn\d$/.test(type) ? "burn" : (type === "badlyPoisoned" ? "poison" : type);
    if (seen.has(group)) continue;
    seen.add(group);
    parts.push({ key: "Ailment", value: 1, data: { name: known[type]?.label ?? type } });
  }
  return { total: parts.reduce((s, p) => s + p.value, 0), parts };
}

function typesOf(actor) {
  const sys = actor?.system ?? {};
  return [sys.type1, sys.type2, sys.hasThirdType ? sys.type3 : null].filter(t => t && t !== "none");
}

function roundOf(tokenDoc) {
  const combat = game.combats?.find(c => c.combatants.some(cb => cb.tokenId === tokenDoc?.id && cb.sceneId === tokenDoc?.parent?.id));
  return Math.max(1, Number(combat?.round) || 1);
}

export function potencyFor(def, actor, tokenDoc, { cave = false, night = false, sealMod = 0 } = {}) {
  const notes = [];
  let dice = Number(def.potency) || 0;
  let auto = false;

  switch (def.rule) {
    case "dusk":
      if (cave) { dice += 4; notes.push({ key: "Cave", data: { n: 4 } }); }
      if (night) { dice += 5; notes.push({ key: "Night", data: { n: 5 } }); }
      break;
    case "fast": {
      const dex = Number(actor?.system?.attributes?.dexterity?.value) || 0;
      dice = Math.min(9, dex);
      notes.push({ key: "Fast", data: { n: dice } });
      break;
    }
    case "heavy": {
      const kg = Number(actor?.system?.weight) || 0;
      const add = Math.min(5, Math.floor(kg / 25));
      if (add) { dice += add; notes.push({ key: "Heavy", data: { n: add, kg } }); }
      break;
    }
    case "quick": {
      const round = roundOf(tokenDoc);
      dice = Math.max(0, (Number(def.potency) || 9) - 2 * (round - 1));
      notes.push({ key: "Quick", data: { round, n: dice } });
      break;
    }
    case "type": {
      const wanted = splitList(def.types).map(norm);
      const hit = typesOf(actor).some(t => wanted.includes(norm(t)));
      const bonus = Number(def.bonus) || 0;
      if (hit && bonus) { dice += bonus; notes.push({ key: "Type", data: { n: bonus } }); }
      break;
    }
    case "master":
      auto = true;
      break;
  }

  sealMod = Number(sealMod) || 0;
  if (sealMod) { dice += sealMod; notes.push({ key: "Mod", data: { n: sealMod > 0 ? `+${sealMod}` : sealMod } }); }
  return { dice: Math.max(0, Math.min(dice, 99)), auto, notes };
}

export function outcomeFor(total, required) {
  if (total >= required) return "caught";
  const threshold = Number(__settings.get("critThreshold")) || 3;
  return required - total >= threshold ? "broken" : "fail";
}

export async function rollPool(n) {
  n = Math.max(0, Math.min(Number(n) || 0, 99));
  if (!n) return { results: [], successes: 0 };
  const roll = await new Roll(`${n}d6`).evaluate();
  if (game.dice3d?.showForRoll) {
    try { await game.dice3d.showForRoll(roll, game.user, true); } catch (err) { console.warn(`${MODULE_ID} | Dice So Nice`, err); }
  }
  const results = roll.dice[0]?.results.map(r => r.result) ?? [];
  return { results, successes: results.filter(r => r >= 4).length };
}

export function ownerUserOf(actor) {
  if (!actor) return null;
  return game.users.find(u => !u.isGM && actor.testUserPermission(u, "OWNER")) ?? null;
}
