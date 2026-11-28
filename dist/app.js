(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const state = { data: null, genre: 'all', vibe: 'all', library: 'all', pool: [], seen: new Set(), selected: null, recent: [], rotation: 0, spinning: false, sound: false, audio: null };
  const vibes = [
    { id: 'all', title: 'Как пойдёт', icon: '✳', hint: 'Без предпочтений. Посмотрим, что выпадет.' },
    { id: 'light', title: 'Полегче', icon: '☀', hint: 'Уют, юмор и приключения. Самые грустные истории пока отложим.' },
    { id: 'wonder', title: 'Удивиться', icon: '✧', hint: 'Необычные миры, магия и немного чувства «вау».' },
    { id: 'puzzle', title: 'Загадка', icon: '◇', hint: 'Попробуем угадать, что происходит. Можно строить теории вслух.' },
    { id: 'meaning', title: 'Подумать', icon: '◈', hint: 'Личность, сознание и странное устройство мира. Есть медленные и тяжёлые истории.' },
    { id: 'irony', title: 'С иронией', icon: '⌁', hint: 'Нелепые люди, сложная дружба и горький юмор. Иногда смешно и неловко одновременно.' }
  ];
  const storageKey = 'kino-for-two.seen.v1';
  let posterRequest = 0;
  let wheelDrawPending = false;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const genreById = id => state.data.genres.find(genre => genre.id === id);
  const filmUrl = film => `https://www.kinopoisk.ru/film/${film.id}/`;
  const accessLabel = film => film.availability.type === 'owned' ? 'Куплено' : 'Яндекс Плюс';

  function reportError(message, error) {
    console.error(`[Просто кино] ${message}`, error);
    $('error').textContent = message;
    $('error').hidden = false;
  }

  function listen(element, event, handler) {
    element.addEventListener(event, async e => {
      try { await handler(e); }
      catch (error) { reportError('Что-то пошло не так. Попробуйте ещё раз.', error); }
    });
  }

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function validateData(data) {
    if (!data || !Array.isArray(data.films) || !data.films.length || !Array.isArray(data.genres) || !data.genres.length) throw new Error('В JSON нет списка фильмов или жанров.');
    const genres = new Set(data.genres.map(genre => genre.id));
    const ids = new Set();
    for (const genre of data.genres) {
      if (!genre.id || !genre.name || !genre.icon || !/^#[0-9a-f]{6}$/i.test(genre.color) || !/^#[0-9a-f]{6}$/i.test(genre.background)) throw new Error('Некорректные настройки жанра.');
    }
    for (const film of data.films) {
      if (!Number.isSafeInteger(film.id) || film.id <= 0 || ids.has(film.id) || !genres.has(film.genre) || typeof film.title !== 'string' || !film.title || typeof film.description !== 'string' || !Number.isInteger(film.year) || !Array.isArray(film.vibes) || film.vibes.some(vibe => !vibes.some(option => option.id === vibe && vibe !== 'all'))) throw new Error('Некорректная запись фильма в JSON.');
      ids.add(film.id);
      if (!film.availability || !['owned', 'subscription'].includes(film.availability.type) || !/^\d{4}-\d{2}-\d{2}$/.test(film.availability.checkedAt) || !film.availability.sourceUrl?.startsWith('https://www.kinopoisk.ru/')) throw new Error(`Не указан подтверждённый способ просмотра: ${film.title}`);
      if (film.poster !== undefined && (typeof film.poster !== 'string' || !/^posters\/\d+\.jpg$/.test(film.poster))) throw new Error(`Некорректный путь к постеру: ${film.title}`);
    }
    return data;
  }

  async function loadData() {
    if (location.protocol === 'file:') return validateData(JSON.parse($('film-data').textContent));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch('films.json', { signal: controller.signal });
      if (!response.ok) throw new Error(`Не удалось загрузить films.json: HTTP ${response.status}`);
      return validateData(await response.json());
    } catch (error) {
      console.error('[Просто кино] Не удалось загрузить JSON, используем встроенную копию.', error);
      return validateData(JSON.parse($('film-data').textContent));
    } finally { clearTimeout(timeout); }
  }

  function readSeen() {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (!Array.isArray(stored)) throw new Error('Список просмотренных имеет неверный формат.');
      state.seen = new Set(stored.filter(id => state.data.films.some(film => film.id === id)));
    } catch (error) { console.error('[Просто кино] Не удалось прочитать просмотренные фильмы. Продолжаем без истории.', error); }
  }

  function saveSeen() {
    try { localStorage.setItem(storageKey, JSON.stringify([...state.seen])); }
    catch (error) { console.error('[Просто кино] История недоступна для сохранения. Выбор сохранится до закрытия страницы.', error); }
  }

  function setTheme(genreId) {
    const genre = genreById(genreId);
    document.documentElement.style.setProperty('--accent', genre?.color || '#f3c678');
    document.documentElement.style.setProperty('--theme', genre?.background || '#29231e');
  }

  function renderGenres() {
    $('genres').replaceChildren();
    const genres = [{ id: 'all', name: 'Любое', color: '#f3c678' }, ...state.data.genres];
    genres.forEach(genre => {
      const button = makeElement('button', 'genre-button');
      button.type = 'button';
      button.dataset.genre = genre.id;
      button.style.setProperty('--genre-color', genre.color);
      if (genre.id !== 'all') button.append(makeElement('span', 'genre-dot'));
      button.append(document.createTextNode(genre.name));
      button.setAttribute('aria-pressed', String(state.genre === genre.id));
      listen(button, 'click', () => {
        if (state.spinning) return;
        state.genre = genre.id;
        setTheme(genre.id);
        refreshPool();
      });
      $('genres').append(button);
    });
    $('wheel-legend').replaceChildren(...state.data.genres.map(genre => {
      const item = makeElement('span', 'legend-item');
      item.style.setProperty('--genre-color', genre.color);
      item.append(makeElement('i'), document.createTextNode(genre.name));
      return item;
    }));
  }

  function renderVibes() {
    $('vibes').replaceChildren(...vibes.map(vibe => {
      const button = makeElement('button', 'vibe-button');
      button.type = 'button';
      button.dataset.vibe = vibe.id;
      button.setAttribute('aria-pressed', String(state.vibe === vibe.id));
      const icon = makeElement('span', 'vibe-icon', vibe.icon);
      icon.setAttribute('aria-hidden', 'true');
      button.append(icon, document.createTextNode(vibe.title));
      listen(button, 'click', () => {
        if (state.spinning) return;
        state.vibe = vibe.id;
        refreshPool();
      });
      return button;
    }));
  }

  function renderLibrary() {
    const options = [
      { id: 'all', title: 'Всё доступное', count: state.data.films.length },
      { id: 'subscription', title: 'Не Миядзаки', count: state.data.films.filter(film => film.availability.type === 'subscription').length },
      { id: 'miyazaki', title: 'Миядзаки', count: state.data.films.filter(film => film.collection === 'miyazaki').length }
    ];
    $('library').replaceChildren(...options.map(option => {
      const button = makeElement('button', 'library-button');
      button.type = 'button';
      button.dataset.library = option.id;
      button.setAttribute('aria-pressed', String(state.library === option.id));
      button.append(document.createTextNode(option.title), makeElement('span', 'library-count', option.count));
      listen(button, 'click', () => {
        if (state.spinning) return;
        state.library = option.id;
        refreshPool();
      });
      return button;
    }));
  }

  function drawWheel() {
    if (state.spinning) { wheelDrawPending = true; return; }
    wheelDrawPending = false;
    const canvas = $('wheel');
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.min(1200, Math.max(320, Math.round(canvas.getBoundingClientRect().width * pixelRatio)));
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Браузер не поддерживает рисование колеса.');
    const width = 1200;
    const height = 1200;
    ctx.setTransform(size / width, 0, 0, size / height, 0, 0);
    const radius = width / 2;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(radius, radius);
    const count = state.pool.length;
    if (!count) {
      ctx.fillStyle = '#332b38';
      ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d6c2d0'; ctx.font = '26px Arial'; ctx.textAlign = 'center';
      ctx.fillText('Здесь пока нет вариантов', 0, -190);
      ctx.fillText('Попробуйте другой фильтр', 0, 210);
      ctx.restore();
      return;
    }
    const arc = Math.PI * 2 / count;
    state.pool.forEach((film, index) => {
      const start = -Math.PI / 2 + index * arc;
      const genre = genreById(film.genre);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, radius, start, start + arc); ctx.closePath();
      ctx.fillStyle = genre.color; ctx.fill();
      ctx.fillStyle = index % 2 === 0 ? '#120d1324' : '#120d130b'; ctx.fill();
      ctx.strokeStyle = '#231a2638'; ctx.lineWidth = 2; ctx.stroke();
      ctx.save();
      ctx.rotate(start + arc / 2);
      ctx.beginPath(); ctx.arc(radius - 25, 0, 4, 0, Math.PI * 2); ctx.fillStyle = '#261e2a88'; ctx.fill();
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#261e2a';
      ctx.font = `${count > 15 ? 23 : 29}px "Golos Text", Arial, sans-serif`;
      ctx.fillText(film.shortTitle || film.title, radius - 48, 0, radius - 185);
      ctx.restore();
    });
    ctx.beginPath(); ctx.arc(0, 0, radius - 17, 0, Math.PI * 2); ctx.strokeStyle = '#261e2a2a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    canvas.setAttribute('aria-label', `Колесо выбора: ${count} фильмов. Полный список доступен в подборке ниже.`);
  }

  function refreshPool() {
    state.pool = KinoWheel.filterFilms(state.data.films, { genre: state.genre, vibe: state.vibe, library: state.library, seen: state.seen });
    state.rotation = 0;
    $('wheel').style.transform = 'rotate(0deg)';
    drawWheel();
    updateControls();
    renderCollection();
  }

  function updateControls() {
    $('spin').disabled = state.spinning || state.pool.length === 0;
    $('spin-center').disabled = $('spin').disabled;
    $('watch').disabled = state.spinning;
    $('spin-label').textContent = state.spinning ? 'Колесо крутится…' : state.pool.length ? (state.selected ? 'Крутить ещё раз' : 'Выбрать фильм') : 'Пока нет вариантов';
    $('pool-count').textContent = `${state.pool.length} в колесе`;
    $('wheel-counter').textContent = `${state.pool.length} В КОЛЕСЕ`;
    $('wheel-status').textContent = state.spinning ? 'Интересно, что выпадет…' : state.pool.length ? 'У каждого сектора одинаковый шанс.' : 'Смените фильтры или верните просмотренные фильмы.';
    $('vibe-hint').textContent = vibes.find(vibe => vibe.id === state.vibe).hint;
    $('clear-filters').hidden = state.genre === 'all' && state.vibe === 'all' && state.library === 'all';
    $('clear-filters').disabled = state.spinning;
    document.body.classList.toggle('spinning', state.spinning);
    document.querySelectorAll('.library-button').forEach(button => {
      button.disabled = state.spinning;
      button.setAttribute('aria-pressed', String(button.dataset.library === state.library));
    });
    document.querySelectorAll('.vibe-button').forEach(button => {
      button.disabled = state.spinning;
      button.setAttribute('aria-pressed', String(button.dataset.vibe === state.vibe));
    });
    document.querySelectorAll('.genre-button').forEach(button => {
      button.disabled = state.spinning;
      button.setAttribute('aria-pressed', String(button.dataset.genre === state.genre));
    });
    $('mark-seen').disabled = state.spinning || !state.selected || state.seen.has(state.selected.id);
    $('mark-seen').textContent = state.selected && state.seen.has(state.selected.id) ? 'Убрали из колеса ✓' : 'Уже смотрели';
    $('reset').hidden = state.seen.size === 0;
    $('reset').disabled = state.spinning;
    $('seen-count').textContent = `(${state.seen.size})`;
    document.querySelectorAll('.film-seen').forEach(button => { button.disabled = state.spinning; });
    document.querySelectorAll('.recent-card').forEach(button => { button.disabled = state.spinning; });
  }

  function includeFilmInPool(film) {
    if (state.genre !== 'all' && state.genre !== film.genre) state.genre = 'all';
    if (state.vibe !== 'all' && !film.vibes.includes(state.vibe)) state.vibe = 'all';
    if ((state.library === 'subscription' && film.availability.type !== 'subscription') || (state.library === 'miyazaki' && film.collection !== 'miyazaki')) state.library = 'all';
    if (state.seen.delete(film.id)) saveSeen();
    refreshPool();
  }

  function renderRecent() {
    const films = state.recent.filter(film => film.id !== state.selected?.id).slice(0, 3);
    $('recent-section').hidden = films.length === 0;
    $('recent-list').replaceChildren(...films.map(film => {
      const genre = genreById(film.genre);
      const button = makeElement('button', 'recent-card');
      button.type = 'button';
      button.style.setProperty('--genre-color', genre.color);
      const icon = makeElement('span', 'recent-icon', genre.icon);
      icon.setAttribute('aria-hidden', 'true');
      const text = makeElement('span', 'recent-info');
      text.append(makeElement('strong', '', film.title), makeElement('small', '', `${film.year} · ${genre.name}`));
      button.append(icon, text, makeElement('span', 'recent-return', 'Вернуть'));
      listen(button, 'click', () => {
        if (state.spinning) return;
        includeFilmInPool(film);
        const index = state.pool.findIndex(candidate => candidate.id === film.id);
        state.rotation = (360 - (index + 0.5) * 360 / state.pool.length + 360) % 360;
        $('wheel').style.transform = `rotate(${state.rotation}deg)`;
        showFilm(film, false);
        updateControls();
      });
      return button;
    }));
  }

  function toggleSeen(film) {
    if (state.spinning) return;
    if (state.seen.has(film.id)) state.seen.delete(film.id);
    else state.seen.add(film.id);
    saveSeen();
    refreshPool();
  }

  function renderCollection() {
    $('film-list').replaceChildren(...state.data.films.map(film => {
      const genre = genreById(film.genre);
      const seen = state.seen.has(film.id);
      const item = makeElement('article', `film-item${seen ? ' seen' : ''}`);
      item.style.setProperty('--genre-color', genre.color);
      const symbol = makeElement('span', 'film-symbol', genre.icon);
      symbol.setAttribute('aria-hidden', 'true');
      const info = makeElement('div', 'film-info');
      const link = makeElement('a', '', film.title);
      link.href = filmUrl(film); link.target = '_blank'; link.rel = 'noopener noreferrer';
      info.append(link, makeElement('small', '', `${film.year} · ${genre.name}`), makeElement('span', `access-badge ${film.availability.type}`, accessLabel(film)));
      const button = makeElement('button', 'film-seen', seen ? '✓' : '+');
      button.type = 'button'; button.disabled = state.spinning;
      button.setAttribute('aria-pressed', String(seen));
      button.setAttribute('aria-label', `${seen ? 'Вернуть в колесо' : 'Отметить просмотренным'}: ${film.title}`);
      listen(button, 'click', () => toggleSeen(film));
      item.append(symbol, info, button);
      return item;
    }));
    document.querySelector('.collection-number').textContent = state.data.films.length;
  }

  async function enableAudio() {
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw new Error('Web Audio недоступен.');
      if (!state.audio) state.audio = new Audio();
      if (state.audio.state === 'suspended') await state.audio.resume();
      state.sound = true;
    } catch (error) {
      state.sound = false;
      console.error('[Просто кино] Не удалось включить звук. Колесо продолжит работать.', error);
      reportError('Звук недоступен в этом браузере. Колесо работает без него.', error);
    }
  }

  function playTone(frequency = 470, duration = 0.025, volume = 0.025) {
    if (!state.sound || !state.audio || state.audio.state !== 'running') return;
    try {
      const osc = state.audio.createOscillator();
      const gain = state.audio.createGain();
      const now = state.audio.currentTime;
      osc.type = 'sine'; osc.frequency.value = frequency;
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain); gain.connect(state.audio.destination);
      osc.start(now); osc.stop(now + duration);
      osc.onended = () => { osc.disconnect(); gain.disconnect(); };
    } catch (error) {
      console.error('[Просто кино] Не удалось воспроизвести звук вращения.', error);
      state.sound = false;
      updateSoundButton();
    }
  }

  function startSpinSound(duration) {
    let timer;
    let elapsed = 0;
    function tick() {
      if (!state.spinning || !state.sound || elapsed >= duration) return;
      const progress = elapsed / duration;
      playTone(450 + progress * 230);
      const delay = 90 + 240 * progress ** 2;
      elapsed += delay;
      timer = setTimeout(tick, delay);
    }
    if (state.sound) tick();
    return () => clearTimeout(timer);
  }

  async function animateWheel(target) {
    const canvas = $('wheel');
    const from = state.rotation;
    const finalRotation = ((target % 360) + 360) % 360;
    const finish = () => {
      state.rotation = finalRotation;
      canvas.style.transform = `rotate(${finalRotation}deg)`;
    };
    if (reducedMotion.matches || typeof canvas.animate !== 'function') {
      finish();
      return;
    }
    const duration = 5600;
    let animation;
    let stopSound = () => {};
    canvas.style.willChange = 'transform';
    try {
      // Give the browser one paint to prepare the wheel's compositor layer.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      animation = canvas.animate([
        { transform: `rotate(${from}deg)` },
        { transform: `rotate(${target}deg)` }
      ], { duration, easing: 'cubic-bezier(0.16, 0.55, 0.25, 1)', fill: 'forwards' });
      stopSound = startSpinSound(duration);
      await animation.finished;
      finish();
    } finally {
      stopSound();
      animation?.cancel();
      canvas.style.willChange = '';
    }
  }

  function celebrate(genre) {
    if (reducedMotion.matches) return;
    $('confetti').replaceChildren();
    for (let index = 0; index < 32; index += 1) {
      const piece = makeElement('i', 'confetti-piece');
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = index % 3 ? genre.color : '#f7dfb0';
      piece.style.setProperty('--drift', `${Math.random() * 220 - 110}px`);
      piece.style.animationDelay = `${Math.random() * 0.5}s`;
      $('confetti').append(piece);
    }
    setTimeout(() => $('confetti').replaceChildren(), 3500);
  }

  function showFilm(film, withCelebration = true) {
    const genre = genreById(film.genre);
    state.selected = film;
    state.recent = [film, ...state.recent.filter(previous => previous.id !== film.id)].slice(0, 4);
    setTheme(film.genre);
    $('result-label').textContent = 'МОЖЕТ, ПОСМОТРИМ ЭТО?';
    $('result-title').textContent = film.title;
    $('result-description').textContent = film.description;
    $('result-meta').textContent = `${film.year} · ${genre.name} · ${accessLabel(film)}`;
    $('result-meta').hidden = false;
    $('ticket-icon').textContent = genre.icon;
    $('ticket-art').style.color = genre.color;
    $('kp-link').href = filmUrl(film);
    $('ticket-actions').hidden = false;
    $('ticket').classList.remove('revealed');
    void $('ticket').offsetWidth;
    $('ticket').classList.add('revealed');
    renderRecent();
    if (withCelebration) {
      celebrate(genre);
      playTone(740, 0.3, 0.035);
    }
    if (!withCelebration && window.innerWidth < 761) $('ticket').scrollIntoView({ behavior: reducedMotion.matches ? 'instant' : 'smooth', block: 'center' });
  }

  function renderPoster(film) {
    const request = ++posterRequest;
    const fallback = $('cinema-icon');
    fallback.hidden = false;
    $('cinema-art').replaceChildren(fallback);
    if (!film.poster) return;
    const poster = makeElement('img', 'cinema-poster');
    poster.alt = `Постер фильма «${film.title}»`;
    poster.width = 360;
    poster.height = 540;
    poster.decoding = 'async';
    poster.hidden = true;
    listen(poster, 'load', () => {
      if (request !== posterRequest) return;
      poster.hidden = false;
      fallback.hidden = true;
    });
    listen(poster, 'error', () => {
      if (request !== posterRequest) return;
      poster.hidden = true;
      fallback.hidden = false;
      console.error('[Просто кино] Не удалось загрузить постер. Показываем символ жанра.', film.title);
    });
    $('cinema-art').append(poster);
    poster.src = film.poster;
  }

  function openChoice() {
    if (!state.selected || state.spinning) return;
    const film = state.selected;
    const genre = genreById(film.genre);
    $('cinema-title').textContent = film.title;
    $('cinema-meta').textContent = `${film.year} · ${genre.name} · ${accessLabel(film)}`;
    $('cinema-description').textContent = film.description;
    $('cinema-icon').textContent = genre.icon;
    renderPoster(film);
    $('cinema-link').href = filmUrl(film);
    if (!$('cinema').open) $('cinema').showModal();
    document.body.classList.add('dialog-open');
  }

  async function spin(forcedFilmId = null) {
    if (state.spinning) return;
    const forcedFilm = forcedFilmId === null ? null : state.data.films.find(film => film.id === forcedFilmId);
    if (forcedFilmId !== null && !forcedFilm) throw new Error(`Не найден фильм для специальной прокрутки: ${forcedFilmId}`);
    if (forcedFilm && !state.pool.some(film => film.id === forcedFilm.id)) includeFilmInPool(forcedFilm);
    if (!state.pool.length) return;
    $('error').hidden = true;
    state.spinning = true;
    updateControls();
    try {
      const index = forcedFilm ? state.pool.findIndex(film => film.id === forcedFilm.id) : KinoWheel.randomIndex(state.pool.length);
      const film = state.pool[index];
      const target = KinoWheel.nextRotation(state.rotation, index, state.pool.length);
      await animateWheel(target);
      showFilm(film);
    } finally {
      state.spinning = false;
      if (wheelDrawPending) drawWheel();
      updateControls();
    }
    openChoice();
  }

  async function spinPaterson(event) {
    if (event.button !== 2) return;
    event.preventDefault();
    await spin(954059);
  }

  function updateSoundButton() {
    $('sound').setAttribute('aria-pressed', String(state.sound));
    $('sound').setAttribute('aria-label', state.sound ? 'Выключить звук' : 'Включить звук');
    $('sound-label').textContent = state.sound ? 'Звук вкл.' : 'Звук выкл.';
  }

  async function init() {
    try {
      state.data = await loadData();
      readSeen();
      renderGenres();
      renderVibes();
      renderLibrary();
      refreshPool();
      listen($('spin'), 'click', () => spin());
      listen($('spin-center'), 'click', () => spin());
      listen($('spin'), 'contextmenu', spinPaterson);
      listen($('wheel-stage'), 'contextmenu', spinPaterson);
      listen($('clear-filters'), 'click', () => {
        if (state.spinning) return;
        state.genre = 'all'; state.vibe = 'all'; state.library = 'all';
        setTheme('all'); refreshPool();
      });
      listen($('watch'), 'click', openChoice);
      listen($('cinema-close'), 'click', () => $('cinema').close());
      listen($('cinema-retry'), 'click', async () => {
        if (state.spinning || !state.pool.length) return;
        $('cinema').close();
        await spin();
      });
      listen($('cinema'), 'close', () => {
        if (!$('cinema').open) document.body.classList.remove('dialog-open');
      });
      listen($('sound'), 'click', async () => {
        if (state.sound) state.sound = false;
        else await enableAudio();
        updateSoundButton();
        playTone();
      });
      listen($('mark-seen'), 'click', () => { if (state.selected) toggleSeen(state.selected); });
      listen($('reset'), 'click', () => {
        if (state.spinning) return;
        state.seen.clear(); saveSeen(); refreshPool();
      });
      listen($('collection-toggle'), 'click', () => {
        const expanded = $('collection-toggle').getAttribute('aria-expanded') !== 'true';
        $('collection-toggle').setAttribute('aria-expanded', String(expanded));
        $('film-list').hidden = !expanded;
        $('collection-sign').textContent = expanded ? '−' : '+';
      });
      if (document.fonts) document.fonts.ready.then(drawWheel).catch(error => console.error('[Просто кино] Не удалось обновить шрифт колеса.', error));
      if (typeof ResizeObserver === 'function') {
        const observer = new ResizeObserver(() => {
          try { drawWheel(); }
          catch (error) { reportError('Не удалось подстроить колесо под размер экрана.', error); }
        });
        observer.observe($('wheel-stage'));
      }
    } catch (error) {
      $('spin-label').textContent = 'Не удалось загрузить фильмы';
      $('spin').disabled = true;
      reportError('Не удалось подготовить рулетку. Проверьте файлы страницы и обновите её.', error);
    }
  }

  init();
})();
