# We Do API

Сервер для сімейного сайту, яким зручно користуватися з телефону: родини, спільні покупки та окремі справи. TypeScript, Express, MongoDB/Mongoose, Celebrate, Google Identity Services та AWS Lambda.

## Запуск

Потрібні Node.js 22.13+ і MongoDB replica set (наприклад, MongoDB Atlas). Standalone MongoDB не підходить: зміни всередині родини використовують транзакції.

```sh
npm ci
cp .env.example .env
# Заповніть .env
npm run dev
```

`npm start` збирає і запускає сервер. Swagger: `http://localhost:3000/docs`, OpenAPI JSON: `/docs.json`. `/health` перевіряє доступність процесу без підключення до БД. Перше звернення до `/api` підключає MongoDB та створює колекції й індекси; підключення повторно використовується у Lambda.

## Вхід через Google та інтеграція сайту

1. У Google Cloud створіть OAuth client типу **Web application**, налаштуйте consent screen і додайте адресу сайту до **Authorized JavaScript origins** (локально `http://localhost:5173`, у production — HTTPS домен). У testing-режимі додайте тестових користувачів. Підключіть на сайті `https://accounts.google.com/gsi/client` і використовуйте callback із `response.credential`. Google client secret для цього callback-сценарію не потрібний. [Офіційна перевірка токенів Google](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).
2. Вкажіть client ID у фронтенді Google Identity Services та у `GOOGLE_CLIENT_IDS` сервера. Декілька ID можна передати через кому. `FRONTEND_URL` — origin сайту для запрошень. `CORS_ORIGINS` — перелік дозволених origin через кому, включно з адресою Swagger, якщо вона відрізняється від сайту.
3. Кнопка Google отримує `credential` (Google **ID token**). Передайте його на `POST /api/auth/google` як JSON із заголовком `X-Requested-With: we-do-web`. Браузер додає `Origin`. Сервер перевіряє підпис, audience, issuer, строк дії й підтверджений email через Google Auth Library. Користувач визначається за Google `sub`, а не email.
4. Сервер повертає профіль, `csrfToken`, `expiresAt` і встановлює HTTP-only cookie із непрозорим випадковим токеном сесії. У MongoDB зберігається лише хеш токена сесії. Сесія діє 30 днів. У production cookie має назву `__Host-session`, `Secure`, `Path=/`; локально — `session`.
5. У всіх запитах сайту використовуйте `credentials: 'include'`. Для POST/PATCH/DELETE, крім входу Google, передавайте `X-CSRF-Token`. Після перезавантаження отримайте його через `GET /api/auth/csrf`; він стабільний протягом сесії, тому вкладки не заважають одна одній.
6. `GET /api/auth/me` повертає поточний профіль. `POST /api/auth/logout` відкликає сесію цього браузера. Окремих реєстрації, пароля, JWT access/refresh та refresh endpoint немає. Після закінчення сесії потрібен новий вхід Google; повторний вхід оновлює ім'я/фото та сесію браузера.

```js
const response = await fetch(`${API}/api/auth/google`, {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'we-do-web' },
  body: JSON.stringify({ credential: googleResponse.credential }),
});
const { data, error } = await response.json();
if (!response.ok) throw new Error(error.message);
const csrfToken = data.csrfToken;

await fetch(`${API}/api/families`, {
  method: 'POST', credentials: 'include',
  headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
  body: JSON.stringify({ name: 'Наша родина' }),
});
```

Рекомендована адреса: сайт `app.example.com`, API `api.example.com`; `COOKIE_SAME_SITE=lax`. Для різних сайтів використовуйте `COOKIE_SAME_SITE=none` (це стандартне значення для задеплоєного HTTPS API), але браузер може блокувати сторонні cookies. `CORS_ORIGINS` не підтримує `*`. Swagger Try it out використовує cookies браузера: відкрийте його на дозволеному origin, виконайте Google login з реальною credential і скопіюйте CSRF token для змін.

Google документація: https://developers.google.com/identity/gsi/web/guides/verify-google-id-token

## Моделі та правила

