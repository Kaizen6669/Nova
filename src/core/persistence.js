import "dotenv/config";
import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";

const dataDir = process.env.NOVA_DATA_DIR || "./data";
const dataFile = path.join(dataDir, "nova-state.json");
let writeChain = Promise.resolve();

async function readState() {
  try {
    const raw = await fs.readFile(dataFile, "utf8");
    const parsed = JSON.parse(raw);
    return {
      queues: parsed.queues && typeof parsed.queues === "object" ? parsed.queues : {},
      players: parsed.players && typeof parsed.players === "object" ? parsed.players : {},
      nodeSessions: parsed.nodeSessions && typeof parsed.nodeSessions === "object" ? parsed.nodeSessions : {}
    };
  } catch (error) {
    if (error.code === "ENOENT") return { queues: {}, players: {}, nodeSessions: {} };
    console.error("[PERSISTENCE] Could not read state file:", error);
    return { queues: {}, players: {}, nodeSessions: {} };
  }
}

async function mutateState(mutator) {
  const operation = writeChain.then(async () => {
    await fs.mkdir(dataDir, { recursive: true });
    const state = await readState();
    await mutator(state);
    const tempFile = dataFile + ".tmp";
    await fs.writeFile(tempFile, JSON.stringify(state), "utf8");
    await fs.rename(tempFile, dataFile);
  });
  writeChain = operation.catch(error => {
    console.error("[PERSISTENCE] State write failed:", error);
  });
  return operation;
}

class PersistentQueueStore {
  async get(guildId) {
    const state = await readState();
    return state.queues[guildId];
  }

  async set(guildId, value) {
    await mutateState(state => { state.queues[guildId] = value; });
    return true;
  }

  async delete(guildId) {
    await mutateState(state => { delete state.queues[guildId]; });
    return true;
  }

  stringify(value) {
    return value;
  }

  parse(value) {
    return typeof value === "string" ? JSON.parse(value) : value;
  }
}

export const queueStore = new PersistentQueueStore();

export async function savePlayerMeta(player) {
  if (!player?.guildId || !player.voiceChannelId) return;
  const metadata = {
    guildId: player.guildId,
    voiceChannelId: player.voiceChannelId,
    textChannelId: player.textChannelId,
    nodeId: player.node?.id,
    volume: player.volume,
    repeatMode: player.repeatMode,
    selfDeaf: player.options?.selfDeaf ?? true,
    selfMute: player.options?.selfMute ?? false,
    applyVolumeAsFilter: player.options?.applyVolumeAsFilter ?? false,
    instaUpdateFiltersFix: player.options?.instaUpdateFiltersFix ?? false,
    vcRegion: player.options?.vcRegion ?? null,
    updatedAt: Date.now()
  };
  await mutateState(state => { state.players[player.guildId] = metadata; });
}

export async function getPlayerMeta(guildId) {
  const state = await readState();
  return state.players[guildId] || null;
}

export async function deletePlayerMeta(guildId) {
  await mutateState(state => { delete state.players[guildId]; });
}

export async function deleteGuildState(guildId) {
  await mutateState(state => {
    delete state.players[guildId];
    delete state.queues[guildId];
  });
}

export function getSavedNodeSessionSync(nodeId) {
  try {
    const parsed = JSON.parse(readFileSync(dataFile, "utf8"));
    return parsed.nodeSessions?.[nodeId] || undefined;
  } catch {
    return undefined;
  }
}

export async function saveNodeSession(nodeId, sessionId) {
  if (!nodeId || !sessionId) return;
  await mutateState(state => { state.nodeSessions[nodeId] = sessionId; });
}
