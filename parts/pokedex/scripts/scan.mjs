import { MODULE_ID } from "./constants.mjs";
import * as Data from "./data.mjs";
import { requestResolve } from "./socket.mjs";
import { PokedexApp } from "./apps/pokedex-app.mjs";
import { postScanCard } from "./card.mjs";
import { checkPokedex } from "./access.mjs";
import { HOST_ID, partSettings, partHandleById } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function getTargetTokens() {
  const targets = Array.from(game.user.targets ?? []);
  if (targets.length) return targets;
  return canvas.tokens?.controlled ?? [];
}

export async function resolveSpecies(tokenDoc) {
  if (tokenDoc.actor) return Data.describeActor(tokenDoc.actor);
  if (game.user.isGM) return { found: false };
  if (!game.users.activeGM) return { found: false, noGM: true };
  return requestResolve(tokenDoc);
}

async function identifyToken(token) {
  const doc = token.document ?? token;
  const tokenName = doc.name;
  const info = await resolveSpecies(doc);

  if (!info.found) return { status: info.noGM ? "noGM" : "noData", tokenName };
  if (!info.isPokemon) return { status: "notPokemon", tokenName };

  const entry = Data.findEntry(info.species);
  if (!entry) return { status: "noEntry", tokenName, species: info.species };
  return { status: "ok", tokenName, entry };
}

export async function scan(tokenList = null) {
  if (!checkPokedex()) return [];
  const tokens = tokenList?.length ? tokenList : getTargetTokens();
  if (!tokens.length) {
    ui.notifications.warn(t("POKEDEX.Scan.NoTarget"));
    return [];
  }

  await Data.loadEntries();
  const results = [];
  for (const token of tokens) results.push(await identifyToken(token));

  const place = Data.currentPlace();
  const personal = Data.getPersonal();
  const group = Data.getGroup();
  const batchPersonal = {};
  const seen = new Set();

  for (const r of results) {
    if (r.status !== "ok") continue;
    const key = r.entry.key;
    r.place = place;
    r.fresh = [];

    if (seen.has(key)) { r.status = "known"; continue; }
    seen.add(key);

    const info = { by: game.user.name, at: Date.now(), ...(place ? { place } : {}) };
    r.groupNew = Data.groupActive() && !group[key];
    if (!personal[key]) { batchPersonal[key] = info; r.fresh.push("personal"); }
    r.status = r.fresh.length ? "new" : "known";
  }

  await Data.addPersonalMany(batchPersonal);

  for (const r of results) {
    switch (r.status) {
      case "new":
        ui.notifications.info(t("POKEDEX.Scan.New", { name: r.entry.name }));
        if (__settings.get("scanCard")) postScanCard(r.entry, r.place);
        else if (r.groupNew && __settings.get("announce")) announce(r.entry);
        break;
      case "known":
        ui.notifications.info(t("POKEDEX.Scan.Known", { name: r.entry.name }));
        break;
      case "notPokemon":
        ui.notifications.warn(t("POKEDEX.Scan.NotPokemon", { token: r.tokenName }));
        break;
      case "noEntry":
        ui.notifications.warn(t("POKEDEX.Scan.NoEntry", { species: r.species }));
        break;
      case "noGM":
        ui.notifications.warn(t("POKEDEX.Scan.NoGM"));
        break;
      default:
        ui.notifications.warn(t("POKEDEX.Scan.NoData", { token: r.tokenName }));
    }
  }

  const last = [...results].reverse().find(r => r.entry);
  if (last) await PokedexApp.open({ select: last.entry.key });
  return results;
}

function announce(entry) {
  const text = t("POKEDEX.Chat.Discovered", { user: esc(game.user.name), name: esc(entry.name) });
  return ChatMessage.implementation.create({
    content: `<p class="pdx-chat" data-user="${esc(game.user.name)}" data-name="${esc(entry.name)}">🔍 ${text}</p>`,
    speaker: { alias: t("POKEDEX.App.Title") }
  });
}
