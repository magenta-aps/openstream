# Content engine load bot

`bot.ts` is a concurrent load-test bot for the content engine editor. It is not
a Playwright test — it never asserts a pass/fail result and it never exits. It
drives real browsers against a running dev environment to see how the editor and
the collaborative (Yjs) layer behave when many people edit the same slideshow at
once.

Each bot runs its own browser context and loops forever:

1. Sign in through Keycloak.
2. Open **Content** and double-click one of the shared slideshows, picked at
   random from `Test Slideshow A`, `B` and `C`.
3. Add a text element.
4. Drag it across the canvas in `DRAG_MOVES` steps, pausing between each.
5. Double-click into it, replace the text, and press Escape to commit.
6. Delete it, then pause `CYCLE_PAUSE_MS` and start over.

Each cycle logs `[botN-cycleM] OK in <ms>`. A failing cycle logs the error, tries
to sign in again to reset state, and continues — so the run keeps going and you
can watch for the failure rate rather than the first stack trace.

## Prerequisites

The bot talks to `http://localhost:4174` and does **not** start anything itself.
Bring the project's Docker environment up first:

```bash
docker compose up
```

The frontend, backend, Keycloak and the collab server all need to be running and
healthy before the bot signs in. The slideshows it opens (`Test Slideshow A`,
`B`, `C`), which are auto created in the dev enviroment via the fixtures from `dev-environment/backend/realms.json`.

If you for some reason have used the e2e organisation for testing during development and changed the data (like removing the premade slideshows or changing test user credentials), this might break the bots. The bots expect the e2e organistion to have clean data from the fixtures.

## Running

```bash
cd e2e-tests
npm install          
npm run bot
```

## Users

The bots sign in as the `e2e_employee_*` accounts defined in
`dev-environment/backend/realms.json`, which Keycloak imports when the dev
environment starts. Each account uses its username as its password, and they are
all `org_user`s with the `employee` role in `Demo Suborg` / `Demo Branch`.

Bot *n* gets `e2e_employee_<n+1>` — one account per bot, never shared. The
backend keeps a single `KeycloakSession` per user, so two bots on one account
would sign each other out mid-cycle. `bot.ts` fails fast at startup if
`NUM_BOTS` exceeds the number of accounts in the realm.

To run more than 20 bots, add more `e2e_employee_*` users to `realms.json`
(copying an existing block), re-import the realm, and raise both `NUM_BOTS` and
`EMPLOYEE_ACCOUNTS`.

## Configuration

The knobs are constants at the top of `bot.ts`:

| Constant            | Default                 | What it does                                      |
| --------------------|-------------------------|---------------------------------------------------|
| `NUM_BOTS`          | 20                      | How many browser contexts run concurrently        |
| `EMPLOYEE_ACCOUNTS` | 20                      | How many `e2e_employee_*` accounts exist          |
| `BASE_URL`          | `http://localhost:4174` | Where the frontend is served                      |
| `CYCLE_PAUSE_MS`    | 10000                   | Pause between cycles                              |
| `DRAG_MOVES`        | 20                      | Drag steps per cycle                              |
| `DRAG_PAUSE_MS`     | 1000                    | Pause between drag steps                          |
| `AUTH_TIMEOUT_MS`   | 60000                   | Sign-in timeout — the OIDC hop is slow under load |

It is possible to use the bots on the real deployed test server, but the e2e realm must be setup with exact user configuration as in `realms.json`, and the test slideshows must exist. Then simply just change the BASE_URL to the test server instead of `localhost:4174`. 


The browser is launched headless with `slowMo: 300` at the bottom of the file.
Set `headless: false` there to watch the bots work. It's not recommended to use `headless: false` with all 20 bots, since it will open 20 chromium windows, and that might stress your CPU and RAM. 

Stop the run with Ctrl-C.
