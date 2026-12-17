import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder
} from "discord.js";

export function buildPlayerMessage(player) {
  const track = player.queue.current;
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle("NOVA • Now Playing")
    .setDescription(track
      ? `**[${track.info.title}](${track.info.uri || ""})**`
      : "Nothing is currently playing.")
    .addFields(
      { name: "Requested by", value: track?.requester?.toString?.() || "Unknown", inline: true },
      { name: "Duration", value: formatDuration(track?.info?.duration), inline: true },
      { name: "Volume", value: `${player.volume}%`, inline: true },
      { name: "Repeat", value: player.repeatMode.toUpperCase(), inline: true },
      { name: "Queue", value: `${player.queue.tracks.length} track(s)`, inline: true },
      { name: "Node", value: player.node?.id || "Unknown", inline: true }
    )
    .setFooter({ text: "NOVA Music • Interactive controls" })
    .setTimestamp();

  if (track?.info?.artworkUrl) embed.setThumbnail(track.info.artworkUrl);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`nova:toggle:${player.guildId}`)
      .setEmoji(player.paused ? "▶️" : "⏸️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`nova:skip:${player.guildId}`)
      .setEmoji("⏭️")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`nova:shuffle:${player.guildId}`)
      .setEmoji("🔀")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`nova:repeat:${player.guildId}`)
      .setEmoji("🔁")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`nova:stop:${player.guildId}`)
      .setEmoji("⏹️")
      .setStyle(ButtonStyle.Danger)
  );

  return { embeds: [embed], components: [row] };
}

function formatDuration(ms = 0) {
  if (!Number.isFinite(ms) || ms <= 0) return "Live";
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
