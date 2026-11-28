import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Exercise application events without a browser or third-party DOM packages.
class Element {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.dataset = {};
    this.className = '';
    this.hidden = false;
    this.disabled = false;
    this.style = { setProperty(key, value) { this[key] = value; } };
    const classes = () => new Set(this.className.split(/\s+/).filter(Boolean));
    this.classList = {
      add: name => { const set = classes(); set.add(name); this.className = [...set].join(' '); },
      remove: name => { const set = classes(); set.delete(name); this.className = [...set].join(' '); },
      toggle: (name, enabled) => {
        const set = classes();
        if (enabled ?? !set.has(name)) set.add(name); else set.delete(name);
        this.className = [...set].join(' ');
      }
    };
  }
  set textContent(value) { this.children = []; this.text = String(value); }
  get textContent() { return (this.text || '') + this.children.map(child => child.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.text = ''; this.children = children; }
  setAttribute(key, value) { this.attributes.set(key, String(value)); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }
  async dispatch(type, details = {}) { for (const listener of this.listeners.get(type) || []) await listener({ target: this, ...details }); }
  async click() { if (!this.disabled) await this.dispatch('click'); }
  scrollIntoView() {}
  getBoundingClientRect() { return { width: 400 }; }
  getContext() {
    this.draws = (this.draws || 0) + 1;
    return new Proxy({}, { get: () => () => {}, set: () => true });
  }
  animate(keyframes, options) {
    let finish;
    let fail;
    const finished = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
    const animation = { keyframes, options, finished, finish, fail, cancel() { this.cancelled = true; } };
    this.lastAnimation = animation;
    return animation;
  }
  showModal() { this.open = true; }
  close() { this.open = false; void this.dispatch('close'); }
}

