import "dotenv/config";

import {
  Client,
  GatewayIntentBits,
  Events,
  ActivityType
} from "discord.js";

import { LavalinkManager } from "lavalink-client";
import { config } from "./config.js";
import { handleCommand } from "./commands.js";
import { queueStore, savePlayerMeta, getPlayerMeta, deleteGuildState, deletePlayerMeta, saveNodeSession } from "./core/persistence.js";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

client.lavalink = new LavalinkManager({
  nodes: config.lavalink.nodes,

  sendToShard: (guildId, payload) => {
    const guild = client.guilds.cache.get(guildId);
    guild?.shard?.send(payload);
  },

  client: {
    id: config.discord.clientId,
    username: "NOVA"
  },

  // Keep the library's built-in migration. Do not add a competing
  // manual migration loop; autoMove handles node-loss migration.
  autoSkip: true,
  autoMove: true,
  autoSkipOnResolveError: true,
  catchLifeCycleRejections: true,

  // Lavalink-client 2.11.2 validates the manager-level queueStore
  // interface. Keep the same adapter in queueOptions for QueueSaver.
  queueStore,

  queueOptions: {
    queueStore,
    maxPreviousTracks: 25
  },

  playerOptions: {
    defaultSearchPlatform: "ytmsearch",
    volumeDecrementer: 0.75,

    onDisconnect: {
      autoReconnect: true,
      destroyPlayer: false
    },

    onEmptyQueue: {
      destroyAfterMs: 30000
    }
  },

  advancedOptions: {
    enableDebugEvents: true,
    // Bound concurrent migrations so a node outage does not flood
    // the surviving Lavalink node with player restore requests.
    playerMigration: {
      concurrency: 3,
      perTargetConcurrency: 2,
      backpressureDelayMs: 100
    },
    debugOptions: {
      noAudio: false,
      logCustomSearches: false
    }
  }
});

// NODE MANAGER EVENTS
const nodeManager = client.lavalink.nodeManager;
const playerSaveTimers = new Map();

function schedulePlayerSave(player) {
  if (!player?.guildId) return;
  const existing = playerSaveTimers.get(player.guildId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    playerSaveTimers.delete(player.guildId);
    savePlayerMeta(player).catch(error => console.error('[PLAYER SAVE ERROR]', error));
  }, 1200);
  timer.unref?.();
  playerSaveTimers.set(player.guildId, timer);
}

nodeManager.on("create", node => {
  console.log(`[NODE CREATED] ${node.id}`);
});

const nodeResumeGenerations = new Map();

function waitForCurrentReadyPacket(node, isCurrentConnection, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      nodeManager.off("raw", onRaw);
      nodeManager.off("disconnect", onDisconnect);
    };

    const finish = (error, sessionId) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(sessionId);
    };

    const onRaw = (eventNode, payload) => {
      if (eventNode !== node) return;
      if (!isCurrentConnection()) {
        finish(new Error("A newer connection superseded this session-resume attempt."));
        return;
      }
      if (payload?.op !== "ready" || typeof payload.sessionId !== "string") return;
      finish(null, payload.sessionId);
    };

    const onDisconnect = disconnectedNode => {
      if (disconnectedNode === node) {
        finish(new Error("Node disconnected before its ready packet arrived."));
      }
    };

    const timer = setTimeout(() => {
      finish(new Error(`Timed out waiting ${timeoutMs}ms for the current connection's ready packet.`));
    }, timeoutMs);

    nodeManager.on("raw", onRaw);
    nodeManager.on("disconnect", onDisconnect);

    if (!node.connected) {
      finish(new Error("Node disconnected before ready-packet wait began."));
    } else if (!isCurrentConnection()) {
      finish(new Error("A newer connection superseded this session-resume attempt."));
    }
  });
}

