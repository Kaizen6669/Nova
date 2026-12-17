# NOVA

Discord music bot powered by Lavalink v4 and `lavalink-client`.

## Features

- Multi-node Lavalink setup with bounded automatic player migration.
- Lavalink node health and NOVA process statistics.
- Interactive now-playing controls.
- Queue controls: shuffle, remove, clear, repeat, and volume.
- Persistent queue and player metadata storage.
- Lavalink session resumption after short bot interruptions, when the Lavalink session remains available.

## Commands

`/play`, `/pause`, `/resume`, `/skip`, `/stop`, `/queue`, `/nowplaying`, `/volume`, `/shuffle`, `/remove`, `/clear`, `/loop`, `/nodes`, `/stats`, `/ping`.

## Persistent storage on Railway

Create and mount a Railway Volume on the NOVA-BOT service at:

```
/data
```

Set this service variable:

```
NOVA_DATA_DIR=/data
```

Without a mounted persistent volume, the state file may be lost when Railway replaces the container. The bot writes `nova-state.json` in this directory. Do not commit this runtime data file.

## Lavalink session recovery

NOVA enables Lavalink session resuming for six minutes and stores each node session ID alongside player metadata and queue state. After a bot restart inside that session window, the bot can recreate its player objects and restore queue/player state when Lavalink reports the session as resumed.

A full Lavalink node restart, an expired session window, or missing persistent volume cannot guarantee restoration of the previous live track. The saved queue data remains available for application-level recovery, but automatic replay after an expired Lavalink session is not enabled.

## Deploy

Install dependencies with `npm ci`, configure the environment variables from `.env.example`, register commands with `npm run deploy`, then start with `npm start`.

GitHub Actions validates JavaScript syntax on Node.js 24.
