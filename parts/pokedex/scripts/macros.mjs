import { MODULE_ID } from "./constants.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

const t = key => game.i18n.localize(key);
const MACRO_VERSION = 3;
const PACK_NAME = "pokedex-macros";
const API = `game.modules.get("${HOST_ID}").api.pokedex`;

function macroDefinitions() {
  return [
    { key: "open", name: t("POKEDEX.Macros.Open"), img: "systems/pokerole/images/items/pokedex.png", command: `${API}.open();` },
    { key: "scan", name: t("POKEDEX.Macros.Scan"), img: "icons/svg/eye.svg", command: `${API}.scan();` },
    { key: "scanner", name: t("POKEDEX.Macros.Scanner"), img: "icons/svg/target.svg", command: `${API}.openScanner();` },
    { key: "monitor", name: t("POKEDEX.Macros.Monitor"), img: "icons/svg/shield.svg", command: `${API}.openMonitor();` },
    { key: "monitorAdd", name: t("POKEDEX.Macros.MonitorAdd"), img: "icons/svg/upgrade.svg", command: `${API}.monitorAddTargets();` }
  ];
}

export async function installMacros() {
  if (!game.user.isGM) return false;
  try {
    let pack = game.packs.get(`world.${PACK_NAME}`);
    if (!pack) {
      const Collection = foundry.documents.collections?.CompendiumCollection ?? CompendiumCollection;
      pack = await Collection.createCompendium({ label: t("POKEDEX.Macros.PackLabel"), name: PACK_NAME, type: "Macro" });
    }
    const existing = await pack.getDocuments();
    for (const def of macroDefinitions()) {
      const data = { name: def.name, type: "script", img: def.img, command: def.command, flags: { [HOST_ID]: { macro: def.key } } };
      const current = existing.find(d => (d.getFlag(HOST_ID, "macro") ?? d.flags?.["pokerole-pokedex"]?.macro) === def.key);
      if (current) await current.update(data);
      else await CONFIG.Macro.documentClass.create(data, { pack: pack.collection });
    }
    await __settings.set("macrosVersion", MACRO_VERSION);
    ui.notifications.info(t("POKEDEX.Macros.Installed"));
    return true;
  } catch (err) {
    console.error(`${MODULE_ID} | Makro-Kompendium konnte nicht angelegt werden`, err);
    ui.notifications.warn(t("POKEDEX.Macros.Failed"));
    return false;
  }
}

export async function ensureMacroPack() {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
  if (!__settings.get("installMacros")) return;
  if (__settings.get("macrosVersion") >= MACRO_VERSION) return;
  await installMacros();
}