async function enableNodeSessionResume(node, generation) {
  const isCurrentConnection = () => nodeResumeGenerations.get(node.id) === generation;

  try {
    // Each connect event gets its own generation. A reconnect supersedes the
    // old waiter instead of being blocked by a task from the previous socket.
    const readySessionId = await waitForCurrentReadyPacket(node, isCurrentConnection);

    if (!isCurrentConnection() || !node.connected || node.sessionId !== readySessionId) {
      throw new Error("Node connection changed while processing its ready packet.");
    }

    await node.updateSession(true, 360);

    if (!isCurrentConnection() || !node.connected || node.sessionId !== readySessionId) {
      throw new Error("Node connection changed while enabling session resumption.");
    }

    // Persist the exact session ID used for the PATCH request.
    await saveNodeSession(node.id, readySessionId);
    console.log(`[NODE RESUME ENABLED] ${node.id} | session=${readySessionId}`);
  } catch (error) {
    if (isCurrentConnection()) {
      console.error(`[NODE RESUME ENABLE ERROR] ${node.id}: ${error.message}`);
    } else {
      console.log(`[NODE RESUME SUPERSEDED] ${node.id}: ${error.message}`);
    }
  }
}

nodeManager.on("connect", node => {
  const generation = (nodeResumeGenerations.get(node.id) || 0) + 1;
  nodeResumeGenerations.set(node.id, generation);
  console.log(`[NODE ONLINE] ${node.id}`);
  void enableNodeSessionResume(node, generation);
});

nodeManager.on("disconnect", (node, reason) => {
  console.error(`[NODE OFFLINE] ${node.id}`, reason);
  const affectedPlayers = [...client.lavalink.players.values()]
    .filter(player => player.node?.id === node.id);

  console.warn(
    `[NODE IMPACT] ${node.id}: ${affectedPlayers.length} player(s) were assigned to this node at disconnect.`
  );
});

nodeManager.on("reconnecting", node => {
  console.warn(`[NODE RECONNECTING] ${node.id}`);
});

nodeManager.on("reconnectinprogress", node => {
  console.warn(`[NODE RECONNECT STARTED] ${node.id}`);
});

nodeManager.on("error", (node, error, payload) => {
  console.error(`[NODE ERROR] ${node.id}`, error);
  if (payload) console.error("[NODE ERROR PAYLOAD]", payload);
});

nodeManager.on("resumed", async (node, payload, fetchedPlayers) => {
  if (!Array.isArray(fetchedPlayers)) {
    console.error(`[NODE RESUME] ${node.id} returned an invalid player list.`);
    return;
  }

  console.log(`[NODE SESSION RESUMED] ${node.id} | restoring ${fetchedPlayers.length} player(s)`);

  for (const data of fetchedPlayers) {
    try {
      const saved = await getPlayerMeta(data.guildId);
      if (!saved || !data.state?.connected) {
        await deletePlayerMeta(data.guildId);
        console.warn(`[NODE RESUME] Skipped disconnected or unsaved player: ${data.guildId}`);
        continue;
      }

      const player = client.lavalink.createPlayer({
        guildId: data.guildId,
        voiceChannelId: saved.voiceChannelId,
        textChannelId: saved.textChannelId,
        selfDeaf: saved.selfDeaf ?? true,
        selfMute: saved.selfMute ?? false,
        volume: client.lavalink.options.playerOptions?.volumeDecrementer
          ? Math.round(data.volume / client.lavalink.options.playerOptions.volumeDecrementer)
          : data.volume,
        node: node.id,
        applyVolumeAsFilter: saved.applyVolumeAsFilter,
        instaUpdateFiltersFix: saved.instaUpdateFiltersFix,
        vcRegion: saved.vcRegion
      });

      await player.connect();
      await player.queue.utils.sync(true, false).catch(error => {
        console.error(`[QUEUE RESTORE ERROR] guild=${data.guildId}`, error);
      });

      if (data.track) {
        player.queue.current = client.lavalink.utils.buildTrack(
          data.track,
          player.queue.current?.requester || client.user
        );
      }

      if (data.filters) player.filterManager.data = data.filters;
      player.lastPosition = data.state.position || 0;
      player.lastPositionChange = Date.now();
      player.ping.lavalink = data.state.ping || 0;
      player.paused = Boolean(data.paused);
      player.repeatMode = saved.repeatMode || 'off';
      player.playing = !player.paused && Boolean(data.track);

      await savePlayerMeta(player);
      console.log(`[NODE RESUME SUCCESS] guild=${data.guildId} node=${node.id}`);
    } catch (error) {
      console.error(`[NODE RESUME FAILED] guild=${data.guildId} node=${node.id}`, error);
    }
  }
});

