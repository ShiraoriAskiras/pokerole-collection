export function typeInfo(id) {
  const own = `POKEDEX.Types.${id}`;
  const cap = id.charAt(0).toUpperCase() + id.slice(1);
  const system = `POKEROLE.Type${cap}`;
  let label = cap;
  if (game.i18n.has(own)) label = game.i18n.localize(own);
  else if (game.i18n.has(system)) label = game.i18n.localize(system);
  const image = (globalThis.CONFIG?.POKEROLE ?? game.pokerole?.config)?.typeMatchups?.[id]?.image;
  return { id, label, icon: image || `systems/pokerole/images/types/${id}.svg` };
}
