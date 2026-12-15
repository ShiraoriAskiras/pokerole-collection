import { MODULE_ID } from "./constants.mjs";
import * as Data from "./data.mjs";
import { HOST_ID } from "../../../scripts/merged/shared.mjs";

const FORMAT_VERSION = 1;
const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);

export function buildExport() {
  const users = game.user.isGM ? game.users.contents : [game.user];
  const personal = [];
  for (const user of users) {
    const entries = Data.getPersonal(user);
    if (Object.keys(entries).length) personal.push({ user: user.name, entries });
  }
  return {
    module: MODULE_ID,
    format: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    world: game.world?.title ?? "",
    personal
  };
}

export function exportToFile() {
  const stamp = new Date().toISOString().slice(0, 10);
  const who = game.user.isGM ? "world" : (Data.slugify(game.user.name) || "player");
  const save = foundry.utils?.saveDataToFile ?? globalThis.saveDataToFile;
  save(
    JSON.stringify(buildExport(), null, 2),
    "application/json",
    `pokedex-${who}-${stamp}.json`
  );
  ui.notifications.info(t("POKEDEX.Transfer.Exported"));
}

const str = (value, max = 100) => (typeof value === "string" ? value.slice(0, max) : null);
const num = value => (Number.isFinite(value) ? value : Date.now());

function sanitizeInfo(raw) {
  if (!raw || typeof raw !== "object") return null;
  const info = { by: str(raw.by, 64) ?? "?", at: num(raw.at) };
  const place = str(raw.place);
  if (place) info.place = place;
  if (raw.caught && typeof raw.caught === "object") {
    info.caught = { by: str(raw.caught.by, 64) ?? "?", at: num(raw.caught.at) };
  }
  return info;
}

export function mergeEntries(existing, incoming, stats) {
  const result = foundry.utils.deepClone(existing);
  let changed = false;
  for (const [rawKey, raw] of Object.entries(incoming ?? {})) {
    const key = Data.resolveKey(rawKey);
    const info = key ? sanitizeInfo(raw) : null;
    if (!info) { stats.skipped++; continue; }
    const current = result[key];
    if (!current) {
      result[key] = info;
      stats.added++;
      if (info.caught) stats.caught++;
      changed = true;
    } else if (info.caught && !current.caught) {
      current.caught = info.caught;
      stats.caught++;
      changed = true;
    }
  }
  return { result, changed };
}

function pickFile() {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

export async function importFromFile() {
  const file = await pickFile();
  if (!file) return null;

  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    ui.notifications.error(t("POKEDEX.Transfer.Invalid"));
    return null;
  }
  if (data?.module !== MODULE_ID || data.format !== FORMAT_VERSION) {
    ui.notifications.error(t("POKEDEX.Transfer.Invalid"));
    return null;
  }

  await Data.loadEntries();
  const stats = { added: 0, caught: 0, skipped: 0 };
  let usersMissing = 0;
  let sharedIgnored = false;
  let matched = false;

  const hasShared = data.shared && typeof data.shared === "object" && Object.keys(data.shared).length;
  if (hasShared) {
    if (game.user.isGM) {
      const target = await chooseTargetPlayer({ entries: data.shared, mode: "import" });
      if (target === undefined) usersMissing = -1;
      else if (target) {
        const { result, changed } = mergeEntries(Data.getPersonal(target), data.shared, stats);
        if (changed) await target.update({ [`flags.${HOST_ID}.entries`]: result });
      }
    } else {
      sharedIgnored = true;
    }
  }

  const blocks = Array.isArray(data.personal) ? data.personal : [];
  for (const block of blocks) {
    if (!block || typeof block.entries !== "object") continue;
    const name = String(block.user ?? "").toLowerCase();

    let target;
    if (game.user.isGM) {
      target = game.users.find(u => u.name.toLowerCase() === name);
      if (!target) { usersMissing++; continue; }
    } else {
      if (name !== game.user.name.toLowerCase() && blocks.length !== 1) continue;
      target = game.user;
    }
    matched = true;

    const { result, changed } = mergeEntries(Data.getPersonal(target), block.entries, stats);
    if (changed) await target.update({ [`flags.${HOST_ID}.entries`]: result });
  }

  if (stats.added || stats.caught) {
    ui.notifications.info(t("POKEDEX.Transfer.Done", stats));
  } else {
    ui.notifications.info(t("POKEDEX.Transfer.Nothing"));
  }
  if (stats.skipped) ui.notifications.warn(t("POKEDEX.Transfer.Skipped", { count: stats.skipped }));
  if (usersMissing > 0) ui.notifications.warn(t("POKEDEX.Transfer.UsersMissing", { count: usersMissing }));
  if (usersMissing < 0) ui.notifications.warn(t("POKEDEX.Legacy.NoPlayers"));
  if (sharedIgnored) ui.notifications.warn(t("POKEDEX.Transfer.SharedIgnored"));
  if (!game.user.isGM && !matched && blocks.length) ui.notifications.warn(t("POKEDEX.Transfer.NoMatch", { user: game.user.name }));
  return stats;
}

