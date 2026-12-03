# hireminds-pilot-app

Пилотное приложение для платформы Hireminds: список дел по HTTP. На нём роли-агенты выполняют задачи
от постановки до PR; репозиторий намеренно небольшой.

## Как запустить локально

Нужен Node.js версии 20 или новее (`engines.node` в `package.json`: `>=20`).

После клонирования репозитория:

```
npm ci                       # установить зависимости
npm run build && npm start   # собрать и запустить сервер: http://127.0.0.1:3000
npm test                     # запустить тесты (vitest)
npm run check                # проверить типы
```

Отдельного dev-сервера с автоперезапуском в `package.json` нет: сервер запускается из сборки (`dist/server.js`).

## API

| Метод и путь | Что делает |
| --- | --- |
| `GET /todos?filter=all\|open\|done` | Список дел |
| `GET /todos/stats` | Сводка по делам: `total`, `open`, `done` |
| `POST /todos` `{ "title": "..." }` | Добавить дело |
| `POST /todos/:id/complete` | Отметить выполненным |
| `PATCH /todos/:id` `{ "title": "...", "expectedTitle": "..." }` | Переименовать дело (ID, статус и место в списке сохраняются); `expectedTitle` — необязательный заголовок, который клиент видел перед правкой |
| `POST /todos/:id/reopen` | Снять отметку о выполнении (снова открыть дело) |

Сводка `GET /todos/stats` считается по всему списку, query-параметры (в том числе `filter`)
игнорируются, запрос ничего не меняет. Пример ответа для списка из трёх дел, одно из которых выполнено:

```
$ curl -s http://127.0.0.1:3000/todos/stats
{"total":3,"open":2,"done":1}
```

Переименование меняет только заголовок дела: ID, статус и место в списке сохраняются,
пробелы по краям заголовка убираются. Ответ — изменённое дело (HTTP 200):

```
$ curl -s -X PATCH http://127.0.0.1:3000/todos/1 -H 'content-type: application/json' -d '{"title":"  Новый заголовок  "}'
{"id":1,"title":"Новый заголовок","done":true}
```

Защита от перезаписи: если вместе с `title` передать `expectedTitle` — заголовок, который
клиент видел перед правкой, — переименование применится только если заголовок ещё тот же.
Если дело переименовали раньше, приходит HTTP 409 с текущим заголовком, и дело в списке
остаётся с ним. Без `expectedTitle` переименование безусловное, как раньше.

```
$ curl -s -X PATCH http://127.0.0.1:3000/todos/1 -H 'content-type: application/json' -d '{"title":"Купить хлеб","expectedTitle":"Новый заголовок"}'
{"id":1,"title":"Купить хлеб","done":true}
$ curl -s -X PATCH http://127.0.0.1:3000/todos/1 -H 'content-type: application/json' -d '{"title":"Купить молоко","expectedTitle":"Новый заголовок"}'
{"error":"title conflict","currentTitle":"Купить хлеб"}
```

Повторное открытие снимает отметку о выполнении и возвращает дело (HTTP 200). Повторный вызов
для уже открытого дела даёт тот же ответ:

```
$ curl -s -X POST http://127.0.0.1:3000/todos/1/reopen
{"id":1,"title":"Купить хлеб","done":false}
```

Ошибки: пустой, отсутствующий или нестроковый заголовок дают HTTP 400, неизвестный числовой id —
HTTP 404, нестроковый `expectedTitle` — HTTP 400, расхождение `expectedTitle` с текущим
заголовком — HTTP 409; состояние списка при ошибках не меняется.

```
$ curl -s -X PATCH http://127.0.0.1:3000/todos/1 -H 'content-type: application/json' -d '{"title":"   "}'
{"error":"title is empty"}
$ curl -s -X PATCH http://127.0.0.1:3000/todos/1 -H 'content-type: application/json' -d '{"title":"Заголовок","expectedTitle":42}'
{"error":"expectedTitle is invalid"}
$ curl -s -X PATCH http://127.0.0.1:3000/todos/999 -H 'content-type: application/json' -d '{"title":"Заголовок"}'
{"error":"not found"}
$ curl -s -X POST http://127.0.0.1:3000/todos/999/reopen
{"error":"not found"}
```

Состояние хранится в памяти процесса и теряется при перезапуске.

## Структура

- `src/todos.ts` — чистые функции списка дел.
- `src/server.ts` — HTTP-обработчик и запуск сервера.
- `test/` — тесты vitest.
- `docs/` — постановки и документы задач (см. `docs/README.md`).
