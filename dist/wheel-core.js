globalThis.KinoWheel = Object.freeze({
  filterFilms(films, { genre = 'all', vibe = 'all', library = 'all', seen = new Set() } = {}) {
    return films.filter(film => (genre === 'all' || film.genre === genre)
      && (vibe === 'all' || film.vibes?.includes(vibe))
      && (library === 'all' || (library === 'subscription' && film.availability?.type === 'subscription') || (library === 'miyazaki' && film.collection === 'miyazaki'))
      && !seen.has(film.id));
  },
  nextRotation(current, index, count) {
    if (!Number.isFinite(current) || !Number.isInteger(count) || count < 1 || !Number.isInteger(index) || index < 0 || index >= count) {
      throw new Error('Некорректные параметры колеса.');
    }
    const desired = (360 - (index + 0.5) * 360 / count + 360) % 360;
    const normalized = ((current % 360) + 360) % 360;
    return current + 360 * 6 + ((desired - normalized + 360) % 360);
  },
  randomIndex(count) {
    if (!Number.isInteger(count) || count < 1 || count > 4294967296) throw new Error('Нет фильмов для выбора.');
    const limit = Math.floor(4294967296 / count) * count;
    const buffer = new Uint32Array(1);
    do { crypto.getRandomValues(buffer); } while (buffer[0] >= limit);
    return buffer[0] % count;
  }
});
