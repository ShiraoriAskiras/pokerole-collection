import { MODULE_ID, BALL_ICON } from "./rules.mjs";
import { applyReaction, recoverBall } from "./resolve.mjs";
import { esc } from "./throw.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("catch");

const t = (key, data) => data ? game.i18n.format(`POKECATCH.${key}`, data) : game.i18n.localize(`POKECATCH.${key}`);
const RECOVERABLE = ["miss", "dodged", "fail", "invalid"];

function dice(results) {
  if (!results?.length) return `<span class="pkc-none">${esc(t("Card.NoDice"))}</span>`;
  return `<ol class="pkc-dice">${results.map(r => `<li class="${r >= 4 ? "hit" : ""}">${r}</li>`).join("")}</ol>`;
}

const rankLabel = rank => game.i18n.localize(`POKEROLE.Rank${rank.charAt(0).toUpperCase()}${rank.slice(1)}`);
const attrLabel = attr => game.i18n.localize(attr === "strength" ? "POKEROLE.AttributeStrength" : "POKEROLE.AttributeDexterity");

function placementText(p) {
  if (typeof p === "string") return p;
  if (p.location === "party") return game.i18n.localize("POKEROLE_PC.Placement.Party");
  const box = p.boxName || game.i18n.format("POKEROLE_PC.Box.DefaultName", { n: (p.box ?? 0) + 1 });
  return game.i18n.format("POKEROLE_PC.Placement.Box", { box });
}

