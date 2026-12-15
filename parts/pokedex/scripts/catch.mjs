import { MODULE_ID } from "./constants.mjs";
import * as Data from "./data.mjs";
import { refreshWindows } from "./settings.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const BALL_ICON = `modules/${HOST_ID}/parts/pokedex/assets/pokeball.png`;

const owned = new Set();
const queue = new Map();
let timer = null;

const isOwned = actor => actor.testUserPermission(game.user, "OWNER");

export function registerCatchSuggestions() {
  if (game.user.isGM) return;

  for (const actor of game.actors) if (isOwned(actor)) owned.add(actor.id);

  Hooks.on("createActor", actor => consider(actor));
  Hooks.on("updateActor", (actor, changes) => {
    if ("ownership" in changes) consider(actor);
  });
  Hooks.on("deleteActor", actor => owned.delete(actor.id));
}

function consider(actor) {
  if (actor.flags?.["pokerole-forms"]?.megaTemplate) return;
  const fromCatch = !!actor.flags?.["pokerole-collection"]?.caughtBy;
  if (!isOwned(actor)) {
    owned.delete(actor.id);
    return;
  }
  if (owned.has(actor.id)) return;
  owned.add(actor.id);
  if (fromCatch) return;

  if (!__settings.get("suggestCaught")) return;
  if (actor.type !== "pokemon") return;

  queue.set(actor.id, actor);
  clearTimeout(timer);
  timer = setTimeout(flush, 800);
}

function alreadyCaught(entry) {
  return !!Data.getPersonal()[entry.key]?.caught;
}

async function flush() {
  const actors = [...queue.values()];
  queue.clear();
  await Data.loadEntries();

  const candidates = new Map();
  for (const actor of actors) {
    if (!isOwned(actor)) continue;
    const entry = Data.findEntry(actor.system?.species || actor.name);
    if (!entry || alreadyCaught(entry)) continue;
    const candidate = candidates.get(entry.key) ?? { entry, names: [] };
    candidate.names.push(actor.name);
    candidates.set(entry.key, candidate);
  }
  if (!candidates.size) return;

  const chosen = await promptUser([...candidates.values()]);
  let count = 0;
  for (const candidate of candidates.values()) {
    if (!chosen.includes(candidate.entry.key)) continue;
    await markCaught(candidate.entry);
    count++;
  }
  if (count) {
    ui.notifications.info(t("POKEDEX.Suggest.Done", { count }));
    refreshWindows();
  }
}

async function promptUser(candidates) {
  const rows = candidates.map(({ entry, names }) => {
    const nickname = names.filter(n => n.toLowerCase() !== entry.name.toLowerCase());
    const label = nickname.length ? `${esc(entry.name)} (${esc(nickname.join(", "))})` : esc(entry.name);
    return `<label class="pdx-suggest-row">
      <input type="checkbox" name="catch" value="${esc(entry.key)}" checked>
      <img src="${esc(entry.img)}" alt="" width="36" height="36">
      <span>${label}</span>
    </label>`;
  }).join("");

  const content = `<div class="pokerole-pokedex pdx-suggest">
    <p><img src="${BALL_ICON}" alt="" width="22" height="22"> ${t("POKEDEX.Suggest.Intro")}</p>
    <div class="pdx-suggest-list">${rows}</div>
  </div>`;

  const { DialogV2 } = foundry.applications.api;
  const result = await DialogV2.wait({
    window: { title: t("POKEDEX.Suggest.Title") },
    content,
    buttons: [
      {
        action: "yes",
        label: t("POKEDEX.Suggest.Yes"),
        icon: "fa-solid fa-check",
        default: true,
        callback: (event, button, dialog) => {
          const root = dialog?.element ?? button.form;
          return Array.from(root.querySelectorAll("input[name=catch]:checked")).map(i => i.value);
        }
      },
      { action: "no", label: t("POKEDEX.Suggest.No"), icon: "fa-solid fa-xmark", callback: () => [] }
    ],
    rejectClose: false
  });
  return Array.isArray(result) ? result : [];
}

async function markCaught(entry) {
  await Data.setPersonalCaught(entry.key, true, { create: true, place: Data.currentPlace() });
  return true;
}
