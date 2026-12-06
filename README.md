# inventory and order management API

## Authentication tests

`pnpm test:unit` runs the authentication service, validation, and bearer middleware tests without PostgreSQL. The suites use Node's built-in test runner and the existing Supertest dependency.

For integration and end-to-end tests, set `TEST_DATABASE_URL` in your shell or in a local `.env.test` file. The PostgreSQL role needs permission to create databases. Each suite creates and removes its own temporary database.

Run the full suite against the project's Docker Compose database with these commands.

```sh
docker compose up -d --wait db
TEST_DATABASE_URL=postgres://app:dev_password@127.0.0.1:5433/postgres pnpm test
```

Run `pnpm test:integration` to exercise the Express app against PostgreSQL, including token rotation, revocation, and rate limits. Run `pnpm test:e2e` to start the API through its normal entry point and exercise the full authentication flow over HTTP.
