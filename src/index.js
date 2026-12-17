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

nodeManager.on("create", node => {
  console.log(`[NODE CREATED] ${node.id}`);
});

nodeManager.on("connect", node => {
  console.log(`[NODE ONLINE] ${node.id}`);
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

nodeManager.on("resumed", (node, payload, players) => {
  // The library exposes resumed player data here. This log is
  // diagnostic only; player restoration is not claimed or performed.
  console.log(
    `[NODE SESSION RESUMED] ${node.id} | returned players: ${Array.isArray(players) ? players.length : "unknown"}`
  );
  if (payload?.sessionId) {
    console.log(`[NODE SESSION] ${node.id} session resumed.`);
  }
});

// PLAYER / MIGRATION EVENTS
client.lavalink.on("playerCreate", player => {
  console.log(
    `[PLAYER CREATED] guild=${player.guildId} node=${player.node?.id ?? "unassigned"}`
  );
});

client.lavalink.on("playerMove", (player, oldChannelId, newChannelId) => {
  console.log(
    `[PLAYER VOICE MOVE] guild=${player.guildId} ${oldChannelId} -> ${newChannelId}`
  );
});

client.lavalink.on("playerSocketClose", (player, payload) => {
  console.warn(
    `[PLAYER SOCKET CLOSED] guild=${player.guildId} node=${player.node?.id ?? "unknown"}`,
    payload
  );
});

client.lavalink.on("playerDestroy", (player, reason) => {
  console.log(
    `[PLAYER DESTROYED] guild=${player.guildId} node=${player.node?.id ?? "unknown"} reason=${reason ?? "not provided"}`
  );
});

// MUSIC EVENTS
client.lavalink.on("trackStart", (player, track) => {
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
