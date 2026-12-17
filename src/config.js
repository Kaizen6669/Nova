import { getSavedNodeSessionSync } from "./core/persistence.js";

import "dotenv/config";

const required = [
  "DISCORD_TOKEN",
  "DISCORD_CLIENT_ID",
  "LAVALINK_PRIMARY_HOST",
  "LAVALINK_PRIMARY_PASSWORD",
  "LAVALINK_SECONDARY_HOST",
  "LAVALINK_SECONDARY_PASSWORD"
];

const missing = required.filter(key => !process.env[key]);

if (missing.length) {
  throw new Error(
    `Missing environment variables: ${missing.join(", ")}`
  );
}

export const config = {
  discord: {
    token: process.env.DISCORD_TOKEN,
    clientId: process.env.DISCORD_CLIENT_ID,
    guildId: process.env.DISCORD_GUILD_ID || null
  },

  lavalink: {
    nodes: [
      {
        id: "NOVA-PRIMARY",
        sessionId: getSavedNodeSessionSync("NOVA-PRIMARY"),
        host: process.env.LAVALINK_PRIMARY_HOST,
        port: Number(process.env.LAVALINK_PRIMARY_PORT || 2333),
        authorization: process.env.LAVALINK_PRIMARY_PASSWORD,
        secure: false,
        retryAmount: 10,
        retryDelay: 5000
      },
      {
        id: "NOVA-SECONDARY",
        sessionId: getSavedNodeSessionSync("NOVA-SECONDARY"),
        host: process.env.LAVALINK_SECONDARY_HOST,
        port: Number(process.env.LAVALINK_SECONDARY_PORT || 2333),
        authorization: process.env.LAVALINK_SECONDARY_PASSWORD,
        secure: false,
        retryAmount: 10,
        retryDelay: 5000
      }
    ]
  }
};
