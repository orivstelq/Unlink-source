# Unlink

Unlink is an invite-only pseudonymous community for conversations, clubs, projects and collaborative problem solving. Students and professionals can share what they are building, ask questions, discuss decisions and follow the outcomes of conversations.

Browse the [hosted Unlink community](https://unlink-web-staging.up.railway.app/). Registration is invitation-only.

![Desktop discussion feed](docs/screenshots/Feed-1440-light.jpg)

<img src="docs/screenshots/Stories-390-dark.jpg" alt="Mobile Stories reader in dark mode" width="320">

## What you can do

- Browse discussions through the chronological Feed, recommendations, search and topic-based clubs.
- Publish text posts, reply in threads, track unread replies, save reading lists and subscribe to discussion updates.
- Share code and revision-specific feedback in Workbench or request private Blind Review.
- Participate in Stories, club challenges and scheduled questions.
- Shape recommendations through explicit dismissals and muted topics, with optional device-local reading history.

## Architecture

The application uses Next.js App Router, React, TypeScript, PostgreSQL, Prisma and Better Auth. Search and discovery run in PostgreSQL. Forward-only SQL migrations define the data model, restricted runtime roles and database permission boundaries.

Public profiles use pseudonyms and keep private authentication fields separate. Protected actions derive permissions from the authenticated session. Hosted registration binds a single-use, expiring invitation to its approved email. The founding library uses clearly identified fictional profiles.

See the [architecture overview](docs/architecture.md) and [source release notes](docs/public-release.md).

## Run locally

Use Node.js 24 and a dedicated local PostgreSQL 17 server initialized with UTF-8, with `psql` installed. Use an authorized local PostgreSQL administrator for initial database and role provisioning. The repository's migration and grant scripts set up development and test databases separately.

```sh
npm ci
node --input-type=module <<'JS'
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const template = readFileSync('.env.example', 'utf8');
const env = template.replace(/REPLACE_WITH_[A-Z_]+/g, () => randomBytes(32).toString('hex'));
writeFileSync('.env', env, { flag: 'wx', mode: 0o600 });
JS
```

Supply the local administrator connection as `UNLINKED_ADMIN_URL` for `db:setup` only. Use your local credential manager or authenticated Unix socket so passwords stay out of shell history. Match the host and port in `.env` to your local server.

```sh
npm run db:setup
npm run db:migrate
npm run db:migrate -- test
npm run db:grants
npm run db:privacy-key
npm run db:privacy-key -- test
npm run dev -- --hostname 127.0.0.1
```

The privacy-key commands initialize each database with its own generated key. Keep the ignored `.env` file alongside your local setup so the keys remain available. Open <http://localhost:3000>. To populate an empty local community with the fictional founding library, first run `npm run community -- --target development --dry-run`, then `npm run community -- --target development --apply`. Local development writes verification and reset messages to the ignored `.tmp/auth-mail/` directory. Open those messages locally and keep their links private.

```sh
mkdir -p .tmp
npm run typecheck
npm run lint
npm test
npm run build
```

Run `npm run test:db` against the configured disposable test database before `npm run test:e2e`. Install the Playwright browsers for the browser suite. Video-dependent cases require the pinned worker image. The hosted text-only release keeps media disabled. Physical-device and manual screen-reader acceptance are separate from automated browser testing.

## License

[MIT](LICENSE). See [third-party notices](THIRD-PARTY-NOTICES.md).
