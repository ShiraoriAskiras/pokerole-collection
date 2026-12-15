import { MODULE_ID, t } from "./storage.mjs";
import { PCBoxApp } from "./pc-app.mjs";
import { TeamMonitor } from "./monitor.mjs";
import { registerStorageSocket, isStorageActor, cleanStorageManeuvers, migrateStorageOwnership, registerGMHandler } from "./item-storage.mjs";
import { registerFolderSync, openFolderSetup, getFolderSetup, getPCPokemon, releasePokemonGM } from "./folders.mjs";
import { TeamOverview } from "./overview.mjs";
import { resetSummonNotice } from "./summon.mjs";
import { registerCaughtStamp } from "./profile.mjs";
import { registerSystemTeam, registerSystemTeamSetting } from "./system-team.mjs";
import { trainerOf } from "./trainer.mjs";
import { setting, buildLayout, placementForNew, freeSlotCount, getBoxConfigs } from "./storage.mjs";
import { HOST_ID, partKeybindings, partHandle, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pc");
const __keys = partKeybindings("pc");
const __part = partHandle("pc");

registerSystemTeam();

Hooks.once("init", () => {
  registerSystemTeamSetting();
  const rerender = () => { PCBoxApp.refresh(); TeamMonitor.refresh(); TeamOverview.refresh(); };
  TeamMonitor.openOverview = () => TeamOverview.open();

  __settings.register("summonChat", {
    name: "POKEROLE_PC.Setting.SummonChat.Name",
    hint: "POKEROLE_PC.Setting.SummonChat.Hint",
    scope: "world", config: true, type: Boolean, default: true
  });

  __settings.register("boxCount", {
    name: "POKEROLE_PC.Setting.BoxCount.Name",
    hint: "POKEROLE_PC.Setting.BoxCount.Hint",
    scope: "world", config: true, type: Number, default: 8,
    range: { min: 1, max: 32, step: 1 },
    onChange: rerender
  });
  __settings.register("folderSetup", {
    scope: "world", config: false, type: Object, default: {},
    onChange: rerender
  });
  __settings.register("syncFolders", {
    name: "POKEROLE_PC.Setting.SyncFolders.Name",
    hint: "POKEROLE_PC.Setting.SyncFolders.Hint",
    onChange: rerender,
    scope: "world", config: true, type: Boolean, default: true
  });
  __settings.register("playerHeal", {
    name: "POKEROLE_PC.Setting.PlayerHeal.Name",
    hint: "POKEROLE_PC.Setting.PlayerHeal.Hint",
    scope: "world", config: true, type: Boolean, default: false,
    onChange: rerender
  });

  __settings.register("monitorOpen", {
    scope: "client", config: false, type: Boolean, default: true
  });
  __settings.register("monitorPosition", {
    scope: "client", config: false, type: Object, default: {}
  });

  __keys.register("overview", {
    name: "POKEROLE_PC.Overview.Title",
    editable: [],
    restricted: true,
    onDown: () => { TeamOverview.open(); return true; }
  });

  __keys.register("toggleMonitor", {
    name: "POKEROLE_PC.Monitor.Toggle",
    editable: [],
    onDown: () => { TeamMonitor.toggle(); return true; }
  });

  __keys.register("open", {
    name: "POKEROLE_PC.Keybinding.Open",
    editable: [],
    onDown: () => { PCBoxApp.open(); return true; }
  });
});

Hooks.once("ready", () => {
  if (game.system.id !== "pokerole") return;
  __part.api = {
    open: options => PCBoxApp.open(options),
    toggleMonitor: () => TeamMonitor.toggle(),
    openOverview: () => TeamOverview.open(),
    setupFolders: user => openFolderSetup(typeof user === "string" ? game.users.get(user) ?? game.users.getName(user) : user),
    findPlacement,
    freeSlots,
    trainerOf
  };
  registerFolderSync();
  registerGMHandler("release", releasePokemonGM);
  registerCaughtStamp();
  registerStorageSocket();
  cleanStorageManeuvers().catch(err => console.warn(`${MODULE_ID} |`, err));
  migrateStorageOwnership().catch(err => console.warn(`${MODULE_ID} |`, err));

  for (const hook of ["createActor", "updateActor", "deleteActor", "updateUser", "createFolder", "deleteFolder", "createItem", "updateItem", "deleteItem"]) {
    Hooks.on(hook, () => { PCBoxApp.refresh(); TeamMonitor.refresh(); TeamOverview.refresh(); });
  }
  for (const hook of ["createToken", "deleteToken", "canvasReady"]) {
    Hooks.on(hook, () => { TeamMonitor.refresh(); TeamOverview.refresh(); });
  }
  Hooks.on("updateSetting", setting => {
    if (setting.key !== "core.permissions") return;
    resetSummonNotice();
    TeamMonitor.refresh();
  });
  Hooks.on("pokerolePcSummonLock", () => { TeamMonitor.refresh(); TeamOverview.refresh(); });

  if (__settings.get("monitorOpen")) TeamMonitor.open();
});

Hooks.on("renderActorDirectory", (app, html) => {
  if (game.system.id !== "pokerole") return;
  const root = html instanceof HTMLElement ? html : html[0];

  for (const actor of game.actors ?? []) {
    if (isStorageActor(actor)) root?.querySelector(`[data-entry-id="${actor.id}"]`)?.remove();
  }

  const actions = root?.querySelector(".header-actions");
  if (!actions || actions.querySelector(".pokerole-pc-buttons")) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "pokerole-pc-open";
  button.innerHTML = `<i class="fa-solid fa-box-archive"></i> ${t("OpenButton")}`;
  button.addEventListener("click", () => PCBoxApp.open());

  const monitor = document.createElement("button");
  monitor.type = "button";
  monitor.className = "pokerole-pc-monitor-toggle";
  monitor.dataset.tooltip = t("Monitor.Toggle");
  monitor.innerHTML = `<i class="fa-solid fa-users"></i>`;
  monitor.addEventListener("click", () => TeamMonitor.toggle());

  const wrap = document.createElement("div");
  wrap.className = "pokerole-pc-buttons";
  wrap.append(button, monitor);
  if (game.user.isGM) {
    const overview = document.createElement("button");
    overview.type = "button";
    overview.className = "pokerole-pc-monitor-toggle";
    overview.dataset.tooltip = t("Overview.Title");
    overview.innerHTML = `<i class="fa-solid fa-table-columns"></i>`;
    overview.addEventListener("click", () => TeamOverview.open());
    wrap.append(overview);
  }
  actions.append(wrap);
});

function currentLayout(user) {
  const s = getFolderSetup(user.id);
  const boxCount = setting("boxCount");
  return { s, boxCount, ...buildLayout(getPCPokemon(user), boxCount, s?.mode === "folders" ? s.party : null) };
}

function findPlacement(user, { preferParty = true } = {}) {
  if (!user || user.isGM) return null;
  const { s, boxCount, layout } = currentLayout(user);
  const pos = placementForNew(layout, boxCount, preferParty);
  if (!pos) return null;
  const folderId = s?.mode === "folders" ? (pos.location === "party" ? s.party : s.box) : null;
  const label = pos.location === "party"
    ? t("Placement.Party")
    : t("Placement.Box", { box: getBoxConfigs(user, boxCount)[pos.box]?.name ?? pos.box + 1 });
  return { storage: pos, folder: game.folders.get(folderId) ? folderId : null, label };
}

function freeSlots(user) {
  if (!user || user.isGM) return 0;
  const { boxCount, layout } = currentLayout(user);
  return freeSlotCount(layout, boxCount);
}
