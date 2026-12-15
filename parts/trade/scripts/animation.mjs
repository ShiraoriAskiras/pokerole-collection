const isVideo = (src) => /\.(webm|mp4|m4v)$/i.test(src ?? "");
const media = (src) => isVideo(src)
  ? `<video src="${src}" autoplay loop muted playsinline></video>`
  : `<img src="${src}" alt="">`;
const esc = (s) => foundry.utils.escapeHTML(s ?? "");

export function playTradeAnimation({ sent = [], received = [] }) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  if (!sent.length && !received.length) return;

  const out = sent[0], inn = received[0];
  const more = (arr) => arr.length > 1 ? `<span class="ptr-more">+${arr.length - 1}</span>` : "";
  const L = (k, d) => game.i18n.format(`POKEROLE_TRADE.Anim.${k}`, d ?? {});

  const el = document.createElement("div");
  el.className = "ptr-anim";
  el.innerHTML = `
    <div class="ptr-anim-track">
      ${out ? `<div class="ptr-anim-out">${media(out.img)}${more(sent)}</div>` : ""}
      <div class="ptr-anim-ball"></div>
      ${inn ? `<div class="ptr-anim-in">${media(inn.img)}${more(received)}</div>` : ""}
    </div>
    <p class="ptr-anim-text one">${out ? L("Bye", { name: esc(out.name) }) : ""}</p>
    <p class="ptr-anim-text two">${inn ? L("Hello", { name: esc(inn.name) }) : L("Gift")}</p>`;
  document.body.append(el);

  const remove = () => { el.classList.add("fade"); setTimeout(() => el.remove(), 400); };
  el.addEventListener("click", remove, { once: true });
  setTimeout(remove, 4600);
}
