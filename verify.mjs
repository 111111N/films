import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

try {
  const root = new URL('./dist/', import.meta.url);
  const [html, app, core, rawData] = await Promise.all(['index.html', 'app.js', 'wheel-core.js', 'films.json'].map(file => readFile(new URL(file, root), 'utf8')));
  const data = JSON.parse(rawData);
  const posters = await Promise.all(data.films.map(film => {
    assert.match(film.poster, /^posters\/\d+\.jpg$/);
    assert.equal(film.posterSourceUrl, `https://st.kp.yandex.net/images/film_iphone/iphone360_${film.id}.jpg`);
    return readFile(new URL(film.poster, root));
  }));
  for (const poster of posters) {
    assert.ok(poster.length > 4000, 'Постер отсутствует или слишком мал.');
    assert.equal(poster.readUInt16BE(0), 0xffd8, 'Вместо JPEG сохранён другой ответ сервера.');
  }
  const count = data.films.length;
  const subscriptionCount = data.films.filter(film => film.availability.type === 'subscription').length;
  assert.ok(count > 30, 'В расширенном колесе должно быть больше 30 фильмов.');
  assert.equal(new Set(data.films.map(film => film.id)).size, count);
  assert.equal(new Set(data.genres.map(genre => genre.id)).size, data.genres.length);
  assert.ok(!data.films.some(film => /Патруль времени|Банши Инишерина|Убийство священного оленя/.test(film.title)));
  for (const id of [42664, 42782, 46225, 44386, 44720, 43104, 44168, 43869, 77263, 77264, 46701, 43976, 42827]) {
    assert.ok(!data.films.some(film => film.id === id), `Не убран прежний популярный фильм ${id}`);
  }
  for (const genre of data.genres) assert.ok(data.films.some(film => film.genre === genre.id));
  const miyazakiIds = [8234, 8240, 1846, 8221, 2428, 8229, 441, 370, 49684, 261127, 693969, 1071383];
  const miyazaki = data.films.filter(film => film.collection === 'miyazaki');
  assert.deepEqual(miyazaki.map(film => film.id).sort((a, b) => a - b), miyazakiIds.sort((a, b) => a - b));
  assert.ok(miyazaki.every(film => film.availability.type === 'owned' && film.director === 'Хаяо Миядзаки'));
  assert.equal(subscriptionCount, count - miyazakiIds.length);
  for (const film of data.films) {
    assert.ok(['subscription', 'owned'].includes(film.availability.type));
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(film.availability.checkedAt));
    assert.ok(film.availability.checkedAt <= data.checkedAt);
    if (film.availability.type === 'subscription') {
      const source = new URL(film.availability.sourceUrl);
      assert.equal(source.hostname, 'www.kinopoisk.ru');
      assert.equal(data.curation.subscriptionMinYear, 2010);
      assert.ok(film.year >= data.curation.subscriptionMinYear, `В Плюсе остался старый фильм: ${film.title} (${film.year})`);
      if (film.availability.basis === 'official-public-subscription-catalog') {
        assert.ok(['basic-kinopoisk', 'ANY'].includes(source.searchParams.get('ss_subscription')));
      } else if (film.availability.basis === 'official-public-subscription-article') {
        assert.match(source.pathname, /^\/media\/article\/\d+\/$/);
        assert.match(film.availability.evidence, /на Кинопоиске в Плюсе/);
        assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(film.availability.publishedAt));
        assert.ok(film.availability.publishedAt <= film.availability.checkedAt);
      } else {
        assert.equal(film.availability.basis, 'official-public-filmography');
        assert.match(source.pathname, /^\/name\/\d+\/$/);
        assert.equal(film.availability.evidence, 'С мультиподпиской Яндекс Плюс');
      }
      assert.equal(film.availability.region, 'RU');
    }
  }
  const inline = html.match(/<script id="film-data" type="application\/json">([\s\S]*?)<\/script>/)[1];
  assert.deepEqual(JSON.parse(inline), data);
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, new Set(ids).size);
  for (const match of app.matchAll(/\$\('([^']+)'\)/g)) assert.ok(ids.includes(match[1]), `Отсутствует элемент ${match[1]}`);
  const sandbox = { crypto: webcrypto };
  runInNewContext(core, sandbox);
  const snapshot = JSON.stringify(data.films);
  assert.equal(sandbox.KinoWheel.filterFilms(data.films).length, count);
  assert.equal(sandbox.KinoWheel.filterFilms(data.films, { library: 'miyazaki' }).length, 12);
  assert.equal(sandbox.KinoWheel.filterFilms(data.films, { library: 'subscription' }).length, subscriptionCount);
  assert.equal(sandbox.KinoWheel.filterFilms(data.films, { library: 'miyazaki', genre: 'comedy' }).length, 0);
  assert.equal(sandbox.KinoWheel.filterFilms(data.films, { seen: new Set(data.films.map(film => film.id)) }).length, 0);
  for (const vibe of ['light', 'wonder', 'puzzle', 'meaning', 'irony']) {
    const films = sandbox.KinoWheel.filterFilms(data.films, { vibe });
    assert.ok(films.length > 0 && films.length < count);
    assert.ok(films.every(film => film.vibes.includes(vibe)));
    for (const genre of data.genres) {
      const subset = sandbox.KinoWheel.filterFilms(data.films, { vibe, genre: genre.id, seen: new Set([films[0].id]) });
      assert.ok(subset.every(film => film.genre === genre.id && film.vibes.includes(vibe) && film.id !== films[0].id));
    }
  }
  for (const id of [441, 693969, 1071383]) assert.ok(!sandbox.KinoWheel.filterFilms(data.films, { vibe: 'light' }).some(film => film.id === id));
  assert.equal(JSON.stringify(data.films), snapshot, 'Фильтрация изменяет исходную подборку.');
  let checks = 0;
  for (let count = 1; count <= data.films.length; count += 1) {
    for (let index = 0; index < count; index += 1) {
      for (const current of [0, 14.8, 359.9, 720, 17777.7]) {
        const target = sandbox.KinoWheel.nextRotation(current, index, count);
        assert.ok(target - current >= 2160);
        assert.ok(target - current < 2520);
        const normalized = ((target % 360) + 360) % 360;
        const pointerAngle = (360 - normalized) % 360;
        assert.equal(Math.floor(pointerAngle / (360 / count)), index, `Указатель не совпадает: count=${count}, index=${index}`);
        checks += 1;
      }
    }
    for (let draw = 0; draw < 40; draw += 1) {
      const index = sandbox.KinoWheel.randomIndex(count);
      assert.ok(index >= 0 && index < count);
    }
  }
  assert.throws(() => sandbox.KinoWheel.randomIndex(0));
  assert.throws(() => sandbox.KinoWheel.nextRotation(0, 5, 5));
  console.log(`Проверено: ${checks} остановок колеса, случайный выбор, фильтры настроения/жанра, пустые подборки, HTML и автономная копия JSON.`);
} catch (error) {
  console.error('[Проверка кинорулетки] Проверка не пройдена.', error);
  process.exitCode = 1;
}
