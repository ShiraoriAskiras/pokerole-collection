import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
import { PARTY_SIZE, buildLayout, diffUpdates, firstFree, getOwnerUser, t } from "./storage.mjs";
import { getFolderSetup, getPCPokemon } from "./folders.mjs";

const __settings = partSettings("pc");
const SYNC = "teamSync";
const enabled = () => !!__settings.get("systemTeamSync");

export function registerSystemTeamSetting() {
  __settings.register("systemTeamSync", {
    name: "POKEROLE_PC.Settings.SystemTeam.Name",
    hint: "POKEROLE_PC.Settings.SystemTeam.Hint",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: (v) => { if (v) syncAll(); }
  });
}

function trainerOf(user) {
  const c = user?.character;
  return c?.type === "trainer" && foundry.utils.hasProperty(c, "system.team") ? c : null;
}

function layoutOf(user) {
  const s = getFolderSetup(user.id);
  const boxCount = __settings.get("boxCount");
  return { boxCount, ...buildLayout(getPCPokemon(user), boxCount, s?.mode === "folders" ? s.party : null) };
}

function partyUuids(layout) {
  return [...layout].filter(([, p]) => p.location === "party").sort((a, b) => a[1].slot - b[1].slot)
    .map(([id]) => game.actors.get(id)?.uuid).filter(Boolean);
}

function isWriter(trainer, user) {
  if (game.users.activeGM) return game.user.isActiveGM;
  return game.user.id === user.id && trainer.isOwner;
}

async function pushToSystem(user) {
  if (!enabled() || !user || user.isGM) return;
  const trainer = trainerOf(user);
  if (!trainer || !isWriter(trainer, user)) return;
  const { layout } = layoutOf(user);
  const mine = new Set(getPCPokemon(user).map(a => a.uuid));
  const foreign = (trainer.system.team ?? []).filter(u => !mine.has(u) && fromUuidSync(u));
  const next = [...partyUuids(layout), ...foreign].slice(0, PARTY_SIZE);
  const current = trainer.system.team ?? [];
  if (next.length === current.length && next.every((u, i) => u === current[i])) return;
  await trainer.update({ "system.team": next }, { [SYNC]: true });
}

const pending = new Map();
function schedule(user) {
  if (!user) return;
  clearTimeout(pending.get(user.id));
  pending.set(user.id, setTimeout(() => { pending.delete(user.id); pushToSystem(user); }, 250));
}

export function syncAll() {
  if (!enabled()) return;
  for (const user of game.users) if (!user.isGM) schedule(user);
}

async function pullFromSystem(trainer) {
  const user = game.users.find(u => !u.isGM && u.character?.id === trainer.id);
  if (!user) return;
  const { layout, boxCount } = layoutOf(user);
  const own = new Map(getPCPokemon(user).map(a => [a.uuid, a.id]));
  const wanted = (trainer.system.team ?? []).map(u => own.get(u)).filter(Boolean).slice(0, PARTY_SIZE);

  if (!wanted.length) {
    ui.notifications.warn(t("Error.PartyMinimum"));
    return schedule(user);
  }

  const next = new Map(layout);
  for (const [id, pos] of layout) {
    if (pos.location !== "party" || wanted.includes(id)) continue;
    next.delete(id);
    const free = firstFree(next, "box", boxCount);
    if (!free) { ui.notifications.warn(t("Error.PCFull")); return schedule(user); }
    next.set(id, free);
  }
  for (const id of wanted) next.delete(id);
  wanted.forEach((id, slot) => next.set(id, { location: "party", slot }));

  const updates = diffUpdates(next).filter(u => game.actors.get(u._id)?.isOwner);
  if (updates.length) await Actor.implementation.updateDocuments(updates, { pokerolePc: true, [SYNC]: true });
  schedule(user);
}

export function registerSystemTeam() {
  Hooks.on("updateActor", (actor, changes, options, userId) => {
    if (!enabled() || options?.[SYNC]) return;
    if (actor.type === "trainer" && foundry.utils.hasProperty(changes, "system.team")) {
      if (userId === game.user.id) pullFromSystem(actor);
      return;
    }
    if (actor.type === "pokemon" && (foundry.utils.hasProperty(changes, `flags.${HOST_ID}.storage`)
      || "ownership" in changes || "folder" in changes)) {
      schedule(getOwnerUser(actor));
    }
  });
  for (const hook of ["createActor", "deleteActor"]) {
    Hooks.on(hook, (actor) => { if (enabled() && actor.type === "pokemon") schedule(getOwnerUser(actor)); });
  }
  Hooks.on("updateUser", (user, changes) => { if (enabled() && "character" in changes) schedule(user); });
  Hooks.once("ready", () => syncAll());
}
