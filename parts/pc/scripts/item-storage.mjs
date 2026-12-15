import { MODULE_ID, t } from "./storage.mjs";
import { HOST_ID, partSocket } from "../../../scripts/merged/shared.mjs";
const __socket = partSocket("pc");

const { DialogV2 } = foundry.applications.api;
const CHANNEL = `module.${HOST_ID}`;
const OWNER = () => CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
const OBSERVER = () => CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER;
const NONE = () => CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE;

export const STORAGE_ICONS = [
  "fa-box-archive", "fa-apple-whole", "fa-briefcase-medical", "fa-circle-dot",
  "fa-gem", "fa-toolbox", "fa-seedling", "fa-flask", "fa-scroll", "fa-gift"
];

const esc = str => String(str ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function storageInfo(actor) {
  return actor?.getFlag(HOST_ID, "itemStorage") ?? null;
}

export function isStorageActor(actor) {
  return !!storageInfo(actor);
}

export function getPersonalStorage(userId) {
  return game.actors.find(a => {
    const s = storageInfo(a);
    return s?.kind === "personal" && s.owner === userId;
  }) ?? null;
}

export function getSharedStorages(user) {
  return game.actors
    .filter(a => storageInfo(a)?.kind === "shared" && canUseStorage(a, user))
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

export function storageMembers(actor) {
  return game.users.filter(u => !u.isGM && actor.testUserPermission(u, OBSERVER()));
}

export function canUseStorage(actor, user = game.user) {
  if (!isStorageActor(actor) || !user) return false;
  return user.isGM || actor.testUserPermission(user, OBSERVER());
}

export function canEditItemsOf(actor, user = game.user) {
  if (!actor || !user) return false;
  return actor.testUserPermission(user, OWNER()) || canUseStorage(actor, user);
}

export const isStorableItem = item => item?.type === "item";

const pending = new Map();

function ownershipFor(memberIds) {
  const ownership = { default: NONE() };
  for (const u of game.users) {
    if (u.isGM) continue;
    ownership[u.id] = memberIds.includes(u.id) ? OBSERVER() : NONE();
  }
  return ownership;
}

function cleanIcon(icon) {
  return STORAGE_ICONS.includes(icon) ? icon : STORAGE_ICONS[0];
}

const isManeuver = item => item.type === "move" && item.system?.attributes?.maneuver === true;

async function createStorageActor(data) {
  const actor = await Actor.implementation.create(data);
  const extra = actor.items.filter(isManeuver).map(i => i.id);
  if (extra.length) await actor.deleteEmbeddedDocuments("Item", extra);
  return actor;
}

export async function cleanStorageManeuvers() {
  if (!game.users.activeGM?.isSelf) return;
  for (const actor of game.actors) {
    if (!isStorageActor(actor)) continue;
    const extra = actor.items.filter(isManeuver).map(i => i.id);
    if (extra.length) await actor.deleteEmbeddedDocuments("Item", extra);
  }
}

const HANDLERS = {
  async ensurePersonal(requester, { userId }) {
    if (!requester.isGM && requester.id !== userId) throw new Error("not allowed");
    const user = game.users.get(userId);
    if (!user || user.isGM) throw new Error("invalid user");
    const existing = getPersonalStorage(userId);
    if (existing) return existing.id;
    const actor = await createStorageActor({
      name: `PC: ${user.character?.name ?? user.name}`,
      type: "trainer",
      img: "icons/svg/chest.svg",
      ownership: { default: NONE(), [userId]: OBSERVER() },
      flags: { [HOST_ID]: { itemStorage: { kind: "personal", owner: userId, icon: "fa-user" } } }
    });
    return actor.id;
  },

  async createShared(requester, { name, icon, members, adoptId }) {
    const memberIds = (members ?? []).filter(id => game.users.get(id) && !game.users.get(id).isGM);
    if (!requester.isGM && !memberIds.includes(requester.id)) memberIds.push(requester.id);
    const flags = { itemStorage: { kind: "shared", icon: cleanIcon(icon), createdBy: requester.id } };
    const cleanName = String(name ?? "").trim().slice(0, 40) || "PC";

    if (adoptId) {
      if (!requester.isGM) throw new Error("not allowed");
      const actor = game.actors.get(adoptId);
      if (!actor || isStorageActor(actor)) throw new Error("invalid actor");
      await actor.update({ name: cleanName, ownership: ownershipFor(memberIds), [`flags.${HOST_ID}`]: flags });
      return actor.id;
    }
    const actor = await createStorageActor({
      name: cleanName, type: "trainer", img: "icons/svg/chest.svg",
      ownership: ownershipFor(memberIds), flags: { [HOST_ID]: flags }
    });
    return actor.id;
  },

  async updateShared(requester, { id, name, icon, members }) {
    const actor = game.actors.get(id);
    if (storageInfo(actor)?.kind !== "shared") throw new Error("invalid storage");
    if (!canUseStorage(actor, requester)) throw new Error("not allowed");
    const memberIds = (members ?? []).filter(uid => game.users.get(uid) && !game.users.get(uid).isGM);
    await actor.update({
      name: String(name ?? "").trim().slice(0, 40) || actor.name,
      ownership: ownershipFor(memberIds),
      [`flags.${HOST_ID}.itemStorage.icon`]: cleanIcon(icon)
    });
    return actor.id;
  },

  async deleteShared(requester, { id }) {
    const actor = game.actors.get(id);
    if (storageInfo(actor)?.kind !== "shared") throw new Error("invalid storage");
    if (!canUseStorage(actor, requester)) throw new Error("not allowed");
    await actor.delete();
    return true;
  },

  async transfer(requester, { itemUuid, targetId, qty }) {
    const item = await fromUuid(itemUuid);
    const target = game.actors.get(targetId);
    const source = item?.parent;
    if (!isStorableItem(item) || !(source instanceof Actor) || !target) throw new Error("invalid transfer");
    if (!isStorageActor(source) && !isStorageActor(target)) throw new Error("not allowed");
    if (!canEditItemsOf(source, requester) || !canEditItemsOf(target, requester)) throw new Error("not allowed");
    await transferItem(item, target, qty);
    return true;
  },

  async setQuantity(requester, { itemUuid, qty }) {
    const item = await fromUuid(itemUuid);
    if (!isStorableItem(item) || !isStorageActor(item.parent) || !canUseStorage(item.parent, requester)) {
      throw new Error("not allowed");
    }
    await applyQuantity(item, qty);
    return true;
  }
};

export function registerGMHandler(name, fn) {
  HANDLERS[name] = fn;
}

export function registerStorageSocket() {
  __socket.on(async msg => {
    if (msg?.kind === "response") {
      if (msg.to !== game.user.id) return;
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error));
      else p.resolve(msg.result);
      return;
    }
    if (msg?.kind !== "request" || !game.users.activeGM?.isSelf) return;
    let result = null;
    let error = null;
    try {
      const handler = HANDLERS[msg.action];
      const requester = game.users.get(msg.from);
      if (!handler || !requester) throw new Error("invalid request");
      result = await handler(requester, msg.data ?? {});
    } catch (err) {
      console.error(`${MODULE_ID} |`, err);
      error = err.message;
    }
    __socket.emit({ kind: "response", id: msg.id, to: msg.from, result, error });
  });
}

