import { MODULE_ID, setting, getOwnerUser, getOwnedPokemon, buildLayout, diffUpdates, moveToArea, t } from "./storage.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pc");

const { DialogV2 } = foundry.applications.api;

const esc = str => String(str ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = str => String(str ?? "").trim().toLowerCase();

const PARTY_NAMES = ["aktive pokemon", "aktive pokémon", "active pokemon", "active pokémon", "aktiv", "aktive", "team", "party"];
const BOX_NAMES = ["box", "boxen", "pc", "pc pokemon", "pc pokémon", "pc-pokemon", "pc-pokémon", "storage", "lager", "boxed"];

export function getFolderSetup(userId) {
  return (__settings.get("folderSetup") ?? {})[userId] ?? null;
}

export function isSetupComplete(userId) {
  const s = getFolderSetup(userId);
  if (!s) return false;
  if (s.mode === "none") return true;
  return !!(game.folders.get(s.party) && game.folders.get(s.box));
}

async function saveFolderSetup(userId, data) {
  const all = foundry.utils.deepClone(__settings.get("folderSetup") ?? {});
  all[userId] = data;
  await __settings.set("folderSetup", all);
}

export function getPCPokemon(user) {
  const owned = getOwnedPokemon(user);
  const s = getFolderSetup(user?.id);
  if (s?.mode !== "folders") return owned;
  return owned.filter(a => a.folder?.id === s.party || a.folder?.id === s.box);
}

export function targetFolder(actor, pos) {
  const owner = getOwnerUser(actor);
  if (!owner || !pos) return null;
  const s = getFolderSetup(owner.id);
  if (s?.mode !== "folders") return null;
  return game.folders.get(pos.location === "party" ? s.party : s.box) ?? null;
}

const pendingFolderMoves = new Set();

export function registerFolderSync() {
  const handle = async actor => {
    if (!setting("syncFolders") || !game.users.activeGM?.isSelf) return;
    if (actor.type !== "pokemon" || actor.isToken || pendingFolderMoves.has(actor.id)) return;
    const folder = targetFolder(actor, actor.getFlag(HOST_ID, "storage"));
    if (!folder || actor.folder?.id === folder.id) return;
    pendingFolderMoves.add(actor.id);
    try {
      await actor.update({ folder: folder.id }, { pokerolePc: true });
    } finally {
      pendingFolderMoves.delete(actor.id);
    }
  };
  Hooks.on("updateActor", (actor, changes, options, userId) => {
    if (foundry.utils.hasProperty(changes, `flags.${HOST_ID}.storage`)) handle(actor);
    if ("folder" in changes && !options.pokerolePc && userId === game.user.id) onManualFolderChange(actor);
  });
  Hooks.on("createActor", actor => handle(actor));
}

async function onManualFolderChange(actor) {
  if (actor.type !== "pokemon" || actor.isToken) return;
  const owner = getOwnerUser(actor);
  const s = owner ? getFolderSetup(owner.id) : null;
  if (s?.mode !== "folders") return;

  const location = actor.folder?.id === s.party ? "party" : actor.folder?.id === s.box ? "box" : null;
  if (!location) return;

  const boxCount = setting("boxCount");
  const { layout } = buildLayout(getPCPokemon(owner), boxCount, s.party);
  const result = moveToArea(layout, actor.id, location, boxCount);
  if (result.error) {
    ui.notifications.warn(`${actor.name}: ${t(result.error)}`);
    const back = targetFolder(actor, layout.get(actor.id));
    if (back) await actor.update({ folder: back.id }, { pokerolePc: true });
    return;
  }
  const updates = diffUpdates(result.layout);
  if (updates.length) await Actor.implementation.updateDocuments(updates, { pokerolePc: true });
}

export async function syncUserFolders(user) {
  if (!game.user.isGM) return;
  const s = getFolderSetup(user.id);
  const actors = getPCPokemon(user);
  const { layout } = buildLayout(actors, setting("boxCount"), s?.mode === "folders" ? s.party : null);
  const updates = [];
  for (const actor of actors) {
    const pos = layout.get(actor.id);
    if (!pos) continue;
    const update = {};
    const stored = actor.getFlag(HOST_ID, "storage");
    if (!stored || stored.location !== pos.location || stored.slot !== pos.slot || stored.box !== pos.box) {
      update[`flags.${HOST_ID}.storage`] = pos;
    }
    const folder = setting("syncFolders") && s?.mode === "folders"
      ? game.folders.get(pos.location === "party" ? s.party : s.box) : null;
    if (folder && actor.folder?.id !== folder.id) update.folder = folder.id;
    if (Object.keys(update).length) updates.push({ _id: actor.id, ...update });
  }
  if (updates.length) await Actor.implementation.updateDocuments(updates, { pokerolePc: true });
}

function defaultNames() {
  return { party: t("Folder.Party"), box: t("Folder.Box") };
}

function folderPath(folder) {
  return [...folder.ancestors].reverse().map(f => f.name).concat(folder.name).join(" › ");
}

function actorFolders() {
  return game.folders
    .filter(f => f.type === "Actor")
    .map(f => ({ id: f.id, label: folderPath(f), depth: f.depth }))
    .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
}

function guessExisting(user) {
  const ownerNames = [user.name, user.character?.name].filter(Boolean).map(norm);
  const owned = new Set(getOwnedPokemon(user).map(a => a.folder?.id).filter(Boolean));
  const folders = game.folders.filter(f => f.type === "Actor");
  const pick = names => {
    const scored = folders
      .filter(f => names.includes(norm(f.name)))
      .map(f => ({
        f,
        score: (f.ancestors.some(a => ownerNames.includes(norm(a.name))) ? 2 : 0) + (owned.has(f.id) ? 1 : 0)
      }))
      .sort((a, b) => b.score - a.score);
    return scored[0]?.f ?? null;
  };
  return { party: pick(PARTY_NAMES), box: pick(BOX_NAMES) };
}

export async function openFolderSetup(user) {
  if (!game.user.isGM || !user) return false;

  const names = defaultNames();
  const trainerName = user.character?.name ?? user.name;
  const current = getFolderSetup(user.id);
  const guess = guessExisting(user);
  const currentValid = current?.mode === "folders" && isSetupComplete(user.id);

  const preParty = currentValid ? current.party : guess.party?.id;
  const preBox = currentValid ? current.box : guess.box?.id;
  let mode = "new";
  if (current?.mode === "none") mode = "none";
  else if (preParty && preBox) mode = "existing";

  const folders = actorFolders();
  const maxParentDepth = CONST.FOLDER_MAX_DEPTH - 2;
  const options = selected => `<option value="">${t("Setup.ChooseFolder")}</option>` + folders
    .map(f => `<option value="${f.id}" ${f.id === selected ? "selected" : ""}>${esc(f.label)}</option>`).join("");
  const parentOptions = `<option value="">${t("Setup.TopLevel")}</option>` + folders
    .filter(f => f.depth <= maxParentDepth)
    .map(f => `<option value="${f.id}">${esc(f.label)}</option>`).join("");
  const color = user.color?.css ?? String(user.color ?? "#888888");
  const radio = (value, label) =>
    `<label class="pc-setup-mode"><input type="radio" name="mode" value="${value}" ${mode === value ? "checked" : ""}> ${label}</label>`;

  const content = `
    <div class="pokerole-pc-setup">
      <p>${t("Setup.Intro", { name: esc(trainerName) })}</p>

      ${radio("new", t("Setup.ModeNew"))}
      <fieldset class="pc-setup-section pc-setup-new">
        <div class="form-group">
          <label>${t("Setup.ParentFolder")}</label>
          <div class="form-fields">
            <span class="pc-setup-swatch" style="background:${esc(color)}" data-tooltip="${esc(t("Setup.ColorOf", { name: user.name }))}"></span>
            <input type="text" name="parentName" value="${esc(trainerName)}">
          </div>
        </div>
        <div class="form-group">
          <label>${t("Setup.PartyFolder")}</label>
          <div class="form-fields"><input type="text" name="partyName" value="${esc(names.party)}"></div>
        </div>
        <div class="form-group">
          <label>${t("Setup.BoxFolder")}</label>
          <div class="form-fields"><input type="text" name="boxName" value="${esc(names.box)}"></div>
        </div>
        <div class="form-group">
          <label>${t("Setup.CreateIn")}</label>
          <div class="form-fields"><select name="parentFolder">${parentOptions}</select></div>
        </div>
        ${user.character ? `
        <div class="form-group">
          <label class="checkbox"><input type="checkbox" name="moveTrainer" checked>
          ${t("Setup.MoveTrainer", { name: esc(user.character.name) })}</label>
        </div>` : ""}
      </fieldset>

      ${radio("existing", t("Setup.ModeExisting"))}
      <fieldset class="pc-setup-section pc-setup-existing">
        <div class="form-group">
          <label>${t("Setup.PartyFolder")}</label>
          <div class="form-fields"><select name="party">${options(preParty)}</select></div>
        </div>
        <div class="form-group">
          <label>${t("Setup.BoxFolder")}</label>
          <div class="form-fields"><select name="box">${options(preBox)}</select></div>
        </div>
        <p class="hint">${t("Setup.ExistingHint")}</p>
      </fieldset>

      ${radio("none", t("Setup.ModeNone"))}
      <fieldset class="pc-setup-section pc-setup-none">
        <p class="hint">${t("Setup.NoneHint")}</p>
      </fieldset>
    </div>`;

  const result = await DialogV2.prompt({
    window: { title: t("Setup.Title", { name: user.name }), icon: "fa-solid fa-folder-tree" },
    position: { width: 500 },
    content,
    ok: {
      label: t("Setup.Save"),
      icon: "fa-solid fa-check",
      callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
    },
    rejectClose: false
  });
  if (!result) return false;

  let data;
  if (result.mode === "none") {
    data = { mode: "none" };
  } else if (result.mode === "existing") {
    if (!result.party || !result.box) {
      ui.notifications.warn(t("Setup.WarnBoth"));
      return openFolderSetup(user);
    }
    if (result.party === result.box) {
      ui.notifications.warn(t("Setup.WarnDifferent"));
      return openFolderSetup(user);
    }
    data = { mode: "folders", party: result.party, box: result.box };
  } else {
    data = await createFolderStructure(user, {
      parentName: result.parentName?.trim() || trainerName,
      partyName: result.partyName?.trim() || names.party,
      boxName: result.boxName?.trim() || names.box,
      parentFolder: result.parentFolder || null,
      color
    });
    if (result.moveTrainer && user.character) await user.character.update({ folder: data.parent });
  }

  await saveFolderSetup(user.id, data);
  ui.notifications.info(t("Setup.Done", { name: user.name }));
  return true;
}

async function createFolderStructure(user, { parentName, partyName, boxName, parentFolder, color }) {
  const FolderCls = CONFIG.Folder.documentClass;
  const parent = await FolderCls.create({
    name: parentName, type: "Actor", color, folder: parentFolder, sorting: "m"
  });
  const [party, box] = await FolderCls.createDocuments([
    { name: partyName, type: "Actor", color, folder: parent.id, sort: 100000 },
    { name: boxName, type: "Actor", color, folder: parent.id, sort: 200000 }
  ]);
  return { mode: "folders", party: party.id, box: box.id, parent: parent.id };
}

export async function releasePokemonGM(requester, { actorId }) {
  const actor = game.actors.get(actorId);
  if (!actor || actor.type !== "pokemon") throw new Error("invalid actor");
  if (!actor.testUserPermission(requester, "OWNER")) throw new Error("not allowed");

  const owner = getOwnerUser(actor);
  const name = t("Release.Folder");
  let folder = game.folders.find(f => f.type === "Actor" && f.getFlag(HOST_ID, "released"));
  folder ??= await CONFIG.Folder.documentClass.create({
    name, type: "Actor", color: "#6b7280", sorting: "a", flags: { [HOST_ID]: { released: true } }
  });

  const update = {
    folder: folder.id,
    "ownership.default": CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE,
    [`flags.${HOST_ID}.-=storage`]: null,
    [`flags.${HOST_ID}.released`]: { by: owner?.id ?? null, date: new Date().toISOString() }
  };
  for (const u of game.users) {
    if (!u.isGM) update[`ownership.${u.id}`] = CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE;
  }
  await actor.update(update, { pokerolePc: true });
  return true;
}
