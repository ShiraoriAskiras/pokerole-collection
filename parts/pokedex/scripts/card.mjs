import { MODULE_ID } from "./constants.mjs";
import * as Data from "./data.mjs";
import { typeInfo } from "./types.mjs";
import { HOST_ID } from "../../../scripts/merged/shared.mjs";

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function postScanCard(entry, place = null) {
  const user = esc(game.user.name);
  const name = esc(entry.name);
  const personalOnly = !Data.groupActive();
  return ChatMessage.implementation.create({
    content: `<p class="pdx-chat" data-user="${user}" data-name="${name}">🔍 ${t("POKEDEX.Chat.Discovered", { user, name })}</p>`,
    speaker: { alias: t("POKEDEX.App.Title") },
    whisper: personalOnly ? [game.user.id] : [],
    flags: { [HOST_ID]: { card: { key: entry.key, by: game.user.name, at: Date.now(), place } } }
  });
}

export function postEntryCard(entry, info = {}) {
  return ChatMessage.implementation.create({
    content: `<p>${esc(entry.name)} (#${Data.numberLabel(entry)})</p>`,
    speaker: { alias: t("POKEDEX.App.Title") },
    flags: { [HOST_ID]: { card: {
      key: entry.key, by: game.user.name, at: Date.now(), place: info.place ?? null,
      shared: true, caught: !!info.caught
    } } }
  });
}

export function buildCardHTML(entry, { by, place, shared = false, caught = false, texts = null } = {}) {
  const category = texts?.category ?? entry.category;
  const description = texts?.description ?? entry.description;
  const types = entry.types.map(typeInfo)
    .map(ty => `<span class="pdx-card-type"><img src="${esc(ty.icon)}" alt="">${esc(ty.label)}</span>`).join("");
  const keyBase = shared ? "POKEDEX.Card.MetaShared" : "POKEDEX.Card.Meta";
  const meta = place
    ? t(`${keyBase}Place`, { user: esc(by ?? "?"), place: esc(place) })
    : t(keyBase, { user: esc(by ?? "?") });
  const ball = caught
    ? ` <img class="pdx-card-ball" src="modules/${HOST_ID}/parts/pokedex/assets/pokeball.png" alt="${esc(t("POKEDEX.Detail.Caught"))}" title="${esc(t("POKEDEX.Detail.Caught"))}">`
    : "";
  return `<div class="pdx-card">
    <div class="pdx-card-head"><span>${t(shared ? "POKEDEX.Card.TitleShared" : "POKEDEX.Card.Title")}</span><span>#${Data.numberLabel(entry)}</span></div>
    <div class="pdx-card-body">
      <img class="pdx-card-img" src="${esc(entry.img)}" alt="">
      <div class="pdx-card-info">
        <strong class="pdx-card-name">${esc(entry.name)}${ball}</strong>
        <em class="pdx-card-category">${esc(category)}</em>
        <div class="pdx-card-types">${types}</div>
      </div>
    </div>
    <p class="pdx-card-desc">${esc(description)}</p>
    <p class="pdx-card-meta">${meta}</p>
  </div>`;
}

export function renderScanCard(message, html) {
  const card = message.flags?.[HOST_ID]?.card;
  if (!card) return;
  const entry = Data.getEntryByKey(card.key);
  const target = html.querySelector(".message-content");
  if (!entry || !target) return;
  target.innerHTML = buildCardHTML(entry, { ...card, texts: Data.getCachedTexts(entry) });
  if (!Data.getCachedTexts(entry)) {
    Data.getLocalizedTexts(entry).then(texts => {
      const category = target.querySelector(".pdx-card-category");
      const description = target.querySelector(".pdx-card-desc");
      if (category) category.textContent = texts.category;
      if (description) description.textContent = texts.description;
    });
  }
}
