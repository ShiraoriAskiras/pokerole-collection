import { MODULE_ID, getRules, ballForItem, ballsOf } from "./rules.mjs";
import { registerSettings } from "./settings.mjs";
import { openThrowDialog, throwBall } from "./throw.mjs";
import { registerResolver } from "./resolve.mjs";
import { renderCatchCard } from "./card.mjs";
import { HOST_ID, partKeybindings, partHandle, partSettings, partHandleById } from "../../../scripts/merged/shared.mjs";
const __settings = partSettings("catch");
const __keys = partKeybindings("catch");
const __part = partHandle("catch");

Hooks.once("init", () => {
  registerSettings();

  __keys.register("throw", {
    name: "POKECATCH.Keybinding.Throw",
    editable: [],
    onDown: () => { openThrowDialog(); return true; }
  });
});

Hooks.once("ready", () => {
  if (game.system.id !== "pokerole") return;
  __part.api = {
    open: options => openThrowDialog(options),
    throwBall,
    getRules,
    ballForItem,
    ballsOf
  };
  registerResolver();
});

Hooks.on("getSceneControlButtons", controls => {
  const group = controls.tokens;
  if (!group) return;
  const allowed = game.user.isGM || __settings.get("playersMayThrow");
  group.tools.pokeroleCatch = {
    name: "pokeroleCatch",
    order: 110,
    title: "POKECATCH.Controls.Throw",
    icon: "pkc-icon-ball",
    visible: allowed,
    button: true,
    onChange: () => openThrowDialog()
  };
});

Hooks.on("renderChatMessageHTML", (message, html) => renderCatchCard(message, html));
