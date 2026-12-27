import { partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

const norm = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function isPokedexItem(item) {
  if (item?.type !== "item") return false;
  const q = item.system?.quantity;
  if (q !== undefined && q !== null && Number(q) <= 0) return false;
  if (item.system?.pocket === "pokedex") return true;
  return norm(item.name) === "pokedex";
}

function actorsOf(user) {
  const out = new Set();
  if (user.character) out.add(user.character);
  for (const a of game.actors ?? []) {
    if (a.type === "trainer" && a.testUserPermission(user, "OWNER")) out.add(a);
  }
  return out;
}

export function requireItem() {
  try { return !!__settings.get("requireItem"); } catch (err) { return false; }
}

let cached = null;

export function invalidateAccess() {
  cached = null;
}

export function hasPokedex(user = game.user) {
  if (!user) return false;
  if (user.isGM || !requireItem()) return true;
  const self = user === game.user;
  if (self && cached !== null) return cached;
  let ok = false;
  for (const a of actorsOf(user)) if (a.items?.some(isPokedexItem)) { ok = true; break; }
  if (self) cached = ok;
  return ok;
}

for (const ev of ["createItem", "updateItem", "deleteItem", "createActor", "updateActor", "deleteActor", "updateUser"]) {
  Hooks.on(ev, () => { cached = null; });
}

export function checkPokedex(user = game.user) {
  if (hasPokedex(user)) return true;
  ui.notifications.warn(game.i18n.localize("POKEDEX.Access.NoItem"));
  return false;
}
