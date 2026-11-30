# We Do API

Сервер для сімейного вебзастосунку: спільний список покупок, каталог товарів,
категорії та окремі справи. Користувачі входять через Google, створюють родини
або долучаються за запрошенням. API розрахований на сайт, зокрема на
використання з телефону.

Стек: Node.js, TypeScript, Express, MongoDB/Mongoose, Celebrate/Joi, Google Auth
Library, OpenAPI/Swagger. Сервер працює локально або в AWS Lambda за HTTP API
Gateway.

## Зміст

- [Можливості та правила доступу](#можливості-та-правила-доступу)
- [Швидкий запуск](#швидкий-запуск)
- [Змінні середовища](#змінні-середовища)
- [Як працює Google-авторизація](#як-працює-google-авторизація)
- [Налаштування Google Cloud](#налаштування-google-cloud)
- [Інтеграція Google-входу на сайті](#інтеграція-google-входу-на-сайті)
- [Сесія після входу, перезавантаження та вихід](#сесія-після-входу-перезавантаження-та-вихід)
- [Localhost і задеплоєний API](#localhost-і-задеплоєний-api)
- [Запрошення до родини](#запрошення-до-родини)
- [Моделі й endpoint](#моделі-й-endpoint)
- [Формат відповідей і помилки](#формат-відповідей-і-помилки)
- [Swagger](#swagger)
- [Деплой в AWS](#деплой-в-aws)
- [Діагностика авторизації](#діагностика-авторизації)
- [Перевірки та структура проєкту](#перевірки-та-структура-проєкту)

## Можливості та правила доступу

- Вхід Google створює акаунт при першому зверненні та оновлює профіль при
  наступних входах.
- Один користувач може бути учасником декількох родин.
- Учасники мають спільний CRUD категорій, товарів, покупок і справ у межах своєї
  родини.
- Власник створює/скасовує запрошення, перейменовує/видаляє родину, видаляє
  інших учасників і передає право власності.
- Учасник може вийти сам. Власник спочатку передає власність іншому учаснику або
  видаляє родину.
- Покупки містять автора запису, призначеного покупця та фактичного покупця.
  Справи містять автора, призначеного учасника та фактичного виконавця.
- Сервер визначає автора, покупця й виконавця за сесією. Надіслати ці поля від
  імені іншого користувача не можна.
- Записи мають `createdAt` і `updatedAt`, які підтримує Mongoose.

Усі бізнес-маршрути починаються з `/api`. Доступ до даних перевіряється на
кожному запиті. Посилання на категорії/товари з іншої родини відхиляються. Зміни
однієї родини серіалізуються транзакціями для захисту від конфліктів між
одночасними запитами.

## Швидкий запуск

Потрібні Node.js 22.13+ і MongoDB Atlas або MongoDB replica set. Звичайна
standalone MongoDB не підтримує потрібні серверу транзакції. Для локального API
також можна використовувати віддалений Atlas.

```bash
npm ci
cp .env.example .env
```

Заповніть `.env` власними значеннями. Мінімальний приклад для локальних API і
фронтенду:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/we_do?replicaSet=rs0
GOOGLE_CLIENT_IDS=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com
FRONTEND_URL=http://localhost:3000
CORS_ORIGINS=http://localhost:3000
COOKIE_SAME_SITE=lax
NODE_ENV=development
PORT=3001
```

MongoDB у прикладі вже має бути налаштована як replica set із назвою `rs0`. Для
Atlas використовуйте виданий ним connection string з обліковими даними та назвою
БД; пароль із спеціальними символами потрібно URL-кодувати.

```bash
npm run dev
```

Адреси локального сервера:

| Призначення                   | Адреса                            |
| ----------------------------- | --------------------------------- |
| API                           | `http://localhost:3001/api`       |
| Swagger UI                    | `http://localhost:3001/docs/`     |
| OpenAPI JSON                  | `http://localhost:3001/docs.json` |
| Перевірка доступності процесу | `http://localhost:3001/health`    |

Next.js запускається окремо на порту `3000`; серверний `.env` вище переносить
API на `3001` (типовий порт API без `PORT` залишається `3000`). Цей репозиторій
не містить сторінок сайту чи Google-кнопки. `npm start` збирає TypeScript і
запускає сервер без dev-перезапуску.

## Змінні середовища

| Змінна              | Призначення                                                                             |
| ------------------- | --------------------------------------------------------------------------------------- |
| `MONGODB_URI`       | Обов'язковий URI MongoDB Atlas/replica set. Залишається на сервері.                     |
| `GOOGLE_CLIENT_IDS` | Обов'язковий Google OAuth Web client ID. Декілька дозволених ID — через кому.           |
| `FRONTEND_URL`      | Обов'язковий origin сайту; використовується для посилань `/join#token=…`.               |
| `CORS_ORIGINS`      | Дозволені origin браузера через кому. Якщо не задано — використовується `FRONTEND_URL`. |
| `COOKIE_SAME_SITE`  | `lax` або `none`. За замовчуванням `lax` локально та `none` у production.               |
| `NODE_ENV`          | Значення `production` вмикає Secure cookies. У Lambda задається в `serverless.yml`.     |
| `PORT`              | Порт локального API; за замовчуванням `3000`. Lambda його не використовує.              |

Origin — це протокол, host і порт, наприклад `http://localhost:3000`. Вказуйте
його без `/login`, `/api`, query чи fragment. Порти `3000` і `3001`, а також
`localhost` і `127.0.0.1` — різні origin. `CORS_ORIGINS` не має
wildcard-дозволу; додайте кожну потрібну адресу явно.

У production дозволені HTTPS origin та HTTP для точних loopback-host:
`localhost`, `127.0.0.1`, `[::1]`. Публічний `http://example.com` і локальна
мережева адреса `http://192.168.1.10` у production не дозволені.

`COOKIE_SAME_SITE=none` підтримується лише з `NODE_ENV=production`, щоб cookie
завжди мала `Secure`. Для двох локальних HTTP-серверів вибирайте `development` і
`lax`.

Налаштування читаються під час запуску. Після редагування `.env` перезапустіть
локальний API; для Lambda потрібен повторний деплой. У браузер передається лише
Google client ID та публічний URL API. `MONGODB_URI` й AWS credentials у
frontend env не додаються.

## Як працює Google-авторизація

У цьому сервері використовується **Google Identity Services з JavaScript
callback**. Кнопка входу працює на сайті; Google повертає credential у callback
сайту, а сайт сам надсилає JSON у наш API.

```mermaid
sequenceDiagram
    participant User as Користувач
    participant Web as Сайт
    participant Google as Google Identity Services
    participant API as We Do API
    participant DB as MongoDB
    User->>Web: Натискає «Увійти через Google»
    Web->>Google: Вхід із Web client ID
    Google-->>Web: callback({credential: ID token})
    Web->>API: POST /api/auth/google + credential
    API->>Google: Отримання ключів для перевірки підпису
    Note over API: Перевірка підпису, aud, iss, exp та email_verified
    API->>DB: Створення/оновлення профілю та створення сесії
    API-->>Web: Set-Cookie + user, csrfToken, expiresAt
    Web->>API: Запити з cookie; зміни також із X-CSRF-Token
```

### Три різні значення, які не слід плутати

| Значення                       | Звідки береться                 | Для чого використовується                                                    |
| ------------------------------ | ------------------------------- | ---------------------------------------------------------------------------- |
| Google ID token (`credential`) | Google повертає його в callback | Один запит входу `POST /api/auth/google`; підтверджує Google identity.       |
| Session token                  | Генерує наш сервер              | Зберігається браузером у HTTP-only cookie та автоматично надсилається в API. |
| CSRF token                     | Генерує наш сервер              | Доступний JS у відповіді входу; передається в `X-CSRF-Token` для змін.       |

`credential` є підписаним Google JWT, але серверна сесія — випадковий непрозорий
токен. Авторизація інших endpoint через
`Authorization: Bearer <Google ID token>` у цьому API не підтримується. Google
access token для Gmail/Drive теж не є credential для цього входу.

### Що перевіряє сервер

Google Auth Library перевіряє підпис токена, його видавця (`iss`), строк дії
(`exp`) та отримувача (`aud`). `aud` має відповідати одному з
`GOOGLE_CLIENT_IDS`. Додатково реалізація вимагає `sub`, `email` та
`email_verified === true`.

Перевірений `sub` зберігається як `googleSub` і є ключем пошуку акаунта. Email,
ім'я та фото беруться із перевіреної credential. Email не використовується для
автоматичного об'єднання різних акаунтів. При першому вході створюється профіль;
при наступному оновлюються його email, ім'я та фото.

Сервер генерує токен сесії з 32 випадкових байтів і записує в MongoDB його
SHA-256 хеш, `userId`, окремий CSRF token та `expiresAt`. Raw session token
повертається тільки через `Set-Cookie`. Строк сесії зараз зафіксований у коді:
**30 днів від входу**, без автоматичного подовження на кожному запиті. Кожен
запит перевіряє expiry незалежно від того, чи встиг MongoDB TTL-індекс видалити
прострочений запис.

Сервер не зберігає Google ID token, Google access/refresh token чи пароль.
Закінчення строку Google credential не завершує вже створену 30-денну сесію
нашого API. Відкликання Google consent також не є автоматичним відкликанням
існуючих сесій цього API: Google revocation events тут не інтегровані.

Деталі перевірки:
[Google — Verify ID tokens](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).

## Налаштування Google Cloud

### 1. Створіть проєкт і налаштуйте Google Auth Platform

Відкрийте [Google Cloud Console](https://console.cloud.google.com/) та виберіть
або створіть проєкт для We Do. Відкрийте **Google Auth Platform**. У старішому
вигляді консолі налаштування можуть бути в **APIs & Services → OAuth consent
screen / Credentials**.

Заповніть branding: назву застосунку, support email і developer contact.
Виберіть audience відповідно до того, кому потрібен вхід: для звичайних
особистих Google-акаунтів родини можна вибрати зовнішній доступ (**External**);
Internal обмежує застосунок відповідною організацією Google Workspace. Якщо
консоль обмежує тестовий доступ, додайте потрібні Google-акаунти до **Test
users**. Перед публічним запуском перевірте publishing/verification status і
вимоги, які консоль показує саме для вашого проєкту.

Для цього API потрібні базові дані входу: ідентифікатор Google-акаунта, email та
профіль. Не додавайте дозволи до Gmail, Drive або Calendar: сервер не
використовує ці API. Кнопка `google.accounts.id` не потребує ручного запиту
Google API access token.

Якщо новий інтерфейс пропонує **Personal**, врахуйте: це окремий режим
особистого використання з незворотним вибором типу. Для майбутнього публічного
сайту обирайте audience відповідно до планованої аудиторії, а не лише поточного
тесту. Деталі режимів:
[Google Auth Platform](https://support.google.com/cloud/answer/15544987).

### 2. Створіть OAuth client типу Web application

У **Clients → Create client** або **Credentials → Create credentials → OAuth
client ID** виберіть **Web application**. Назва, наприклад, `We Do Web`.

Додайте до **Authorized JavaScript origins** адреси, де відкривається сам сайт.
Для локальної розробки з портом `3000`:

```text
http://localhost
http://localhost:3000
```

Для опублікованого сайту додайте його реальний origin, наприклад:

```text
https://app.example.com
```

Адресу API додавайте сюди лише тоді, коли на ній справді розміщена сторінка, що
запускає Google-кнопку. Для фронтенду на localhost і API в AWS потрібен origin
localhost, навіть якщо API вже задеплоєний. Після зміни порту сайту оновіть цей
список.

Google-налаштування origin і серверний `CORS_ORIGINS` незалежні: перше дозволяє
запуск Google-входу на сайті, друге — браузерні запити сайту до API. Потрібно
налаштувати обидва.

### 3. Redirect URI для поточної реалізації не потрібний

Приклад нижче використовує `ux_mode: 'popup'` та JS callback. Після входу Google
не перенаправляє браузер у `/api/auth/google` і не надсилає туди свою HTML-form
напряму. Тому поле **Authorized redirect URIs** для цього потоку можна залишити
порожнім.

`GET /auth/google/callback`, обмін authorization code, `redirect_uri`,
`data-login_uri` й Google client secret у цьому сервері не реалізовані та не
потрібні. Якщо згодом оберете redirect/code flow, це вимагатиме окремої зміни
реалізації. Не налаштовуйте Google redirect на поточний JSON endpoint.

### 4. Скопіюйте Client ID у сервер і фронтенд

Client ID має вигляд `1234567890-example.apps.googleusercontent.com`. Це
публічний ідентифікатор, його можна використовувати в JS сайту. Client secret,
який може показати консоль, цей API не використовує.

На сервері:

```dotenv
GOOGLE_CLIENT_IDS=1234567890-example.apps.googleusercontent.com
```

У `google.accounts.id.initialize` на сайті використовуйте **той самий** client
ID. Якщо у вас окремі Web clients для dev/prod, сервер може дозволяти обидва:

```dotenv
GOOGLE_CLIENT_IDS=DEV_WEB_CLIENT_ID.apps.googleusercontent.com,PROD_WEB_CLIENT_ID.apps.googleusercontent.com
```

Це список дозволених audience, а не email користувачів і не список доменів
сайту. Для одного Web client можна дозволити і localhost, і production origin у
Google Cloud.

[Офіційне налаштування GIS](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid),
[приклади кнопки](https://developers.google.com/identity/gsi/web/guides/display-button).

## Інтеграція Google-входу на сайті

Приклади нижче розраховані на **Next.js App Router + TypeScript**. Додайте ці
файли до окремого frontend-проєкту. Express API залишається в цьому репозиторії;
NextAuth/Auth.js та власний Google callback route у Next.js для цього потоку не
потрібні.

### 1. Змінні Next.js та порти

Для локальної розробки використовуйте Next.js на `http://localhost:3000`, а
Express API — на `http://localhost:3001`. У серверному `.env` задайте:

```dotenv
PORT=3001
NODE_ENV=development
FRONTEND_URL=http://localhost:3000
CORS_ORIGINS=http://localhost:3000
COOKIE_SAME_SITE=lax
```

У корені **Next.js-проєкту** створіть `.env.local`:

```dotenv
NEXT_PUBLIC_API_ORIGIN=http://localhost:3001
NEXT_PUBLIC_GOOGLE_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com
```

Для задеплоєного API змініть тільки адресу у frontend `.env.local`:

```dotenv
NEXT_PUBLIC_API_ORIGIN=https://YOUR_API_HOST
NEXT_PUBLIC_GOOGLE_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com
```

У Lambda при цьому задайте `FRONTEND_URL=http://localhost:3000`,
`CORS_ORIGINS=http://localhost:3000`, `COOKIE_SAME_SITE=none`. У Google Cloud
додайте `http://localhost` і `http://localhost:3000` до Authorized JavaScript
origins. Якщо використовуєте інший порт Next.js, змініть усі відповідні origin.

`NEXT_PUBLIC_API_ORIGIN` — адреса API **без кінцевого `/api`**. Google client ID
має бути серед серверних `GOOGLE_CLIENT_IDS`. Значення з `NEXT_PUBLIC_` доступні
браузеру та фіксуються під час `next build`: після їх зміни перезапустіть
`next dev`, а для опублікованого сайту зробіть новий build. MongoDB URI, AWS
credentials і client secret не додавайте до публічних змінних.
[Документація Next.js про env](https://nextjs.org/docs/app/guides/environment-variables).

Далі використовується стандартний alias `@/*` на `src/*`. Якщо ваш
Next.js-проєкт без `src/`, покладіть файли в `app/`, `components/`, `lib/`,
`types/` та налаштуйте alias відповідно.

### 2. Типи Google Identity Services

Файл **`src/types/google.d.ts`** у Next.js-проєкті. Цей мінімальний набір
типізує лише використані методи; окремий npm SDK для Google-кнопки не потрібний.

```ts
export interface GoogleCredentialResponse {
  credential: string;
}

interface GoogleIdentityServices {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        ux_mode: 'popup';
        auto_select: boolean;
        callback: (response: GoogleCredentialResponse) => void;
      }) => void;
      renderButton: (
        element: HTMLElement,
        options: { type: 'standard'; theme: 'outline'; size: 'large' },
      ) => void;
      disableAutoSelect: () => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityServices;
  }
}
```

### 3. Типізований клієнт Express API

Файл **`src/lib/api.ts`**. Викликайте ці функції з Client Components, їхніх
обробників та effects. CSRF тримається в пам'яті браузера; після reload його
потрібно відновити. Для endpoint із `204` використовуйте `api<void>`.

```ts
'use client';

import axios from 'axios';

export interface User {
  _id: string;
  email: string;
  name: string;
  picture: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoginResult {
  user: User;
  csrfToken: string;
  expiresAt: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ApiEnvelope<T> {
  data?: T;
  error?: {
    code: string;
    message: string;
  };
}

type ApiOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
};

let csrfToken: string | null = null;

export const apiInstance = axios.create({
  withCredentials: true,
});

apiInstance.interceptors.request.use(config => {
  const origin = process.env.NEXT_PUBLIC_API_ORIGIN;

  if (!origin) {
    throw new Error('Вкажіть NEXT_PUBLIC_API_ORIGIN у .env.local');
  }

  config.baseURL = `${origin.replace(/\/$/, '')}/api`;

  const method = (config.method ?? 'get').toUpperCase();

  if (config.url === '/auth/google') {
    config.headers.set('X-Requested-With', 'we-do-web');
  } else if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    if (!csrfToken) {
      throw new Error('Спочатку відновіть сесію або увійдіть');
    }

    config.headers.set('X-CSRF-Token', csrfToken);
  }

  return config;
});

apiInstance.interceptors.response.use(
  response => response,
  (error: unknown) => {
    if (axios.isAxiosError<ApiEnvelope<unknown>>(error)) {
      // Мережева помилка: сервер не повернув HTTP-відповідь.
      if (!error.response) {
        return Promise.reject(error);
      }

      const { status, data } = error.response;

      return Promise.reject(
        new ApiError(
          data?.error?.message ?? `HTTP ${status}`,
          status,
          data?.error?.code,
        ),
      );
    }

    return Promise.reject(error);
  },
);

export async function api<T>(
  path: string,
  options: ApiOptions = {},
): Promise<T> {
  const response = await apiInstance.request<ApiEnvelope<T>>({
    url: path,
    method: options.method ?? 'GET',
    data: options.body,
    headers:
      options.body !== undefined
        ? { 'Content-Type': 'application/json' }
        : undefined,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  if (response.data?.data === undefined) {
    throw new Error('API повернув відповідь без data');
  }

  return response.data.data;
}

export async function restoreSession(): Promise<User> {
  csrfToken = null;

  const user = await api<User>('/auth/me');
  const csrf = await api<{ csrfToken: string }>('/auth/csrf');

  csrfToken = csrf.csrfToken;

  return user;
}

export async function signInWithGoogle(credential: string): Promise<User> {
  const result = await api<LoginResult>('/auth/google', {
    method: 'POST',
    body: { credential },
  });

  csrfToken = result.csrfToken;

  try {
    // Перевіряємо, чи браузер зберіг і надіслав cookie сесії.
    return await api<User>('/auth/me');
  } catch (error) {
    csrfToken = null;
    throw error;
  }
}

export async function signOut(): Promise<void> {
  try {
    await api<void>('/auth/logout', { method: 'POST' });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) {
      throw error;
    }
  }

  csrfToken = null;
  window.google?.accounts.id.disableAutoSelect();
}
```

Типи описують контракт API, але не замінюють runtime-валідацію JSON. Для повного
застосунку можна розширити цей клієнт перевірками схем і окремим методом
пагінованих відповідей: `api<T>` вище повертає лише `data`, а не `pagination`.

### 4. Client Component із Google-кнопкою

Файл **`src/components/google-auth.tsx`**. Компонент завантажує GIS через
`next/script`, відновлює сесію після mount і показує Google-кнопку або поточний
профіль. `window` використовується тільки в callback/effect, тому не виконується
під час серверного render.

```tsx
'use client';

import Script from 'next/script';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GoogleCredentialResponse } from '@/types/google';
import {
  ApiError,
  restoreSession,
  signInWithGoogle,
  signOut,
  type User,
} from '@/lib/api';

export default function GoogleAuth() {
  const buttonRef = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('Перевірка сесії…');

  useEffect(() => {
    let active = true;
    restoreSession()
      .then(profile => {
        if (active) {
          setUser(profile);
          setMessage(`Ви увійшли: ${profile.name}`);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        setMessage(
          error instanceof ApiError && error.status === 401
            ? 'Увійдіть через Google'
            : error instanceof Error
              ? error.message
              : 'Не вдалося перевірити сесію',
        );
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCredential = useCallback(
    async ({ credential }: GoogleCredentialResponse) => {
      setBusy(true);
      try {
        const profile = await signInWithGoogle(credential);
        setUser(profile);
        setMessage(`Ви увійшли: ${profile.name}`);
      } catch (error: unknown) {
        setUser(null);
        setMessage(error instanceof Error ? error.message : 'Помилка входу');
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const initializeGoogle = useCallback(() => {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!clientId) {
      setMessage('Вкажіть NEXT_PUBLIC_GOOGLE_CLIENT_ID у .env.local');
      return;
    }
    if (!window.google || !buttonRef.current || initialized.current) return;
    window.google.accounts.id.initialize({
      client_id: clientId,
      ux_mode: 'popup',
      auto_select: false,
      callback: handleCredential,
    });
    window.google.accounts.id.renderButton(buttonRef.current, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
    });
    initialized.current = true;
  }, [handleCredential]);

  async function handleLogout(): Promise<void> {
    setBusy(true);
    try {
      await signOut();
      setUser(null);
      setMessage('Ви вийшли');
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : 'Не вдалося вийти');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-busy={busy}>
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onReady={initializeGoogle}
        onError={() =>
          setMessage('Не вдалося завантажити Google Identity Services')
        }
      />
      <p role="status">{message}</p>
      <div ref={buttonRef} hidden={busy || user !== null} />
      {user && (
        <button type="button" disabled={busy} onClick={handleLogout}>
          Вийти
        </button>
      )}
    </section>
  );
}
```

Використовується `onReady`: він підходить і для першого завантаження скрипта, і
для повторного mount після навігації App Router. `useRef` захищає один mount від
повторної ініціалізації; одночасно розміщуйте один такий компонент. Для
спільного стану авторизації на всіх сторінках винесіть стан `user` у клієнтський
provider у layout і залиште Google-ініціалізацію в одному місці.
[Next.js Script](https://nextjs.org/docs/app/api-reference/components/script).

Файл **`src/app/login/page.tsx`** може залишатися Server Component, який
підключає інтерактивний компонент:

```tsx
import GoogleAuth from '@/components/google-auth';

export default function LoginPage() {
  return <GoogleAuth />;
}
```

`credentials: 'include'` у Server Component або Server Action не підставляє
cookies браузера автоматично. У наведеному варіанті cookie належить Express API
та запити виконуються прямо з браузера. Для SSR/BFF із cookies на домені Next.js
потрібний окремий серверний потік передачі сесії — ці приклади його не
реалізують.
[Server та Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components).

Браузер сам формує `Origin`; не встановлюйте його вручну. Login використовує
JSON і `X-Requested-With: we-do-web`, наступні зміни — сесійний `X-CSRF-Token`.
`g_csrf_token` із прямого Google form-post потоку цей JSON endpoint не приймає.
Вихід викликає наш API та `disableAutoSelect()`: останній сам по собі не
завершує серверну сесію.
[JavaScript API GIS](https://developers.google.com/identity/gsi/web/reference/js-reference).

### Запит входу та його відповідь

```http
POST /api/auth/google
Origin: http://localhost:3000
Content-Type: application/json
X-Requested-With: we-do-web

{"credential":"<Google ID token із callback>"}
```

Успіх — `200 OK` і JSON:

```json
{
  "data": {
    "user": {
      "_id": "507f1f77bcf86cd799439011",
      "email": "olena@gmail.com",
      "name": "Олена",
      "picture": null,
      "createdAt": "2026-11-30T10:00:00.000Z",
      "updatedAt": "2026-11-30T10:00:00.000Z"
    },
    "csrfToken": "<64 hex-символи>",
    "expiresAt": "2026-12-30T10:00:00.000Z"
  }
}
```

У production додатково повертається заголовок на кшталт:

```http
Set-Cookie: __Host-session=<session-token>; Path=/; Expires=<expiry>; HttpOnly; Secure; SameSite=None
```

JS не може прочитати HTTP-only cookie через `document.cookie`, а `Set-Cookie` не
читається як звичайний заголовок `fetch`. Cookie зберігає браузер. Session token
не потрібно діставати вручну, копіювати в `localStorage` або додавати в
`Authorization`. CSRF token можна тримати в пам'яті сторінки та повторно
отримувати після reload.

## Сесія після входу, перезавантаження та вихід

### Відновлення при відкритті сайту

1. Виконайте `GET /api/auth/me` з `credentials: 'include'`.
2. Якщо відповідь `200`, покажіть профіль і отримайте `GET /api/auth/csrf`.
3. Збережіть отриманий `csrfToken` у пам'яті фронтенду.
4. Якщо відповідь `401`, покажіть кнопку входу Google. Мережева помилка, `500`
   чи проблема CORS потребують окремого повідомлення/повтору, а не трактування
   як успішний logout.

`GET /api/auth/csrf` повертає `{ "data": { "csrfToken": "…" } }`. Він потребує
чинної сесії, але не CSRF-заголовка. Токен стабільний у межах сесії, тому
отримання його в іншій вкладці не скасовує токен першої вкладки.

### Запити після входу

Для GET потрібна session cookie. Для POST/PATCH/DELETE, крім `/auth/google`,
додайте `X-CSRF-Token`:

Файл у Next.js-проєкті, наприклад **`src/lib/families.ts`**; викликайте з
обробника Client Component після `restoreSession()` або `signInWithGoogle()`:

```ts
'use client';

import { api } from '@/lib/api';

interface Family {
  _id: string;
  name: string;
  ownerId: string;
  members: string[];
  inviteExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function createFamily(name: string): Promise<Family> {
  return api<Family>('/families', { method: 'POST', body: { name } });
}
```

Відповідь `403 CSRF_INVALID` означає, що cookie сама по собі недостатня для
зміни. Після нового Google-входу попередню сесію, cookie якої браузер надіслав у
login-запиті, сервер видаляє, а CSRF token змінює. Інша вкладка може відновити
новий CSRF через `/auth/csrf`. Сесії на інших пристроях залишаються чинними.

### Вихід і закінчення сесії

`POST /api/auth/logout` із cookie та CSRF видаляє поточну сесію з MongoDB,
очищає cookie і повертає `204 No Content`. Не викликайте `response.json()` для
такої відповіді. На фронтенді очистіть профіль і CSRF token. Це вихід із We Do,
а не з Google-акаунта в браузері; Google consent також не відкликається.

Після закінчення 30 днів або відкликання сесії захищені endpoint повертають
`401 UNAUTHENTICATED`. Потрібен новий вхід Google. Окремих password
login/register та `/auth/refresh` немає. Видаляти HTTP-only cookie з JS вручну
не потрібно.

## Localhost і задеплоєний API

У прикладах Next.js працює на порту `3000`, локальний Express API — на `3001`.
Якщо задаєте інші порти, оновіть frontend env, серверний env і Google Authorized
JavaScript origins.

### Обидва сервери локально

API `http://localhost:3001`, Next.js `http://localhost:3000`:

```dotenv
NODE_ENV=development
FRONTEND_URL=http://localhost:3000
CORS_ORIGINS=http://localhost:3000
COOKIE_SAME_SITE=lax
```

Cookie має назву `session`, `HttpOnly`, `SameSite=Lax`, без `Secure`. У Google
Cloud дозвольте origin сайту. Використовуйте однаковий host (`localhost`) для
обох локальних сервісів: не змішуйте його з `127.0.0.1`.

### API в AWS, сайт на localhost

У середовищі деплою API:

```dotenv
FRONTEND_URL=http://localhost:3000
CORS_ORIGINS=http://localhost:3000
COOKIE_SAME_SITE=none
```

У Lambda `NODE_ENV=production` задає `serverless.yml`. На сайті вкажіть
`NEXT_PUBLIC_API_ORIGIN=https://YOUR_API_HOST`, а Google client ID залиште
відповідним налаштуванню сервера. У Google Cloud дозвольте localhost origin
сайту. Secure cookie належить HTTPS API, хоча сам сайт відкритий локально через
HTTP.

Для роботи з двома фронтендами, наприклад локальним і опублікованим:

```dotenv
FRONTEND_URL=https://app.example.com
CORS_ORIGINS=http://localhost:3000,https://app.example.com
COOKIE_SAME_SITE=none
```

`FRONTEND_URL` тут визначає, куди веде запрошення; `CORS_ORIGINS` визначає, які
сайти можуть виконувати браузерні запити. Якщо встановити
`FRONTEND_URL=http://localhost:3000`, отримане запрошення веде на localhost того
пристрою, де його відкривають. Для посилань іншим членам родини потрібна
доступна їм адреса сайту.

### Сайт і API на власних доменах

Для `https://app.example.com` та `https://api.example.com` можна встановити
`COOKIE_SAME_SITE=lax`. Вони мають різні origin, тому CORS і
`credentials: 'include'` усе одно потрібні, але перебувають на одному site. Для
різних site використовуйте `none`.

### Браузер блокує cookie

`SameSite=None; Secure` і CORS не обходять налаштування блокування сторонніх
cookies. Якщо Google-вхід повернув `200`, а `/auth/me` відразу повертає `401`,
перевірте збереження/блокування cookie в DevTools. Для розробки можна дозволити
сторонні cookies для цього сайту або налаштувати локальний HTTPS reverse proxy
до API з коректною передачею cookies. У production зручніше мати frontend/API на
одному site.

[MDN: CORS та сторонні cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS#third-party_cookies),
[атрибути Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie).

## Запрошення до родини

Власник викликає `POST /api/families/{familyId}/invitation` з тілом
`{ "expiresInDays": 7 }`. Дозволено 1–30 днів; за замовчуванням 7, можна
надіслати `{}`. Відповідь `201` містить `token`, `url`, `expiresAt`.

```text
https://app.example.com/join#token=<invitation-token>
```

Для родини активне одне багаторазове запрошення. Нове замінює старе; DELETE
скасовує поточне. Raw token повертається лише при створенні; у БД зберігається
хеш.

Сайт має реалізувати `/join`:

1. Зчитати токен із fragment URL, зберегти його в `sessionStorage` і прибрати
   fragment через `history.replaceState`. Не передавати raw token в аналітику.
2. Відновити сесію або показати Google-кнопку. При першому вході акаунт
   створиться автоматично.
3. Після входу отримати preview через `GET /api/invitations/{token}` і показати
   назву родини.
4. Після підтвердження користувачем надіслати
   `POST /api/invitations/{token}/accept` із cookie та CSRF.
5. Очистити збережений invitation token і відкрити родину.

Відкриття посилання та GET preview не змінюють членство. Preview теж потребує
Google-сесії. Повторне прийняття не дублює учасника. Невалідне, скасоване або
прострочене запрошення повертає `404 INVITATION_NOT_FOUND`. Видалений учасник
зможе знову долучитися за чинним запрошенням; за потреби власник має
скасувати/оновити посилання.

## Моделі й endpoint

### Дані

| Модель       | Основні поля                                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| User         | `email`, `name`, `picture`; внутрішній `googleSub` не повертається клієнту.                          |
| Family       | `name`, `ownerId`, `members`, `inviteExpiresAt`; хеш запрошення прихований.                          |
| Category     | `familyId`, `name`; назва унікальна в межах родини.                                                  |
| Product      | `familyId`, `name`, `unit`, `categoryId`, `isPopular`.                                               |
| ShoppingItem | `familyId`, `productId`, `quantity`, `notes`, `addedBy`, `assignedTo`, `purchasedBy`, `purchasedAt`. |
| Task         | `familyId`, `title`, `notes`, `dueAt`, `addedBy`, `assignedTo`, `completedBy`, `completedAt`.        |

Усі моделі мають `_id`, `createdAt`, `updatedAt`. Каталог товарів і записи
покупок — різні сутності: товар можна додавати в список покупок багато разів.
`purchasedBy === null` означає, що запис ще не куплено; інакше це ID фактичного
покупця. Для справ аналогічно працює `completedBy`.

`assignedTo` можна очистити через `null`. Учасника, який уже не належить родині,
призначити не можна. Повторне позначення «куплено/виконано» зберігає початкового
виконавця і час; скасування очищає обидва поля. Після видалення учасника
призначення скидаються, історичні ID авторів/виконавців залишаються.

Звичайні resource-відповіді містять ID посилань. Для назв товарів/категорій
використовуйте їх CRUD endpoint, для поточних профілів — `/members`. Деталі
родини повертають профілі її поточних учасників; інші сімейні відповіді містять
масив ID. Email інших учасників у списку профілів не розкривається.

### Авторизація

| Метод | Шлях               | Призначення                                           |
| ----- | ------------------ | ----------------------------------------------------- |
| POST  | `/api/auth/google` | Вхід за Google credential; створення профілю й сесії. |
| GET   | `/api/auth/me`     | Поточний профіль.                                     |
| GET   | `/api/auth/csrf`   | CSRF token поточної сесії.                            |
| POST  | `/api/auth/logout` | Завершення поточної сесії.                            |

### Родини та учасники

| Метод                | Шлях                                        | Призначення                                                      |
| -------------------- | ------------------------------------------- | ---------------------------------------------------------------- |
| GET / POST           | `/api/families`                             | Мої родини / створення родини.                                   |
| GET / PATCH / DELETE | `/api/families/{familyId}`                  | Деталі / перейменування / каскадне видалення.                    |
| GET                  | `/api/families/{familyId}/members`          | Профілі поточних учасників.                                      |
| PATCH                | `/api/families/{familyId}/owner`            | Передача власності; тіло `{ "ownerId": "<current-member-id>" }`. |
| DELETE               | `/api/families/{familyId}/members/{userId}` | Видалення учасника або вихід самого себе.                        |
| POST / DELETE        | `/api/families/{familyId}/invitation`       | Створення/ротація або скасування запрошення.                     |
| GET                  | `/api/invitations/{token}`                  | Preview родини за запрошенням.                                   |
| POST                 | `/api/invitations/{token}/accept`           | Долучення до родини.                                             |

### Категорії, товари, покупки, справи

Для кожного `{resource}` = `categories`, `products`, `shopping-items`, `tasks`:

| Метод  | Шлях                                       | Призначення           |
| ------ | ------------------------------------------ | --------------------- |
| GET    | `/api/families/{familyId}/{resource}`      | Список із пагінацією. |
| POST   | `/api/families/{familyId}/{resource}`      | Створення.            |
| GET    | `/api/families/{familyId}/{resource}/{id}` | Один запис.           |
| PATCH  | `/api/families/{familyId}/{resource}/{id}` | Часткове оновлення.   |
| DELETE | `/api/families/{familyId}/{resource}/{id}` | Видалення.            |

Окремі зміни стану:

```http
PATCH /api/families/{familyId}/shopping-items/{id}/purchase
Content-Type: application/json
X-CSRF-Token: <csrf-token>

{"purchased":true}
```

```http
PATCH /api/families/{familyId}/tasks/{id}/completion
Content-Type: application/json
X-CSRF-Token: <csrf-token>

{"completed":true}
```

Передайте `false`, щоб повернути запис у невиконані. Cookie потрібна в обох
запитах. Поля `purchasedBy`, `completedBy`, `addedBy` і часи стану не
приймаються через звичайний PATCH.

Списки підтримують `page` від 1 до 100000 та `limit` від 1 до 100; типово 1
і 50. Сортування — від нових за `createdAt`, потім `_id`. Товари додатково
фільтруються за `categoryId` та `isPopular`, покупки — за `purchased`, справи —
за `completed`.

Категорію, на яку посилаються товари, видалити не можна: спочатку
змініть/очистіть `categoryId` у товарах. Товар, на який посилаються покупки,
видалити не можна: спочатку видаліть відповідні записи списку покупок. Видалення
родини транзакційно видаляє її категорії, товари, покупки й справи, але не
акаунти користувачів.

Повні схеми полів, обмеження довжин і приклади тіл запитів є у Swagger.

## Формат відповідей і помилки

Один запис: `{ "data": { ... } }`. Створення зазвичай повертає `201`,
читання/оновлення — `200`, видалення — `204` без JSON. Вхід Google повертає
`200`, навіть якщо профіль щойно створений.

Список:

```json
{
  "data": [],
  "pagination": { "page": 1, "limit": 50, "total": 0, "totalPages": 0 }
}
```

Celebrate перевіряє body, params і query. Невідомі поля відхиляються. PATCH
вимагає хоча б одне дозволене поле; `null` очищає необов'язкові посилання/дату,
`""` очищає notes. Ідентифікатори мають бути 24-символьними hex ObjectId.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "field": "body.name", "message": "\"name\" is required" }]
  }
}
```

| HTTP | Приклади кодів                                                                                  | Значення                                                         |
| ---- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 400  | `VALIDATION_ERROR`, `INVALID_MEMBER`, `INVALID_CATEGORY`, `INVALID_PRODUCT`                     | Неправильні поля або посилання.                                  |
| 401  | `INVALID_GOOGLE_TOKEN`, `UNAUTHENTICATED`                                                       | Google credential недійсна або API-сесія відсутня/закінчилася.   |
| 403  | `ORIGIN_NOT_ALLOWED`, `BROWSER_HEADER_REQUIRED`, `CSRF_INVALID`, `OWNER_REQUIRED`               | Origin, заголовок входу, CSRF або права не відповідають вимогам. |
| 404  | `FAMILY_NOT_FOUND`, `RECORD_NOT_FOUND`, `MEMBER_NOT_FOUND`, `INVITATION_NOT_FOUND`, `NOT_FOUND` | Дані відсутні, недоступні користувачу або endpoint не існує.     |
| 409  | `CONFLICT`, `OWNER_CANNOT_LEAVE`, `CATEGORY_IN_USE`, `PRODUCT_IN_USE`                           | Дублікати або конфлікт із поточними зв'язками.                   |
| 413  | `PAYLOAD_TOO_LARGE`                                                                             | JSON body перевищує 32 KB.                                       |
| 500  | `INTERNAL_ERROR`                                                                                | Неочікувана серверна помилка; діагностика в логах сервера.       |

## Swagger

`/docs/` містить інтерактивну документацію, `/docs.json` — OpenAPI 3.0.3. Обидва
маршрути доступні без сесії та підключення до MongoDB, але коректні змінні
середовища потрібні для запуску всього застосунку.

Для **Try it out** захищених endpoint:

1. Увійдіть із сайту через Google до того самого API та того самого host.
2. Відкрийте `/docs/` в тому самому браузері. HTTP-only cookie надсилається
   браузером автоматично; вручну ввести її через кнопку Authorize не потрібно.
3. Отримайте `/api/auth/csrf` і скопіюйте його значення в `X-CSRF-Token` для
   змін.
4. Для login безпосередньо зі Swagger потрібні свіжа Google credential,
   заголовок `X-Requested-With: we-do-web` та origin Swagger у `CORS_ORIGINS`.
   Якщо Google-кнопка запускається на цьому origin, він також має бути
   дозволений у Google Cloud.

## Деплой в AWS

Потрібні AWS credentials із правами деплою, встановлений Serverless Framework 4
CLI (`sls`) та його налаштована авторизація. Скрипт `npm run deploy`
використовує цей CLI; він не входить у залежності проєкту.

Заповніть змінні середовища деплою: `MONGODB_URI`, `GOOGLE_CLIENT_IDS`,
`FRONTEND_URL`, `CORS_ORIGINS` і за потреби `COOKIE_SAME_SITE`.
[Serverless Framework 4 читає `.env`](https://www.serverless.com/framework/docs/guides/variables/env-vars);
також можна передати значення через shell/CI. `serverless.yml` передає їх у
Lambda явно. Файл `.env` виключено з deployment package; MongoDB URI все одно є
секретом у середовищі Lambda, тому контролюйте доступ до нього.

```bash
npm run deploy
```

Конфігурація створює Lambda Node.js 22 з HTTP API Gateway. Handler —
`dist/index.handler`. Типові stage/region: `dev` / `eu-central-1`. Для іншого
оточення:

```bash
npm run deploy -- --stage prod --region eu-central-1
```

Після деплою використовуйте HTTPS URL із виводу Serverless як
`NEXT_PUBLIC_API_ORIGIN` у frontend `.env.local`. Перевірте `/health`, `/docs/`,
потім повний Google-вхід та `/api/auth/me` у браузері. У Atlas має бути
дозволений мережевий доступ із Lambda та права на створення колекцій/індексів.
Перше звернення до `/api` підключає БД і чекає ініціалізації моделей; наступні
запити повторно використовують з'єднання.

Старі маршрути auth/register/login/refresh, cars і news видалені. Старі колекції
автоматично не мігруються й не очищаються. Для нової інсталяції використовуйте
окрему БД.

## Діагностика авторизації

| Симптом                                                      | Що перевірити                                                                                                                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Кнопка Google не з'являється                                 | Завантаження `gsi/client`, повідомлення JS-консолі, client ID, готовність контейнера, блокувальники та CSP сайту.                                                         |
| Google відхиляє origin / `origin_mismatch`                   | Точний origin сторінки в Authorized JavaScript origins потрібного Web client. Звірте протокол, host і порт.                                                               |
| Google показує `redirect_uri_mismatch`                       | У прикладі використовується popup/callback. Перевірте, чи випадково не ввімкнено redirect/code flow або `data-login_uri`.                                                 |
| Акаунт не може пройти Google-вхід                            | Audience/статус проєкту, організаційні обмеження, Test users і повідомлення Google на екрані.                                                                             |
| `403 ORIGIN_NOT_ALLOWED`                                     | Origin сторінки має бути в `CORS_ORIGINS` Lambda; після зміни env потрібен деплой. Запит без Origin теж відхиляється.                                                     |
| `403 BROWSER_HEADER_REQUIRED`                                | На login додайте `X-Requested-With: we-do-web`.                                                                                                                           |
| `401 INVALID_GOOGLE_TOKEN`                                   | Надішліть свіжу `response.credential`, звірте client ID сайту з `GOOGLE_CLIENT_IDS`. Перевірка також потребує доступу сервера до ключів Google.                           |
| `200` на login, потім `401` на `/auth/me`                    | `credentials: 'include'`, збереження cookie в DevTools, cookie host, SameSite/Secure та блокування сторонніх cookies.                                                     |
| `403 CSRF_INVALID`                                           | Передайте токен поточної сесії в `X-CSRF-Token`; відновіть його через `/auth/csrf`, особливо після нового входу в іншій вкладці.                                          |
| CORS-помилка без доступного JSON                             | Відповідність origin, успішність OPTIONS preflight, дозволені заголовки та фактична доступність API. `mode: 'no-cors'` проблему не вирішує.                               |
| API не запускається локально                                 | Обов'язкові env; для HTTP development API `COOKIE_SAME_SITE=lax`.                                                                                                         |
| `/docs` в AWS повертає `{"message":"Internal Server Error"}` | CloudWatch логи Lambda: конфігурація на старті, наявність `dist`, правильний handler та залежності в артефакті. Це відповідь API Gateway, а не JSON нашого error handler. |
| `/health` працює, `/api` повертає `500`                      | URI/мережа/права MongoDB, replica set і логи Lambda. Health не перевіряє MongoDB або Google.                                                                              |

Якщо сайт задає CSP, додайте джерела Google Identity Services та URL свого API
до відповідних директив; якщо popup не взаємодіє зі сторінкою через COOP,
перевірте налаштування заголовків фронтенду за
[офіційною інструкцією Google](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
Не змінюйте заголовки API навмання: Google-кнопка запускається в документі
сайту.

## Перевірки та структура проєкту

```bash
npm run build
npm test
```

Тести запускають HTTP-запити до Express і тимчасову MongoDB replica set. Перший
запуск завантажує бінарник MongoDB, тому потрібен доступ до мережі; локальні
порти також мають бути доступні. Перевіряються сесії, Google token rejection,
CSRF, членство, запрошення, CRUD, ізоляція родин, одночасні зміни, OpenAPI,
Lambda-адаптер та production із localhost.

Для позитивних HTTP-сценаріїв Google verifier підставляється тестовою
залежністю. У production handler цього обходу немає. Успішні тести не замінюють
браузерну перевірку реального Google popup, політик cookies та задеплоєної
AWS-конфігурації.

| Шлях                     | Відповідальність                                                      |
| ------------------------ | --------------------------------------------------------------------- |
| `src/index.ts`           | Завантаження конфігурації, запуск локального сервера, Lambda handler. |
| `src/app.ts`             | Express, CORS, Swagger та маршрути.                                   |
| `src/config.ts`          | Env, перевірка origin і cookie policy.                                |
| `src/services/auth.ts`   | Перевірка Google credential, сесії, CSRF, logout.                     |
| `src/services/family.ts` | Перевірка членства/власника та транзакції.                            |
| `src/controllers/`       | Родини, учасники, запрошення та CRUD ресурсів.                        |
| `src/database/`          | Підключення MongoDB, схеми й індекси.                                 |
| `src/validations/`       | Celebrate/Joi body/query/params.                                      |
| `src/docs/swagger.ts`    | OpenAPI-контракт із прикладами.                                       |
| `test/`                  | Інтеграційні тести й конфігурація.                                    |
| `serverless.yml`         | Lambda, HTTP API та передавання env.                                  |
| `updates.md`             | Історія змін проєкту.                                                 |
