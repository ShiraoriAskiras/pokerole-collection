import { MODULE_ID } from "./constants.mjs";
import { typeInfo } from "./types.mjs";

const t = key => game.i18n.localize(key);
const MATCHUP_GROUPS = ["tripleWeak", "doubleWeak", "weak", "resist", "doubleResist", "tripleResist", "immune"];

export function buildMatchups(entry) {
  const api = game.pokerole?.APIdb;
  if (!api?.pokemonMatchup) return [];
  let result;
  try {
    result = api.pokemonMatchup({
      system: {
        type1: entry.types[0] ?? "none",
        type2: entry.types[1] ?? "none",
        type3: entry.types[2] ?? "none",
        hasThirdType: entry.types.length > 2
      }
    });
  } catch (err) {
    console.warn(`${MODULE_ID} | Typ-Matchups nicht verfügbar`, err);
    return [];
  }
  return MATCHUP_GROUPS
    .filter(id => result?.[id]?.length)
    .map(id => ({ id, label: t(`POKEDEX.Matchup.${id}`), short: t(`POKEDEX.Monitor.Short.${id}`), types: result[id].map(typeInfo) }));
}
