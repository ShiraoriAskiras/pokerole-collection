import { MODULE_ID, PACK_ID } from "./constants.mjs";
import { regionsOfEntry } from "./regions.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

const delKey = (path, key) => {
  const F = foundry.data.operators?.ForcedDeletion;
  return F ? { [`${path}.${key}`]: new F() } : { [`${path}.-=${key}`]: null };
};

const INDEX_FIELDS = [
  "img",
  "type",
  "system.pokedexId",
  "system.species",
  "system.type1",
  "system.type2",
  "system.type3",
  "system.hasThirdType",
  "system.pokedexCategory",
  "system.pokedexDescription",
  "system.height",
  "system.weight"
];

let entries = null;
const textCache = new Map();
let loading = null;
const byKey = new Map();
const byName = new Map();
const bySlug = new Map();
const byImg = new Map();
const legacy = new Map();

export function slugify(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function numberLabel(entry) {
  return entry.dexId > 0 ? String(entry.dexId).padStart(4, "0") : "—";
}

export function getCustomPackIds() {
  const list = __settings.get("customPacks");
  return Array.isArray(list) ? list.filter(id => typeof id === "string" && id && id !== PACK_ID) : [];
}

export function hasCustomEntries() {
  return !!entries?.some(e => e.custom);
}

export async function reloadEntries() {
  entries = null;
  loading = null;
  textCache.clear();
  return loadEntries();
}

export function isEntrySource(pack) {
  return !!pack && (pack === PACK_ID || getCustomPackIds().includes(pack));
}

const isVariant = e => (/-form(?:-|$)/.test(e.imgSlug) || e.name.includes("(")) ? 1 : 0;

export async function loadEntries() {
  if (entries) return entries;
  loading ??= buildEntries().finally(() => { loading = null; });
  return loading;
}

async function buildEntries() {
  const official = game.packs.get(PACK_ID);
  if (!official) {
    ui.notifications.error(game.i18n.localize("POKEDEX.Error.NoPack"));
    return [];
  }

  const sources = [{ pack: official, custom: false }];
  for (const id of getCustomPackIds()) {
    const pack = game.packs.get(id);
    if (pack) sources.push({ pack, custom: true });
    else console.warn(`${MODULE_ID} | Eigenes Compendium "${id}" wurde nicht gefunden und wird übersprungen`);
  }

  const list = [];
  const usedKeys = new Set();

  for (const { pack, custom } of sources) {
    const index = await pack.getIndex({ fields: INDEX_FIELDS });
    for (const doc of index) {
      const sys = doc.system ?? {};
      if (custom && doc.type && doc.type !== "pokemon") continue;
      const dexId = Number(sys.pokedexId) || 0;
      if (!custom && dexId <= 0) continue;

      const species = sys.species || doc.name;
      let imgSlug;
      let key;
      let oldKey = null;
      if (custom) {
        imgSlug = slugify(doc.name) || "pokemon";
        key = `c-${doc._id}`;
        oldKey = `c-${imgSlug}`;
      } else {
        imgSlug = slugify(String(doc.img ?? "").split("/").pop().replace(/\.[^.]+$/, "")) || slugify(doc.name);
        key = `${dexId}-${imgSlug}`;
      }
      while (usedKeys.has(key)) key += "-x";
      usedKeys.add(key);

      const types = [sys.type1, sys.type2, sys.hasThirdType ? sys.type3 : null]
        .filter(t => t && t !== "none");

      list.push({
        key,
        legacyKey: custom ? oldKey : `${dexId}-${slugify(doc.name)}`,
        imgSlug,
        custom,
        uuid: doc.uuid,
        name: doc.name,
        species,
        dexId,
        img: doc.img,
        types,
        regions: regionsOfEntry(dexId, imgSlug),
        category: sys.pokedexCategory ?? "",
        description: sys.pokedexDescription ?? "",
        height: Number(sys.height) || 0,
        weight: Number(sys.weight) || 0
      });
    }
  }

  const num = e => (e.dexId > 0 ? e.dexId : Infinity);
  list.sort((a, b) => {
    const na = num(a), nb = num(b);
    if (na !== nb) return na < nb ? -1 : 1;
    return (isVariant(a) - isVariant(b)) || a.name.localeCompare(b.name);
  });

  byKey.clear(); byName.clear(); bySlug.clear(); byImg.clear(); legacy.clear();
  for (const e of list) {
    byKey.set(e.key, e);
    const slug = slugify(e.name);
    if (e.custom) {
      if (!byName.has(e.name.toLowerCase())) byName.set(e.name.toLowerCase(), e);
      if (!byName.has(e.species.toLowerCase())) byName.set(e.species.toLowerCase(), e);
      if (!bySlug.has(slug)) bySlug.set(slug, e);
      continue;
    }
    byName.set(e.name.toLowerCase(), e);
    byName.set(e.species.toLowerCase(), e);
    if (!bySlug.has(slug)) bySlug.set(slug, e);
    if (!byImg.has(e.imgSlug)) byImg.set(e.imgSlug, e);
  }
  for (const e of list) {
    if (e.legacyKey !== e.key && !byKey.has(e.legacyKey)) legacy.set(e.legacyKey, e.key);
  }

  entries = list;
  return entries;
}

export function getEntryByKey(key) {
  return byKey.get(key) ?? null;
}

export function resolveKey(key) {
  if (byKey.has(key)) return key;
  return legacy.get(key) ?? null;
}

export function findEntry(name) {
  if (!name) return null;
  const n = String(name).trim().toLowerCase();
  const slug = slugify(name);
  return byName.get(n) ?? bySlug.get(slug) ?? byImg.get(slug) ?? null;
}

export function describeActor(actor) {
  if (!actor) return { found: false };
  let look = null;
  try {
    const forms = game.modules.get("pokerole-forms");
    look = forms?.active ? forms.api?.illusion?.apparentIdentity?.(actor) : null;
  } catch (err) {
    console.warn("pokerole-pokedex | Formwandel-API nicht nutzbar, es gilt die echte Art", err);
  }
  if (look?.disguised) {
    return look.isPokemon
      ? { found: true, isPokemon: true, species: look.species || look.name }
      : { found: true, isPokemon: false };
  }
  if (actor.type !== "pokemon") return { found: true, isPokemon: false };
  return {
    found: true,
    isPokemon: true,
    species: actor.system?.species || actor.name
  };
}

export function currentPlace() {
  const scene = canvas?.scene ?? game.scenes?.current;
  const name = scene ? (scene.navName || scene.name) : "";
  return name ? String(name).slice(0, 100) : null;
}

export function getMode() {
  return __settings.get("mode");
}

export function activeScopes() {
  switch (getMode()) {
    case "personal": return ["personal"];
    case "shared": return ["shared"];
    default: return ["personal", "shared"];
  }
}

export function groupActive() {
  return getMode() !== "personal";
}

export function getPersonal(user = game.user) {
  return user.getFlag(HOST_ID, "entries") ?? {};
}

export function playerUsers() {
  return game.users.contents.filter(user => !user.isGM);
}

export function getGroup() {
  const merged = {};
  for (const user of playerUsers()) {
    for (const [key, info] of Object.entries(getPersonal(user))) {
      if (!info || typeof info !== "object") continue;
      let cur = merged[key];
      if (!cur) {
        cur = merged[key] = { by: info.by, at: info.at, sources: [], caughtBy: [] };
      } else if ((info.at ?? Infinity) < (cur.at ?? Infinity)) {
        cur.by = info.by;
        cur.at = info.at;
        if (info.place) cur.place = info.place;
      }
      if (!cur.place && info.place) cur.place = info.place;
      if (!cur.sources.includes(user.name)) cur.sources.push(user.name);
      if (info.caught) {
        const who = info.caught.by ?? user.name;
        if (!cur.caughtBy.includes(who)) cur.caughtBy.push(who);
        if (!cur.caught || (info.caught.at ?? Infinity) < (cur.caught.at ?? Infinity)) cur.caught = { ...info.caught };
      }
    }
  }
  return merged;
}

export function getScopeData(scope) {
  if (scope === "shared") return getGroup();
  if (scope?.startsWith("user:")) {
    const user = game.users.get(scope.slice(5));
    return user ? getPersonal(user) : {};
  }
  return getPersonal();
}

export function scopeUser(scope) {
  if (scope?.startsWith("user:")) return game.users.get(scope.slice(5)) ?? null;
  return game.user;
}

export async function addPersonal(key, info, user = game.user) {
  return user.setFlag(HOST_ID, `entries.${key}`, info);
}

export async function addPersonalMany(map, user = game.user) {
  if (!Object.keys(map).length) return null;
  return user.update({ [`flags.${HOST_ID}.entries`]: map });
}

export async function removePersonal(key, user = game.user) {
  return user.unsetFlag(HOST_ID, `entries.${key}`);
}

export async function resetPersonal(user = game.user) {
  return user.unsetFlag(HOST_ID, "entries");
}

export async function setPersonalCaught(key, caught, { create = false, place = null, user = game.user } = {}) {
  const now = Date.now();
  const by = user.name;
  if (!getPersonal(user)[key]) {
    if (!(caught && create)) return null;
    return addPersonal(key, { by, at: now, ...(place ? { place } : {}), caught: { by, at: now } }, user);
  }
  if (caught) return user.setFlag(HOST_ID, `entries.${key}.caught`, { by, at: now });
  return user.unsetFlag(HOST_ID, `entries.${key}.caught`);
}

export function getLegacyBase() {
  return __settings.get("shared") ?? {};
}

export async function clearLegacyBase() {
  return __settings.set("shared", {});
}

function mergeLegacy(target, key, info) {
  if (!target[key]) target[key] = info;
  else if (info.caught && !target[key].caught) target[key].caught = info.caught;
}

export async function migrateLegacyKeys() {
  await loadEntries();
  if (!legacy.size) return 0;
  let moved = 0;

  const users = game.user.isGM ? game.users.contents : [game.user];
  for (const user of users) {
    const current = getPersonal(user);
    const fixed = foundry.utils.deepClone(current);
    let changed = false;
    for (const [oldKey, info] of Object.entries(current)) {
      if (byKey.has(oldKey) || !legacy.has(oldKey)) continue;
      delete fixed[oldKey];
      mergeLegacy(fixed, legacy.get(oldKey), info);
      changed = true;
      moved++;
    }
    if (!changed) continue;
    await user.update({ ...delKey(`flags.${HOST_ID}`, 'entries') });
    await user.update({ [`flags.${HOST_ID}.entries`]: fixed });
  }
  return moved;
}


export function getCachedTexts(entry) {
  return textCache.get(entry.key) ?? null;
}

export async function getLocalizedTexts(entry) {
  const cached = textCache.get(entry.key);
  if (cached) return cached;
  let texts = { category: entry.category, description: entry.description };
  try {
    const doc = await fromUuid(entry.uuid);
    if (doc?.system) {
      texts = {
        category: doc.system.pokedexCategory ?? entry.category,
        description: doc.system.pokedexDescription ?? entry.description
      };
    }
  } catch (err) {
    console.warn(`${MODULE_ID} | Übersetzte Texte für ${entry.name} nicht ladbar`, err);
  }
  textCache.set(entry.key, texts);
  return texts;
}
