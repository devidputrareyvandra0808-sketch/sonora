/** Playlist bawaan adalah turunan (view) dari koleksi, bukan data tersimpan terpisah. */

export const BUILTIN_PLAYLISTS = [
  { kind: 'all', iconName: 'music', name: 'All Songs', description: 'Semua lagu' },
  { kind: 'favorites', iconName: 'heart', name: 'Favorites', description: 'Lagu favorit' },
  { kind: 'recentPlayed', iconName: 'clock', name: 'Recently Played', description: 'Terakhir diputar' },
  { kind: 'mostPlayed', iconName: 'play', name: 'Most Played', description: 'Paling sering diputar' },
  { kind: 'recentAdded', iconName: 'plus', name: 'Recently Added', description: 'Baru ditambahkan' },
];

export function builtinByKind(kind) {
  return BUILTIN_PLAYLISTS.find((item) => item.kind === kind) ?? null;
}

export function tracksForBuiltin(tracks, kind) {
  const list = [...tracks];
  switch (kind) {
    case 'favorites':
      return list.filter((t) => t.isFavorite).sort((a, b) => b.addedAt - a.addedAt);
    case 'recentPlayed':
      return list.filter((t) => t.lastPlayedAt).sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
    case 'mostPlayed':
      return list.filter((t) => t.playCount > 0).sort((a, b) => (b.playCount - a.playCount) || a.title.localeCompare(b.title, 'id'));
    case 'recentAdded':
      return list.sort((a, b) => b.addedAt - a.addedAt);
    case 'all':
    default:
      return list.sort((a, b) => b.addedAt - a.addedAt);
  }
}

export function builtinRouteParam(kind) {
  return `builtin:${kind}`;
}
