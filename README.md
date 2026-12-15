# Min dag

Min dag is a personal day planner and home page. It keeps tasks, calendar, habits, notes, a timer and a vision board in one place. It is a progressive web app (PWA) that can be installed on your device and used offline.

**Live app:** <https://min-dag-pkg1cr.freebuff.site>

## Features

- Tasks with a day view, a week view, drag and drop, and undo.
- Calendar with month, week and day views, repeating events and multi-day events.
- Habits tracked week by week.
- Notes, a timer and a vision board.
- Account sync and sign-in with Google.
- Installable as an app and usable offline.

## Tech stack

- Vite 8, React 19 and TypeScript
- Bun for packages and scripts
- Cloudflare Worker with D1 for account sync and Google sign-in

## Run locally

```sh
bun install
bun run dev
bun run build
bun test
```

`bun run dev` starts the development server. `bun run build` writes the production build to `dist`. `bun test` runs the test suite; the sync tests need the local Worker (`bun run worker`) and a built `dist`.

## Secrets

Secrets are read from the deployment environment. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `ANTHROPIC_API_KEY` as secrets (for example with `wrangler secret put`). Never commit secrets or `.env` files to the repository.

## License

MIT. See [LICENSE](LICENSE).
