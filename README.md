# Inventory and Order Management API

A REST API for product inventory and customer orders. Customers can browse the catalog, place orders, and view their own order history. Administrators manage products and can view orders across all accounts.

The API uses Node.js, Express, and PostgreSQL, with Zod for validation and Pino for structured logging. Order placement records purchase prices and deducts stock in a single database transaction. A rejected order leaves inventory unchanged.

## Quick start

The local setup uses Node.js 26, pnpm 12.23.0, and Docker Compose. The Compose configuration runs PostgreSQL 19 on port `5433`.

1. Install dependencies and start PostgreSQL from the repository root.

   ```sh
   pnpm install --frozen-lockfile
   docker compose up -d --wait db
   ```

2. Copy the environment template and generate a signing key.

   ```sh
   test -e .env || cp .env.example .env
   node -p "require('node:crypto').randomBytes(32).toString('hex')"
   ```

   In `.env`, set `DATABASE_URL` to `postgres://app:dev_password@127.0.0.1:5433/inventory_dev` for the Compose database. If you use an existing PostgreSQL instance, set its connection URL instead. Paste the generated key into `JWT_ACCESS_SECRET`.

3. Start the API. Startup checks the database connection and applies pending migrations.

   ```sh
   pnpm dev
   ```

4. Check readiness from another terminal.

   ```sh
   curl -fsS http://localhost:3000/api/v1/health
   ```

   A ready instance returns `{"status":"ok"}`. For a regular process without file watching, set the environment variables in your shell or runtime and run `pnpm start`.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Required | PostgreSQL connection URL. The configured role must be able to apply the migrations. |
| `JWT_ACCESS_SECRET` | Required | A 32-byte key encoded as 64 hexadecimal characters. |
| `PORT` | `3000` | HTTP listening port. |
| `NODE_ENV` | `development` | Runtime mode. Supports `development`, `test`, and `production`. |
| `LOG_LEVEL` | `info` | Logging threshold. Supports `trace`, `debug`, `info`, `warn`, `error`, `fatal`, and `silent`. |

## API reference

The local base URL is `http://localhost:3000/api/v1`. Send an `Authorization: Bearer <accessToken>` header on routes that require a signed-in user. Request fields, response schemas, and status codes are defined in the [OpenAPI contract](docs/openapi.yml).

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | Public | Check database readiness. |
| POST | `/auth/register` | Public | Register a customer account. |
| POST | `/auth/login` | Public | Sign in and receive an access and refresh token pair. |
| POST | `/auth/refresh` | Refresh token | Rotate the refresh token and receive a new token pair. |
| POST | `/auth/logout` | Authenticated | Revoke the current session. |
| POST | `/auth/logout-all` | Authenticated | Revoke every session on the account. |
| GET | `/users/me` | Authenticated | Read the current user's profile. |
| GET | `/products` | Authenticated | List or search products. |
| GET | `/products/{id}` | Authenticated | Read a product. |
| POST | `/products` | Admin | Create a product. |
| PATCH | `/products/{id}` | Admin | Update selected product fields. |
| DELETE | `/products/{id}` | Admin | Delete a product that has no order references. |
| POST | `/orders` | Customer | Place an order. |
| GET | `/orders` | Admin | List orders across all accounts. |
| GET | `/orders/me` | Authenticated | List the caller's orders. |
| GET | `/orders/{id}` | Owner or admin | Read an order. |

The API also exposes a process liveness probe at `GET http://localhost:3000/health`. The versioned readiness probe returns `503` if PostgreSQL becomes unavailable.

- **Sessions.** Access tokens are issued with a 15-minute lifetime. A refresh session expires seven days after login. Each account can have up to five sessions.
- **Pagination.** List endpoints accept `page` and `limit`, with defaults of 1 and 20 and a maximum limit of 100. The product list also accepts `q` for case-insensitive name search.
- **Data formats.** IDs are decimal strings. Prices and order totals are decimal strings with two fractional digits.
- **Errors.** Validation, authentication, and business errors include a machine-readable `error.code` and an `error.requestId` that matches the `X-Request-Id` response header.

### Example session

Register a local customer, sign in, and use the access token to read the profile.

```sh
API_URL=http://localhost:3000/api/v1

curl -fsS "$API_URL/auth/register" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Sam Rivera","email":"sam@example.test","password":"local-demo-password"}'

ACCESS_TOKEN=$(curl -fsS "$API_URL/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"sam@example.test","password":"local-demo-password"}' \
  | node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).accessToken')

curl -fsS "$API_URL/users/me" -H "Authorization: Bearer $ACCESS_TOKEN"
```

### Local admin access

Registration creates customer accounts. To exercise admin endpoints locally, register a separate account such as `admin@example.test` and assign its role in the development database. Then sign in with that account.

```sh
docker compose exec db psql -U app -d inventory_dev \
  -c "UPDATE users SET role = 'admin' WHERE email = 'admin@example.test' RETURNING id, email, role"
```

## Tests

The suites use Node's built-in test runner and Supertest.

| Command | Scope |
| --- | --- |
| `pnpm test:unit` | Validation, controllers, authentication, logging, and transaction handling. Runs without PostgreSQL. |
| `pnpm test:integration` | HTTP routes and PostgreSQL behavior, including migrations, permissions, and concurrent orders. |
| `pnpm test:e2e` | Authentication, inventory management, order placement, and server startup and restart over HTTP. |
| `pnpm test` | All suites. |

Integration and end-to-end tests use `TEST_DATABASE_URL` from the shell or a local `.env.test` file. The PostgreSQL role needs permission to create databases. The tests create and remove isolated databases for their fixtures.

Run all suites using the Compose instance.

```sh
docker compose up -d --wait db
TEST_DATABASE_URL=postgres://app:dev_password@127.0.0.1:5433/postgres pnpm test
```

## Project layout

| Path | Contents |
| --- | --- |
| [`src/`](src/) | API startup, application configuration, and database connection. |
| [`src/modules/`](src/modules/) | Authentication, users, products, orders, and repository queries. |
| [`src/common/`](src/common/) | Shared middleware, validation, errors, logging, and token helpers. |
| [`migrations/`](migrations/) | Ordered SQL schema migrations. |
| [`docs/`](docs/) | OpenAPI specification. |
| [`test/`](test/) | Unit, integration, and end-to-end suites and fixtures. |

## License

The package metadata declares the ISC license. [Package manifest](package.json)
