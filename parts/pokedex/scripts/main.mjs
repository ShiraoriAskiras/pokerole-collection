import { MODULE_ID } from "./constants.mjs";
import { registerSettings, refreshWindows } from "./settings.mjs";
import { registerSocket } from "./socket.mjs";
import { loadEntries, reloadEntries, isEntrySource, migrateLegacyKeys, findEntry, getPersonal, setPersonalCaught, currentPlace } from "./data.mjs";
import { scan } from "./scan.mjs";
import { registerCatchSuggestions } from "./catch.mjs";
import { registerTokenButton } from "./token-button.mjs";
import { renderScanCard } from "./card.mjs";
import { installMacros, ensureMacroPack } from "./macros.mjs";
import { offerLegacyBase } from "./transfer.mjs";
import { PokedexApp } from "./apps/pokedex-app.mjs";
import { ScannerApp } from "./apps/scanner-app.mjs";
import { MonitorApp } from "./apps/monitor-app.mjs";
import { monitorEnabled, pinEntry, addTargets } from "./monitor.mjs";
import { hasPokedex, checkPokedex } from "./access.mjs";
import { updateTokenButtons } from "./token-button.mjs";
import { HOST_ID, partKeybindings, partHandle, partHandleById } from "../../../scripts/merged/shared.mjs";
const __keys = partKeybindings("pokedex");
const __part = partHandle("pokedex");

Hooks.once("init", () => {
  registerSettings();

  __part.api = {
    open: opts => PokedexApp.open(opts),
    scan,
    openScanner: () => ScannerApp.open(),
    openMonitor: () => openMonitor(),
    monitorPin: key => pinEntry(key),
    monitorAddTargets: () => addTargets(),
    installMacros,
    hasPokedex,
    markCaught,
    isCaught
  };

  __keys.register("scan", {
    name: "POKEDEX.Keybinding.Scan",
    editable: [],
    onDown: () => { scan(); return true; }
  });
  __keys.register("monitor", {
    name: "POKEDEX.Keybinding.Monitor",
    editable: [],
    onDown: () => { openMonitor(); return true; }
  });
  __keys.register("open", {
    name: "POKEDEX.Keybinding.Open",
    editable: [],
    onDown: () => { PokedexApp.open(); return true; }
  });
});

const reloadFromPack = foundry.utils.debounce(() => {
  reloadEntries()
    .then(() => migrateLegacyKeys())
    .then(() => refreshWindows())
    .catch(err => console.error(`${MODULE_ID} |`, err));
}, 300);

for (const ev of ["createActor", "updateActor", "deleteActor"]) {
  Hooks.on(ev, (actor) => { if (game.ready && isEntrySource(actor?.pack)) reloadFromPack(); });
}

Hooks.once("ready", () => {
  registerSocket();
  registerCatchSuggestions();
  registerTokenButton();
  ensureMacroPack();
  loadEntries()
    .then(() => migrateLegacyKeys())
    .then(moved => { if (moved) console.log(`${MODULE_ID} | ${moved} Einträge auf sprachunabhängige Schlüssel umgestellt`); })
    .then(() => offerLegacyBase())
    .catch(err => console.error(`${MODULE_ID} | Compendium konnte nicht geladen werden`, err));
});

async function markCaught(species, { user = game.user, place = null } = {}) {
  if (!user || (!game.user.isGM && user.id !== game.user.id)) return false;
  await loadEntries();
  const entry = findEntry(species);
  if (!entry) return false;
  if (getPersonal(user)[entry.key]?.caught) return "already";
  await setPersonalCaught(entry.key, true, { create: true, place: place ?? currentPlace(), user });
  refreshWindows();
  return "new";
}

async function isCaught(species, user = game.user) {
  await loadEntries();
  const entry = findEntry(species);
  return !!(entry && getPersonal(user)[entry.key]?.caught);
}

function openMonitor() {
  if (!monitorEnabled()) {
    ui.notifications.warn(game.i18n.localize("POKEDEX.Monitor.Disabled"));
    return null;
  }
  if (!checkPokedex()) return null;
  return MonitorApp.open();
}

Hooks.on("getSceneControlButtons", controls => {
  const group = controls.tokens;
  if (!group) return;
  group.tools.pokedexScanner = {
    name: "pokedexScanner",
    order: 100,
    title: "POKEDEX.Controls.Scanner",
    icon: "fa-solid fa-magnifying-glass",
    visible: hasPokedex(),
    button: true,
    onChange: () => ScannerApp.open()
  };
  group.tools.pokedexOpen = {
    name: "pokedexOpen",
    order: 101,
    title: "POKEDEX.Controls.Open",
    icon: "pdx-icon-pokedex",
    visible: hasPokedex(),
    button: true,
    onChange: () => PokedexApp.open()
  };
  group.tools.pokedexMonitor = {
    name: "pokedexMonitor",
    order: 102,
    title: "POKEDEX.Controls.Monitor",
    icon: "fa-solid fa-shield-halved",
    visible: monitorEnabled() && hasPokedex(),
    button: true,
    onChange: () => openMonitor()
  };
});

Hooks.on("updateUser", (user, changes) => {
  if (changes.flags?.[HOST_ID]) refreshWindows();
  if (user.isSelf && "character" in changes) refreshAccess();
});

let lastAccess = null;
const refreshAccess = foundry.utils.debounce(() => {
  if (!game.ready || game.user.isGM) return;
  const now = hasPokedex();
  if (now === lastAccess) return;
  lastAccess = now;
  ui.controls?.render({ reset: true });
  updateTokenButtons();
  if (!now) {
    for (const app of [PokedexApp.instance, ScannerApp.instance, MonitorApp.instance]) {
      if (app?.rendered) app.close();
    }
  }
}, 100);

Hooks.once("ready", () => { lastAccess = hasPokedex(); });
Hooks.on("pokedexAccessChanged", () => { lastAccess = null; refreshAccess(); });
for (const ev of ["createItem", "updateItem", "deleteItem"]) {
  Hooks.on(ev, item => { if (item.parent?.documentName === "Actor") refreshAccess(); });
}
Hooks.on("updateActor", (actor, changes) => { if ("ownership" in changes) refreshAccess(); });

const refreshScanner = foundry.utils.debounce(() => {
  if (ScannerApp.instance?.rendered) ScannerApp.instance.render();
}, 100);
Hooks.on("targetToken", refreshScanner);
Hooks.on("controlToken", refreshScanner);

Hooks.on("renderChatMessageHTML", (message, html) => {
  renderScanCard(message, html);
  for (const el of html.querySelectorAll(".pdx-chat")) {
    el.textContent = `🔍 ${game.i18n.format("POKEDEX.Chat.Discovered", { user: el.dataset.user, name: el.dataset.name })}`;
  }
});
