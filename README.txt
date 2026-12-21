Pokérole – Collection
by Shiraori Askiras · Foundry VTT V13–V14 · Pokérole system 0.6.8+ · English / German

PC storage, Pokédex, catching and trading Pokémon.

Support my work: https://ko-fi.com/shiraori_askiras

INSTALL
Paste this manifest URL into Foundry (Add-on Modules → Install Module):
https://github.com/ShiraoriAskiras/pokerole-collection/releases/latest/download/module.json

PC STORAGE
- Every player gets a game-style PC: a party of up to 6 Pokémon plus boxes
  with 30 slots. Open it with the "Open PC" button in the Actors sidebar.
- Drag & drop between party and boxes, rename boxes, choose wallpapers.
- Party monitor with HP and Will; drag a Pokémon from it onto the scene.
- Optional actor folders per player, kept in sync with the PC.
- Item storage: a personal one per player plus shared storages.
- GM: drop any Pokémon onto a player's PC to hand it over.

POKÉDEX
- Target Pokémon tokens and press "Scan" (token controls) to unlock entries.
- Personal and/or group Pokédex, region and type filters, caught markers.
- By default, players need a Pokédex item on their trainer to use it
  (can be switched off in the settings).
- Export/import progress, custom Pokémon and regions for the GM.

CATCHING (rulebook p. 98–99, 122)
- Target a wild Pokémon and use the Poké Ball button in the token controls.
- Throw roll (Dexterity/Strength + Throw), seal roll with bonus successes for
  half HP, 1 HP and status ailments; required successes by rank.
- Broken balls on critical failures, special balls (Dusk, Quick, Heavy …).
- Caught Pokémon get Happiness 2 / Loyalty 1, go into the party or a box and
  are marked as caught in the Pokédex.
- A GM must be online.

TRADING
- Players trade Pokémon through a trading machine ("Trade Pokémon" button in
  the Actors sidebar), optionally with Pokédollars. Gifts are possible too.
- Happiness and Loyalty −1 for traded Pokémon (rulebook), original trainer is
  recorded, trade evolutions are announced.
- A GM must be online.

MACROS
game.modules.get("pokerole-collection").api  (PC functions, .pokedex, .catch, .trade)
