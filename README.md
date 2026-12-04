# FitClass Backend

FitClass uses this Express API and PostgreSQL to manage accounts, fitness profiles, and weekly workout and meal plans. The `database` folder contains the schema, the original exercise and meal datasets, and commented SQL examples.

## Local setup

Install Node.js and start PostgreSQL. From this repository, install dependencies and copy the environment template.

```sh
npm ci
cp .env.example .env
```

Set `DB_USER` and `DB_PASSWORD` to your local PostgreSQL credentials and set `JWT_SECRET` to a private value. You can generate a secret with `openssl rand -hex 32`. Set `FRONTEND_URL` to the origin of your frontend.

Use the database role, host, and port from your environment file in these commands.

```sh
createdb -h localhost -p 5432 -U postgres FitClass
psql -h localhost -p 5432 -U postgres -d FitClass -v ON_ERROR_STOP=1 -f database/schema.sql
npm run seed
npm run dev
```

If `FitClass` already exists, skip the `createdb` command. The API defaults to `http://localhost:5000/api`. If port 5000 is in use, set `PORT=5050` and use `http://localhost:5050/api` in your frontend configuration.

## Neon PostgreSQL

Copy your Neon connection string into `DATABASE_URL` in `.env` and use `sslmode=verify-full` in the URL. The backend uses this connection when `DATABASE_URL` is set. Keep the connection string in the backend environment.

For a new Neon database, run [database/schema.sql](database/schema.sql) in the Neon SQL Editor. Then run `npm run seed` and restart the backend.

## Integration tests

Create and seed a disposable PostgreSQL database named `fitclass_test`. The tests use the other connection settings in your environment file.

```sh
createdb -h localhost -p 5432 -U postgres fitclass_test
psql -h localhost -p 5432 -U postgres -d fitclass_test -v ON_ERROR_STOP=1 -f database/schema.sql
DATABASE_URL= DB_NAME=fitclass_test npm run seed
DATABASE_URL= DB_NAME=fitclass_test FITCLASS_TEST_DATABASE=1 npm test
```
