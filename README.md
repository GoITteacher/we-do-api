# We Do API

Google-only family shopping and task backend, built with TypeScript, Express, Celebrate, Mongoose/MongoDB and AWS Lambda.

See [the full integration guide](README-uk.md) for Google Cloud setup, frontend examples, data models, permissions, invitations, all endpoints, errors and deployment.

## Run

Requires Node.js 22.13+ and MongoDB Atlas or a replica set (transactions are required).

```sh
npm ci
cp .env.example .env
# Set MONGODB_URI, GOOGLE_CLIENT_IDS, FRONTEND_URL and CORS_ORIGINS
npm run dev
```

- Swagger: `/docs`; OpenAPI: `/docs.json`; liveness: `/health`.
- `npm start`: build and run locally.
- `npm test`: HTTP integration tests against a temporary MongoDB replica set; first run downloads MongoDB.
- `npm run deploy`: build and deploy through an installed Serverless Framework 4 CLI.

## Client contract

Send the Google Identity Services ID token to `POST /api/auth/google` as JSON `{credential}`, with `X-Requested-With: we-do-web` and an allowed browser Origin. The server verifies Google's signature, issuer, expiry, audience and verified email, and returns `{data: {user, csrfToken, expiresAt}}` plus a 30-day HTTP-only session cookie. All requests use `credentials: 'include'`; mutations use `X-CSRF-Token`. Recover CSRF after reload through `GET /api/auth/csrf`. Logout revokes the session. No passwords or refresh endpoint.

Each user can belong to several families. Owners manage membership, ownership and expiring/revocable invitation links. Members share CRUD access to family-scoped categories, products, shopping-items and tasks. Purchases and task completion record the current authenticated actor and server time. All documents include createdAt/updatedAt. Cross-family references are rejected; transactions protect concurrent changes and cascading family deletion.

All business routes are under `/api`; the complete request/response schemas and success/error examples are in Swagger. Legacy cars/news and password authentication routes are removed. Existing collections are not migrated or deleted automatically; use a new database for a fresh installation.

For a deployed HTTPS API serving a frontend at `http://localhost:5173`, set `FRONTEND_URL=http://localhost:5173`, `CORS_ORIGINS=http://localhost:5173`, and `COOKIE_SAME_SITE=none`. Production accepts HTTP loopback origins; public origins still require HTTPS. Use `credentials: 'include'`. See the full guide for browser cookie restrictions and Google setup. Swagger is available at `/docs/` without a database connection.
