// Server parts beyond the city: accounts, then minigame rooms as later slices add them.
export async function registerRooms(game) {
  await import('./accounts.mjs');
  await import('./demo.mjs');
  await import('./games.mjs');
  const { RunRoom } = await import('./run-room.mjs');
  game.define('run', RunRoom).filterBy(['mode']);
  await import('./achievements.mjs');
  const { TraitRoom } = await import('./trait-room.mjs');
  game.define('trait', TraitRoom).filterBy(['mode']);
  const { WarsRoom } = await import('./wars-room.mjs');
  game.define('wars', WarsRoom).filterBy(['mode']);
  await import('./social.mjs');
  await import('./admin.mjs');
  await import('./share.mjs');
  await import('./gallery.mjs');
  await import('./blocks.mjs');
  return game;
}