try {
  const root = new URL('./dist/', import.meta.url);
  const [html, app, core, dataText] = await Promise.all(['index.html', 'app.js', 'wheel-core.js', 'films.json'].map(file => readFile(new URL(file, root), 'utf8')));
  const data = JSON.parse(dataText);
  const count = data.films.length;
  const subscriptionCount = data.films.filter(film => film.availability.type === 'subscription').length;
  const roots = [];
  const ids = new Map();
  for (const match of html.matchAll(/<([a-z][\w-]*)\b([^>]*)>/gi)) {
    const element = new Element(match[1]);
    const attrs = match[2];
    element.className = attrs.match(/\bclass="([^"]*)"/)?.[1] || '';
    element.hidden = /\bhidden\b/.test(attrs);
    element.disabled = /\bdisabled\b/.test(attrs);
    for (const attr of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) element.setAttribute(attr[1], attr[2]);
    const id = attrs.match(/\bid="([^"]*)"/)?.[1];
    if (id) ids.set(id, element);
    roots.push(element);
  }
  const get = id => {
    assert.ok(ids.has(id), `Отсутствует DOM-узел ${id}`);
    return ids.get(id);
  };
  get('film-data').textContent = dataText;
  get('wheel').width = 1200; get('wheel').height = 1200;
  const query = selector => {
    const results = new Set();
    const visit = element => {
      if (element.className.split(/\s+/).includes(selector.slice(1))) results.add(element);
      element.children.forEach(visit);
    };
    roots.forEach(visit);
    return [...results];
  };
  let fontsLoaded;
  const document = {
    getElementById: get,
    createElement: tag => new Element(tag),
    createTextNode: text => { const node = new Element('text'); node.textContent = text; return node; },
    querySelectorAll: query,
    querySelector: selector => query(selector)[0],
    documentElement: new Element('html'),
    body: new Element('body'),
    fonts: { ready: new Promise(resolve => { fontsLoaded = resolve; }) }
  };
  const logs = [];
  const storage = new Map();
  let random = 0;
  let frameTime = 0;
  let frameCount = 0;
  const motionPreference = { matches: true };
  const sandbox = {
    document,
    window: { matchMedia: () => motionPreference, innerWidth: 1200, devicePixelRatio: 2 },
    location: { protocol: 'file:' },
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    crypto: { getRandomValues: buffer => { buffer[0] = random++; return buffer; } },
    console: { error: (...args) => logs.push(args) },
    requestAnimationFrame: callback => { frameCount += 1; queueMicrotask(() => { frameTime += 250; callback(frameTime); }); },
    setTimeout, clearTimeout
  };
  runInNewContext(`${core}\n${app}`, sandbox);
  await Promise.resolve(); await Promise.resolve();
  const genre = name => query('.genre-button').find(button => button.dataset.genre === name);
  const vibe = name => query('.vibe-button').find(button => button.dataset.vibe === name);
  const library = name => query('.library-button').find(button => button.dataset.library === name);

  assert.equal(get('spin').disabled, false);
  assert.equal(get('wheel').width, 800, 'Разрешение canvas не соответствует размеру на экране.');
  assert.equal(get('wheel').height, 800);
  assert.ok(!html.includes('ВОТ ЧТО ВЫПАЛО'));
  await vibe('light').click();
  assert.equal(get('pool-count').textContent, `${data.films.filter(film => film.vibes.includes('light')).length} в колесе`);
  await genre('mystery').click();
  assert.equal(get('spin').disabled, true);
  assert.equal(get('spin-center').disabled, true);
  assert.equal(get('clear-filters').hidden, false);
  await get('clear-filters').click();
  assert.equal(get('pool-count').textContent, `${count} в колесе`);
  for (const name of ['meaning', 'irony']) {
    await vibe(name).click();
    assert.equal(get('pool-count').textContent, `${data.films.filter(film => film.vibes.includes(name)).length} в колесе`);
  }
  await get('clear-filters').click();
  await library('miyazaki').click();
  assert.equal(get('pool-count').textContent, '12 в колесе');
  await genre('comedy').click();
  assert.equal(get('spin').disabled, true);
  await get('clear-filters').click();
  await library('subscription').click();
  assert.equal(get('pool-count').textContent, `${subscriptionCount} в колесе`);
  await get('clear-filters').click();

  const firstSpin = get('spin-center').click();
  assert.ok(!get('cinema').open, 'Окно открылось до остановки колеса.');
  assert.equal(get('spin').disabled, true);
  await firstSpin;
  assert.equal(get('result-title').textContent, data.films[0].title);
  assert.equal(get('cinema').open, true);
  assert.equal(get('cinema-title').textContent, data.films[0].title);
  assert.equal(get('cinema-description').textContent, data.films[0].description);
  const firstPoster = query('.cinema-poster')[0];
  assert.equal(firstPoster.src, data.films[0].poster);
  assert.equal(firstPoster.alt, `Постер фильма «${data.films[0].title}»`);
  await firstPoster.dispatch('load');
  assert.equal(firstPoster.hidden, false);
  assert.equal(get('cinema-icon').hidden, true);
  assert.equal(get('cinema-link').href, `https://www.kinopoisk.ru/film/${data.films[0].id}/`);
  await get('cinema-close').click();
  await get('mark-seen').click();
  assert.equal(get('pool-count').textContent, `${count - 1} в колесе`);
  await get('spin').click();
  assert.equal(get('result-title').textContent, data.films[2].title);
  assert.equal(get('cinema').open, true);
  assert.equal(get('cinema-title').textContent, data.films[2].title);
  const secondPoster = query('.cinema-poster')[0];
  assert.equal(secondPoster.src, data.films[2].poster);
  await secondPoster.dispatch('error');
  assert.equal(secondPoster.hidden, true);
  assert.equal(get('cinema-icon').hidden, false);
  assert.ok(logs.pop()[0].includes('Не удалось загрузить постер'));
  await firstPoster.dispatch('load');
  assert.equal(get('cinema-icon').hidden, false, 'Старый постер изменил обложку нового фильма.');
  await get('cinema-close').click();
  assert.equal(get('recent-section').hidden, false);
  await genre('mystery').click(); await vibe('puzzle').click();
  await query('.recent-card')[0].click();
  assert.equal(get('result-title').textContent, data.films[0].title);
  assert.equal(get('pool-count').textContent, `${count} в колесе`);
  assert.equal(genre('all').getAttribute('aria-pressed'), 'true');
  assert.equal(vibe('all').getAttribute('aria-pressed'), 'true');
  assert.ok(Math.abs(Number(get('wheel').style.transform.match(/rotate\(([^)]+)deg\)/)[1]) - (360 - 180 / count)) < 1e-8);

  await get('watch').click();
  assert.equal(get('cinema').open, true);
  assert.equal(get('cinema-title').textContent, data.films[0].title);
  assert.equal(get('cinema-link').href, `https://www.kinopoisk.ru/film/${data.films[0].id}/`);
  await get('cinema-close').click();
  assert.equal(get('cinema').open, false);
  assert.ok(!document.body.className.includes('dialog-open'));

  for (let index = 0; index < count; index += 1) await query('.film-seen').find(button => button.getAttribute('aria-pressed') === 'false').click();
  assert.equal(get('spin').disabled, true);
  assert.equal(get('reset').hidden, false);
  await get('reset').click();
  assert.equal(get('spin').disabled, false);
  assert.equal(get('pool-count').textContent, `${count} в колесе`);
  await get('watch').click();
  motionPreference.matches = false;
  const wheel = get('wheel');
  const drawsBeforeSpin = wheel.draws;
  const framesBeforeSpin = frameCount;
  const rotationBeforeSpin = wheel.style.transform;
  const retry = get('cinema-retry').click();
  assert.equal(get('cinema').open, false);
  assert.equal(get('spin').disabled, true);
  await new Promise(resolve => setImmediate(resolve));
  const animation = wheel.lastAnimation;
  assert.ok(animation, 'Браузерная анимация не запущена.');
  assert.equal(animation.keyframes[0].transform, rotationBeforeSpin);
  assert.equal(animation.options.duration, 5600);
  assert.equal(frameCount - framesBeforeSpin, 2, 'Покадровый цикл JavaScript остался активным.');
  assert.equal(wheel.style.transform, rotationBeforeSpin, 'JS меняет угол до завершения браузерной анимации.');
  fontsLoaded();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(wheel.draws, drawsBeforeSpin, 'Canvas перерисован во время вращения.');
  assert.equal(get('cinema').open, false, 'Результат показан до завершения браузерной анимации.');
  animation.finish();
  await retry;
  assert.equal(wheel.draws, drawsBeforeSpin + 1, 'Перерисовка после загрузки шрифта не отложена до остановки.');
  assert.equal(wheel.style.willChange, '');
  assert.equal(animation.cancelled, true, 'Временная анимация не освобождена.');
  const targetAngle = Number(animation.keyframes[1].transform.match(/rotate\(([^)]+)deg\)/)[1]);
  const finalAngle = Number(wheel.style.transform.match(/rotate\(([^)]+)deg\)/)[1]);
  assert.ok(Math.abs(finalAngle - targetAngle % 360) < 1e-8, 'После анимации колесо перескочило на другой сектор.');
  assert.equal(get('cinema').open, true);
  assert.equal(get('cinema-title').textContent, get('result-title').textContent);
  assert.equal(get('spin').disabled, false);
  assert.ok(document.body.className.includes('dialog-open'));
  await get('cinema-close').click();
  assert.ok(!document.body.className.includes('dialog-open'));
  const cancelledSpin = get('spin').click();
  await new Promise(resolve => setImmediate(resolve));
  wheel.lastAnimation.fail(new Error('Test animation cancellation'));
  await cancelledSpin;
  assert.equal(wheel.style.willChange, '');
  assert.equal(get('spin').disabled, false);
  assert.equal(get('cinema').open, false);
  assert.equal(get('error').hidden, false);
  assert.ok(logs.pop()[0].includes('Что-то пошло не так'));
  wheel.animate = undefined;
  await get('spin').click();
  assert.equal(get('cinema').open, true, 'Без Web Animations API нельзя выбрать фильм.');
  await get('cinema-close').click();
  assert.deepEqual(logs, []);

  // Force a film hidden by every filter and the seen list, then finish the native animation.
  const paterson = data.films.find(film => film.id === 954059);
  assert.ok(paterson);
  for (let index = 0; index < count; index += 1) await query('.film-seen').find(button => button.getAttribute('aria-pressed') === 'false').click();
  await library('miyazaki').click();
  await genre('horror').click();
  await vibe('puzzle').click();
  assert.equal(get('spin').disabled, true);
  wheel.animate = Element.prototype.animate;
  let contextPrevented = false;
  const randomBeforeForced = random;
  const forcedSpin = get('wheel-stage').dispatch('contextmenu', { button: 2, preventDefault: () => { contextPrevented = true; } });
  assert.equal(contextPrevented, true);
  assert.equal(get('cinema').open, false);
  assert.equal(get('pool-count').textContent, '1 в колесе');
  await new Promise(resolve => setImmediate(resolve));
  const forcedAnimation = wheel.lastAnimation;
  assert.equal(forcedAnimation.options.duration, 5600);
  await get('spin').dispatch('contextmenu', { button: 2, preventDefault() {} });
  assert.equal(wheel.lastAnimation, forcedAnimation, 'Повторный ПКМ запустил вторую прокрутку.');
  forcedAnimation.finish();
  await forcedSpin;
  assert.equal(random, randomBeforeForced, 'Специальная прокрутка расходует случайный выбор.');
  assert.equal(get('cinema-title').textContent, paterson.title);
  assert.equal(get('cinema-link').href, 'https://www.kinopoisk.ru/film/954059/');
  assert.equal(genre('all').getAttribute('aria-pressed'), 'true');
  assert.equal(vibe('all').getAttribute('aria-pressed'), 'true');
  assert.equal(library('all').getAttribute('aria-pressed'), 'true');
  const storedSeen = JSON.parse(storage.get('kino-for-two.seen.v1'));
  assert.equal(storedSeen.length, count - 1);
  assert.ok(!storedSeen.includes(paterson.id));
  await get('cinema-close').click();
  await get('reset').click();
  motionPreference.matches = true;
  await get('spin').dispatch('contextmenu', { button: 2, preventDefault() {} });
  assert.equal(get('cinema-title').textContent, paterson.title);
  const forcedFinalAngle = Number(wheel.style.transform.match(/rotate\(([^)]+)deg\)/)[1]);
  assert.equal(Math.floor(((360 - forcedFinalAngle) % 360) / (360 / count)), data.films.indexOf(paterson));
  await get('cinema-close').click();
  let keyboardContextPrevented = false;
  await get('wheel-stage').dispatch('contextmenu', { button: 0, preventDefault: () => { keyboardContextPrevented = true; } });
  assert.equal(keyboardContextPrevented, false);
  assert.equal(get('cinema').open, false);
  await get('spin').click();
  assert.equal(random, randomBeforeForced + 1, 'Обычный клик перестал выбирать случайно.');
  assert.equal(get('cinema-title').textContent, data.films[randomBeforeForced % count].title);
  await get('cinema-close').click();
  assert.deepEqual(logs, []);
  console.log('Проверены события приложения: фильтры, вращение, ПКМ с Патерсоном, просмотренные, история, указатель, экран сеанса и сброс. Браузерная отрисовка не проверяется.');
} catch (error) {
  console.error('[Проверка событий интерфейса] Проверка не пройдена.', error);
  process.exitCode = 1;
}
