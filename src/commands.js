import {
  SlashCommandBuilder,
  EmbedBuilder
} from "discord.js";

export const commands = [
  new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check NOVA bot latency"),

  new SlashCommandBuilder()
    .setName("nodes")
    .setDescription("View Lavalink node health and live statistics"),

  new SlashCommandBuilder()
    .setName("stats")
    .setDescription("View NOVA bot and music system statistics"),

  new SlashCommandBuilder()
    .setName("volume")
    .setDescription("Set the playback volume")
    .addIntegerOption(option =>
      option.setName("level")
        .setDescription("Volume from 1 to 100")
        .setMinValue(1)
        .setMaxValue(100)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("play")
    .setDescription("Play a song or add it to the queue")
    .addStringOption(option =>
      option.setName("query")
        .setDescription("Song name or URL")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("pause")
    .setDescription("Pause the current song"),

  new SlashCommandBuilder()
    .setName("resume")
    .setDescription("Resume playback"),

  new SlashCommandBuilder()
    .setName("skip")
    .setDescription("Skip the current song"),

  new SlashCommandBuilder()
    .setName("stop")
    .setDescription("Stop playback and leave voice"),

  new SlashCommandBuilder()
    .setName("queue")
    .setDescription("Show the music queue"),

  new SlashCommandBuilder()
    .setName("nowplaying")
    .setDescription("Show the currently playing song")
];

export async function handleCommand(interaction, client) {
  if (!interaction.isChatInputCommand()) return;

  const name = interaction.commandName;

  if (name === "ping") {
    return interaction.reply({
      content: `Pong! ${client.ws.ping}ms`,
      ephemeral: true
    });
  }

  if (name === "stats") {
    const players = [...client.lavalink.players.values()];
    const active = players.filter(player => player.playing).length;
    const paused = players.filter(player => player.paused).length;
    const queued = players.reduce(
      (total, player) => total + (player.queue?.tracks?.length || 0),
      0
    );
    const memory = process.memoryUsage();
    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle("NOVA | System Statistics")
      .addFields(
        { name: "Discord", value: `**Ping:** ${client.ws.ping} ms\\n**Servers:** ${client.guilds.cache.size}`, inline: true },
        { name: "Music", value: `**Players:** ${players.length}\\n**Playing:** ${active}\\n**Paused:** ${paused}\\n**Queued:** ${queued}`, inline: true },
        { name: "Process", value: `**Uptime:** ${formatDuration(process.uptime() * 1000)}\\n**RAM:** ${formatBytes(memory.rss)}\\n**Heap:** ${formatBytes(memory.heapUsed)}`, inline: false }
      )
      .setTimestamp();
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }

  if (name === "nodes") {
    await interaction.deferReply({ ephemeral: true });

    const nodes = [...client.lavalink.nodeManager.nodes.values()];
    const players = [...client.lavalink.players.values()];

    if (!nodes.length) {
      return interaction.editReply("No Lavalink nodes are registered.");
    }

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle("NOVA | Lavalink Infrastructure")
      .setDescription("Live connection state and the latest statistics reported by each node.")
      .setTimestamp();

    for (const node of nodes) {
      const stats = node.stats;
      const assignedPlayers = players.filter(
        player => player.node?.id === node.id
      ).length;

      const status = node.connected ? "🟢 Connected" : "🔴 Disconnected";
      const ping = Number.isFinite(node.heartBeatPing)
        ? `${Math.round(node.heartBeatPing)} ms`
        : "Unavailable";

      const memoryUsed = stats?.memory?.used;
      const memoryAllocated = stats?.memory?.allocated;
      const memory = Number.isFinite(memoryUsed) && Number.isFinite(memoryAllocated)
        ? `${formatBytes(memoryUsed)} / ${formatBytes(memoryAllocated)}`
        : "Awaiting stats";

      const cpuLoad = stats?.cpu?.lavalinkLoad;
      const cpu = Number.isFinite(cpuLoad)
        ? `${(cpuLoad * 100).toFixed(1)}%`
        : "Awaiting stats";

      const uptime = Number.isFinite(stats?.uptime)
        ? formatDuration(stats.uptime)
        : "Awaiting stats";

      embed.addFields({
        name: `${node.id} — ${status}`,
        value: [
          `**Heartbeat:** ${ping}`,
          `**Players:** ${stats?.players ?? "—"} total / ${stats?.playingPlayers ?? "—"} playing`,
          `**Bot assignments:** ${assignedPlayers}`,
          `**Lavalink CPU:** ${cpu}`,
          `**Memory:** ${memory}`,
          `**Uptime:** ${uptime}`
        ].join("\n"),
        inline: false
      });
    }

    embed.setFooter({
      text: `NOVA • ${nodes.filter(node => node.connected).length}/${nodes.length} nodes connected`
    });

    return interaction.editReply({ embeds: [embed] });
  }

  if (name === "play") {
    const voice = interaction.member.voice?.channel;

    if (!voice) {
      return interaction.reply({
        content: "Join a voice channel first.",
        ephemeral: true
      });
    }

    await interaction.deferReply();

    try {
      const manager = client.lavalink;

      if (!manager.useable) {
        return interaction.editReply(
          "No Lavalink nodes are currently available."
        );
      }

      let player = manager.getPlayer(interaction.guildId);

      if (player && player.voiceChannelId !== voice.id) {
        return interaction.editReply(
          "I'm already playing in another voice channel."
        );
      }

      if (!player) {
        player = manager.createPlayer({
          guildId: interaction.guildId,
          voiceChannelId: voice.id,
          textChannelId: interaction.channelId,
          selfDeaf: true,
          volume: 100
        });

        await player.connect();
      }

      const query = interaction.options.getString("query", true);

      const result = await player.search(
        { query },
        interaction.user
      );

      if (!result.tracks?.length) {
        return interaction.editReply(
          "No tracks found for that search."
        );
      }

      const track = result.tracks[0];

      await player.queue.add(track);

      if (!player.playing) {
        await player.play();
      }

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle("Added to NOVA queue")
        .setDescription(
          `**[${track.info.title}](${track.info.uri || ""})**`
        )
        .addFields(
          {
            name: "Requested by",
            value: interaction.user.toString(),
            inline: true
          },
          {
            name: "Duration",
            value: formatDuration(track.info.duration),
            inline: true
          }
        )
        .setFooter({ text: "NOVA Music" });

      return interaction.editReply({ embeds: [embed] });

    } catch (error) {
      console.error("[PLAY]", error);
      return interaction.editReply(
        "Playback failed. Check Lavalink connectivity and logs."
      );
    }
  }

  if (name === "volume") {
    const player = client.lavalink.getPlayer(interaction.guildId);
    if (!player) {
      return interaction.reply({ content: "There is no active music player.", ephemeral: true });
    }
    const voice = interaction.member.voice?.channel;
    if (!voice || voice.id !== player.voiceChannelId) {
      return interaction.reply({ content: "Join my voice channel to change the volume.", ephemeral: true });
    }
    const level = interaction.options.getInteger("level", true);
    await player.setVolume(level);
    return interaction.reply({ content: `Playback volume set to **${level}%**.` });
  }

  const player = client.lavalink.getPlayer(interaction.guildId);

  if (!player) {
    return interaction.reply({
      content: "There is no active music player.",
      ephemeral: true
    });
  }

  if (name !== "queue" && name !== "nowplaying") {
    const voice = interaction.member.voice?.channel;

    if (!voice || voice.id !== player.voiceChannelId) {
      return interaction.reply({
        content: "Join my voice channel to control playback.",
        ephemeral: true
      });
    }
  }

  if (name === "pause") {
    await player.pause(true);
    return interaction.reply("Playback paused.");
  }

  if (name === "resume") {
    await player.pause(false);
    return interaction.reply("Playback resumed.");
  }

  if (name === "skip") {
    if (!player.queue.current) {
      return interaction.reply("Nothing is currently playing.");
    }

    await player.skip();
    return interaction.reply("Skipped the current track.");
  }

  if (name === "stop") {
    await player.destroy();
    return interaction.reply("Playback stopped. Left the voice channel.");
  }

  if (name === "nowplaying") {
    const track = player.queue.current;

    if (!track) {
      return interaction.reply("Nothing is currently playing.");
    }

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle("Now Playing")
      .setDescription(
        `**[${track.info.title}](${track.info.uri || ""})**`
      )
      .addFields({
        name: "Duration",
        value: formatDuration(track.info.duration),
        inline: true
      });

    return interaction.reply({ embeds: [embed] });
  }

  if (name === "queue") {
    const current = player.queue.current;
    const tracks = player.queue.tracks || [];

    if (!current && !tracks.length) {
      return interaction.reply("The queue is empty.");
    }

    const upcoming = tracks.slice(0, 10);

    const description = [
      current
        ? `**Now:** ${current.info.title}`
        : "",
      ...upcoming.map((track, index) =>
        `**${index + 1}.** ${track.info.title}`
      )
    ].filter(Boolean).join("\n");

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle("NOVA Music Queue")
      .setDescription(description.slice(0, 4000))
      .setFooter({
        text: `${tracks.length} upcoming track(s)`
      });

    return interaction.reply({ embeds: [embed] });
  }
}

function formatDuration(ms = 0) {
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function formatBytes(bytes = 0) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
}
