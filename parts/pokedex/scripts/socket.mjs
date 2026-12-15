import { SOCKET } from "./constants.mjs";
import * as Data from "./data.mjs";
import { HOST_ID, partSocket } from "../../../scripts/merged/shared.mjs";
const __socket = partSocket("pokedex");

const pending = new Map();
const isActiveGM = () => !!game.users.activeGM?.isSelf;

export function registerSocket() {
  __socket.on(onMessage);
}

async function onMessage(msg) {
  switch (msg?.type) {
    case "resolveRequest": {
      if (!isActiveGM()) return;
      const tokenDoc = game.scenes.get(msg.sceneId)?.tokens.get(msg.tokenId);
      __socket.emit({
        type: "resolveResponse",
        reqId: msg.reqId,
        userId: msg.userId,
        ...Data.describeActor(tokenDoc?.actor)
      });
      return;
    }
    case "resolveResponse": {
      if (msg.userId === game.user.id) pending.get(msg.reqId)?.(msg);
      return;
    }
  }
}

export function requestResolve(tokenDoc) {
  return new Promise(resolve => {
    const reqId = foundry.utils.randomID();
    const timer = setTimeout(() => {
      pending.delete(reqId);
      resolve({ found: false });
    }, 5000);
    pending.set(reqId, res => {
      clearTimeout(timer);
      pending.delete(reqId);
      resolve(res);
    });
    __socket.emit({
      type: "resolveRequest",
      reqId,
      userId: game.user.id,
      sceneId: tokenDoc.parent?.id,
      tokenId: tokenDoc.id
    });
  });
}
