import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

try {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const file = path.join(root, 'dist/index.html');
  const json = JSON.parse(await readFile(path.join(root, 'dist/films.json'), 'utf8'));
  const html = await readFile(file, 'utf8');
  const serialized = JSON.stringify(json).replace(/</g, '\\u003c');
  const count = json.films.length;
  const updated = html
    .replace(/(<script id="film-data" type="application\/json">)[\s\S]*?(<\/script>)/, (_, start, end) => `${start}${serialized}${end}`)
    .replace(/(<meta name="description" content=")\d+/, `$1${count}`)
    .replace(/Любой из \d+ фильмов\./, `Любой из ${count} фильмов.`)
    .replace(/(id="pool-count">)\d+/, `$1${count}`)
    .replace(/(id="wheel-counter">)\d+/, `$1${count}`)
    .replace(/(class="collection-number">)\d+/, `$1${count}`);
  if (updated === html && !html.includes(serialized)) throw new Error('Не найден блок встроенной копии JSON.');
  await writeFile(file, updated, 'utf8');
  console.log(`Готово: ${json.films.length} фильмов. index.html работает и без сервера.`);
} catch (error) {
  console.error('[Сборка кинорулетки] Не удалось обновить встроенные данные.', error);
  process.exitCode = 1;
}