// PLAYER / MIGRATION EVENTS
client.lavalink.on("playerCreate", player => {
  schedulePlayerSave(player);
  console.log(
    `[PLAYER CREATED] guild=${player.guildId} node=${player.node?.id ?? "unassigned"}`
  );
});

client.lavalink.on("playerMove", (player, oldChannelId, newChannelId) => {
  schedulePlayerSave(player);
  console.log(
    `[PLAYER VOICE MOVE] guild=${player.guildId} ${oldChannelId} -> ${newChannelId}`
  );
});

client.lavalink.on("playerSocketClosed", (player, payload) => {
  console.warn(
    `[PLAYER SOCKET CLOSED] guild=${player.guildId} node=${player.node?.id ?? "unknown"}`,
    payload
  );
});

client.lavalink.on("playerDestroy", (player, reason) => {
  deleteGuildState(player.guildId).catch(error => console.error("[PLAYER STATE DELETE ERROR]", error));
  console.log(
    `[PLAYER DESTROYED] guild=${player.guildId} node=${player.node?.id ?? "unknown"} reason=${reason ?? "not provided"}`
  );
});

// MUSIC EVENTS
client.lavalink.on("playerUpdate", (_oldPlayer, player) => {
  savePlayerMeta(player).catch(error => console.error("[PLAYER SAVE ERROR]", error));
});

client.lavalink.on("trackStart", (player, track) => {
  savePlayerMeta(player).catch(error => console.error("[PLAYER SAVE ERROR]", error));
  console.log(
    `[MUSIC] Playing: ${track.info.title} | guild=${player.guildId} | node=${player.node?.id ?? "unknown"}`
  );
});

client.lavalink.on("trackError", (player, track, payload) => {
  console.error(
    `[MUSIC ERROR] guild=${player.guildId} node=${player.node?.id ?? "unknown"} track=${track?.info?.title ?? "unknown"}`,
    payload
  );
});

client.lavalink.on("trackStuck", (player, track, payload) => {
  console.error(
    `[MUSIC STUCK] guild=${player.guildId} node=${player.node?.id ?? "unknown"} track=${track?.info?.title ?? "unknown"}`,
    payload
  );
});

client.lavalink.on("queueEnd", player => {
  console.log(`[MUSIC] Queue ended: ${player.guildId}`);
});

// REQUIRED DISCORD VOICE DATA
client.on("raw", data => {
  client.lavalink.sendRawData(data);
});

// DISCORD READY
client.once(Events.ClientReady, async readyClient => {
  console.log("================================");
  console.log("          NOVA MUSIC");
  console.log("================================");

  console.log(`[BOT] Logged in: ${readyClient.user.tag}`);
  console.log(`[BOT] Guilds: ${readyClient.guilds.cache.size}`);

  readyClient.user.setPresence({
    activities: [{
      name: "Premium Music Experience",
      type: ActivityType.Listening
    }],
    status: "online"
  });

  try {
    await client.lavalink.init({ ...readyClient.user });
    console.log("[NOVA] Lavalink manager initialized.");
  } catch (error) {
    console.error("[LAVALINK INIT ERROR]", error);
  }
});

// INTERACTIONS
client.on(Events.InteractionCreate, async interaction => {
  try {
    await handleCommand(interaction, client);
  } catch (error) {
    console.error("[INTERACTION ERROR]", error);

    const response = {
      content: "An unexpected error occurred.",
      ephemeral: true
    };

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(response).catch(() => {});
    } else {
      await interaction.reply(response).catch(() => {});
    }
  }
});

// ERROR HANDLING
client.on(Events.Error, error => {
  console.error("[DISCORD ERROR]", error);
});

process.on("unhandledRejection", error => {
  console.error("[UNHANDLED REJECTION]", error);
});

process.on("uncaughtException", error => {
  console.error("[UNCAUGHT EXCEPTION]", error);
});

// START
console.log("[NOVA] Starting bot...");

client.login(config.discord.token).catch(error => {
  console.error("[NOVA LOGIN ERROR]", error);
  process.exit(1);
});
