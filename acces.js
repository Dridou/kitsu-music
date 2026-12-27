/** Seul le propriétaire du serveur configuré commande le bot, même si d'autres sont admins. */
export function allowed(interaction, server) {
  const owner = interaction.guild?.ownerId;
  return Boolean(owner) && interaction.guildId === server && interaction.user?.id === owner;
}
