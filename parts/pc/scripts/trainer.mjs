const isTrainer = (a) => a?.type === "trainer";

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
  const byTeam = game.actors.find(a => isTrainer(a) && (a.system?.team ?? []).some(u => uuids.has(u)));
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