export async function requestGM(action, data) {
  if (game.user.isGM) return HANDLERS[action](game.user, data);
  if (!game.users.activeGM) throw new Error(t("Storage.NeedGM"));
  const id = foundry.utils.randomID();
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    __socket.emit({ kind: "request", id, from: game.user.id, action, data });
    setTimeout(() => {
      if (pending.delete(id)) reject(new Error(t("Storage.Timeout")));
    }, 10000);
  });
}

export function itemQuantity(item) {
  return Math.max(1, Math.floor(Number(item.system?.quantity) || 1));
}

function findStack(target, item) {
  return target.items.find(i =>
    i.id !== item.id && i.type === item.type && i.name === item.name
    && (i.system?.pocket ?? "") === (item.system?.pocket ?? ""));
}

export async function transferItem(item, target, qty) {
  const available = itemQuantity(item);
  const amount = Math.clamp(Math.floor(qty || available), 1, available);
  const stack = findStack(target, item);
  if (stack) {
    await stack.update({ "system.quantity": itemQuantity(stack) + amount });
  } else {
    const data = item.toObject();
    delete data._id;
    foundry.utils.setProperty(data, "system.quantity", amount);
    await target.createEmbeddedDocuments("Item", [data]);
  }
  if (!item.parent) return;
  if (amount >= available) await item.delete();
  else await item.update({ "system.quantity": available - amount });
}

async function applyQuantity(item, qty) {
  const amount = Math.max(0, Math.floor(Number(qty) || 0));
  if (amount <= 0) await item.delete();
  else if (amount !== itemQuantity(item)) await item.update({ "system.quantity": amount });
}

export async function moveItem(item, target, qty) {
  if ((!item.parent || item.parent.isOwner) && target.isOwner) return transferItem(item, target, qty);
  return requestGM("transfer", { itemUuid: item.uuid, targetId: target.id, qty });
}

export async function changeQuantity(item, qty) {
  if (item.isOwner) return applyQuantity(item, qty);
  return requestGM("setQuantity", { itemUuid: item.uuid, qty });
}

export async function migrateStorageOwnership() {
  if (!game.users.activeGM?.isSelf) return;
  for (const actor of game.actors) {
    if (!isStorageActor(actor)) continue;
    const changes = {};
    for (const u of game.users) {
      if (!u.isGM && (actor.ownership?.[u.id] ?? 0) >= OWNER()) changes[`ownership.${u.id}`] = OBSERVER();
    }
    if ((actor.ownership?.default ?? 0) > NONE()) changes["ownership.default"] = NONE();
    if (Object.keys(changes).length) await actor.update(changes);
  }
}

