# inventory and order management API

## Application tests

`pnpm test:unit` runs validation, controllers, authentication, middleware, configuration, and transaction handling tests without PostgreSQL. The suites use Node's built-in test runner and Supertest.

For integration and end-to-end tests, set `TEST_DATABASE_URL` in your shell or in a local `.env.test` file. The PostgreSQL role needs permission to create databases. Each suite creates and removes its own temporary database.

Run the full suite against the project's Docker Compose database with these commands.

```sh
docker compose up -d --wait db
TEST_DATABASE_URL=postgres://app:dev_password@127.0.0.1:5433/postgres pnpm test
```

Run `pnpm test:integration` to exercise the Express app against PostgreSQL, including migrations, readiness, authentication, products, orders, and transaction rollback. Run `pnpm test:e2e` to start the API through its normal entry point and exercise authentication, inventory management, purchases, and server restart over HTTP.
