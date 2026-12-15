export const TRADE_EVOLUTIONS = [
  { dex: 64,  into: { en: "Alakazam",   de: "Simsala" } },
  { dex: 67,  into: { en: "Machamp",    de: "Machomei" } },
  { dex: 75,  into: { en: "Golem",      de: "Geowaz" } },
  { dex: 93,  into: { en: "Gengar",     de: "Gengar" } },
  { dex: 525, into: { en: "Gigalith",   de: "Brockoloss" } },
  { dex: 533, into: { en: "Conkeldurr", de: "Meistagrif" } },
  { dex: 708, into: { en: "Trevenant",  de: "Trombork" } },
  { dex: 710, into: { en: "Gourgeist",  de: "Pumpdjinn" } },
  { dex: 61,  item: ["King's Rock", "Kings Rock", "King-Stein"],       into: { en: "Politoed",   de: "Quaxo" } },
  { dex: 79,  item: ["King's Rock", "Kings Rock", "King-Stein"],       into: { en: "Slowking",   de: "Laschoking" } },
  { dex: 95,  item: ["Metal Coat", "Metallmantel"],                    into: { en: "Steelix",    de: "Stahlos" } },
  { dex: 123, item: ["Metal Coat", "Metallmantel"],                    into: { en: "Scizor",     de: "Scherox" } },
  { dex: 117, item: ["Dragon Scale", "Drachenschuppe"],                into: { en: "Kingdra",    de: "Seedraking" } },
  { dex: 137, item: ["Up-Grade", "Upgrade"],                           into: { en: "Porygon2",   de: "Porygon2" } },
  { dex: 233, item: ["Dubious Disc", "Dubiosdisc"],                    into: { en: "Porygon-Z",  de: "Porygon-Z" } },
  { dex: 366, item: ["Deep Sea Tooth", "DeepSeaTooth", "Abysszahn"],   into: { en: "Huntail",    de: "Aalabyss" } },
  { dex: 366, item: ["Deep Sea Scale", "DeepSeaScale", "Abyssplatte"], into: { en: "Gorebyss",   de: "Saganabyss" } },
  { dex: 112, item: ["Protector", "Schützer", "Protektor"],            into: { en: "Rhyperior",  de: "Rihornior" } },
  { dex: 125, item: ["Electirizer", "Stromisierer"],                   into: { en: "Electivire", de: "Elevoltek" } },
  { dex: 126, item: ["Magmarizer", "Magmaisierer"],                    into: { en: "Magmortar",  de: "Magbrant" } },
  { dex: 356, item: ["Reaper Cloth", "Düsterumhang"],                  into: { en: "Dusknoir",   de: "Zwirrfinst" } },
  { dex: 349, item: ["Prism Scale", "Schönschuppe"],                   into: { en: "Milotic",    de: "Milotic" } },
  { dex: 682, item: ["Sachet", "Duftbeutel"],                          into: { en: "Aromatisse", de: "Parfinesse" } },
  { dex: 684, item: ["Whipped Dream", "Sahnehäubchen"],                into: { en: "Slurpuff",   de: "Sabbaione" } },
  { dex: 588, partner: 616, into: { en: "Escavalier", de: "Laukaps" } },
  { dex: 616, partner: 588, into: { en: "Accelgor",   de: "Hydragil" } }
];

const norm = s => String(s ?? "")
  .toLowerCase()
  .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]/g, "");

export function findTradeEvolution(dex, held, partnerDex = []) {
  const h = norm(held);
  for (const e of TRADE_EVOLUTIONS) {
    if (e.dex !== Number(dex)) continue;
    if (e.partner && !partnerDex.includes(e.partner)) continue;
    if (e.item && !e.item.some(i => norm(i) === h)) continue;
    return e;
  }
  return null;
}
