import { MODULE_ID, setting, getOwnerUser } from "./storage.mjs";
import { HOST_ID } from "../../../scripts/merged/shared.mjs";

export function registerFolderSync() {
  const handle = actor => {
    if (!setting("syncFolders") || !game.users.activeGM?.isSelf) return;
    if (actor.type !== "pokemon" || actor.isToken) return;
    const pos = actor.getFlag(HOST_ID, "storage");
    if (!pos) return;

    const name = pos.location === "party" ? setting("partyFolderName") : setting("boxFolderName");
    const folder = findTargetFolder(actor, name);
    if (folder && actor.folder?.id !== folder.id) actor.update({ folder: folder.id });
  };

  Hooks.on("updateActor", (actor, changes) => {
    if (foundry.utils.hasProperty(changes, `flags.${HOST_ID}.storage`)) handle(actor);
  });
  Hooks.on("createActor", actor => handle(actor));
}

function findTargetFolder(actor, name) {
  const wanted = name?.trim().toLowerCase();
  if (!wanted) return null;
  const candidates = game.folders.filter(f => f.type === "Actor" && f.name.trim().toLowerCase() === wanted);
  if (candidates.length <= 1) return candidates[0] ?? null;

  const parentId = actor.folder?.folder?.id;
  if (actor.folder) {
    const sibling = candidates.find(f => (f.folder?.id ?? null) === (parentId ?? null));
    if (sibling) return sibling;
  }

  const owner = getOwnerUser(actor);
  const names = [owner?.name, owner?.character?.name].filter(Boolean).map(n => n.trim().toLowerCase());
  const byOwner = candidates.find(f => f.ancestors.some(a => names.includes(a.name.trim().toLowerCase())));
  return byOwner ?? candidates[0];
}
