import "dotenv/config";

import {
  Client,
  GatewayIntentBits,
  Events,
  ActivityType
} from "discord.js";

import { LavalinkManager } from "lavalink-client";
import { config } from "./config.js";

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
    debugOptions: {
      noAudio: false,
      logCustomSearches: false
    }
  }
});

// Lavalink node connection
client.lavalink.on("create", node => {
  console.log(`[LAVALINK] ${node.id} connected`);
});

client.lavalink.on("error", (node, error) => {
  console.error(`[LAVALINK] ${node.id} error:`, error);
});

client.lavalink.on("debug", (event, data) => {
  if (process.env.LOG_LEVEL === "debug") {
    console.log(`[LAVALINK DEBUG] ${event}`, data);
  }
});

// Music events
client.lavalink.on("trackStart", (player, track) => {
  console.log(
    `[MUSIC] Playing: ${track.info.title} | Guild: ${player.guildId}`
  );
});

client.lavalink.on("trackError", (player, track, payload) => {
  console.error(
    `[MUSIC] Track error: ${track?.info?.title}`,
    payload
  );
});

client.lavalink.on("trackStuck", (player, track, payload) => {
  console.error(
    `[MUSIC] Track stuck: ${track?.info?.title}`,
    payload
  );
});

client.lavalink.on("queueEnd", player => {
  console.log(`[MUSIC] Queue ended: ${player.guildId}`);
});

// Discord voice updates -> Lavalink
client.on("raw", data => {
  client.lavalink.sendRawData(data);
});

// Discord ready
client.once(Events.ClientReady, async readyClient => {
  console.log("--------------------------------");
  console.log("          NOVA MUSIC");
  console.log("--------------------------------");

  console.log(`[BOT] Logged in as ${readyClient.user.tag}`);
  console.log(`[BOT] Guilds: ${readyClient.guilds.cache.size}`);

  readyClient.user.setPresence({
    activities: [
      {
        name: "Premium Music Experience",
        type: ActivityType.Listening
      }
    ],
    status: "online"
  });

  client.lavalink.init(readyClient.user);
});

// Discord errors
client.on(Events.Error, error => {
  console.error("[DISCORD ERROR]", error);
});

process.on("unhandledRejection", error => {
  console.error("[UNHANDLED REJECTION]", error);
});

process.on("uncaughtException", error => {
  console.error("[UNCAUGHT EXCEPTION]", error);
});

// Login
console.log("[NOVA] Starting bot...");

client.login(config.discord.token).catch(error => {
  console.error("[NOVA] Login failed:", error);
  process.exit(1);
});

import { handleCommand } from "./commands.js";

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
