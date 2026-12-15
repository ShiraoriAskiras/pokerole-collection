import { MODULE_ID } from "./constants.mjs";
import * as Data from "./data.mjs";
import { getTargetTokens, resolveSpecies } from "./scan.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

export const MONITOR_MAX = 8;
const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);

export const monitorEnabled = () => __settings.get("monitor");

export function isDiscovered(key) {
  return Data.activeScopes().some(scope => Data.getScopeData(scope)[key]);
}

export function canShow(key) {
  return !__settings.get("monitorNeedsDiscovery") || isDiscovered(key);
}

export function getPinned() {
  const list = game.user.getFlag(HOST_ID, "monitor") ?? [];
  return list.filter(key => Data.getEntryByKey(key));
}

export async function pinEntry(key) {
  if (!monitorEnabled()) {
    ui.notifications.warn(t("POKEDEX.Monitor.Disabled"));
    return "disabled";
  }
  await Data.loadEntries();
  const entry = Data.getEntryByKey(key);
  if (!entry) return "disabled";
  if (!canShow(key)) {
    ui.notifications.warn(t("POKEDEX.Monitor.Locked"));
    return "locked";
  }
  const list = getPinned();
  if (list.includes(key)) {
    ui.notifications.info(t("POKEDEX.Monitor.Exists", { name: entry.name }));
    return "exists";
  }
  if (list.length >= MONITOR_MAX) {
    ui.notifications.warn(t("POKEDEX.Monitor.Full", { max: MONITOR_MAX }));
    return "full";
  }
  await game.user.setFlag(HOST_ID, "monitor", [...list, key]);
  ui.notifications.info(t("POKEDEX.Monitor.Added", { name: entry.name }));
  return "added";
}

export async function unpinEntry(key) {
  const list = getPinned().filter(k => k !== key);
  return list.length ? game.user.setFlag(HOST_ID, "monitor", list) : game.user.unsetFlag(HOST_ID, "monitor");
}

export async function clearPinned() {
  return game.user.unsetFlag(HOST_ID, "monitor");
}

export async function addTargets() {
  if (!monitorEnabled()) {
    ui.notifications.warn(t("POKEDEX.Monitor.Disabled"));
    return [];
  }
  const tokens = getTargetTokens();
  if (!tokens.length) {
    ui.notifications.warn(t("POKEDEX.Scan.NoTarget"));
    return [];
  }
  await Data.loadEntries();
  const results = [];
  for (const token of tokens) {
    const doc = token.document ?? token;
    const info = await resolveSpecies(doc);
    if (!info.found) { ui.notifications.warn(t(info.noGM ? "POKEDEX.Scan.NoGM" : "POKEDEX.Scan.NoData", { token: doc.name })); continue; }
    if (!info.isPokemon) { ui.notifications.warn(t("POKEDEX.Scan.NotPokemon", { token: doc.name })); continue; }
    const entry = Data.findEntry(info.species);
    if (!entry) { ui.notifications.warn(t("POKEDEX.Scan.NoEntry", { species: info.species })); continue; }
    results.push(await pinEntry(entry.key));
  }
  return results;
}