- **User**: Google identity, email, name, picture. Приватні email не повертаються іншим учасникам. Нові користувачі/сесії мають окремі колекції `family_users`/`family_sessions`; старі парольні акаунти автоматично не прив'язуються і не видаляються.
- **Family**: name, ownerId, members, строк дії запрошення. Один користувач може належати до кількох родин; кожний вкладений запит містить familyId. Власник завжди учасник.
- **Category**: familyId, name. Назва унікальна в межах родини з урахуванням регістру.
- **Product**: familyId, name, unit (довільна одиниця, наприклад `л`, `кг`, `шт`), categoryId або null, isPopular. Це каталог, окремий від покупок.
- **ShoppingItem**: familyId, productId, quantity (типово 1, до 3 знаків після крапки), notes, addedBy, assignedTo або null, purchasedBy/purchasedAt або null. `purchasedBy === null` означає, що покупку ще потрібно зробити. Дублікати productId дозволені для окремих покупок.
- **Task**: familyId, title, notes, dueAt або null, addedBy, assignedTo або null, completedBy/completedAt або null. Справи не потребують товару чи категорії.

Усі моделі мають `_id`, `createdAt`, `updatedAt`. Зовнішні посилання — ID; деталі товарів/категорій і поточні профілі учасників отримуються окремими endpoint. Історичні ID авторів/покупців/виконавців зберігаються після виходу учасника. Поля автора, покупця й виконавця встановлює сервер з поточної сесії. Повторне позначення «виконано/куплено» зберігає початкового виконавця та час; скасування очищає обидва поля.

Учасники можуть виконувати CRUD із категоріями, каталогом, покупками та справами. Лише власник перейменовує/видаляє родину, створює/скасовує запрошення, передає власність і видаляє інших. Учасник може вийти сам; власник спершу передає власність або видаляє родину. При видаленні учасника скидаються його поточні призначення. Категорію/товар із посиланнями видалити не можна (409); спершу перенесіть товари/видаліть записи покупок. Видалення родини каскадно видаляє її дані, але не акаунти.

Транзакції серіалізують зміни однієї родини: видалення учасника, перевірки посилань і каскадне видалення не залишають некоректних зв'язків при одночасних запитах.

## Задеплоєний API та фронтенд на localhost

Для Lambda вкажіть адресу локального сайту явно (порт має збігатися з фронтендом):

```env
FRONTEND_URL=http://localhost:5173
CORS_ORIGINS=http://localhost:5173
COOKIE_SAME_SITE=none
```

`NODE_ENV=production` уже задається в `serverless.yml`. Сервер допускає HTTP для точних loopback-адрес `localhost`, `127.0.0.1` і `[::1]`; інші production origin мають використовувати HTTPS. Довільні порти не дозволяються автоматично: кожен origin додавайте до `CORS_ORIGINS` окремо через кому. Для production за замовчуванням використовуються `SameSite=None; Secure` cookies; локальний HTTP API без явного налаштування використовує `lax`. Якщо фронтенд і API на одному site, можна явно вибрати `lax`.

У фронтенді API URL має вказувати на задеплоєний HTTPS endpoint. Використовуйте `credentials: 'include'` та CSRF-заголовок для змін. У Google OAuth додайте origin локального сайту до Authorized JavaScript origins. Після оновлення змінних повторіть `npm run deploy`. Swagger відкривайте за `https://<api-host>/docs/`, специфікацію — `/docs.json`. Якщо `/docs` повертає стандартне повідомлення API Gateway `Internal Server Error`, перевірте CloudWatch: помилка конфігурації під час імпорту handler зупиняє всі маршрути, включно з документацією. Swagger не потребує з'єднання з MongoDB.

Браузер може блокувати сторонні cookies навіть із коректним CORS/SameSite ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS#third-party_cookies)). Для розробки дозвольте їх для сайту або використовуйте локальний HTTPS reverse proxy до API, який коректно передає cookies. Серверні HTTP-тести перевіряють заголовки й сесію, але не політики конкретного браузера.

## Запрошення

Власник створює одне активне багаторазове запрошення: типово 7 днів, максимум 30. Повторне створення анулює старе. Raw token повертається лише при створенні; у БД лише SHA-256 хеш.