function buildCard(message, f) {
  const isGM = game.user.isGM;
  const reveal = isGM || __settings.get("revealDetails");
  const ev = f.eval ?? {};
  const parts = [];

  parts.push(`<header class="pkc-head">
    <img src="${esc(f.ball.img || BALL_ICON)}" alt="">
    <span>${esc(t("Card.Throws", { trainer: f.trainerName, ball: f.ball.name, target: f.targetName }))}</span>
  </header>`);

  const th = f.throw;
  const thMods = [th.diceMod ? `${th.diceMod > 0 ? "+" : ""}${th.diceMod}` : "", th.pain ? t("Card.Pain", { n: th.pain }) : ""].filter(Boolean).join(", ");
  parts.push(`<section class="pkc-step">
    <h4>${esc(t("Card.ThrowRoll", { attr: attrLabel(th.attribute), pool: th.pool }))}${thMods ? ` <small>(${esc(thMods)})</small>` : ""}</h4>
    ${dice(th.results)}
    <div class="pkc-sum">${esc(t("Card.Successes", { n: th.successes }))}</div>
  </section>`);

  if (f.state === "pending") {
    parts.push(`<p class="pkc-wait"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(t("Card.Waiting"))}</p>`);
  }

  if (f.state === "reaction") {
    parts.push(`<p class="pkc-wait"><i class="fa-solid fa-circle-dot fa-beat"></i> ${esc(t("Card.Flying"))}</p>`);
    if (isGM) {
      parts.push(`<div class="pkc-buttons">
        <button type="button" data-pkc-action="hit"><i class="fa-solid fa-bullseye"></i> ${esc(t("Card.Hit"))}</button>
        <button type="button" data-pkc-action="dodged"><i class="fa-solid fa-person-running"></i> ${esc(t("Card.Dodged"))}</button>
        <button type="button" data-pkc-action="clashed"><i class="fa-solid fa-burst"></i> ${esc(t("Card.Clashed"))}</button>
      </div>`);
    }
  }

  if (f.seal) {
    const notes = reveal ? (f.seal.notes ?? []).map(n => t(`Note.${n.key}`, Object.fromEntries(Object.entries(n.data ?? {}).map(([k, v]) => [k, String(v)])))) : [];
    parts.push(`<section class="pkc-step">
      <h4>${esc(f.seal.auto ? t("Card.SealAuto") : t("Card.SealRoll", { pool: f.seal.pool }))}</h4>
      ${notes.length ? `<div class="pkc-notes">${notes.map(esc).join(" · ")}</div>` : ""}
      ${f.seal.auto ? "" : dice(f.seal.results)}
      ${f.seal.auto ? "" : `<div class="pkc-sum">${esc(t("Card.Successes", { n: f.seal.successes }))}</div>`}
    </section>`);

    if (reveal && !f.seal.auto) {
      const bonus = ev.fainted
        ? `<li>${esc(t("Bonus.Fainted"))}</li>`
        : (ev.bonusParts ?? []).map(p => `<li>+${p.value} ${esc(t(`Bonus.${p.key}`, p.data ? { name: String(p.data.name) } : undefined))}</li>`).join("");
      parts.push(`<section class="pkc-step pkc-eval">
        ${bonus ? `<ul class="pkc-bonus">${bonus}</ul>` : ""}
        <div class="pkc-total">${esc(t("Card.Total", { total: ev.total, required: ev.required, rank: rankLabel(ev.rank) }))}</div>
      </section>`);
    }
  }

  if (f.state === "done") {
    const out = ev.outcome;
    let text = "";
    let cls = out;
    switch (out) {
      case "caught": {
        const r = f.result ?? {};
        text = `<strong>${esc(t("Outcome.Caught", { target: f.targetName }))}</strong>`;
        if (r.userName) {
          const where = r.placement === "full" ? t("Outcome.PCFull") : (r.placement ? t("Outcome.Placed", { where: placementText(r.placement) }) : "");
          text += `<br>${esc(t("Outcome.Owner", { user: r.userName }))}${where ? ` ${esc(where)}` : ""}`;
        } else text += `<br>${esc(t("Outcome.NoPlayer"))}`;
        if (r.team) text += `<br><small>${esc(t("Outcome.Team", { trainer: f.trainerName }))}</small>`;
        text += `<br><small>${esc(t("Outcome.Traits", { happiness: r.happiness, loyalty: r.loyalty }))}</small>`;
        if (ev.fainted) text += `<br><small>${esc(t("Outcome.FaintedCatch"))}</small>`;
        break;
      }
      case "fail": text = `<strong>${esc(t("Outcome.Fail"))}</strong><br>${esc(t("Outcome.Recoverable"))}`; break;
      case "broken": text = `<strong>${esc(t("Outcome.Broken"))}</strong>`; break;
      case "clashed": text = `<strong>${esc(t("Outcome.Clashed"))}</strong>`; cls = "broken"; break;
      case "miss": text = `<strong>${esc(t("Outcome.Miss"))}</strong><br>${esc(t("Outcome.Recoverable"))}`; cls = "fail"; break;
      case "dodged": text = `<strong>${esc(t("Outcome.Dodged"))}</strong><br>${esc(t("Outcome.Recoverable"))}`; cls = "fail"; break;
      case "invalid": text = `<strong>${esc(t(`Invalid.${ev.reason ?? "TargetGone"}`))}</strong>`; cls = "fail"; break;
    }
    parts.push(`<div class="pkc-outcome pkc-${cls}">${text}</div>`);

    if (RECOVERABLE.includes(out)) {
      if (f.recovered) parts.push(`<p class="pkc-recovered"><i class="fa-solid fa-check"></i> ${esc(t("Card.Recovered", { ball: f.ball.name }))}</p>`);
      else if (fromUuidSync(f.throwerUuid)?.isOwner) {
        parts.push(`<div class="pkc-buttons"><button type="button" data-pkc-action="recover"><i class="fa-solid fa-hand"></i> ${esc(t("Card.Recover"))}</button></div>`);
      }
    }
  }

  return parts.join("");
}

export function renderCatchCard(message, html) {
  const f = message.flags?.[HOST_ID];
  if (!f?.throw) return;
  const root = html.querySelector(".pkc-root");
  if (!root) return;
  root.innerHTML = buildCard(message, f);
  for (const button of root.querySelectorAll("[data-pkc-action]")) {
    button.addEventListener("click", async ev => {
      ev.preventDefault();
      button.disabled = true;
      const action = button.dataset.pkcAction;
      try {
        if (action === "recover") await recoverBall(message);
        else await applyReaction(message, action);
      } finally {
        button.disabled = false;
      }
    });
  }
}
