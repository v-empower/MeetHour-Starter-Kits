# Coverage: theme × technology × use case

Every kit is one **theme** (22 dashboard themes + My brand) × one **use case** (18) × one **web stack** × one **mobile
stack**. Themes and use cases are data, so each stack is proven for every theme and every use case. A cell
(theme, stack, use case) is **proven** only when all of these were recorded for that stack, on its committed code
(same committed code in the stack folder, its `kit.stack.json` and `README.md` aside; a stack changed since is stale
until re-checked):

| Web stack | How it is recorded |
|---|---|
| `ci`: install, tests, build in the stack's Docker image | `node scripts/stack.mjs ci <id> --record` |
| `useCases[<use case>]`: `docker compose up` + `scripts/smoke.mjs`, joining reaches a demo meeting | `node scripts/stack.mjs smoke <id> --mock --record` |
| `themes[<theme>]`: the server resolves the theme, the home page shows its texts, its photo is served | `node scripts/stack.mjs themes <id> --record` |
| `overflow`: TOTAL 0 at 390–1920 px, light and dark, every page | `node scripts/coverage.mjs record <id> overflow 0 --note "<pages, use cases>"` |
| `screenshots`: looked at | `node scripts/coverage.mjs record <id> screenshots --note "<what was looked at>"` |

A web stack that draws its pages on a canvas (Flutter Web) shows the DOM check only its accessibility layer, so its
`overflow` record also rests on the stack's widget tests (any overflow fails them) and on the screenshots; its note
says so.

| Mobile stack | How it is recorded |
|---|---|
| `ci`: tests, iOS Simulator build (and `ciAndroid`: Android build) | `node scripts/stack.mjs ci <id> [--android] --record` |
| `matrixTests`: the stack's tests render the screens for every theme × every use case | `node scripts/coverage.mjs record <id> matrixTests --note "<test file>"` |
| `prejoinIos` / `prejoinAndroid`: against a running kit, joining opens the Meet Hour SDK pre-join screen, per flow (one_to_one, queue, group, webinar) | `node scripts/coverage.mjs record <id> prejoin ios one_to_one,queue,group,webinar --note "<device, use cases>"` |
| `screenshots`: looked at, light and dark | `node scripts/coverage.mjs record <id> screenshots --note "<what>"` |

Desktop stacks (Electron, Tauri) record the same checks with `prejoin desktop <flows>` (the meeting opening in the app's window). A use case's cell needs the pre-join check of its flow; descriptors with `"os": "ios"` or `"os": "android"` need
that platform only. `node scripts/coverage.mjs matrix` prints the counts; `check` (CI) fails when a stack whose
`kit.stack.json` says `"status": "available"` has an unproven cell. The release manifest carries the matrix, and the
Meet Hour portal marks only proven stacks and use cases available; the rest stay "coming soon".