export async function askQuantity(item) {
  const max = itemQuantity(item);
  if (max <= 1) return 1;
  const result = await DialogV2.prompt({
    window: { title: t("Storage.QuantityTitle"), icon: "fa-solid fa-arrow-right-arrow-left" },
    position: { width: 320 },
    content: `<p>${t("Storage.QuantityText", { name: esc(item.name), max })}</p>
      <div class="form-group"><div class="form-fields">
        <input type="number" name="qty" min="1" max="${max}" step="1" value="${max}" autofocus>
      </div></div>`,
    ok: {
      label: t("Storage.Move"),
      callback: (event, button) => Number(button.form.elements.qty.value)
    },
    rejectClose: false
  });
  return result ? Math.clamp(Math.floor(result), 1, max) : null;
}

export async function openStorageDialog(actor, forUser) {
  const editing = !!actor;
  const info = storageInfo(actor);
  const players = game.users.filter(u => !u.isGM);
  const members = editing ? storageMembers(actor).map(u => u.id) : [forUser?.id ?? game.user.id];
  const icon = info?.icon ?? STORAGE_ICONS[0];

  const icons = STORAGE_ICONS.map(i => `
    <label class="pc-icon-choice">
      <input type="radio" name="icon" value="${i}" ${i === icon ? "checked" : ""}>
      <i class="fa-solid ${i}"></i>
    </label>`).join("");
  const memberBoxes = players.map(u => `
    <label class="checkbox">
      <input type="checkbox" name="member-${u.id}" ${members.includes(u.id) ? "checked" : ""}>
      ${esc(u.character ? `${u.name} (${u.character.name})` : u.name)}
    </label>`).join("");

  let adopt = "";
  if (!editing && game.user.isGM) {
    const candidates = game.actors
      .filter(a => a.type === "trainer" && !isStorageActor(a) && !game.users.some(u => u.character?.id === a.id))
      .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
    adopt = `
      <div class="form-group">
        <label>${t("Storage.Adopt")}</label>
        <div class="form-fields"><select name="adoptId">
          <option value="">${t("Storage.AdoptNone")}</option>
          ${candidates.map(a => `<option value="${a.id}">${esc(a.name)} (${a.items.filter(isStorableItem).length})</option>`).join("")}
        </select></div>
        <p class="hint">${t("Storage.AdoptHint")}</p>
      </div>`;
  }

  const content = `
    <div class="pokerole-pc-storage-dialog">
      <div class="form-group">
        <label>${t("Storage.Name")}</label>
        <div class="form-fields"><input type="text" name="name" maxlength="40" value="${esc(editing ? actor.name : "")}" placeholder="${esc(t("Storage.NamePlaceholder"))}" required></div>
      </div>
      <div class="form-group">
        <label>${t("Storage.Icon")}</label>
        <div class="form-fields pc-icon-choices">${icons}</div>
      </div>
      <fieldset>
        <legend>${t("Storage.Members")}</legend>
        <div class="pc-member-list">${memberBoxes}</div>
      </fieldset>
      ${adopt}
    </div>`;

  const buttons = [{
    action: "save", label: t("Setup.Save"), icon: "fa-solid fa-check", default: true,
    callback: (event, button) => foundry.utils.flattenObject(new foundry.applications.ux.FormDataExtended(button.form).object)
  }];
  if (editing) buttons.push({ action: "delete", label: t("Storage.Delete"), icon: "fa-solid fa-trash" });

  const result = await DialogV2.wait({
    window: { title: t(editing ? "Storage.EditTitle" : "Storage.CreateTitle"), icon: "fa-solid fa-box-archive" },
    position: { width: 440 },
    content,
    buttons,
    rejectClose: false
  });
  if (!result) return null;

  try {
    if (result === "delete") {
      const count = actor.items.filter(isStorableItem).length;
      const ok = await DialogV2.confirm({
        window: { title: t("Storage.Delete") },
        content: `<p>${t("Storage.DeleteConfirm", { name: esc(actor.name), count })}</p>`,
        rejectClose: false
      });
      if (!ok) return null;
      await requestGM("deleteShared", { id: actor.id });
      return "deleted";
    }

    const chosen = Object.entries(result).filter(([k, v]) => k.startsWith("member-") && v).map(([k]) => k.slice(7));
    const data = { name: result.name, icon: result.icon, members: chosen };
    if (editing) return await requestGM("updateShared", { id: actor.id, ...data });
    return await requestGM("createShared", { ...data, adoptId: result.adoptId || null });
  } catch (err) {
    ui.notifications.error(err.message);
    return null;
  }
}
