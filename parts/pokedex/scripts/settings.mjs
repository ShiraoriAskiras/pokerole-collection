import { invalidateAccess } from "./access.mjs";
import { MODULE_ID } from "./constants.mjs";
import { PokedexApp } from "./apps/pokedex-app.mjs";
import { ScannerApp } from "./apps/scanner-app.mjs";
import { MonitorApp } from "./apps/monitor-app.mjs";
import { CustomContentApp } from "./apps/custom-content-app.mjs";
import { reloadEntries } from "./data.mjs";
import { REGIONS, regionSettingKey } from "./regions.mjs";
import { updateTokenButtons } from "./token-button.mjs";
import { HOST_ID, partSettings } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("pokedex");

export function refreshWindows() {
  if (PokedexApp.instance?.rendered) PokedexApp.instance.render();
  if (ScannerApp.instance?.rendered) ScannerApp.instance.render();
  if (MonitorApp.instance?.rendered) MonitorApp.instance.render();
}

function rebuildAndRefresh() {
  reloadEntries().then(refreshWindows).catch(err => console.error(`${MODULE_ID} | Einträge konnten nicht neu geladen werden`, err));
}

export function registerSettings() {
  __settings.registerMenu("customContent", {
    name: "POKEDEX.Custom.MenuName",
    label: "POKEDEX.Custom.MenuLabel",
    hint: "POKEDEX.Custom.MenuHint",
    icon: "fa-solid fa-dragon",
    type: CustomContentApp,
    restricted: true
  });
  __settings.register("customPacks", {
    scope: "world", config: false, type: Array, default: [], onChange: rebuildAndRefresh
  });
  __settings.register("customRegions", {
    scope: "world", config: false, type: Array, default: [], onChange: rebuildAndRefresh
  });

  __settings.register("mode", {
    name: "POKEDEX.Settings.Mode.Name",
    hint: "POKEDEX.Settings.Mode.Hint",
    scope: "world",
    config: true,
    type: String,
    default: "both",
    choices: {
      personal: "POKEDEX.Settings.Mode.Personal",
      shared: "POKEDEX.Settings.Mode.Shared",
      both: "POKEDEX.Settings.Mode.Both"
    },
    onChange: refreshWindows
  });

  __settings.register("requireItem", {
    name: "POKEDEX.Settings.RequireItem.Name",
    hint: "POKEDEX.Settings.RequireItem.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => { invalidateAccess(); Hooks.callAll("pokedexAccessChanged"); }
  });

  __settings.register("announce", {
    name: "POKEDEX.Settings.Announce.Name",
    hint: "POKEDEX.Settings.Announce.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  __settings.register("tokenScanButton", {
    name: "POKEDEX.Settings.TokenButton.Name",
    hint: "POKEDEX.Settings.TokenButton.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: () => updateTokenButtons()
  });

  __settings.register("scanCard", {
    name: "POKEDEX.Settings.ScanCard.Name",
    hint: "POKEDEX.Settings.ScanCard.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });

  __settings.register("installMacros", {
    name: "POKEDEX.Settings.InstallMacros.Name",
    hint: "POKEDEX.Settings.InstallMacros.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  __settings.register("macrosVersion", {
    scope: "world",
    config: false,
    type: Number,
    default: 0
  });

  __settings.register("monitor", {
    name: "POKEDEX.Settings.Monitor.Name",
    hint: "POKEDEX.Settings.Monitor.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: () => { refreshWindows(); ui.controls?.render({ reset: true }); }
  });

  __settings.register("monitorIconsOnly", {
    scope: "client",
    config: false,
    type: Boolean,
    default: false
  });

  __settings.register("monitorNeedsDiscovery", {
    name: "POKEDEX.Settings.MonitorNeedsDiscovery.Name",
    hint: "POKEDEX.Settings.MonitorNeedsDiscovery.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: refreshWindows
  });

  __settings.register("suggestCaught", {
    name: "POKEDEX.Settings.SuggestCaught.Name",
    hint: "POKEDEX.Settings.SuggestCaught.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });

  for (const region of REGIONS) {
    __settings.register(regionSettingKey(region.id), {
      name: `POKEDEX.Settings.Regions.${region.id}`,
      hint: "POKEDEX.Settings.Regions.Hint",
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      onChange: refreshWindows
    });
  }

  __settings.register("playerReset", {
    name: "POKEDEX.Settings.PlayerReset.Name",
    hint: "POKEDEX.Settings.PlayerReset.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: refreshWindows
  });

  __settings.register("shared", {
    scope: "world",
    config: false,
    type: Object,
    default: {},
    onChange: refreshWindows
  });
}
