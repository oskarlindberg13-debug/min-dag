# KARTA — Min dag

En kort karta för en ny chatt. Läs `AGENTS.md` (regler och beslut) och
`UTSEENDE.md` (utseende och gränssnitt) innan du ändrar något. Den här filen
säger bara var saker ligger och hur de körs.

## Vad appen är

Min dag är en personlig startsida: uppgifter med dagar och veckovy, egen
kalender, vanor, anteckningar, timer och en vision board ("tavlan"). Den sparar
lokalt och, när man är inloggad med Google, i kontot. Den går att installera och
använda offline.

Stack: Vite 8 + React 19 + TypeScript, Bun. Publicerad som en Cloudflare Worker
med statiska filer.

Arbetet delas upp i sido-chattar per område: kalender, vanor och uppgifter,
mobil och hemskärm. Varje chatt rör bara sitt eget område, och ingen chatt
publicerar utan att ägaren har sagt ja.

- Produktion: `https://min-dag-pkg1cr.freebuff.site`
- Förhandsvisning: `https://min-dag-pkg1cr-preview.freebuff.site`
- Sites-id: `9c4a1f3e-2b7d-4e6a-9b51-0f3c8d2a7e14`

## Var koden ligger

| Område | Filer | Äger |
|---|---|---|
| Skalet | `src/App.tsx`, `src/components/Header.tsx`, `SegmentedControl.tsx`, `SyncPanel.tsx`, `Sheet.tsx`, `MobileDock.tsx`, `InstallHint.tsx`, `src/lib/dock.ts`, `src/style.css` + `src/styles/*.css` | vyer, flikar, omkopplare, konto, ark, flytande fält och menyer, mobilordning, all CSS (en fil per panel, mediafrågor sist i `responsive.css`) |
| Uppgifter | `src/components/TaskList.tsx`, `TaskRow.tsx`, `WeekView.tsx`, `WeekTaskRow.tsx`, `RepeatControl.tsx`, `src/hooks/useTaskDrag.ts`, `src/lib/days.ts` | listan, korten med direkt åtgärd och svep, menyn, veckovyn, dagar, upprepning, drag |
| Kalender | `src/components/CalendarPanel.tsx`, `MonthView.tsx`, `TimelineView.tsx`, `NowLine.tsx`, `EventForm.tsx`, `ScheduleDialog.tsx`, `TimeField.tsx`, `src/lib/events.ts`, `src/lib/schedule.ts` | månad/vecka/dag enligt 21st.dev-förlagan, händelser, schemaläggning, "Nu"-raden |
| Vanor | `src/components/HabitBoard.tsx`, `src/lib/habits.ts` | veckotavlan, mål 1–7, fem färger, Rensa veckan med Ångra, sviträkning |
| Anteckningar | `src/components/NotePad.tsx` | den enda anteckningen |
| Timer | `src/components/TimerPanel.tsx`, `src/hooks/useTimer.ts`, `src/lib/timer.ts` | nedräkning, ljud, hopfällning |
| Tavlan | `src/components/VisionBoard.tsx`, `src/lib/board.ts`, `src/lib/image.ts` | bilder, text, kort, zoom, kanter, snapping, rutnät |
| Tillstånd och synk | `src/hooks/useTasks.ts`, `src/lib/merge.ts`, `src/lib/sync.ts`, `src/lib/storage.ts`, `worker/index.ts`, `worker/auth.ts`, `worker/db.ts` | all state, merge-regler, konto, D1 |

All state ligger i `SyncState` i `src/lib/merge.ts`: `tasks`, `events`, `habits`
(valfri `target` 1–7 och `accent` bland fem färger) + `habitMarks`, `note`,
`board` + `boardAt`, `grid` + `gridAt`, mallar och gravstenar. `useTasks` äger
ändringarna. En händelse har också valfri `color` (`etc`, `personal`,
`business`, `family`, `holiday`) och `endDay` för flerdygn. Lokalt sparas allt i
`localStorage` under `dagens.state.v2`. Utan konto skickas ingenting.

## Köra och prova

```bash
bun install --frozen-lockfile
node node_modules/vite/bin/vite.js --host 0.0.0.0 --port 3001   # dev
```

Enhetstest utan webbläsare (snabbast):

```bash
for f in timer days habits events board; do bun src/lib/$f.test.ts; done
node node_modules/.bin/tsrs --noEmit    # typkontroll
node node_modules/vite/bin/vite.js build
```

Synk, säkerhet och storlek kräver en lokal Worker:

```bash
bash scripts/dev-worker.sh start
python3 scripts/merge-test.py      # 110 fall
python3 scripts/security-test.py   # 83 fall
python3 scripts/payload-test.py    # 7 fall
```

Hela sviten: `bun run test:all`. Webbläsarsviten
(`node scripts/browser-test.mjs`) behöver Chromium med systembibliotek som
saknas i sandlådan. Prova i den riktiga webbläsaren i stället. Starta om
Workern om du får 429 `too_many_rooms`: taket är 6 nya rum per timme.

## Publicera

```bash
node node_modules/vite/bin/vite.js build
node node_modules/.bin/wrangler deploy --dry-run --config wrangler.sites.jsonc --outdir sites-build
rm -f sites-build/index.js.map
```

Deploya sedan `deploy-sites.json` (pekar på `sites-build/index.js` + `dist`) med
Sites-verktyget: förhandsvisning först, sedan produktion. En ny deploy kan se
trasig ut i en webbläsare som redan kört appen, eftersom service workern
serverar det gamla skalet. Avregistrera workern och rensa cachen innan du
bedömer versionen. Kontrollera båda adresserna: svar 200 och inga konsolfel.

## Kända luckor

- Webbläsarsviten kan inte köras i sandlådan. Riktig telefon med tumme och
  skärmläsare är inte provad.
- Kalenderns vyval är en meny, inte en trelägesomkopplare; den gamla
  `.cal__switch` finns kvar i `shell.css` men används inte.
- Fyra 21st-grenar är inmergade i `freebuff/21st-samla` och publicerade endast
  på förhandsvisningen. Produktionen och `main` är orörda.
- Synken av tavlans rutnät mellan två inloggade enheter är bara provad i
  provsviterna, inte med ett riktigt konto.
- Planera-panelen (AI) är blockerad: ingen API-nyckel. Knappen är dold.
- Bokmärkeshyllan är borta ur gränssnittet. Raderna ligger kvar i state men
  `BookmarkShelf.tsx` finns inte längre.
- Timer och tema sparas per enhet, inte i kontot.
- Sökfältet (Google) är borttaget. Lägg inte tillbaka det utan att ägaren ber om
  det.
