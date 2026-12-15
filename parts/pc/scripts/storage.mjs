import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pc");

export const MODULE_ID = "pokerole-pc";
export const PARTY_SIZE = 6;
export const BOX_SIZE = 30;

export const WALLPAPERS = Object.fromEntries(
  ["wiese", "wald", "strand", "hoehle", "vulkan", "schnee", "stadt", "nacht"].map(k => [k, `Wallpaper.${k}`])
);

export function t(key, data) {
  const full = `POKEROLE_PC.${key}`;
  return data ? game.i18n.format(full, data) : game.i18n.localize(full);
}

const OWNER = () => CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;

export const setting = key => __settings.get(key);

export function getOwnedPokemon(user) {
  if (!user || user.isGM) return [];
  return game.actors.filter(a => a.type === "pokemon" && a.testUserPermission(user, OWNER()));
}

export function getOwnerUser(actor) {
  return game.users.find(u => !u.isGM && actor.testUserPermission(u, OWNER())) ?? null;
}

export function posKey(pos) {
  return pos.location === "party" ? `p:${pos.slot}` : `b:${pos.box}:${pos.slot}`;
}

export function samePos(a, b) {
  if (!a || !b) return false;
  return posKey(a) === posKey(b);
}

function cleanPos(pos) {
  return pos.location === "party"
    ? { location: "party", slot: pos.slot }
    : { location: "box", box: pos.box, slot: pos.slot };
}

function isValidPos(pos, boxCount) {
  if (!pos || typeof pos !== "object") return false;
  if (!Number.isInteger(pos.slot) || pos.slot < 0) return false;
  if (pos.location === "party") return pos.slot < PARTY_SIZE;
  if (pos.location === "box") {
    return Number.isInteger(pos.box) && pos.box >= 0 && pos.box < boxCount && pos.slot < BOX_SIZE;
  }
  return false;
}

function occupancy(layout) {
  const occ = new Map();
  for (const [id, pos] of layout) occ.set(posKey(pos), id);
  return occ;
}

export function findAt(layout, pos) {
  for (const [id, p] of layout) if (samePos(p, pos)) return id;
  return null;
}

export function countParty(layout) {
  let n = 0;
  for (const p of layout.values()) if (p.location === "party") n++;
  return n;
}

export function firstFree(layout, location, boxCount, startBox = 0) {
  const occ = occupancy(layout);
  if (location === "party") {
    for (let s = 0; s < PARTY_SIZE; s++) if (!occ.has(`p:${s}`)) return { location: "party", slot: s };
    return null;
  }
  for (let i = 0; i < boxCount; i++) {
    const b = (startBox + i) % boxCount;
    for (let s = 0; s < BOX_SIZE; s++) if (!occ.has(`b:${b}:${s}`)) return { location: "box", box: b, slot: s };
  }
  return null;
}

function compactParty(layout) {
  const members = [...layout].filter(([, p]) => p.location === "party").sort((a, b) => a[1].slot - b[1].slot);
  members.forEach(([id], i) => layout.set(id, { location: "party", slot: i }));
}

export function buildLayout(actors, boxCount, partyFolderId = null) {
  const layout = new Map();
  const taken = new Set();
  const pending = [];
  const overflow = [];

  const sorted = [...actors].sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
  for (const actor of sorted) {
    const pos = actor.getFlag(HOST_ID, "storage");
    if (isValidPos(pos, boxCount) && !taken.has(posKey(pos))) {
      layout.set(actor.id, cleanPos(pos));
      taken.add(posKey(pos));
    } else pending.push(actor);
  }

  for (const actor of pending) {
    const old = actor.getFlag(HOST_ID, "storage");
    const preferParty = old ? old.location === "party" : (!!partyFolderId && actor.folder?.id === partyFolderId);
    let pos = preferParty ? firstFree(layout, "party", boxCount) : null;
    pos ??= firstFree(layout, "box", boxCount) ?? firstFree(layout, "party", boxCount);
    if (pos) layout.set(actor.id, pos);
    else overflow.push(actor);
  }

  compactParty(layout);
  return { layout, overflow };
}

export function diffUpdates(layout) {
  const updates = [];
  for (const [id, pos] of layout) {
    const actor = game.actors.get(id);
    if (!actor) continue;
    if (!samePos(actor.getFlag(HOST_ID, "storage"), pos)) {
      updates.push({ _id: id, [`flags.${HOST_ID}.storage`]: pos });
    }
  }
  return updates;
}

