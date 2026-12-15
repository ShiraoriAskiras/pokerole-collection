import { MODULE_ID } from "./constants.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

export const REGIONS = [
  { id: "kanto", from: 1, to: 151 },
  { id: "johto", from: 152, to: 251 },
  { id: "hoenn", from: 252, to: 386 },
  { id: "sinnoh", from: 387, to: 493 },
  { id: "unova", from: 494, to: 649 },
  { id: "kalos", from: 650, to: 721 },
  { id: "alola", from: 722, to: 809 },
  { id: "galar", from: 810, to: 898 },
  { id: "hisui", from: 899, to: 905 },
  { id: "paldea", from: 906, to: 1025 }
];

const FORM_REGIONS = { alolan: "alola", galarian: "galar", hisuian: "hisui", paldean: "paldea" };

export function regionsOfEntry(dexId, slug) {
  const ids = [];
  const primary = REGIONS.find(r => dexId >= r.from && dexId <= r.to);
  if (primary) ids.push(primary.id);
  const form = /(?:^|-)(alolan|galarian|hisuian|paldean)-form(?:-|$)/.exec(slug ?? "");
  if (form && !ids.includes(FORM_REGIONS[form[1]])) ids.push(FORM_REGIONS[form[1]]);
  return ids;
}

export const regionSettingKey = id => `region_${id}`;

export const OWN_REGION = "own";

export function getCustomRegions() {
  const list = __settings.get("customRegions");
  return (Array.isArray(list) ? list : []).filter(r =>
    r && r.id && r.name && Number.isInteger(r.from) && Number.isInteger(r.to) && r.from >= 1 && r.to >= r.from);
}

export function regionIncludes(entry, regionId) {
  if (regionId === OWN_REGION) return !!entry.custom;
  const custom = getCustomRegions().find(r => r.id === regionId);
  if (custom) return entry.dexId > 0 && entry.dexId >= custom.from && entry.dexId <= custom.to;
  return entry.regions.includes(regionId);
}

export function enabledRegions({ hasOwn = false } = {}) {
  const official = REGIONS.filter(r => __settings.get(regionSettingKey(r.id)));
  const own = hasOwn ? [{ id: OWN_REGION }] : [];
  return [...official, ...getCustomRegions().map(({ id, from, to }) => ({ id, from, to })), ...own];
}

export function regionLabel(id) {
  const custom = getCustomRegions().find(r => r.id === id);
  if (custom) return custom.name;
  return game.i18n.localize(`POKEDEX.Regions.${id}`);
}
