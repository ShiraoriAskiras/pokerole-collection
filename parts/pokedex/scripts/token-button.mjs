import { MODULE_ID } from "./constants.mjs";
import { scan } from "./scan.mjs";
import { hasPokedex } from "./access.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

const buttons = new Map();
let frame = null;

const enabled = () => __settings.get("tokenScanButton") && hasPokedex();

function toClient(point) {
  if (canvas.clientCoordinatesFromCanvas) return canvas.clientCoordinatesFromCanvas(point);
  const m = canvas.stage.worldTransform;
  return { x: m.a * point.x + m.c * point.y + m.tx, y: m.b * point.x + m.d * point.y + m.ty };
}

function createButton(token) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "pdx-token-scan";
  el.title = game.i18n.localize("POKEDEX.Controls.Scan");
  el.setAttribute("aria-label", el.title);
  el.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i>';
  el.addEventListener("pointerdown", ev => ev.stopPropagation());
  el.addEventListener("click", ev => {
    ev.preventDefault();
    ev.stopPropagation();
    scan([token]);
  });
  document.body.append(el);
  return el;
}

function position(el, token) {
  const b = token.bounds;
  const top = toClient({ x: b.right, y: b.top });
  const bottom = toClient({ x: b.right, y: b.bottom });
  el.style.left = `${Math.round(top.x + 8)}px`;
  el.style.top = `${Math.round((top.y + bottom.y) / 2 - 16)}px`;
  el.hidden = !token.visible;
}

export function clearTokenButtons() {
  for (const el of buttons.values()) el.remove();
  buttons.clear();
}

export function updateTokenButtons() {
  if (!canvas?.ready) return clearTokenButtons();
  const targets = Array.from(game.user.targets ?? []).slice(0, 5);
  if (!targets.length && !buttons.size) return;
  if (!enabled()) return clearTokenButtons();

  const ids = new Set(targets.map(t => t.id));
  for (const [id, el] of buttons) {
    if (!ids.has(id)) { el.remove(); buttons.delete(id); }
  }
  for (const token of targets) {
    let el = buttons.get(token.id);
    if (!el) buttons.set(token.id, el = createButton(token));
    position(el, token);
  }
}

function schedule() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = null;
    updateTokenButtons();
  });
}

export function registerTokenButton() {
  Hooks.on("targetToken", schedule);
  Hooks.on("canvasPan", schedule);
  Hooks.on("refreshToken", (token) => { if (buttons.has(token.id) || game.user.targets?.has(token)) schedule(); });
  Hooks.on("canvasReady", schedule);
  Hooks.on("canvasTearDown", clearTokenButtons);
  schedule();
}
