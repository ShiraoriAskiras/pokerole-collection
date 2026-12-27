const isTrainer = (a) => a?.type === "trainer";

let __teamIdx = null;
function __teamIndex() {
  if (__teamIdx) return __teamIdx;
  __teamIdx = new Map();
  for (const a of game.actors ?? []) {
    if (a?.type !== "trainer" || !Array.isArray(a.system?.team)) continue;
    for (const u of a.system.team) {
      const list = __teamIdx.get(u);
      if (list) list.push(a); else __teamIdx.set(u, [a]);
    }
  }
  return __teamIdx;
}
const __teamReset = () => { __teamIdx = null; };
Hooks.on("createActor", __teamReset);
Hooks.on("deleteActor", __teamReset);
Hooks.on("updateActor", (a, ch) => { if ("type" in ch || foundry.utils.hasProperty(ch, "system.team")) __teamIdx = null; });


function resolveActor(ref) {
  if (!ref || typeof ref !== "string") return null;
  try {
    const doc = ref.includes(".") ? fromUuidSync(ref) : game.actors.get(ref);
    if (doc?.documentName === "Actor") return doc;
    if (doc?.actor) return doc.actor;
  } catch {  }
  return null;
}

export function trainerOf(actor) {
  if (!actor) return null;
  if (isTrainer(actor)) return actor;
  const base = actor.isToken ? (actor.baseActor ?? actor) : actor;

  const byAssets = resolveActor(actor.flags?.["pokemon-assets"]?.trainerId ?? base?.flags?.["pokemon-assets"]?.trainerId);
  if (isTrainer(byAssets)) return byAssets;

  const uuids = new Set([actor.uuid, base?.uuid].filter(Boolean));
  const byTeam = [...uuids].map(u => __teamIndex().get(u)?.[0]).find(Boolean);
  if (byTeam) return byTeam;

  for (const user of game.users) {
    if (user.isGM || !isTrainer(user.character)) continue;
    if (base.testUserPermission(user, "OWNER")) return user.character;
  }
  return null;
}

export function collectionTrainerOf(actor) {
  const mod = game.modules.get("pokerole-collection");
  const fn = mod?.active ? mod.api?.trainerOf : null;
  return typeof fn === "function" ? fn(actor) : undefined;
}