const esc = x => String(x ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function likelyPlayer(entries, players) {
  const counts = new Map();
  for (const info of Object.values(entries ?? {})) {
    for (const name of [info?.by, info?.caught?.by]) {
      const user = players.find(p => p.name.toLowerCase() === String(name ?? "").toLowerCase());
      if (user) counts.set(user.id, (counts.get(user.id) ?? 0) + 1);
    }
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return players.find(p => p.id === best?.[0]) ?? players[0];
}

export async function chooseTargetPlayer({ entries, mode }) {
  const players = Data.playerUsers();
  if (!players.length) return undefined;
  const count = Object.keys(entries).length;
  const preferred = likelyPlayer(entries, players);
  const options = players.map(p => `<option value="${esc(p.id)}"${p.id === preferred.id ? " selected" : ""}>${esc(p.name)}</option>`).join("");
  const content = `<p>${t(mode === "legacy" ? "POKEDEX.Legacy.BaseIntro" : "POKEDEX.Legacy.ImportIntro", { count })}</p>
    <div class="form-group"><label>${t("POKEDEX.Legacy.Player")}</label><select name="player">${options}</select></div>`;

  const readPlayer = (button, dialog) => (dialog?.element ?? button.form).querySelector("select[name=player]").value;
  const buttons = [
    { action: "assign", label: t("POKEDEX.Legacy.Assign"), icon: "fa-solid fa-check", default: true, callback: (ev, button, dialog) => ({ action: "assign", userId: readPlayer(button, dialog) }) }
  ];
  if (mode === "legacy") {
    buttons.push({ action: "discard", label: t("POKEDEX.Legacy.Discard"), icon: "fa-solid fa-trash", callback: () => ({ action: "discard" }) });
    buttons.push({ action: "later", label: t("POKEDEX.Legacy.Later"), icon: "fa-solid fa-clock", callback: () => ({ action: "later" }) });
  } else {
    buttons.push({ action: "skip", label: t("POKEDEX.Legacy.Skip"), icon: "fa-solid fa-xmark", callback: () => ({ action: "skip" }) });
  }

  const { DialogV2 } = foundry.applications.api;
  const result = await DialogV2.wait({
    window: { title: t(mode === "legacy" ? "POKEDEX.Legacy.BaseTitle" : "POKEDEX.Legacy.ImportTitle") },
    content,
    buttons,
    rejectClose: false
  });
  if (result?.action === "assign") return game.users.get(result.userId) ?? null;
  if (result?.action === "discard") return "discard";
  return null;
}

export async function offerLegacyBase() {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return false;
  const base = Data.getLegacyBase();
  if (!Object.keys(base).length) return false;
  await Data.loadEntries();

  const choice = await chooseTargetPlayer({ entries: base, mode: "legacy" });
  if (choice === undefined || choice === null) return false;

  if (choice === "discard") {
    const { DialogV2 } = foundry.applications.api;
    const sure = await DialogV2.confirm({
      window: { title: t("POKEDEX.Legacy.DiscardTitle") },
      content: `<p>${t("POKEDEX.Legacy.DiscardSure", { count: Object.keys(base).length })}</p>`,
      rejectClose: false
    });
    if (!sure) return false;
    await Data.clearLegacyBase();
    ui.notifications.info(t("POKEDEX.Legacy.Discarded"));
    return true;
  }

  const stats = { added: 0, caught: 0, skipped: 0 };
  const { result, changed } = mergeEntries(Data.getPersonal(choice), base, stats);
  if (changed) await choice.update({ [`flags.${HOST_ID}.entries`]: result });
  await Data.clearLegacyBase();
  ui.notifications.info(t("POKEDEX.Legacy.Assigned", { added: stats.added, caught: stats.caught, user: choice.name }));
  return true;
}
