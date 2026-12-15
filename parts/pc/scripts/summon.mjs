import { MODULE_ID, setting, t, getOwnerUser } from "./storage.mjs";

const esc = str => String(str ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function tokensOf(actorId, scene = canvas?.scene) {
  return scene?.tokens.filter(tk => tk.actorId === actorId) ?? [];
}

export const isOnField = (actorId, scene) => tokensOf(actorId, scene).length > 0;

export function freeSpotNear(scene, anchor, sizeCells) {
  const s = scene.grid.size;
  const w = sizeCells * s;
  const d = scene.dimensions;
  const taken = scene.tokens.map(tk => ({ x: tk.x, y: tk.y, w: tk.width * s, h: tk.height * s }));
  const fits = (x, y) =>
    x >= d.sceneX && y >= d.sceneY && x + w <= d.sceneX + d.sceneWidth && y + w <= d.sceneY + d.sceneHeight
    && !taken.some(o => x < o.x + o.w && x + w > o.x && y < o.y + o.h && y + w > o.y);

  const ax = Math.round(anchor.x / s) * s;
  const ay = Math.round(anchor.y / s) * s;
  const span = Math.max(1, Math.round((anchor.size ?? s) / s));
  for (let r = 1; r <= 6; r++) {
    const ring = [];
    for (let dx = -r; dx <= span - 1 + r; dx++) {
      for (let dy = -r; dy <= span - 1 + r; dy++) {
        const edge = dx === -r || dy === -r || dx === span - 1 + r || dy === span - 1 + r;
        if (edge) ring.push([dx, dy]);
      }
    }
    ring.sort((a, b) => (Math.abs(a[1]) - Math.abs(b[1])) || (b[0] - a[0]));
    for (const [dx, dy] of ring) {
      const x = ax + dx * s;
      const y = ay + dy * s;
      if (fits(x, y)) return { x, y };
    }
  }
  return { x: ax, y: ay };
}

function anchorFor(user, scene) {
  const trainerToken = user?.character ? tokensOf(user.character.id, scene)[0] : null;
  if (trainerToken) {
    return { x: trainerToken.x, y: trainerToken.y, size: trainerToken.width * scene.grid.size };
  }
  const s = scene.grid.size;
  const p = canvas.stage?.pivot ?? { x: scene.dimensions.width / 2, y: scene.dimensions.height / 2 };
  return { x: Math.floor(p.x / s) * s, y: Math.floor(p.y / s) * s, size: s };
}

async function createToken(actor, scene, pos) {
  const doc = await actor.getTokenDocument({ x: pos.x, y: pos.y, hidden: false, actorLink: true });
  const data = doc.toObject();
  delete data._id;
  return scene.createEmbeddedDocuments("Token", [data]);
}

async function announce(user, actor, key) {
  if (!setting("summonChat")) return;
  const trainer = user?.character ?? null;
  await ChatMessage.create({
    speaker: trainer ? ChatMessage.getSpeaker({ actor: trainer }) : { alias: user?.name ?? game.user.name },
    content: `<p class="pokerole-pc-chat"><img src="${esc(actor.img)}" alt="">${t(key, { name: esc(actor.name) })}</p>`
  });
}

export async function toggleSummon(actorId) {
  const actor = game.actors.get(actorId);
  const scene = canvas?.scene;
  if (!actor?.isOwner) return ui.notifications.warn(t("Warn.NoPermission"));
  if (!scene) return ui.notifications.warn(t("Summon.NoScene"));
  const user = game.user.isGM ? (getOwnerUser(actor) ?? game.user) : game.user;

  try {
    const tokens = tokensOf(actorId, scene);
    if (tokens.length) {
      if (!canRecall() || !tokens.every(tk => tk.isOwner)) return blocked("recall");
      await scene.deleteEmbeddedDocuments("Token", tokens.map(tk => tk.id));
      await announce(user, actor, "Summon.Back");
      return;
    }
    if (!canSummon()) return blocked("send");

    const hp = actor.system?.hp;
    if (Number(hp?.max) > 0 && Number(hp?.value) <= 0) return ui.notifications.warn(t("Summon.Fainted", { name: actor.name }));

    const size = Math.max(1, Number(actor.prototypeToken?.width) || 1);
    const pos = freeSpotNear(scene, anchorFor(user, scene), size);
    await createToken(actor, scene, pos);
    await announce(user, actor, "Summon.Go");
  } catch (err) {
    console.error(`${MODULE_ID} | Summon failed`, err);
    ui.notifications.error(t("Summon.Failed", { error: err.message }));
  }
}

export const canSummon = () => game.user.isGM || game.user.can("TOKEN_CREATE");

export const canRecall = () => game.user.isGM || game.user.can("TOKEN_DELETE");

const noticed = { send: false, recall: false };

function blocked(kind) {
  ui.notifications.warn(t(kind === "send" ? "Summon.NotAllowed" : "Summon.RecallNotAllowed"));
  if (!noticed[kind]) {
    noticed[kind] = true;
    Hooks.callAll("pokerolePcSummonLock");
  }
}

export const sendLocked = () => noticed.send && !canSummon();
export const recallLocked = () => noticed.recall && !canRecall();

export function resetSummonNotice() {
  if (canSummon()) noticed.send = false;
  if (canRecall()) noticed.recall = false;
}
