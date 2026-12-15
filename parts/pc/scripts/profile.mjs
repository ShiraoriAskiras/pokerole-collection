import { MODULE_ID, t } from "./storage.mjs";
import { HOST_ID } from "../../../scripts/merged/shared.mjs";

const { DialogV2 } = foundry.applications.api;

const esc = str => String(str ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const BALLS = {
  poke:    ["#e3350d", "#ffffff"],
  great:   ["#2f6fd6", "#ffffff"],
  ultra:   ["#2b2b2b", "#ffffff"],
  master:  ["#7b3fb3", "#ffffff"],
  premier: ["#ffffff", "#ffffff"],
  safari:  ["#5b8a3a", "#e8d9a0"],
  net:     ["#2bb6c8", "#ffffff"],
  dive:    ["#1d63c2", "#ffffff"],
  nest:    ["#7ab33b", "#ffffff"],
  repeat:  ["#e86b1f", "#ffffff"],
  timer:   ["#e3350d", "#ffffff"],
  luxury:  ["#2b2b2b", "#2b2b2b"],
  dusk:    ["#2b6b3a", "#2b2b2b"],
  heal:    ["#f08ab5", "#ffffff"],
  quick:   ["#3a8ed6", "#f2d23a"],
  friend:  ["#3aa64a", "#ffffff"],
  love:    ["#f08ab5", "#ffffff"],
  moon:    ["#2d3f7a", "#ffffff"],
  fast:    ["#f2a23a", "#ffffff"],
  level:   ["#d6402f", "#2b2b2b"],
  lure:    ["#2f80c8", "#ffffff"],
  heavy:   ["#8a95a3", "#ffffff"],
  dream:   ["#f09ac0", "#ffffff"],
  beast:   ["#3a5fc8", "#f2d23a"],
  other:   ["#9aa3b5", "#ffffff"]
};

export const MARKS = { circle: "●", triangle: "▲", square: "■", heart: "♥", star: "★", diamond: "◆" };

export const ballLabel = key => t(`Ball.${BALLS[key] ? key : "other"}`);
export const markLabel = key => t(`Mark.${key}`);

export function ballIcon(key, extraClass = "") {
  if (!key) return "";
  const [top, bottom] = BALLS[key] ?? BALLS.other;
  return `<span class="pc-ball ${extraClass}" style="--ball-top:${top};--ball-bottom:${bottom}" data-tooltip="${esc(ballLabel(key))}"></span>`;
}

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso ?? "")) return iso ?? "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(game.i18n.lang, { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function profileData(actor) {
  const caught = actor.getFlag(HOST_ID, "caught") ?? null;
  const marks = (actor.getFlag(HOST_ID, "marks") ?? []).filter(m => MARKS[m]);
  const note = actor.getFlag(HOST_ID, "note") ?? "";
  return {
    caught: caught ? {
      date: caught.date ?? "",
      dateLabel: formatDate(caught.date),
      place: caught.place ?? "",
      ball: caught.ball && BALLS[caught.ball] ? caught.ball : (caught.ball ? "other" : "")
    } : null,
    marks,
    note,
    search: [
      caught?.place, caught?.ball ? ballLabel(caught.ball) : "", note,
      ...marks.flatMap(m => [MARKS[m], markLabel(m)])
    ].filter(Boolean).join(" ").toLowerCase()
  };
}

export function defaultCaught() {
  return { date: today(), place: canvas?.scene?.name ?? "", ball: "poke" };
}

export function registerCaughtStamp() {
  Hooks.on("createActor", (actor, options, userId) => {
    if (userId !== game.user.id || actor.type !== "pokemon") return;
    if (!actor.getFlag(HOST_ID, "storage") || actor.getFlag(HOST_ID, "caught")) return;
    actor.setFlag(HOST_ID, "caught", defaultCaught()).catch(err => console.warn(`${MODULE_ID} |`, err));
  });
}

export async function toggleMark(actor, mark) {
  if (!MARKS[mark] || !actor?.isOwner) return;
  const marks = new Set(actor.getFlag(HOST_ID, "marks") ?? []);
  if (marks.has(mark)) marks.delete(mark);
  else marks.add(mark);
  await actor.setFlag(HOST_ID, "marks", Object.keys(MARKS).filter(m => marks.has(m)));
}

export async function saveNote(actor, text) {
  if (!actor?.isOwner) return;
  const note = String(text ?? "").trim().slice(0, 500);
  if (note === (actor.getFlag(HOST_ID, "note") ?? "")) return;
  await actor.setFlag(HOST_ID, "note", note);
}

export async function editCaught(actor) {
  if (!actor?.isOwner) return;
  const current = actor.getFlag(HOST_ID, "caught") ?? defaultCaught();
  const ball = BALLS[current.ball] ? current.ball : "other";
  const balls = Object.keys(BALLS)
    .map(key => `<option value="${key}" ${key === ball ? "selected" : ""}>${esc(ballLabel(key))}</option>`).join("");

  const result = await DialogV2.prompt({
    window: { title: t("Caught.EditTitle", { name: actor.name }), icon: "fa-solid fa-circle-dot" },
    position: { width: 380 },
    content: `
      <div class="form-group">
        <label>${t("Caught.Place")}</label>
        <div class="form-fields"><input type="text" name="place" maxlength="60" value="${esc(current.place)}"></div>
      </div>
      <div class="form-group">
        <label>${t("Caught.Date")}</label>
        <div class="form-fields"><input type="date" name="date" value="${esc(current.date)}"></div>
      </div>
      <div class="form-group">
        <label>${t("Caught.Ball")}</label>
        <div class="form-fields"><select name="ball">${balls}</select></div>
      </div>`,
    ok: {
      label: t("Setup.Save"),
      icon: "fa-solid fa-check",
      callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
    },
    rejectClose: false
  });
  if (!result) return;
  await actor.setFlag(HOST_ID, "caught", {
    place: String(result.place ?? "").trim().slice(0, 60),
    date: String(result.date ?? ""),
    ball: BALLS[result.ball] ? result.ball : "other"
  });
}
