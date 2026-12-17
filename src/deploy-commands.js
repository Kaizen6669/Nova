import "dotenv/config";

import { REST, Routes } from "discord.js";
import { commands } from "./commands.js";

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const guildId = process.env.DISCORD_GUILD_ID;

if (!token || !clientId) {
  throw new Error("Missing Discord token or application ID in .env");
}

const rest = new REST({ version: "10" }).setToken(token);

async function deploy() {
  try {
    console.log("[NOVA] Deploying slash commands...");

    const body = commands.map(command => command.toJSON());

    if (guildId) {
      await rest.put(
        Routes.applicationGuildCommands(clientId, guildId),
        { body }
      );

      console.log(`[NOVA] ${body.length} guild commands deployed.`);
    } else {
      await rest.put(
        Routes.applicationCommands(clientId),
        { body }
      );

      console.log(`[NOVA] ${body.length} global commands deployed.`);
    }
  } catch (error) {
    console.error("[DEPLOY ERROR]", error);
    process.exitCode = 1;
  }
}

deploy();
