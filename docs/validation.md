# Validation

The source release was installed separately with `npm ci` and qualified with TypeScript, ESLint, unit tests and a production build. The PostgreSQL 17 integration fixtures confirm the 91-migration ledger, restricted roles, account lifecycle, reader preferences, moderation and invitation behavior. Representative Chromium journeys exercise direct reply links, reply search, author follow-ups and account-scoped unread state and recommendations. Full and production dependency audits are recorded in the release qualification evidence.

The application release was independently qualified in Chromium and WebKit at desktop and mobile viewport sizes. Physical devices and manual screen-reader acceptance are separate checks. The reviewed video-worker image may be unavailable, and its dependent cases require that exact image. The hosted deployment uses text-only functionality.

For a fresh contributor setup, use the commands in the [README](../README.md) and a separately provisioned disposable test database. See the [architecture overview](architecture.md).