export function moveTo(layout, actorId, target, boxCount) {
  const next = new Map(layout);
  const src = next.get(actorId) ?? null;
  const occupant = findAt(next, target);
  if (occupant === actorId) return { layout: next };

  if (src?.location === "party" && target.location === "box" && !occupant && countParty(next) === 1) {
    return { error: "Error.PartyMinimum" };
  }

  next.set(actorId, cleanPos(target));
  if (occupant) {
    if (src) next.set(occupant, src);
    else {
      next.delete(occupant);
      const free = firstFree(next, "box", boxCount, target.box ?? 0) ?? firstFree(next, "party", boxCount);
      if (!free) return { error: "Error.PCFull" };
      next.set(occupant, free);
    }
  }
  compactParty(next);
  return { layout: next };
}

export function placementFor(layout, target, boxCount) {
  if (!findAt(layout, target)) {
    return target.location === "party" ? (firstFree(layout, "party", boxCount) ?? target) : cleanPos(target);
  }
  return firstFree(layout, "box", boxCount, target.box ?? 0) ?? firstFree(layout, "party", boxCount);
}

export function getBoxConfigs(user, boxCount) {
  const stored = user?.getFlag(HOST_ID, "boxes") ?? [];
  const keys = Object.keys(WALLPAPERS);
  return Array.from({ length: boxCount }, (_, i) => ({
    name: stored[i]?.name?.trim() || t("Box.DefaultName", { n: i + 1 }),
    wallpaper: WALLPAPERS[stored[i]?.wallpaper] ? stored[i].wallpaper : keys[i % keys.length]
  }));
}

export function moveToArea(layout, actorId, location, boxCount) {
  const current = layout.get(actorId);
  if (current?.location === location) return { layout };
  if (location === "box" && current?.location === "party" && countParty(layout) === 1) {
    return { error: "Error.PartyMinimum" };
  }
  const next = new Map(layout);
  next.delete(actorId);
  const free = firstFree(next, location, boxCount);
  if (!free) {
    return { error: location === "party" ? "Error.PartyFull" : "Error.PCFull" };
  }
  next.set(actorId, free);
  compactParty(next);
  return { layout: next };
}

export function placementForNew(layout, boxCount, preferParty = true) {
  return (preferParty ? firstFree(layout, "party", boxCount) : null)
    ?? firstFree(layout, "box", boxCount)
    ?? firstFree(layout, "party", boxCount);
}

export function freeSlotCount(layout, boxCount) {
  return PARTY_SIZE + BOX_SIZE * boxCount - layout.size;
}

export function posOrder(pos) {
  return pos.location === "party" ? pos.slot : PARTY_SIZE + pos.box * BOX_SIZE + pos.slot;
}

export function moveMany(layout, actorIds, target, boxCount) {
  const ids = actorIds.filter(id => layout.has(id)).sort((a, b) => posOrder(layout.get(a)) - posOrder(layout.get(b)));
  if (!ids.length) return { layout };
  if (ids.length === 1) return moveTo(layout, ids[0], target, boxCount);

  const next = new Map(layout);
  for (const id of ids) next.delete(id);

  if (target.location === "party") {
    if (PARTY_SIZE - countParty(next) < ids.length) return { error: "Error.PartyFull" };
    for (const id of ids) next.set(id, firstFree(next, "party", boxCount));
  } else {
    const occ = occupancy(next);
    const free = [];
    for (let b = target.box, s = target.slot; b < boxCount && free.length < ids.length; s++) {
      if (s >= BOX_SIZE) { b++; s = -1; continue; }
      if (!occ.has(`b:${b}:${s}`)) free.push({ location: "box", box: b, slot: s });
    }
    for (let b = 0; b <= target.box && free.length < ids.length; b++) {
      for (let s = 0; s < BOX_SIZE && free.length < ids.length; s++) {
        const pos = { location: "box", box: b, slot: s };
        if (!occ.has(posKey(pos)) && !free.some(f => samePos(f, pos))) free.push(pos);
      }
    }
    if (free.length < ids.length) return { error: "Error.PCFull" };
    ids.forEach((id, i) => next.set(id, free[i]));
  }

  if (countParty(next) === 0) return { error: "Error.PartyMinimum" };
  compactParty(next);
  return { layout: next };
}

export function reslotBox(layout, box, orderedIds) {
  const next = new Map(layout);
  orderedIds.forEach((id, slot) => next.set(id, { location: "box", box, slot }));
  return next;
}