Посилання має вигляд `https://app.example.com/join#token=…`. На сторінці `/join` фронтенд зчитує fragment, зберігає токен у `sessionStorage` до завершення Google входу, очищає URL через `history.replaceState`, показує preview і надсилає запит прийняття. Саме відкриття посилання/GET не додає користувача до родини. `POST /api/invitations/{token}/accept` із сесією/CSRF додає учасника; повторний запит не створює дубліката. Preview теж потребує входу. Не включайте raw token у аналітику чи access logs. Після видалення учасника скасуйте/оновіть запрошення, якщо не хочете дозволяти повторний вступ за старим посиланням.

## Endpoint

Усі бізнес-маршрути мають префікс `/api`.

| Метод | Шлях | Дія |
| --- | --- | --- |
| POST | `/auth/google` | Вхід через Google |
| GET | `/auth/me`, `/auth/csrf` | Профіль / CSRF |
| POST | `/auth/logout` | Вихід |
| GET, POST | `/families` | Мої родини / створення |
| GET, PATCH, DELETE | `/families/{familyId}` | Деталі / назва / видалення |
| GET | `/families/{familyId}/members` | Поточні учасники |
| PATCH | `/families/{familyId}/owner` | Передати власність, `{ownerId}` |
| DELETE | `/families/{familyId}/members/{userId}` | Видалити учасника / вийти |
| POST, DELETE | `/families/{familyId}/invitation` | Створити/оновити / скасувати запрошення |
| GET | `/invitations/{token}` | Preview |
| POST | `/invitations/{token}/accept` | Прийняти запрошення |
| GET, POST | `/families/{familyId}/{resource}` | Список / створення |
| GET, PATCH, DELETE | `/families/{familyId}/{resource}/{id}` | Деталі / оновлення / видалення |
| PATCH | `/families/{familyId}/shopping-items/{id}/purchase` | `{purchased: true/false}` |
| PATCH | `/families/{familyId}/tasks/{id}/completion` | `{completed: true/false}` |

`resource`: `categories`, `products`, `shopping-items`, `tasks`. Списки мають `page` (типово 1), `limit` (типово 50, максимум 100); сортування за createdAt/_id від нових. Товари: фільтри categoryId/isPopular; покупки: purchased; справи: completed. PATCH вимагає хоча б одне дозволене поле; null очищає необов'язкові посилання/дату, порожній рядок очищає notes. Celebrate перевіряє body, query, params; невідомі поля відхиляються.

Успіх: `{ "data": {...} }`, списки: `{ "data": [], "pagination": { "page": 1, "limit": 50, "total": 0, "totalPages": 0 } }`, видалення — 204 без тіла.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "field": "body.name", "message": "\"name\" is required" }]
  }
}
```

400 — валідація/неправильні посилання, 401 — вхід/сесія, 403 — права/CSRF/origin, 404 — відсутній запис або доступ до чужої родини, 409 — конфлікт, 413 — тіло понад 32 KB. Swagger описує поля й приклади успіху/помилок для кожного endpoint.

## Перевірки й AWS

`npm test` компілює сервер і запускає HTTP інтеграційні тести з тимчасовою MongoDB replica set. Перший запуск завантажує бінарник MongoDB. Для HTTP/DB тестів використовується підставна перевірка Google identity; production verifier окремо перевіряється на відхилення невалідних токенів. Реальний Google popup потребує налаштованого client ID і сайту.

`npm run deploy` збирає сервер і запускає Serverless Framework 4 (потрібен встановлений `serverless` CLI, AWS credentials та авторизація Framework). Lambda Node.js 22 + HTTP API; `.env` не пакується в артефакт. Змінні `MONGODB_URI`, `GOOGLE_CLIENT_IDS`, `FRONTEND_URL`, `CORS_ORIGINS`, `COOKIE_SAME_SITE` передаються з середовища shell/CI у Lambda; `NODE_ENV=production` задається в serverless.yml. Забезпечте мережевий доступ Lambda до Atlas. API Gateway HTTP API передає `Set-Cookie`; CORS контролює Express. Зміну AWS ресурсів виконує лише deploy.

Старі routes auth/register/login/refresh, cars і news видалені. Старі MongoDB колекції не мігруються й не очищаються автоматично. Для нової інсталяції використовуйте окрему БД.
