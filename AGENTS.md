# Project notes

freecode reads this file before every change. Add anything it should always remember about this project.

## Min dag — personlig startsida med synk

- Idéer för nästa steg ligger i `ROADMAP.md` (installerbar app/offline, återkommande uppgifter, AI-planerare, snabbkommando, smart inmatning, påminnelser, sök i uppgifter, statistik, fler ytor). Fråga innan du bygger något av det.
- **Håll `ROADMAP.md` uppdaterad.** När ett moment i den påbörjas eller blir klart: sätt status i rubriken (`— PÅGÅR` / `— KLART`), lägg en kort statusrad med datum, vad som byggts, vad som testats och vad som återstår, och uppdatera översiktstabellen högst upp. Klara moment stryks aldrig. Gör detta i samma svarsvändning som ändringen, inte som en påminnelse till användaren.
- **20-minutersgränsen är borttagen (2026-12-07).** Den gällde en annan modell som gav upp när något tog tid. Ett moment får ta den tid det tar. Dela ändå stora moment i delar, så varje del går att se och godkänna. **Gränssnittsändringar kräver fortfarande ett ja först.**

- Stack: Vite 8 + React 19 + TypeScript, Bun (`bun install`, `bun run dev`). Publiceras som en Cloudflare Worker med statiska filer.
- `bun run build` → `dist`, som `wrangler.jsonc` serverar via `ASSETS`. `run_worker_first: ["/api/*"]` låter Workern ta API-anropen.
- Sync-API: `worker/index.ts` äger `/api/sync` och tar bara `POST` med JSON: `{action, code, pin, newPin, state}`. Åtgärder: `create`, `get`, `put`, `lock`, `unlock`, `delete`. Koden skickas alltid i bodyn, aldrig i URL:en.
- Valfritt lås: `pin` (minst 6 tecken) hashas med PBKDF2-SHA256 (60 000 varv, eget salt) och lagras aldrig i klartext. När rummet är låst krävs koden för både läsning och skrivning; 8 fel per rum och 10 min ger 429. Klienten sparar koden i `localStorage` (`dagens.syncPin.v1`) så enheten inte behöver låsas upp varje gång.
- Upplåsningskoden skrivs i `src/components/PinField.tsx`, som har en ögonknapp (visa/dölj). Alla fyra ställen (skapa, anslut, lås upp, lägg till lås) använder den – lägg inte tillbaka råa `type="password"`-fält.
- Spärrar: max 6 nya synkar per IP och timme, 12 misslyckade koduppslag per IP och 10 min. Inaktiva rum raderas automatiskt efter 180 dagar via Durable Object-alarm.
- Lagring: Durable Object `SyncRoom` (SQLite-klass, migrering `v1`). Inga KV-ID:n behöver sättas manuellt; Wrangler skapar objektet vid deploy.
- **Synken skriver aldrig över – den slår ihop.** `src/lib/merge.ts` äger reglerna och körs både i webbläsaren och i Workern. Varje uppgift har `updatedAt`, och state har `calendarUpdatedAt`, `orderAt` samt `deleted` (gravstenar). Nyaste ändring vinner, borttagningar följer med och kan inte återuppstå, ordningen kommer från den senaste `orderAt`, kalendern från den senaste `calendarUpdatedAt`. Rör inte `put` så att den skriver rakt över `record.state` – det var det som tömde listan.
- Lokal lagring: hela state som ett objekt i `dagens.state.v2`. `dagens.tasks.v1` / `dagens.calendar.v1` läses bara för migrering (får `updatedAt: 1`). Gamla rum på servern migreras i `migrateState()` när rummet läses in.
- Klienten: `src/hooks/useTasks.ts` har all state (uppgifter, kalender, vanor, händelser). `useTasks(todayKey, signedIn)` sparar mot kontot: `signedIn` är `Boolean(account.user)`, så `useAccount` måste anropas före `useTasks` i `App.tsx`. Spara-loopen debouncar 500 ms och skickar seriellt med backoff 1/2/4/8/16/30 s och därefter var 60:e sekund; den försöker igen vid `online`. Push sker bara vid en riktig lokal ändring (jämför `editEpoch`), aldrig efter en pull. Pull sker direkt vid start, vid flikfokus och var 20:e sekund, och mergas alltid in lokalt. Utan konto skickas ingenting: `status` är `off` och listan ligger bara i `localStorage`.
- Kalender: `src/lib/calendar.ts` accepterar Googles `<iframe>`-kod eller en `calendar.google.com`-URL och validerar att det är https + Google-värd. Servern gör samma kontroll.
- Kalenderpanelen väljer läge efter `calendar` även när länken kommer sent (t.ex. via synk), inte bara vid start. Borttagning av kalendern ligger i redigeringsformuläret, inte som kryss ovanpå inbäddningen – Googles vyväljare sitter där.
- Temat sätts i `index.html` före första målningen; `useTheme` håller `data-theme` på `<html>`. Temat synkas inte mellan enheter (medvetet val).
- Uppgiftslistan använder pekbaserad dragning (pointer events) så att den fungerar med mus och touch; pilknapparna är tangentbordsalternativ.
- Designen: varm papperston, mossa som accent, Bricolage Grotesque + Newsreader. Håll kvar riktningen vid ändringar.
- **`UTSEENDE.md` är referensen för utseende och gränssnitt.** Den har riktningen, de tolv reglerna (träffyta, fokus, roller, status, mobilordning) och hela fyndlistan från granskningen 2026-12-07. Läs den innan du ändrar något som syns, och håll den uppdaterad när en regel ändras eller ett fynd är rättat.
- Lokal test av API: `bash scripts/dev-worker.sh start` (kör `node node_modules/.bin/wrangler dev`, kräver att `dist` finns — skriptet bygger själv om det saknas) och Vite proxar `/api` dit. Kör `python3 scripts/merge-test.py` efter varje ändring i synken – den testar 20 fall med riktiga HTTP-anrop, bland annat att en gammal tom kopia inte kan tömma listan.
- `dist` finns inte i sparat källträd; bygg innan du startar wrangler dev.
- Säkerhet: ett konto är den enda vägen till delad data. Sessionen är en HttpOnly-cookie; en gammal synkkod får inte loggas eller visas publikt och används bara en gång vid import.
- Säkerhet: synkkoden skickas i JSON-body till `/api/sync` med `action` (`create`/`get`/`put`/`delete`) – aldrig i URL:en, så den hamnar inte i loggar eller historik. Servern har en enkel spärr (12 misslyckade uppslag per IP och 10 min → 429).
- `public/_headers` sätter CSP och skyddsrubriker på de statiska filerna; `worker/index.ts` sätter samma rubriker på API-svar. `public/theme.js` ersätter den tidigare inline-skripten eftersom CSP inte tillåter inline-JS.
- Kalender accepteras bara från `calendar.google.com` (https) både i klienten och på servern. Ingen HTML från användaren renderas – allt går genom React-textnoder.

## Så här jobbar vi

- Svara med ASD-STE100 formatet fast på svenska
- Jag är ingen programerare så de tekniska termerna och kod-refereringarna förvirrar bara
- Avsluta varje svar med en sammanfattning av arbetet som utförts

## Lagring av synk: Durable Object eller D1

- Workern har två lagringsvägar bakom samma `callRoom`-gränssnitt: `env.SYNC_ROOMS` (Durable Object `SyncRoom`, `wrangler.jsonc`) och `env.DB` (D1, `wrangler.sites.jsonc`). Durable Object används när bindningen finns, annars D1, annars 503 `sync_unavailable`.
- Freebuff Sites kan inte köra egna Durable Object-klasser, så den publicerade sajten kör D1. Ett rum är en rad i `rooms` (`code`, `state` som JSON, PIN-salt/hash, `updated_at` som versionsstämpel, `last_seen`). Tabellen skapas av koden med `CREATE TABLE IF NOT EXISTS` — `db.exec` delar SQL per rad, så använd en enradig `prepare(...).run()`.
- Skrivningar är optimistiska: `UPDATE ... WHERE code = ? AND updated_at = ?`. Tappar man versionen läses rummet om och mergas igen (max 3 försök), så två enheter som sparar samtidigt inte tappar en ändring. `delete` går genom samma PIN- och existenskontroll som övriga operationer.
- Läs tillbaka ett sparat rum exakt som det skrevs. Kör **inte** `migrateState` på det vid varje läsning: den tappar fält den inte känner till (bokmärkes-gravstenar råkade ut för det och en borttagen länk kunde återuppstå). `migrateState` ska bara användas för rum som inte har aktuell form.
- Inaktiva rum (180 dagar) städas när ett nytt rum skapas, eftersom D1 saknar alarm. PIN-försök räknas per kod i isolatet. Båda vägarna har samma merge-regler, PIN-hashning och tak; räknarna är per isolat (best effort).
- Testa D1-vägen med `bash scripts/d1-test.sh` — samma synk-, säkerhets- och stora-listor-sviter mot en Worker på :8787 med `wrangler.sites.jsonc`. Den ingår i `test-all.sh`.

## Konton och Google-inloggning

- Kontovägen ligger i `worker/auth.ts` (Google OAuth + sessioner) och `worker/db.ts` (D1-tabellerna). Den används av den publicerade sajten; Durable Object-vägen har ingen kontolagring.
- Flöde: `GET /api/auth/google/start` → Google → `GET /api/auth/google/callback`. Det är authorization code med PKCE, och koden växlas mot en token **på servern** med `GOOGLE_CLIENT_SECRET`. Profilen hämtas från `openidconnect.googleapis.com/v1/userinfo`, så e-postadressen är verifierad av Google. Kontot identifieras av `sub`, aldrig av e-postadressen.
- Sessionen är en slumpad token i cookien `md_session` (HttpOnly, SameSite=Lax, 90 dagar, `Secure` på https). Endast SHA-256-hashen sparas i `sessions`, så en läckt databas kan inte användas för inloggning. Utloggning raderar raden; utgångna sessioner städas vid nästa anrop.
- Övriga routes: `GET /api/auth/me` (`{user, configured}`), `POST /api/auth/logout`, `GET|PUT /api/state` (kontots state, samma merge-regler och optimistisk versionskontroll som rummen), `POST /api/import` (`{code, pin?}`) som läser ett gammalt rum **en gång** och mergar in det i kontot. Rummet lämnas kvar så en annan enhet kan använda koden tills den pensioneras.
- `/api/state` och `/api/import` kräver en session (401 annars). `/api/state` validerar med samma `cleanState` som rummen.
- Miljö: `GOOGLE_CLIENT_ID` och `GOOGLE_CLIENT_SECRET` är hemligheter i **Sites → Secrets** (aldrig i chatten, aldrig i repot). Utan dem svarar start 503 `auth_not_configured` och `/api/auth/me` säger `configured: false`.
- Redirect-URI:er som måste finnas i Google Cloud-projektet: `https://min-dag-pkg1cr.freebuff.site/api/auth/google/callback` och `https://min-dag-pkg1cr-preview.freebuff.site/api/auth/google/callback`.
- `DEV_LOGIN=1` + `POST /api/auth/dev` är en **lokal** testinloggning. Den nekas om hostname inte är localhost/127.0.0.1, och den variabeln sätts bara på kommandoraden i `scripts/account-test.sh` — aldrig i en deploy.
- Gränssnittet: `src/hooks/useAccount.ts` läser `/api/auth/me` och loggar ut mot `/api/auth/logout`. Kontoblocket ligger överst i `SyncPanel` (`.account`, rubrik `#account-title`) och den hopfällda raden längst ner heter **Konto**. Inloggningen är en vanlig `<a href="/api/auth/google/start">`, inte en fetch — Google måste se en riktig navigering. Webbläsarsviten letar efter etiketten **Konto**, rubriken `#account-title` och knappen "Fäll ihop kontot", inte Sync. Kontoläget går inte att logga in i från sviten (Google kräver en riktig användare), så den kontrollerar den utloggade vägen: ingen `/api/state`-traffic, listan kvar efter omladdning och inga synkkods-knappar.
- Synkkoden är pensionerad ur gränssnittet: inga skapa/anslut/lås-knappar finns kvar. `POST /api/import` är bron för en gammal kod och ligger i kontopanelen under **Har du en gammal synkkod?**; den syns bara när man är inloggad, läser rummet en gång och rensar `dagens.syncCode.v1` / `dagens.syncPin.v1` när det lyckas. `readLegacyCode()` i `useTasks` läser den sparade koden bara för att fylla i fältet.
- `/api/sync` finns kvar på servern (rummen och sviterna använder den) men klienten anropar den aldrig. Ta inte bort rutten utan att först flytta `scripts/merge-test.py`, `security-test.py` och `payload-test.py`.
- Testa: `bash scripts/account-test.sh` (26 fall, egen Worker på :8790 med `DEV_LOGIN=1`). Den ingår i `test-all.sh`.

## Publicering (Freebuff Sites)

- Sajten **Min dag** är publicerad: `min-dag-pkg1cr.freebuff.site` (produktion) och `min-dag-pkg1cr-preview.freebuff.site` (förhandsvisning). D1-bindningen `DB` finns i båda miljöerna; `env.DB` skapas av koden vid första anropet.
- Publicera om: `node node_modules/vite/bin/vite.js build`, sedan `node node_modules/.bin/wrangler deploy --dry-run --config wrangler.sites.jsonc --outdir sites-build`, ta bort `sites-build/index.js.map`, och deploya med manifestet `deploy-sites.json` (pekar på `sites-build/index.js` + `dist`). `sites-build/` är git-ignorerad.
- `wrangler.jsonc` (Durable Object) är kvar för den som deployar till ett eget Cloudflare-konto; `wrangler.sites.jsonc` är D1-varianten som Sites kör.
- Publicering är bara en uppladdning av en byggd version: lokal dev, förhandsvisning och sviterna fungerar som förut, och sajten ändras först vid nästa deploy. Förhandsvisning och produktion är separata miljöer med var sin D1.
- **En ny deploy kan se trasig ut i en webbläsare som redan kört appen.** Service workern serverar det gamla appskalet med gamla filnamn, så CSS uteblir och den gamla panelen syns. Avregistrera workern och radera cachen (`caches.delete`) innan du bedömer versionen; annars ser en korrekt deploy ut som en regression.

## Timer

- Timern ligger i `src/components/TimerPanel.tsx` och räknar med `src/hooks/useTimer.ts` + `src/lib/timer.ts`. All tid räknas som väggklocka (`endsAt − nu`), aldrig genom att dra av ett intervall, så en nedkyld eller omladdad flik kan inte få timern att glida.
- Logiken är ren och testas utan webbläsare: `bun src/lib/timer.test.ts` (29 fall: start, paus, återuppta, noll, omladdning efter slut, formatering, egna tider).
- Timern sparas i `localStorage` under `dagens.timer.v1` och synkas **inte** (den är per enhet, som Google). Ljudsignalen är en kort klocksignal via Web Audio; `AudioContext` låses upp vid första klicket, annars blockerar webbläsaren ljudet.
- Flikrubriken visar nedräkningen och "Tiden är ute · Timer", precis som Googles timer, så den syns när fliken ligger i bakgrunden.
- Panelen ärver `.panel` och använder `--moss`/`--claude`; slutläget blir rött. Panelen går att fälla ihop: rubriken är en knapp (`.timer__toggle`, `aria-expanded`, `aria-controls="timer-body"`, 44 px på telefon) och kroppen (`#timer-body`) göms med `hidden`, inte genom att tas bort — timern rinner vidare och en halvskriven egen tid finns kvar. Läget sparas i `localStorage` under `dagens.timerOpen.v1` (`true`/`false`) och är öppet första gången. På telefon ligger timern sist i den ordning ägaren valde 2026-12-13: anteckningar, uppgifter, kalender, vanor, timer. Ordningen vaktas av testfall i webbläsarsviten.
- `.timer__ring` har `pointer-events: none` så texten går att markera utan att ringen fångar klicket.

## Sync panel: collapsed row

- Panelen ligger efter `<main>` och är hopfälld som standard: en liten pill längst ner med ordet **Konto**, en statusprick och en kort status ("Bara den här enheten", "Hämtar listan …", "Sparar …", "Sparad", "Inte sparad"). Under 620 px visas bara ikonen och ordet.
- Läget sparas i `localStorage` under `dagens.syncOpen.v1` med `'1'` = hopfälld. Håll värdet och `readCollapsed()` i samma riktning, annars öppnar panelen sig själv vid omladdning (det felet fanns och är rättat).
- Det utfällda läget är en `.panel` (`id="sync-panel"`, klass `sync--open`) med rubriken **Konto** (`id="account-title"`) och stängknappen `.sync__close` (aria-label "Fäll ihop kontot"). Innehållet väljs av kontot: inloggad visar e-post, sparläge, **Logga ut** och den hopfällda importraden; utloggad visar **Logga in med Google**; utan nycklar på servern visas ett lugnt besked.
- `open()` scrollar panelen till närmaste kant, eftersom raden sitter längst ner.

## Fokusläge, export och veckosiffror

- **Fokus** väljs som radio i `.view-tabs` (Idag/Fokus/Tavla, `role="radio"` + `aria-checked`); **Idag** lämnar fokus. Det sätter `data-focus="on"` på `.app` och sparar läget i `dagens.focus.v1`. CSS gömmer då `.surface-strip` och `.timer` och sätter `.layout` till två kolumner med 40/60 över 1000 px: uppgiftslistan till vänster och kalendern till höger, med samma utseende och samma tre vyer som vanligt. Under 1000 px staplar de som vanligt, listan först — 40/60 på en telefon är oanvändbart. Kalendern har `min-height: 52vh` och högre dagceller i fokus. Lägg inte tillbaka `.calendar` bland de gömda ytorna, och ändra inte 2fr/3fr utan att mäta om kolumnerna.
- **Ladda ner en kopia** i kontopanelen läser `GET /api/state` och laddar ner `min-dag-ÅÅÅÅ-MM-DD.json` (app, format, exportedAt, state). Ingen ny route behövs: kontots state är redan en läsning. Knappen finns bara när man är inloggad, för då finns kopian på servern; en utloggad enhet har sin kopia i `localStorage` och kan inte exportera än.
- Veckosiffran under förloppsraden (`.progress__stats`) räknar dagens synliga lista och klara uppgifter med en dag i `weekDays(startOfWeek(todayKey), todayKey)`. `updatedAt` ändras vid varje redigering och duger inte som "klar tid", så räkna aldrig om det till en dag. Odaterade uppgifter räknas inte i veckan.

## Mallar

En mall är ett namn plus en lista med en uppgift per rad (`SyncTemplate`). Chippen ligger under skrivfältet: ett tryck lägger till alla mallens uppgifter som vanliga uppgifter för i dag. Mallen är bara en startpunkt — uppgifterna kan sedan kryssas, flyttas och redigeras som alla andra. Taken är 20 mallar, 20 uppgifter per mall och 280 tecken per uppgift.

Mallarna följer kontot som bokmärken: en rad per id, den nyare kopian vinner, och en borttagning med senare tidsstämpel tar bort mallen för gott (`templates`, `templatesAt`, `templatesDeleted`). Servern avvisar en mall som är tom eller för stor, så en trasig rad kan inte spara tyst. Ordningen behålls från den äldre listan och nya mallar läggs sist, eftersom det inte finns någon dragning att vinna över. `applyTemplate` lägger till uppgifterna sist, precis som `addTask`, och rör inte `orderAt` om listan redan har uppgifter.

## Layout (two columns)

- `.layout` is a two-column grid on wide screens: `.left-column` | `.calendar`. `.left-column` is a flex column holding `TaskList` on top and `TimerPanel` under it. `.shell` is 1320 px wide; both columns are `1fr`, so the calendar is half the page (618 px each at 1365 px). Both columns stretch to the same height and the calendar frame flexes to fill its own.
- Breakpoints: at 1000 px and below everything is one column in DOM order (list, timer, calendar), with a 16:10 calendar frame; at 860 px and below `.left-column` becomes `display: contents` so the phone order can be list, calendar, timer. **Since 2026-12-14 the range 700–1000 px is two columns instead** (see “iPad: två kolumner” below): the rule for one column still applies to 620–699 px, and 1001 px and up keeps the wide layout.
- At 860 px and below `.layout` (except `.layout--board`) and `.surface-strip` become `display: contents`, so their panels are ordered directly in `.shell`: masthead 1, notes 2, the list 3, the calendar 4, habits 5, the timer 6, install card and offline line 7, account panel 8, footer 9. The vision board keeps its own row (`.layout--board` order 2). One order value alone would pull a child above everything that kept the default, so every child is listed in the same block, and a new `.shell` child without an order jumps to the top of the page — give it one. The phone order was chosen by the owner on 2026-12-13: notes, list, calendar, habits, timer.
- Changing `.shell`'s max-width or the column ratio changes the calendar width directly — re-measure instead of assuming. Measured widths: 618 px at 1365, 471 px at 1024.

## Designrunda 2026-12-08 (lugn och tydlighet)

- Ordningen: `.masthead`, `main.layout`, `.surface-strip`, kontoraden, `.foot`. Sökfältet togs bort 2026-12-13 och lämnar ingen rad. Flytta inte tillbaka de små korten ovanför `main` — det var det som sköt ner dagen.
- Färg och text: `--ink-soft` (#4b4539) och `--ink-faint`/`--muted` (#5d5647) klarar 4,5:1 på alla papperstoner; mörkt läge har egna värden. `--muted` fanns förut bara som referens och var odefinierad — den finns nu i `:root` som ett alias. Lägg nya färger i `:root`, inte i komponenterna.
- Hälsningen är `clamp(28px, 4.2vw, 42px)` och klockan `clamp(26px, 3.4vw, 36px)`.
- Radverktyg syns alltid: `.icon-button--quiet`, `.task__nudge`, `.cal__tools` har `opacity: 1` och minst 30 px yta. Lägg inte tillbaka hover-only-styrning.
- Uppgiftsfältets knapp har ordet **Lägg till** bredvid plusikonen, kalenderns händelser visar **Ändra** och **Ta bort** (texten göms under 620 px så raden inte radbryts), och **Ny händelse** är `.button--primary`.
- Tomma lägen är `.empty` med `.empty__title`, `.empty__text` och `.empty__action`: uppgiftslistan fokuserar `task-add__input` via en ref, kalendern öppnar formuläret. Förloppsraden och `.tasks__tip` göms när listan är tom — säg en sak en gång.
- `.field-error` är en ruta med röd vänsterkant, inte en lös röd rad.

## Fem små förbättringar 2026-12-08

- Kalenderns vy sparas per enhet i `dagens.calView.v1` (`month`/`week`/`day`) och läses med `readMode()` i `CalendarPanel`; byt vy via `changeMode`, inte med rå `setMode`, annars glöms valet bort.
- `NowLine.tsx` ritar aktuell tid över `.tl__rows` i vecko- och dagvyn. Läget kommer från `--now-hours` (timmar sedan 07) gånger `--tl-line`, så linjen följer radhöjden i båda vyerna. Den har egen klocka och är `aria-hidden` — `NowStrip` säger samma sak i ord. Lägg inte in den i `.tl` utanför `.tl__rows`, då stämmer inte höjden.
- Timerns senaste längd ligger i `dagens.timerLast.v1` (millisekunder) och skrivs i `start` i `useTimer`; `loadTimer` fyller en tom, vilande timer med den. Längden syns som **Redo** i panelen.
- Veckodagarna i månadsrutnätet är tre bokstäver (`Mån Tis Ons …`) från `weekdayHeaders()`; webbläsarsviten jämför hela raden, så ändra båda samtidigt.
- Escape stänger `EventForm` (via `onKeyDown` på formuläret) och mallformuläret i `TaskList`. Inget sparas när formuläret stängs.

## Händelser som fyller hela sin tid 2026-12-09

- `placeSpan` i `src/lib/events.ts` ger varje tidsatt händelse ett block: `offset` (minuter från 07), `span` (minuter, minst 30) och `column`/`columns` för överlapp. `eventSpan` läser start och stopp; en händelse utan sluttid får 30 minuter och ett stopp före starten behandlas som saknat. `placeInHour` finns inte kvar.
- `TimelineView` ritar blocken i `.tl__spans`, ett absolut lager över `.tl__rows` med en `.tl__lane` per dag, så ett block kan täcka flera timrader. Lagret har `pointer-events: none` och bara `.tl__block` fångar klick — tomma timmar är fortfarande knappar under det.
- Läget kommer från `--ev-min` × `--tl-line` / 60, så samma block stämmer i veckovyn (40 px per timme) och dagvyn (52 px).
- `.tl__row` ritar sin timlinje med `box-shadow: inset`, inte `border-top`: en ram gav en extra pixel per rad och då drev både blocken och nu-linjen nedåt. Ändra inte tillbaka till en ram utan att mäta om.
- Ett block under 45 minuter (`COMPACT_BLOCK_MINUTES`) får `data-short` och visar bara titeln. Ett block som går förbi 22 klipps vid rutnätets kant; händelser som börjar utanför 07–22 står kvar i `.tl__edge`.

## Upprepade händelser 2026-12-09

- En upprepad händelse är **en rad** i datan. `event.day` är seriens första dag, och `occursOn(event, day)` i `src/lib/events.ts` säger om regeln träffar en dag (aldrig före första dagen). `eventsForDay`, `countInMonth`, `countInWeek` och `weekLoad` använder den, så alla vyer räknar förekomster, inte rader. Kopiera aldrig en serie till flera rader.
- Händelser rullas **inte** fram längre: `rollEvent` är borttagen och `rollAll` i `useTasks` rör bara uppgifter. Rullning flyttade seriens start och gömde dagar som redan hade hänt. `updateEvent` behåller därför dagen i fältet; bara `addEvent` drar en ny serie fram till nästa förekomst.
- Månadsrutnätets prickar byggs i `MonthView` med `occursOn` per cell. Formulärets dagfält heter **Första dagen** när händelsen upprepas.
- **Gör en uppgift** tar emot `(event, day)` så uppgiften hamnar på dagen du tittar på, inte på seriens första dag.

## Händelse eller uppgift i kalendern 2026-12-09

- Ett klick på en tom timme i `TimelineView` anropar `onPickSlot(day, time)`, inte `onNew`. `CalendarPanel` visar då `.slot-choice` under rutnätet med **Händelse**, **Uppgift** och **Avbryt**. Kortet ligger där händelseformuläret öppnas, så det kan aldrig klippas av `.tl { overflow: hidden }`.
- **Händelse** anropar `openNew(day, time)` som förut. **Uppgift** visar ett litet fält och sparar med `onAddTask(text, day)` (`tasks.addTask`), med raden `.slot-choice__done` i 2,6 s. Uppgiften hamnar på den klickade dagen.
- Escape stängs av en `keydown`-lyssnare på `document` medan valet är öppet — fokus ligger kvar på timknappen, utanför kortet, så en lyssnare på kortet räcker inte.
- `openNew`, `openEdit`, `changeMode` och `selectDay` rensar valet, så två kort aldrig syns samtidigt. Agendan på telefon har ingen timruta och är oförändrad.

## Tasks, days and the week view

- A task is `{ id, text, done, day, updatedAt }` (`SyncTask` in `src/lib/merge.ts`). `day` is a **local date key** `YYYY-MM-DD` or `null` for the undated pile — never a timestamp and never the word "imorgon". A key means the same calendar day across midnight, across weeks, and on a device in another time zone. Do not replace it with a `Date` or an epoch.
- `src/lib/days.ts` owns all day arithmetic: `dayKey`, `isValidDayKey` (checks the real calendar, so `2026-02-31` fails), `addDays`, `startOfWeek` (Monday), `weekDays`, `dayLabel`, `weekLabel` and `bucketTasks`. Never compute week boundaries by hand elsewhere.
- `bucketTasks` splits tasks for the week: unfinished work from before today goes to `earlier` (**Tidigare**), work dated after the shown week to `later` (**Senare**), undated to `undated` (**Ingen dag**), and done work older than the shown week is only counted in `olderDone`. Each task lands in exactly one place — a test asserts nothing is lost or duplicated. A week that lies entirely in the past is history (`browsingPast`), so its days keep their own tasks instead of all being swept into `earlier`; without that, browsing back showed seven empty days.
- Day view (**Idag**, the default) shows only today's tasks plus undated ones, and adds a quiet line saying how many wait on a later day. It used to show everything, which made per-day planning pointless. The header counter follows the visible set, so "3 kvar" never counts tasks you cannot see.
- Week view lives in `src/components/WeekView.tsx` (+ `WeekTaskRow.tsx` with the day tag and its `DayMenu`). The chosen view is remembered in `localStorage` under `dagens.taskView.v1`.
- Week view drag-and-drop uses HTML5 `draggable` on the row and drop handlers on `.week-day`. The day tag menu is the reliable path on touch — keep it, because dragging across seven rows with a thumb is impractical.
- The server validates `day` the same way (`isDayKey` in `worker/index.ts`) and `cleanState` rejects a bad day instead of guessing. `migrateState` turns a missing day into `null`, so rooms saved before the week view keep working.

## Installable app, offline and updates

- `public/manifest.webmanifest` + `public/icon-*.png` make the page installable. Icons are generated by `node scripts/make-icons.mjs` from one shape (a sun over a baseline, moss on paper) — regenerate instead of hand-editing the PNGs. `icon-maskable-512.png` keeps the mark inside the middle 80% so Android's circle crop never clips it.
- `sw.template.js` is the service worker source. `vite.config.ts` (`serviceWorker()` plugin) fills in the version and the precache list in `closeBundle` and writes `dist/sw.js`. **The placeholders are `__SW_VERSION__` / `__SW_PRECACHE__` and must stay unique in the file**: an earlier version also mentioned them in a comment, and `String.replace` filled in the comment while leaving the real lines empty. The build now fails if any `__SW_` is left.
- Caching rules: navigations are network-first with the cached shell as fallback; hashed assets are cache-first with a background refresh; **`/api/*` is never cached or answered from cache**, because a stale read would look like a successful sync. Offline edits are safe because `useTasks` already keeps state in `localStorage` and retries the push.
- `src/lib/pwa.ts` owns registration, online state and the update handshake; `src/hooks/usePwa.ts` is the `useSyncExternalStore` wrapper. The new worker **never takes over by itself** (`skipWaiting` only after the user clicks **Uppdatera**), so an edit is never interrupted. The bar (`.update-bar`) is `position: fixed` at the bottom and centred with auto margins — `translateX` gets reset by the `rise` animation.
- Registration only happens in a production build (`import.meta.env.PROD`), so dev has no worker and hot reload stays clean. Test the real thing with `scripts/pwa-test.mjs`, which builds and serves `vite preview` on :4173.
- Web fonts are Google-hosted. Offline, the CSS falls back to system faces through the `--sans`/`--serif` stacks; do not remove the system families at the end of those lists.
- **Fält på pekskärm är 16 px.** iOS zoomar hela sidan när ett fält med mindre text får fokus. Regeln sist i `src/styles/responsive.css` (`@media (hover: none) and (pointer: coarse)`) ger varje fält 16 px på touch; musen behåller de mindre storlekarna. Lägg nya fält i samma lista.
- **Säkra ytor.** `.app` har `env(safe-area-inset-left/right)`, och `.shell` har `env(safe-area-inset-bottom)` i både basregeln och 620 px-blocket. Den fasta raden (`.update-bar`, `.undo-toast`) har samma inset. Lägg inte tillbaka en fast `padding-bottom` utan insetten.
- `apple-mobile-web-app-capable` står kvar i `index.html` vid sidan av `mobile-web-app-capable`: äldre iOS öppnar appen i Safari utan den. `sw.js` precachar även `icon-maskable-512.png`.
- **Startbild (`apple-touch-startup-image`).** `scripts/make-splash.mjs` ritar 14 PNG-filer i `public/splash/`: sju skärmstorlekar (375×812, 390×844, 393×852, 402×874, 414×896, 430×932, 768×1024) i ljust och mörkt läge. Bilden är appens papperston med ordet **Min dag** i mitten. Ordet ritas som linjer, inte som text, eftersom maskinen saknar typsnitts­filer; ändra därför glyferna i skriptet, inte PNG-filerna. Filnamnet är `splash-<css mått>-<light|dark>.png` och bildens pixelmått är CSS-måttet gånger skärmens pixelkvot (t.ex. 1170×2532 för 390×844). `index.html` har en `<link rel="apple-touch-startup-image">` per fil, med `media` för storlek, pixelkvot och `prefers-color-scheme`; de mörka länkarna ligger sist eftersom iOS väljer den sista som matchar. `vite.config.ts` läser `dist/splash` och lägger filerna i service workerns precache, så de finns offline. Lägg till en ny storlek på båda ställena: i skriptets `devices` och i `index.html`.

## Local servers (preview troubleshooting)

- The preview is Vite on :3000 (`bash .freecode/preview.sh`) reached through a small bridge on :3176 that forwards with the `x-freecode-sandbox-*` headers. Sync is a separate `wrangler dev` on :8787 that Vite proxies under `/api`.
- **Both servers must run under Node, not Bun, in this sandbox.** `bun run dev` and `bunx wrangler` are routed through the `vp` shim, which fails with `Failed to resolve package manager for 'bun': Permission denied` because `~/.vite-plus/package_manager` is owned by root. `wrangler` under Bun additionally starts fine but answers every request with 503 ("can't forward requests under Bun"). `scripts/dev-worker.sh` and `.freecode/preview.sh` therefore call `node node_modules/...` directly.
- **wrangler binds `localhost` (IPv6) here; `127.0.0.1:8787` is refused.** The Vite proxy target and every test script default to `http://localhost:8787`. System `curl` to `127.0.0.1:3000` (the Vite server) still works.
- If the sandbox answers `Baseten sandbox request failed (429)` or `Sandbox file operation failed`, no command can run for a while. Wait and retry; nothing in the project is broken by it.
- **"Blocked request. This host is not allowed." means Vite's `allowedHosts` is missing that hostname.** The in-app preview panel serves the app through `freecode.sh/p/<id>`, not only `<id>.freecode.build`, so `vite.config.ts` allows both domains (plus whatever `FREECODE_PREVIEW_HOST` names). Keep that logic when the config is edited, and keep the `preview hosts` cases in `scripts/browser-test.mjs`.
- **A blank cloud page with "kan ligga nere" is usually the tunnel, not the app.** Restart the preview with the `preview` tool; it reports the HTTP status of the real hostname.
- **A page that renders but shows error messages is usually a dead sync Worker.** `wrangler dev` can reload after a file change and keep a live process with a closed port (`curl` gives 000). Use `bash scripts/dev-worker.sh start|status` (also `bun run worker`); it kills stale `workerd`/wrangler processes and waits for a 200.
- Vite can return 504 "Outdated Optimize Dep" after restarts, leaving `#root` empty. Restarting the preview rebuilds the dep cache.
- Quick check of the whole chain without a browser: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/` then `bash scripts/dev-worker.sh status`, then POST `{"action":"get","code":"ZZZZZZ"}` to `http://127.0.0.1:3000/api/sync` (expects a 404 `not_found`, which proves the proxy and Worker are alive).

## Tests

- `bun run test:all` — everything, in the right order, restarting the local Worker between the security and browser suites. Use this one.
- `bun run test` — timer (29), days/week (56), sync against a local `wrangler dev` on :8787 (17), and security against the same Worker (72). Needs `dist` built and `wrangler dev` running.
- `bun run test:browser` — the whole app in Chromium at desktop and phone sizes (123 cases). Needs the preview on :3000; the Worker is reached through the Vite proxy.
- `bun run test:pwa` — bygger, serverar `vite preview` på :4173 och kontrollerar service worker, offline-omladdning, offline-redigering, Offline-märkningen och uppdateringsraden (21 fall). Skriver `test-results/pwa.xml` och återställer `dist/sw.js` efteråt.
- `node scripts/pwa-test.mjs` — builds, serves `vite preview` on :4173 and checks the service worker, offline reload, an offline edit, the Offline pill and the update bar (21 cases). Writes `test-results/pwa.xml`. It restores `dist/sw.js` afterwards.
- `playwright` är ett dev-beroende; webbläsaren hämtas med `node node_modules/playwright/cli.js install chromium` (hamnar i `~/.cache/ms-playwright`, inte i trädet). `scripts/browser-test.mjs` använder den, och faller tillbaka på `CHROME_PATH` om en system-Chromium finns.
- I den här sandlådan saknas systembiblioteken Chromium kräver (libglib m.fl.) och `sudo` är blockerat, så `node scripts/browser-test.mjs` kan inte köras här. Verifiera i stället i den riktiga webbläsaren (Cloud browser) eller på en maskin med biblioteken.
- Reports: `test-results/browser.xml`, `test-results/security.xml`, `test-results/browser.json`, plus a readable summary in `test-results/RAPPORT.md`.
- The browser suite creates two sync rooms per run, and the Worker allows six new rooms per hour per IP, so repeated runs can hit 429. Restart `wrangler dev` to reset; a 429 there is the rate limit working, not a failure.
- A third bug: `navigator.clipboard` is undefined outside a secure context, so the copy button in the sync panel silently did nothing on a plain http address. `copy()` now falls back to a temporary textarea plus `execCommand`, then shows a hint to copy by hand. Test the app over `http://192.168.249.2:3000/` (not `127.0.0.1`) to reproduce an insecure context without a certificate.
- Sync codes use `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no I, L, O, 0 or 1) in both `src/lib/sync.ts` and `worker/index.ts`; they must stay identical. The letter L was missing from the exclusion list once, and the security test now reads the alphabet from the source instead of sampling one code.
- Two real bugs were found this way and fixed: the calendar setup textarea stole focus from the search field on load (it now focuses only when the user opens the form), and the list's up/down arrows were hover-only so reordering was impossible on a phone (they are now always visible below 620 px, and small sync buttons were raised to at least 24 px).

## Surfaces after the day (notes, habits)

- `.surface-strip` holds the small surfaces: `NotePad` (`.surface--note`), `BookmarkShelf` (`.surface--marks`) and `HabitBoard` (`.surface--habits`). It sits **after `<main>`** in `App.tsx`, so the task list and the calendar are read first on every screen; it used to sit above the list and push the day down. Three columns over 1200 px, two between 860 and 1200, one column at 860 px and below. A lone child spans the row (`:only-child`).
- The phone order is unchanged (list, calendar, timer, then the small cards): the `order` values in the 860 px block already assumed this DOM order.
- Both ride the sync state and are shared by the same rules as tasks: newest timestamp wins, removals leave tombstones. State fields: `note` + `noteAt`, `bookmarks[]` (`{id,title,url,updatedAt}`) + `bookmarksAt` + `bookmarksDeleted`. `normalizeState()` in `src/lib/merge.ts` fills them in for rooms saved before they existed; the Worker's `cleanState`/`migrateState` accept a state without them but reject a present-but-broken one.
- Bookmark addresses are http(s) only, checked in `normalizeUrlInput` (`BookmarkShelf.tsx`), `isValidState` (`src/lib/sync.ts`) and `cleanState` (`worker/index.ts`). A bare `dn.se` becomes `https://dn.se/` and the host name is used as the title. Never prefix an unknown scheme like `javascript:` into a URL — refuse it.
- The mobile layout test asserts the list starts high (< 620 px), directly under the masthead.

## Vanor (veckotavla efter 21st.dev, 2026-12-15)

- `HabitBoard` (`.surface--habits`, `#habits-title`) är tredje kortet i `.surface-strip` (sammanfattningen blir tre kolumner över 1200 px i `.habits__summary`, annars två). Utseende och beteende följer förlagan `21st.dev/@infiniterraetincelle/components/habit-tracker`, gjord i appens egen CSS. Designen står i `docs/superpowers/specs/2026-12-15-vanor-21st-design.md`.
- Datamodell: `habits[]` (`{id, name, updatedAt, target?, accent?}`), `habitsAt`, `habitsDeleted`, och `habitMarks["habitId:YYYY-MM-DD"] = { done, at }`. Nyckeln `habitMarkKey()` i `src/lib/merge.ts`. En dag har egen tidsstämpel just för att två enheter ska kunna kryssa olika dagar utan att skriva över varandra — ändra inte det till en lista på vanan.
- `target` är veckans mål 1–7 (standard 7 för äldre vanor), `accent` är en av `sky`, `violet`, `amber`, `emerald`, `rose` (äldre vanor får färg cykliskt via `habitAccent`). `HABIT_ACCENTS`, `isHabitTarget` och `isHabitAccent` i `merge.ts`; `cleanState` i `worker/index.ts` och `isValidState` i `sync.ts` avvisar trasiga värden men klarar vanor utan fälten.
- En avkryssning (`done: false`) är en riktig ändring och måste bevaras av `pruneHabitMarks` även efter TTL, annars kan en gammal tick återuppstå från en annan enhet.
- Veckan är en riktig mån–sön-vecka via `habitWeek(todayKey)` i `src/lib/habits.ts`; dagrubrikerna är `Mån Tis Ons Tor Fre Lör Sön` och idag kommer från riktigt datum. `habitWeekStats` räknar avbockat/möjligt, vanor i mål och procent. Sviträkningen ligger kvar i `habits.ts` och visas som liten rad i vanecellen; gårdagens svit räknas innan dagens kryss är satt.
- Tavlan: rubrik med kalenderikon, beskrivning och veckochip; **Rensa veckan** (avstängd vid 0 avbockade) rensar veckans dagar och visar en ångra-banner i 5 sekunder; sammanfattning med tre siffror och en `role="progressbar"`; tabell med kolumnerna Vana, sju dagar och Klart. Korten behöver `overflow-wrap`/ellips som förut; tabellen har `min-width: 560px` inuti `.habits__table-wrap` (`overflow-x: auto`), så sidan aldrig får sidledes scroll (28 px dagrutor).
- Dagrutorna är `button` med `role="checkbox"` och `aria-checked`: piltangenter, Home/End flyttar fokus, mellanslag växlar, och hela rutnätet har ett tabbstopp (roving tabindex, `aria-activedescendant`-mönstret utan aktiv descendant — fokus flyttas). Idag har `data-today="true"`, mossa-ruta, prick i rubriken och ring i cellen.
- `useTasks`: `addHabit(name, {target, accent})`, `updateHabit(id, changes)`, `clearHabitWeek(days)` och `restoreHabitMarks(keys)`. Pennan i Klart-kolumnen öppnar ändring; krysset tar bort med appens `UndoToast`. Formuläret har namn, mål 1–7 och fem färgradio; Escape stänger. `browser-test.mjs` vanedel testar den nya DOM:en (`.habits__row`, `.habits__day`, `.habits__clear`, `.habits__undo-btn`).

## Egen kalender (ersätter Google-inbäddningen)

- `CalendarPanel` (`.calendar`, `#calendar-title`) är appens egen kalender: månadsrutnät (`.cal__grid`, `.cal__cell`) med en daglista under. Allt är `SyncEvent` i `events[]` (`{id, title, day, time, endTime, repeat, color?, endDay?, note, updatedAt}`) plus `eventsDeleted`. Datum är `YYYY-MM-DD`, tid `HH:MM` eller `null`. `color` är en av referensens fem kategorier (`etc`, `personal`, `business`, `family`, `holiday`) och mappas till appens fem pasteller i `EVENT_COLOR_TINT`; äldre händelser utan `color` faller tillbaka på `eventTint(id)`. `endDay` är sista dagen (inklusive) för ett flerdygnsevenemang.
- En händelse kan upprepas (`repeat`, samma regler som en uppgift). Den behåller ett `day` — nästa förekomst — och rullas fram av `rollEvent` i `src/lib/events.ts`. Rullningen sker i `rollAll` i `useTasks` (vid start, dygnsbyte och efter en synk), aldrig på servern. `addEvent`/`updateEvent` returnerar den dag händelsen landade på, och panelen följer med dit — annars står den kvar på ett förflutet datum som står i fältet.
- "Nu"-raden (`.cal__now`, `NowStrip.tsx`) visar pågående händelse, nästa och antal kvar. Den har egen klocka så bara raden ritas om; texten kommer från `nowLine`/`nowLineText` i `events.ts`. En händelse utan sluttid räknas som pågående i `RUNNING_MINUTES` (30).
- Veckans belastning under dagens rubrik (`.cal__day-load`) kommer från `weekLoad` och räknar kalenderveckan söndag–lördag, samma som månadsrutnätet och veckovyn. Uppgifternas egen vecka i `src/lib/days.ts` (`startOfWeek`, `weekDays`) är fortsatt måndag–söndag; kalendern använder `startOfCalendarWeek` och `calendarWeekDays`.
- Kalendern och uppgifterna pekar på samma dag: daglistan visar **N uppgifter väntar** (öppna uppgifter med `task.day === vald dag`; odaterade räknas inte), och varje händelse har textlänken **Gör en uppgift** (`.cal__make-task`) som anropar `addTask(event.title, event.day)` via `App.tsx`. Länken visar **Uppgift tillagd** i 2,6 s. Lägg inte en ny ikon i `.cal__tools` för detta — de knapparna är hover-only på dator.
- **Händelserna i månadsrutorna** följer 21st.dev-förlagan: varje ruta har ett `.cal__cell-select`-lager som väljer dag och en etikett per händelse (`.cal__chip`, 29 px hög, 10 px text på telefon och 12 px från 621 px) med tid före titeln. En `ResizeObserver` på första cellens `.cal__chips` mäter hur många 29 px-etiketter som får plats (min-höjd 2 rader på telefon, 3 från 621 px, 4 från 1024 px); blir det fler visas `+N fler` (bara `+N` synligt under 620 px) som öppnar en popover (`.cal__pop`) med alla dagens händelser. Klick på en etikett redigerar händelsen, klick på tom yta väljer dag och dubbelklick börjar en ny händelse kl. 09:00. Flerdygn (från `day` till `endDay`, inklusive) ritas som sammanhängande etiketter: vänsterrundade på första dagen, raka i mitten, högerrundade på sista och `::after` som blöder in i nästa cell. Fortsättningsdagar visar bara färgad bar. Förflutna händelser får `data-past="true"` och genomstrykning. Färgen kommer från `eventTintFor(event)` (vald kategori, annars id-hash). Under 620 px är 24-tidstexten 8 px så titeln får plats; under 360 px visas bara titeln eftersom cellen är ca 35 px bred. Förflutna händelser följer `isPastOn`: en heldagshändelse är aktuell hela sin dag och ett flerdygn är först förflutet dagen efter `endDay`. `data-has-events` sitter kvar för webbläsarsviten.
- **Verktygsraden** (`.cal__bar`) följer förlagan: vänster `.cal__bar-left` med primär **Ny händelse** (`.cal__new`) och **Idag** (`.cal__today`, `CalendarClockIcon`), mitt `.cal__nav` med `‹ titel ›`, höger `.cal__view` med meny. Titeln är `monthLabel` i månad, `weekRangeLabel` i vecka ("December 2026" eller "Dec – Jan 2027") och `dayTitle` i dag ("tis 15 december 2026"). **Idag** är alltid klickbar. Under 620 px är **Ny händelse** och **Idag** 36 × 36 px ikonknappar (orden i `.cal__new-label`/`.cal__today-label` göms), vyn visar sin första bokstav och titeln får brytas; på 320 px är pilarna 26 px breda och titeln 12 px. Mellan 1001 och 1160 px (smal högerspalt) blir knapparna också ikonknappar så titeln får plats.
- **Vyväljaren** är en meny (`.cal__view-trigger`, `.cal__view-menu`, `.cal__view-option` med `role="menuitemradio"` och `aria-checked`) med Månad M, Vecka W, Dag D. Tangenterna M/W/D byter vy globalt utom när ett inmatningsfält, textarea, select eller `contentEditable` har fokus; meny­tangenter (ArrowUp/Down, Home/End, Escape) och klick utanför stänger menyn. Den gamla omkopplaren `.cal__switch` finns kvar i `shell.css` men används inte av kalendern.
- Under 620 px är formulärfältet 44 px med 16 px text, `.cal__row` är ett rutnät med dagen full bredd, **Starttid** och **Sluttid** på samma rad och **Upprepas** på egen rad; **Sista dagen** och **Färg** ligger som egna rader under. Lägg inte tillbaka flex-wrap i `.cal__row` — då hoppar formuläret när det fylls i. Färg väljs med fem `.cal__color`-knappar (44 px i arket) och sparas som `color`; **Sista dagen** sparas som `endDay` när den är efter första dagen, annars visas ett felmeddelande. Fältet har ingen `min`-spärr så vårt eget felmeddelande alltid hinner visas.
- Kalendermatematiken ligger i `src/lib/events.ts` (testad i `events.test.ts`); komponenten ska inte räkna månader själv.
- Google-iframe-vägen är borta. Det gamla state-fältet `calendar`/`calendarUpdatedAt` finns kvar för bakåtkompatibilitet men läses inte av någon yta — ta inte bort det utan att först migrera rum. CSP har `frame-src 'none'`.

## Kalenderns vyer

- `CalendarPanel` har tre lägen: `Månad` (`MonthView.tsx`), `Vecka` och `Dag` (`TimelineView.tsx`). Alla läser samma `events[]`; läget avgör bara formen.
- Verktygsraden och vyvalet ligger i `CalendarPanel`, inte i vyerna: `step()` stegar en månad (och flyttar vald dag till samma dagnummer i nya månaden), en vecka eller en dag efter läget, `goToday()` sätter alla tre till idag, och `label` väljer `monthLabel`, `weekRangeLabel` eller `dayTitle`. Vyerna får bara `onDay` (och `onSelect` i månaden) — de äger ingen navigering.
- **Månadsrutnätet** börjar på söndag (`monthGrid` använder `startOfCalendarWeek`; `weekdayHeaders` ger "sön"…"lör"). Månadsvyn visar en daglista under rutnätet med appens tidigare funktioner (gör en uppgift, redigera, ta bort, schemalagda uppgifter); det är en behållen Min dag-funktion utöver förlagan.
- **Tidslinjen** ritas 00–24 (`TIMELINE_START=0`, `TIMELINE_END=24`), 24 rader × 72 px (`--tl-line: 72px`), med fyra klickbara kvartstider per timme (`.tl__hit`, `data-slot-time` = `HH:00/15/30/45`). Klick på en kvartstid öppnar fortfarande `.slot-choice` (Händelse/Uppgift/Avbrå). Timkolumnen är `3rem` på telefon och `4rem` från 621 px. Ingen sidledes scroll: veckan har sju kolumner `minmax(0, 1fr)` även på 320 px (`.tl__scroll` har `overflow: visible`). Vecka börjar på söndag (`calendarWeekDays`); dagvyn har ingen egen dagrubrikrad, titeln står i verktygsraden.
- **Heldagsraden** (`.tl__allday`) ritas bara när veckan/dagen har en heldags- eller flerdygnshändelse. Den har labeln **Heldag** till höger i tidskolumnen, en 29 px-pill per händelse, titel bara på startdagen (eller första kolumnen om händelsen börjar före veckan) och samma blödning mellan dagar som månaden.
- **Överlapp** i tidslinjen: `placeSpan` sorterar på starttid, längst först vid lika start, och lägger varje block i första lediga lane. Lane 0 är 0 % / 100 %, lane n är `n × 10 %` left och `(100 − n × 10) %` width med `z-index: 10 + n` (kaskad, inte lika delning). `SpanBlock` har `{event, offset, span, column}`; `offset` och `span` är minuter från midnatt. En händelse utan sluttid är 30 min; ett slut före starten behandlas som saknat. Block under 45 min visar titel + starttid på en rad; 45 min eller mer visar titel och `start–slut` på två rader. Förflutna block genomstryks (`data-past`). Uppgifter med tid ritas som ofärgade streckade block (`.tl__event--task`).
- **Nu-linjen** (`NowLine.tsx`, `.tl__now`) ritas bara i idag-kolumnen i vecka och dag; `--now-hours` är timmar sedan midnatt och positionen är `calc(var(--now-hours) * var(--tl-line))`. Den ligger i `.tl__lane` (inte över hela `.tl__rows`) och är dekorativ (`aria-hidden`); `NowStrip` ovanför säger samma sak i ord.
- Vecka på telefon är samma sju kolumner och 72 px-rader som på datorn; ingen agenda finns kvar (`.ta__*` är borttagen). `useMediaQuery` används bara för att välja ark eller inline-formulär.
- Formuläret är `EventForm.tsx` och används av alla tre vyer. Lägg inte till ett fjärde.
- Tidsfälten är `src/components/TimeField.tsx`: en textruta där bara siffror behålls och kolonet kommer av sig självt, plus två knappar som flyttar tiden en kvart (`stepTime` i `src/lib/events.ts`). På telefon (`native`) används telefonens egen klocka med `step={900}`; `ScheduleDialog` använder samma steg. Lägg inte till en tredje tidsväljare.
- Dragningen från uppgiftslistan till kalendern ägs av `src/hooks/useTaskDrag.ts`: ett långt tryck (300 ms) startar den på telefon och 6 px rörelse räcker med musen, så en vanlig scroll eller ett klick aldrig råkar flytta en rad. Kalendern märker sina mottagare med `data-slot-day` och `data-slot-time`; `dropSlot` ritar ringen (`[data-over='true']`) och släppet öppnar `ScheduleDialog`, som sparar först vid **Lägg i kalendern**. Ändra inte `data-slot-*` utan att ändra `slotAt()` i kroken.
- Dagrutornas `aria-label` kommer från `longDayLabel` ("torsdag 3 december", ", idag"), aldrig från `cell.key`. `CalendarPanel.submit()` kontrollerar sluttid och att dagen är ett riktigt datum — datumfältet går att tömma, och en händelse utan dag kan inte sparas.

## Ångra borttagning

- Uppgiftslistan har sin egen ångra-rad (`.undo`). Händelser, bokmärken, vanor och mallar använder den gemensamma raden längst ner (`UndoToast.tsx`, `.undo-toast`, 8 s).
- `undoLastRemoved` i `useTasks` lägger tillbaka raden med ny `updatedAt` och tar bort gravstenen; en vana tar med sig sina dagmarkeringar. Lägg inte tillbaka en rad med sin gamla tidsstämpel — då vinner gravstenen och raden försvinner vid nästa synk.

## Telefonens veckovy, knapprader och bokmärken 2026-12-09

- Veckovyn är samma tidslinje på alla bredder. Agendan (`agenda`, `.ta__*`) är borttagen. Under 620 px är `.tl` minst `2.9em + 7 × 80px` bred inuti `.tl__scroll`, som scrollar i sidled. Vyn rullar till idag när veckan visas.
- `.tl` använder `overflow: clip`, inte `hidden`: `hidden` gjorde `.tl` till en egen scrollruta, och då fastnade inte `.tl__hour` vid kanten. Timkolumnen och rubrikens/all-day-radens gutter är `position: sticky; left: 0` med ogenomskinlig bakgrund. `.tl__spans` tomma gutter-ruta får ingen bakgrund — den ligger över timsiffrorna och skulle dölja dem.
- `.surface-strip` har två kolumner (anteckning + vanor). `BookmarkShelf` är borttagen ur `App.tsx`, men `bookmarks` / `bookmarksAt` / `bookmarksDeleted` finns kvar i state, merge, sync och Worker. Ta inte bort fälten utan migrering.
- Ett vanenamn är max 120 tecken (`MAX_HABIT_NAME`) och radbryts i stället för att klippas. Telefonraden är `minmax(0, 1fr) auto auto` med de sju dagarna på rad 2 och 32 px träffyta.
- Telefonens knapprader ligger i `src/styles/responsive.css` i 620 px-blocket: centrerade, radbryts, minst 32 px, och uppgiftsradens verktyg får en egen rad under texten. `.cal__actions .button` har `white-space: nowrap` så två etiketter aldrig ger olika knapphöjd.

## Telefonpolish och borttaget sökfält 2026-12-13

- **Google-sökfältet är borta.** `SearchBar.tsx`, `src/lib/search.ts` och alla `.search*`-regler är raderade, liksom fältets plats i `App.tsx`, i telefonordningen och i fokusläget. Lägg inte tillbaka det utan att ägaren ber om det. `SearchIcon` ligger kvar i `Icons.tsx` men används inte.
- **`.dock`** är ett flytande fält (se avsnittet om skal och navigering 2026-12-15). Det skickar `COMPOSE_TASK_EVENT` / `COMPOSE_EVENT_EVENT` / `COMPOSE_HABIT_EVENT` via `src/lib/dock.ts`; `TaskList` fokuserar sitt fält, `CalendarPanel` öppnar samma `openNew` och `HabitBoard` öppnar sitt formulär och fokuserar `.marks__input`. `OPEN_ACCOUNT_EVENT` öppnar kontopanelen. Lägg inte in nya funktioner i fältet — det är en genväg till det som redan finns. `.shell` har bottenfyllnad så inget skyms.
- **Ark:** `Sheet.tsx` äger skalet (`.sheet`, `.sheet__card`, `.sheet__grip`) och stängs med ett drag nedåt (över 90 px), Escape, Avbryt eller ett tryck utanför. `body.is-sheet-open` låser sidan och gömmer dockan. Arket ritas i en portal längst ner i `<body>` — se avsnittet om schemaläggning 2026-12-13.
- **Veckan:** 92 px dagkolumner under 620 px, halvtimmeslinje i `.tl__slot` och `.tl__event::after` som ger korta block ett 44 px träffområde utan att ändra deras höjd. `TimelineView` centrerar idag igen via `ResizeObserver`, men bara när `scrollLeft === 0`.
- **Laddning:** `TaskList` får `loading` (från `tasks.status === 'loading'`) och visar `.skeleton` i stället för tomt kort, så sidan inte hoppar när kontots lista kommer.
- **Säkerhetssviten:** `connect-src` får namnge `'self'` och `https://cloudflareinsights.com` (plattformens mätare), aldrig en wildcard. "no server version leak" tittar på `x-powered-by` och versionssiffror i `server`, inte på ordet cloudflare i vilken rubrik som helst.

## Vision board 2026-12-13

- **Vyer i sidhuvudet:** `.view-tabs` håller tre lägen — **Idag**, **Fokus** och **Tavla** — som en `SegmentedControl` (`role="radiogroup"`, `role="radio"` med `aria-checked`, se avsnittet 2026-12-15). `App.tsx` har `view` (`day` | `board`) och `chooseView`; vyn ligger i adressen som `#tavla` via `history.replaceState`, och `hashchange` läser av den. Lägg inte vyn i kontot: den hör till skärmen.
- **Sparat:** `SyncState.board` (`BoardItem[]`) + `SyncState.boardAt`. Fälten är valfria i typen så en gammal rumsversion öppnas, men `normalizeState` fyller dem. Hela tavlan vinner eller förlorar tillsammans; `deltaState` skickar den bara när `boardAt` skiljer. Vill du merga per sak i stället, måste `boardAt` ersättas av `updatedAt` per sak och tombstoner läggas till — ändra då `mergeStates`, `cleanState` och `merge-test.py` tillsammans.
- **Gränser:** högst 60 saker, 2000 tecken text, 300 kB per bild, 700 kB bilddata totalt. Samma tal finns i `src/lib/board.ts` och används av `sync.ts` och Worker; höj dem inte utan att mäta synkbrastens 1 MB.
- **Bilder:** `src/lib/image.ts` skalar om till JPEG i steg. Den som lägger till en bild måste placera den med `viewRef` (inte `view` från renderingen som startade filen) och räkna om budgeten mot `boardImageChars`.
- **Gester:** allt går genom `pointers` + `gesture` i `VisionBoard`. Ett finger på en sak flyttar, två på samma sak ändrar storlek och vrider, två på ytan zoomar, ett på tom ytan flyttar vyn. Håll `touch-action: none` på ytan och `user-select: none`, annars kommer studs och markerad text tillbaka.
- **Knappar:** varje sak är en `<button>` med `aria-pressed`, så Tab, piltangenter, `+`/`-` och Delete fungerar. Nya ytor på tavlan ska också vara knappar, inte `div` med `onClick`.
- **Telefon:** `.layout--board` är flex-kolumn, `.board` fyller resten och `.shell` tappar dockans bottenfyllnad. Kalenderns `.cal__new` är gömd under 620 px; bottenfältets plusknapp öppnar menyn där **Ny händelse** finns. Webbläsarsviten rullar fram kalendern och väljer **Ny händelse** i menyn på telefon.

## Schemalägg med en knapp och händelseark 2026-12-13

- **En knapp per uppgiftsrad:** `.task__schedule` öppnar samma ark som ett släpp gör. Ordet **Schemalägg** syns över 620 px, bara ikonen på telefon i en mjuk mossram med 44 × 44 px yta. `onPointerDown` stoppar propagation: radens långtryck startar annars ett drag och då öppnas ingen dialog. Drag och släpp, kalenderns tomma timmar och `openSchedule` finns kvar som andra vägar.
- **`src/components/Sheet.tsx`** är skalet för alla små formulär: handtag, drag nedåt över 90 px, Escape, ett tryck utanför och `body.is-sheet-open`. Det ritas med `createPortal(..., document.body)`. `.layout` har en `transform` från `rise`-animationen, och en transform gör rutan till ram för sina fasta barn — arket hamnade då längst ner i kalendern i stället för längst ner på skärmen, vilket såg ut som ett inline-formulär. Lägg inte tillbaka det som ett vanligt barn i trädet.
- **`ScheduleDialog`** får `todayKey` och har tre dagval (**Idag**, **Imorgon**, **Välj datum** med datumfält), native `input[type=time]` med `step={900}` och en sluttid som fylls i 30 minuter efter starten. `endTouched` hindrar en handvald sluttid från att skrivas över. Primär **Lägg i kalendern**, **Avbryt** som textknapp.
- **Händelseformuläret** (`EventForm`) får `native` på telefon: `TimeField` renderar då `input[type="time"]` i stället för det skrivna fältet, och titelfältet hoppar över `autoFocus` så tangentbordet inte täcker arket direkt. `CalendarPanel` väljer ark under 620 px med `useMediaQuery` och behåller `.cal__edit` över. Det finns fortfarande bara ett formulär, så alla tre vyer delar fält.
- **CSS:** `.sheet .cal__input` har `min-width: 0`, annars trycker datumfältets egen bredd ut kortet 40 px. Fälten är 16 px text och 44–48 px höga, `.cal__row` är en kolumn och `.cal__actions` en grid (textknapp **Avbryt** + stor **Spara händelse**) under 620 px.
- **Prov:** webbläsarsviten har fall för knappens storlek och etikett, att arket ligger längst ner, den automatiska sluttiden, att händelseformuläret är ett ark i `<body>` på telefon med ett fält per rad, och att en bred skärm behåller formuläret i panelen.

## Telefonordning och ihopfälld timer 2026-12-13

- **Ordningen på telefon** är vald av ägaren: anteckningar, att göra, kalender, vanor, timer. Under 860 px blir `.layout:not(.layout--board)` och `.surface-strip` `display: contents`, så deras paneler får egna `order` i `.shell` (masthead 1, anteckning 2, uppgifter 3, kalender 4, vanor 5, timer 6, install/offline 7, konto 8, sidfot 9). `.layout--board` har order 2, annars hamnar tavlan högst upp. Ett nytt `.shell`-barn utan `order` hoppar först i listan.
- **Bred skärm är orörd:** `.layout` är grid med två kolumner, `.surface-strip` grid med anteckning och vanor, timern under listan. Ändra inte de reglerna när telefonordningen justeras.
- **Timern fälls ihop** i `TimerPanel`: `open` läses från `dagens.timerOpen.v1` (`true`/`false`, öppet om inget är sparat) och skrivs i en `useEffect`. Rubriken ligger i en `<button className="timer__toggle">` med `aria-expanded` och `aria-controls="timer-body"`; kroppen är en `<div id="timer-body" hidden={!open}>`. Göms med `hidden`, aldrig genom att tas bort — timern ska rinna vidare och en halvskriven egen tid finnas kvar. Ljudknappen visas bara när panelen är öppen. Ihopfälld panel är ca 78 px hög; `.timer[data-open='false'] .timer__head` tar bort bottenmarginalen.
- **Prov:** webbläsarsviten mäter toppositionerna för de fem ytorna, att timern börjar öppen, att ett tryck fäller, att 44 px-träffytan håller på telefon, att läget finns kvar efter omladdning och att Enter på rubriken öppnar igen.

## Tavlan på telefon: vägen ut och kanterna 2026-12-13

- **Klar** (`.board__tool--done`) ligger i `.board__tools` överst på tavlan och syns alltid, även när inget är valt. `resetMode()` i `VisionBoard` tömmer `pointers` och `gesture`, sätter `selected` och `draft` till null och blurrar fokus, så en sak inte väljer sig själv igen via `onFocus`. Ett tryck på tom yta avmarkerar redan i `onPointerDown`; lägg inte tillbaka en meny som bara går att stänga med ett kryss.
- **Pekare:** `window` lyssnar på `pointerup`/`pointercancel` och tar bort id:t ur `pointers`, annars blev en pekare som släpptes utanför ytan kvar och två fingrar såg ut som en nypning — det var det som fick ytan att fastna.
- **Bakknappen:** tavlan har egen historikpost (`pushState` med `{ mdBoard: true }` i `App.tsx`). `popstate` stannar på tavlan och skickar `resetSignal` till `VisionBoard` när `boardBusy` är sant (något valt eller redigeraren öppen); annars sätts vyn till dagen. En länk rakt till `#tavla` får en dag-post bakom sig i en `useEffect` vid start. `resetSignal` är en räknare — öka den för att be tavlan lämna redigeringsläget.
- **Kanter:** `clampBoardItem` är den hårda gränsen: hela saken ligger innanför ytan redan medan fingret är nere, och en sak kan fylla hela brädan (bredden/höjden kapas till brädan). `BOARD_KEEP` finns inte längre. `settleBoardItem` är samma funktion och behålls för äldre anrop. Piltangenter, `+`/`-` och reparationen `settleBoard` går genom den. `movedInLabel` ger meningen vid reparation.
- **Magnetisk snapping:** `snapBoardItem(item, others, tröskel)` drar en sak de sista pixlarna till brädans fyra kanter, brädans mitt och andra sakers kanter. `snapBoardBox` gör samma sak för höger/botten vid storleksändring, så en sak kan fylla exakt till kanten. `VisionBoard` skickar `BOARD_SNAP / scale`, så tröskeln är några skärmpixlar vid varje zoom. Lägg snappen efter `moveBoardItem`/`resizeBoardItem`, aldrig före clampen.

## Rutnät på tavlan 2026-12-14

- **Knappen Rutnät** (`.board__tool--grid`, `aria-pressed` när det finns rutnät) ligger i tavlans översta rad och visar storleken på det nyaste rutnätet (`3×2`), precis som när det bara fanns ett. Den öppnar `Sheet` med rubriken **Rutnät**.
- **Ett enda flöde i arket (2026-12-14):** **1. Storlek** (Hela tavlan, Halva tavlan, Liten), **2. Rutor** (2×2, 3×2, 3×3, 4×3), **3. Plats** (de nio platserna, `BOARD_GRID_PAD` → `t1`…`b3`), sedan **Lägg till rutnät**, som är den enda vägen att lägga till. Den separata vägen **Lägg till ett litet rutnät** finns inte längre: ett litet rutnät är ett val i samma flöde. En rubrik per steg gör ordningen självklar, så ingen behöver undra vilken knapp som kommer först.
- **Standardvalet gör att knappen alltid kan tryckas:** `DEFAULT_GRID_COVERAGE` = `'whole'`, `gridSize` = 3 × 2 och `DEFAULT_GRID_AREA` = `'m2'`. Trycker man utan att välja något får man en 3×2 över hela tavlan, alltså samma stora rutor som förut (800 × 800 bordspixlar på datorn, 267 × 600 på telefon). Lägg aldrig tillbaka `gridAreaRect` i standardvalet: det var det som gav små rutor i ett hörn och ägaren sa ifrån 2026-12-14.
- **Platsknapparna** är avstängda bara när Storlek är **Hela tavlan**, och en rad säger `Hela tavlan behöver ingen plats.` Annars är de valbara direkt och **I mitten** är förvald. De väljer platsen för det nya rutnätet; de flyttar inte ett rutnät som redan ligger på tavlan (det flyttas med pricken i hörnet). Ett valt platsläge syns med mossfärg och `aria-pressed`.
- **Storlekarna:** `sizedBoardGrid(id, cols, rows, coverage, area, frame)` räknar ut boxen. `whole` = hela tavlan (skala 1), `half` = halva arean med tavlans form (skala `Math.SQRT1_2`), `small` = en niondel (skala 1/3). `newBoardGrid` och `smallBoardGrid` finns kvar som genvägar för äldre anrop och prov. `boardGridCoverage` och `boardGridPlace` läser tillbaka storlek och plats från boxen, så listan kan säga vad som ligger på tavlan; hela tavlan svarar `all` och har ingen plats.
- **Listan** `Rutnät på tavlan` visar en rad per rutnät med storlek och plats (`3×2 · Hela tavlan`, `2×2 · Liten · Nere höger`) och **Ta bort** per rad. Tomt läge: `Inga rutnät än.` Arket stannar öppet efter ett tillägg, så listan visar direkt vad som lades till; **Klar** stänger det. Högst `MAX_BOARD_GRIDS` = 12 rutnät, och då är knappen avstängd med en rad som säger varför.
- **Sparat:** `SyncState.grids` (`BoardGridItem[]` = `{ id, cols, rows, x, y, w, h }`) + `gridsAt`. Hela listan vinner eller förlorar tillsammans. `grid`/`gridAt` finns kvar bara för gamla rum: `readGrids(grids, grid)` läser listan när fältet finns (även en tom lista) och annars `gridsFromLegacy(grid)`, som ger ett rutnät med samma ruta som `gridAreaRect(area)` och id `grid-1`. En tom lista betyder "inga rutnät" och får aldrig fyllas från det gamla fältet.
- **Merge:** den nyare `gridsAt` vinner i `mergeStates`. Vid lika stämpel behålls den icke-tomma listan, eftersom en push som inte rör rutnäten skickar `grids: []` med `gridsAt: 0`. `deltaState` skickar listan bara när stämpeln skiljer. Samma validering och regler finns i `sync.ts`, Workers `cleanState`/`migrateState` och `merge-test.py`.
- **Rita:** en `.board__grid` per rutnät i `.board__world`, var och en med sin egen box, `pointer-events: none` och tunna linjer i `--grid-line`/`--grid-line-strong` (egna värden i ljust och mörkt läge). Linjetjockleken räknas om som `1,2 / view.scale` och skickas inline både som `borderWidth` och i gradienten. Ett valt rutnät får mossfärgad kant.
- **Handtaget** `.board__grid-grip` är en prick i rutnätets övre vänstra hörn med 44 × 44 skärmpixlars träffyta (`scale(1 / view.scale)`). Storleken (`3×2`) syns som en liten chip när rutnätet är valt eller pekaren är över pricken. Lägg inte tillbaka en stor etikett där: den låg över bilden i första rutan.
- **Gest:** `data-board-grid` på handtaget väljer rutnätet och startar `move-grid`. Sakerna vars mitt ligger i rutnätets box följer med (`gridFollowers` + `moveGridWithItems`) med det steg rutnätet faktiskt flyttades, så en bild stannar i sin ruta även vid brädans kant. `data-grid-handle` (nw/ne/sw/se) startar `resize-grid`; minsta storlek är `MIN_GRID_SIZE` (160). Piltangenter flyttar rutnätet och sakerna, Delete tar bort det.
- **Valt rutnät** visar `.board__actions` med **Ta bort rutnät**; **Klar** lämnar läget som förut. Högst `MAX_BOARD_GRIDS` = 12 rutnät per tavla.
- **Snapping till en ruta:** `snapItemToGrids` drar en saks vänster/topp mot kanterna i den ruta saken mitt ligger i, och `snapBoxToGrids` gör samma sak för höger/botten vid storleksändring. Båda körs efter `snapBoardItem`/`snapBoardBox`, så brädans egen kant fungerar som förut. Samma tröskel: `BOARD_SNAP / scale`.
- **Ett tryck på en tom ruta** hittas med `gridsCellAt`, som frågar det översta rutnätet först; menyn `.board__cell-menu` (Välj bild, Text, Kort, Avbryt) öppnas som förut. En ruta med en sak kräver ingen särskild kod: trycket träffar saken.
- **Placering:** `cellBox` ger rutan som box; bilden sparas med den boxen och beskärs av `object-fit: cover`, text och kort fyller rutan med orden i mitten. `pendingCell` i `VisionBoard` håller rutan medan filväljaren är öppen, så bara första bilden hamnar där.
- **Prov:** `src/lib/board.test.ts` (210) har fall för flera rutnät: att ett nytt rutnät täcker hela tavlan med 800 × 800-rutor, att standardvalet (hela tavlan, 3×2) gör samma ruta, att Hela tavlan struntar i platsen, att Halva tavlan är halva arean med tavlans form, att Liten ligger i den valda niondelen i båda ramarna, att storlek och plats läses tillbaka för listan, att en plats flyttar utan att krympa, att ett fullt rutnät inte kan flyttas, de nio platserna och hela tavlan i båda ramarna, rutor och träff, översta rutnätet vinner, snapping mot rutnätets kant, att saker följer med vid flytt (även när rutnätet stoppas av kanten), migration från en gammal tavla, spara/merga/skicka listan och JSON-rundtur. Webbläsarsviten har fall för standardvalet, den avstängda platsraden, `Inga rutnät än.`, att knappen syns utan skroll, listans rader och borttagning ett i taget. `merge-test.py` har fyra nya fall för flera rutnät (104 totalt).

## Mobilbrädan 2026-12-14

- **Egen storlek:** en skärm på högst 620 px (`BOARD_PHONE_WIDTH`) får `BOARD_PHONE` = 800 × 1200 bordspixlar i stället för `BOARD_DESKTOP` = 2400 × 1600. `boardFrameFor(window.innerWidth)` väljer ram, `VisionBoard` följer `matchMedia` och byter ram vid vridning. Alla funktioner i `board.ts` tar ramen som sista argument med den stora brädan som standard (`clampBoardItem`, `snapBoardItem`, `snapBoardBox`, `settleBoard`, `gridAreaRect`, `gridCells`, `gridCellAt`, `newBoardItem`, `resizeBoardItem`, `moveBoardItem`). Skicka alltid `frameRef.current` i `VisionBoard`, aldrig konstanterna, annars hamnar saker utanför mobilbrädan.
- **Ingen sidledes panorering och ingen zoom på telefon:** vyn följer samma regel som datorn (`boardFitView` + `clampView`): brädan ryms, så `clampView` centrerar den i båda leden och en dragning flyttar inget. Varken `+`/`−` eller nypzoom finns. Bara **Passa** är kvar i zoomgruppen (`.board__zoom:not(.board__zoom--text)` göms i 620 px-blocket). Ytan har `aspect-ratio: 2 / 3` så brädan 800 × 1200 syns hel.
- **Saker utanför:** `clampBoardItem` används vid skapande, drag, storlek, tangentbord, `update()` och i `settleBoard` när tavlan öppnas. En tavla sparad på bred skärm kläms in i mobilbrädan och säger **En bild flyttades in i tavlan.** (eller motsvarande) via `movedInLabel`. Det sparas, så nästa enhet ser samma läge.
- **Rutnäten** är egna saker med sin egen box. Ett rutnät som sparats på den breda brädan kläms in i mobilbrädan av `settleBoardGrids`/`clampBoardGrid` när tavlan öppnas, så ingen linje ligger utanför 800 × 1200. Lägg inte tillbaka `BOARD_WIDTH`/`BOARD_HEIGHT` i nya tavelytor.
- **Prov:** `board.test.ts` 193 fall, varav mobilfallen täcker ramval vid 390/620/621/1024 px, inkämmning, snapping mot mobilkanten, rutnät, ny sak i mitten och drag mot hörnet. Kontrollerat i webbläsare på 390 × 844 i ljust och mörkt.

## Tavlan på dator 2026-12-14

- **Hela brädan från början.** `fit()` sätter vyn med `boardFitView(bredd, höjd, frame)` i `board.ts`: skalan är `min(bredd / brädd, höjd / brädd) × BOARD_FIT_MARGIN` (0,96), högst 1, och brädan centreras. **Passa** gör samma sak. Öppna aldrig brädan runt sakerna eller i övre vänstra hörnet: den 2026-12-14 såg båda ut som en tom, skum yta för ägaren. Zoom och panorering finns kvar som val för den som vill titta nära.
- **Ingen panorering när brädan får plats.** `clampView` centrerar en sida där hela brädan ryms (`boardFitsAt`) och låter bara en inzoomad sida panorera, med luft upp till halva rutan. Därför behövs ingen sidledes dragning vid start och ytan ger ingen sidledes skrollrad. Brädan kan aldrig dras bort.
- **Hjulet zoomar vid pekaren, mellanslag panorerar.** Ett hjulhändelse över ytan zoomar kring pekaren. Håll **mellanslag** och dra: då blir draget en panorering även över en sak, och `.board__stage` får `data-pan` så markören blir en hand. Tangenten gör inget när hela brädan ryms, eftersom det inte finns något att panorera till. Ett tryck på tom yta avmarkerar och **Klar** lämnar redigeringsläget.
- **Nya saker kläms in med sin riktiga storlek.** `placeBoardItem(item, center, count, frame)` lägger saken mitt i vyn och klämmer den mot kanten. Bildens `box` sätts före placeringen, annars kunde en hög bild hänga över brädans underkant.
- **Rutnäten ligger på brädan** med egen box, så 3×2 högst upp till höger ligger innanför kanten och varje ruta syns när brädan passas. Flera rutnät kan ligga samtidigt.
- **Verktygsraden** är `flex-wrap: nowrap` över 900 px, så den aldrig bryts i två rader på 1280 px. På telefon (≤620 px) får `.board__tool` mindre fyllnad och 12 px text och rutnätsknappens glyf gömmer sig, så Bild, Text, Kort, Rutnät (med storleken) och **Klar** ryms på en rad med 44 px höjd och Klar liten sist. Mät raden efter en ändring: alla `.board__tool` ska sluta inom 390 px. **Passa** står kvar på raden under. Lägg inte tillbaka `flex: 1 1 auto` där: då blir Klar en helbredds­knapp.
- **Brädans kant syns.** Pappret och punktmönstret ligger på `.board__world`, och `.board__stage` är den mörkare bordsytan (ljust `--paper-3`, mörkt `--paper`). Lägg inte tillbaka punkterna på `.board__stage`.

## Skal och navigering 2026-12-15: 21st-förlagorna

- **Underlag:** live-förhandsvisningarna och källkoden till *floating-navbar* (`arihantcodes_1f7b8c4d`) och *segmented-control* (`ddoemonn`). Designanteckningen ligger i `docs/superpowers/specs/2026-12-15-skal-21st-design.md`. Inga Tailwind-, shadcn- eller framer-motion-paket; allt är React och vanlig CSS.
- **En gemensam `SegmentedControl<T>`** (`src/components/SegmentedControl.tsx`) används av `.theme-switch`, `.view-tabs` och `.cal__switch`. Den tar `options`, `label`, `value`/`defaultValue`, `onValueChange` och `className`. Roller: `role="radiogroup"` + `role="radio"` med `aria-checked` och roving `tabIndex`. Pilar (wrap, hoppar över disabled), Home/End, klick på valt val gör inget, hover mörknar en annan etikett, `:focus-visible` ger 1 px inre ring i tummens textfärg + lätt mossfärgad ton. Etiketten är synlig text; den riktiga knappen bär en `visually-hidden` span.
- **Måtten från förlagan:** spår 40 px (1 px ram, 3 px fyllnad, 9 px hörn), etiketter 32 px (7 × 12 px, 13/18 px, vikt 500, -0.01em), tumme 32 px med 6 px hörn. Tummen är `--ink` med ljus etikett i ljust läge och inverterad i mörkt läge. Tummen glider medan etiketten inuti rör sig åt motsatt håll (`.segmented__thumb`, `.segmented__thumb-inner`, `.segmented__thumb-labels`). Glidning 380 ms `cubic-bezier(0.22, 1, 0.36, 1)`; förlagans fjäder finns inte som paket, och `prefers-reduced-motion` stänger av rörelsen.
- **Sidhuvudet:** `.theme-switch` har **Ljust/Mörkt** (nu synliga ord, inte bara ikoner) och `.view-tabs` har **Idag/Fokus/Tavla** (Tavla i stället för Vision board för att rymmas på 320 px; vyn och `#tavla` är oförändrade). Ett valt val är radios, inte `aria-pressed`.
- **Kalendern:** `.cal__switch` är samma komponent med **Månad/Vecka/Dag**, 40 px hög även bredvid **Ny händelse** (`align-self: center`). Under 620 px bryts rubrikraden och omkopplaren står kvar till höger.
- **Klockan visar timmar och minuter.** `useClock` tickar varje sekund som förut, men `.clock__seconds` finns inte; ta inte tillbaka sekundvisaren utan att ägaren ber om det.
- **Kontoknappen i sidhuvudet.** `.account-chip` ligger i `.masthead__brand` efter ordet **Min dag**: 44 × 44 px, en 30 px avatar med kontots första bokstav eller `UserIcon` för en gäst. Den skickar `OPEN_ACCOUNT_EVENT`; `SyncPanel` fäller upp `#sync-panel`, rullar den till mitten och sätter fokus på `#account-title`. Kontopanelen längst ner finns kvar.
- **Bottenfältet `.dock`** är en glasig pill på 262 × 54 px: 8 px fyllnad, 16 px gap, 36 × 36 px knappar med 16 px lucide-ikoner (House, Users, Plus, MessageSquare, Menu), 1 px ram, full rundning, skugga och `backdrop-filter: blur(16px) saturate(1.15)`. Den ligger `position: fixed`, `bottom: max(24px, calc(env(safe-area-inset-bottom) + 12px))`. Den primära mittknappen är `--ink` (ljus i mörkt läge). `.shell` har 96 px bottenfyllnad.
- **Knapparna:** House = **Idag** (går till Idag, lämnar Fokus, scrollar till toppmarginalen), Users = **Konto** (öppnar kontopanelen), Plus = **Lägg till** (meny: Ny uppgift, Ny händelse, Ny vana), MessageSquare = **Anteckning** (scrollar till `.surface--note`), Menu = **Meny** (meny: Idag, Kalender, Vanor, Tavla). Varje knapp har `aria-label` och `title`.
- **Menyerna** (`.dock__menu`, roll `menu`, punkter `menuitem`): 128 px minsta bredd, 4 px fyllnad, 8 px hörn, 32 px rader, 16 px ikoner, fade + skala 95→100 % på 140 ms. De öppnas ovanför fältet; menyn längst till höger är högerjusterad och ryms på 320 px. Första punkten får fokus, pilar/Home/End flyttar, Escape stänger och återställer fokus till knappen, klick utanför stänger.
- **`src/lib/dock.ts`:** `COMPOSE_TASK_EVENT`, `COMPOSE_EVENT_EVENT`, `COMPOSE_HABIT_EVENT`, `OPEN_ACCOUNT_EVENT` och `scrollToPanel`. `HabitBoard` lyssnar på `COMPOSE_HABIT_EVENT`, öppnar formuläret och fokuserar `.marks__input`.
- **Fältet viker undan** för `body.is-sheet-open`, `body.is-task-dragging`, `.update-bar`, `.undo-toast`, öppen tavelbrytare och tavlan (`data-view="board"`).
- **Prov:** webbläsarsviten letar nu efter `[role="radio"]`, `aria-checked`, `#dock-add-button`, `#dock-add-menu`, `#dock-menu-button`, `#dock-menu` och **Tavla**; den har nya fall för radiogrupper, fältets mått, menyerna, tangentbord och temat. Kontrollerat i den riktiga webbläsaren på 390 × 844, 320 × 568, 768 × 1024 och 1280 × 800 i ljust och mörkt: fält 262 × 54 med 24 px till nederkanten, knappar 36 px och ikoner 16 px, omkopplare 40 px, tumme 60/65 px bred och 32 px hög, allt inom skärmen, ingen sidledes scroll, alla fem knappar och båda menyerna fungerar. Skärmbilder i `artifacts/21st-*`.
- **Prov:** `board.test.ts` 210 fall, varav 16 för den breda brädan (hela brädan i 1256 × 600, 1408 × 700 och 900 × 500, centrering, taket 1, varje rutnät och område innanför båda ramarna, 3×2 synligt vid passning och nya saker i varje hörn). Webbläsarsviten har datorfall men kan inte köras i sandlådan. Kontrollerat i den riktiga webbläsaren på 1280 × 800 i ljust och mörkt.

## Vanekort med veckans framsteg 2026-12-14

- **Formen kommer från en förlaga på 21st.dev** (habit-tracker av infiniterraetincelle): veckan som en rad kryssbara dagar, en stapel per vana för veckans framsteg och en markerad dag för idag. Ingen Tailwind och inga shadcn-klasser togs in — bara idén. Designen ligger i `docs/superpowers/specs/2026-12-14-vanor-veckokort-design.md`.
- **Ett vanekort:** `.habits__item` är ett rutnät med `.habits__name`, `.habits__days` (sju `.habits__day`), `.habits__progress` (`1 av 7`, `.habits__bar` med `.habits__bar-fill` och `.habits__streak`) och `.habits__tool`. Alla klassnamn som webbläsarsviten letar efter finns kvar: `.habits__item`, `.habits__name`, `.habits__day` (sista är idag), `.habits__streak`, `.habits__tool`, `.marks__input`, `.marks__save`.
- **Dagen:** varje `.habits__day` visar veckodagsbokstaven och en `.habits__mark`. En gjord dag fyller märket med mossa och sätter en bock (`.habits__tick`). Idag har `data-today="true"`, mossa-kant och `aria-current="date"`. `data-done` styr färgen, `aria-pressed` säger läget. Ett tryck ger `:active` en liten skalning, så svaret känns direkt, och bocken tonar in 180 ms (avstängt vid `prefers-reduced-motion`).
- **Veckans framsteg** räknas av `weekProgress(marks, habitId, days)` i `src/lib/habits.ts`, som räknar de dagar `recentDays` visar. Stapeln är dekorativ (`aria-hidden`) och har samma tal som texten, så skärmläsaren bara säger siffran en gång. Räkna inte om veckan i komponenten.
- **Träffytor:** 44 × 44 px per dag på telefon. Sju sådana rutor kräver 308 px. Därför har `.surface--habits` 10 px sidofyllnad på telefon, och under 375 px (`@media (max-width: 374px)`) ligger veckan i två rader, fyra och tre dagar, så varje ruta behåller 44 px och sidan aldrig får sidledes scroll. Ändra inte de två talen utan att mäta på 320, 375 och 390 px.
- **Dator:** samma kort, men namnet har en egen rad överst (panelen är bara halva sidan, en namnkolumn bredvid veckan blev 29 px och 23 rader), veckan och framstegen ligger under, och stapeln är högst 420 px bred. Rör inte vanorna på datorn utan att mäta panelbredden (538 px vid 1280).
- **Orört:** datamodellen (`habits`, `habitMarks`, gravstenar), sviten, sparandet, synken, ångra-raden och tomma läget. Inga kopplingar till uppgifter, anteckningar eller kalender.
- **Prov:** `habits.test.ts` 34 fall, varav 7 för `weekProgress`. Kontrollerat i den riktiga webbläsaren på 390 × 844 och 320 × 568 med touch och 1280 × 800 med mus, i ljust och mörkt: 44 px-träffytor, alla sju dagarna i en blick, inget utanför panelen, ingen sidledes scroll, kryss och avmarkering räknar om `1 av 7`, sviten följer med, långt namn radbryts utan att klippas, borttagning och Ångra fungerar, och läget finns kvar efter omladdning.

## Uppgiftsraden: Item Action List och Swipe Actions 2026-12-15

Det här avsnittet ersätter "Uppgiftsraden på telefon: en knapp och ett svep
2026-12-14". Den gamla arkmenyn, datorns separata knapprad och den femdelade
telefonsvepet finns inte längre. Raden bygger på två förlagor från 21st.dev:
**Item Action List** (`@sean0205/components/item-action-list`) och
**Swipe Actions** (`@tinkerers-labs/components/mischief-swipe-actions`).
Förlagan vinner över äldre önskemål som "datorn ser ut som förut".

- **Kortet (Item Action List).** Varje uppgift är ett kort i `ul.task-list`
  med 8 px mellanrum: 1 px ram, 8 px radie, 16 px fyllnad. Inuti ligger
  `.task__content` (flex, centrerad, 16 px gap) med en 32 × 32 px ikonruta
  (`.task__media`, fyllnad `--paper-3`, 6 px radie, `translateY(2px)` så den
  linjerar med titeln), titeln (`.task__text`, 14 px/500, 1,375 radavstånd),
  beskrivningen (`.task__desc`, 14 px/400, två rader med `line-clamp`) och en
  åtgärdsknapp (`.task__row-action`, 32 px hög, 12 px text, 6 px radie,
  skugga). **Klar** är fylld i mossa (`--moss` + `--moss-ink`), **Ej klar** är
  outline med ram. Appens extras: handtaget `.task__grip` (sortering),
  kryssrutan i ikonrutan (`.task__check`, 16 px kryssruta med 44 × 44 px
  osynlig träffyta via `::after`) och **…**-knappen.
- **Beskrivningen** kommer från riktiga fält via `taskDescription()` i
  `TaskRow.tsx`: `Klar` när den är gjord, `Upprepas …` när den upprepas, och
  `I dag` / `Ingen dag` / datum. Ingen påhittad text.
- **More-menyn (Swipe Actions).** En 32 px **…**-knapp i portalen
  (`document.body`) öppnar `.task-menu` med `role="menu"`: minst 160 px bred,
  36 px rader, 14 px text, 16 px ikoner, 4 px fyllnad, 2 px mellanrum.
  Innehållet är appens riktiga åtgärder: **Klar/Ej klar**, **Ta bort** (röd,
  `--danger`), **Schemalägg**, **Redigera** (inline i titeln), **Upprepa…**
  (befintliga `Sheet` med fyra chips), **Flytta upp** och **Flytta ner**
  (avstängda i ändarna). Fokus går till första raden; ArrowUp/ArrowDown/Home/
  End/Escape/Tab hanteras. Escape och ett val återför fokus till **…**;
  Redigera lämnar fokus i fältet. Menyn stängs vid klick utanför, resize och
  scroll, och rättas mot `document.documentElement.clientWidth` så en
  skrollrad inte flyttar den. `MENU_ITEM_HEIGHT`/`MENU_PAD` i `TaskRow.tsx`
  måste ändras om antalet menyrader ändras (7 i dag).
- **Svepet (Swipe Actions).** Panelerna ligger bakom `.task__content` i den
  klippta `.task__clip`. Ledande sida har en åtgärd: **Klar/Ej klar**
  (primary, mossa). Släpande sida har två: **Ta bort** (destructive, röd med
  vit text via `--danger-solid`/`--danger-solid-ink`, ytterst till höger) och
  **Kalender** (neutral, `--paper-3`). Varje åtgärd är 76 px bred
  (`flex-basis: 0`, `flex-grow: 1`, 20 px ytterkantfyllnad) med 20 px ikon och
  12 px text; listan vänds så att den *första* släpande åtgärden (Ta bort)
  hamnar på ytterkanten och är den ett helt svep kör. Etiketten **Kalender**
  är kortformen som ryms i 76 px; menyn säger **Schemalägg**. Tröskel:
  `max(bredd * 0,6, 76 * antal + 72)`. Gummiband 0,3 (avstängt vid nedsatt rörelse);
  axellås 6 px; fart över 0,5 px/ms öppnar; en halv öppning eller ett svep
  under tröskeln stänger. Ett helt svep sätter `data-state="committing"`,
  animerar raden `max(bredd, 480)` px i 220 ms och kör sedan åtgärden.
  `data-armed` slår på övergången i 160 ms när tröskeln passeras, som i
  förlagan. `role="status"`-raden (`.task-status`) visar `Borttagen “…”` +
  **Ångra** och annars ledtråden `Svep en uppgift eller använd ….`.
- **Svepets regler:** bara en rad öppen åt gången (ägaren är `TaskList`),
  klick utanför stänger, klick på en öppen rad stänger utan att bocka av,
  klicket efter ett svep sväljs, Escape stänger, och knapparna i en stängd
  panel är `aria-hidden` + `tabIndex={-1}`. Svepet är avstängt när menyn är
  öppen, vid `pointercancel` och när `body.is-task-dragging` sätts.
- **Kalenderdragningen** (`useTaskDrag`) väntar nu 300 ms för både mus och
  touch, eftersom ett snabbt sidledes musdrag är ett svep. Rörelse över 6 px
  avbryter trycket. Långtryck på en knapp i raden startar inget drag; bara
  text, beskrivning och kortets yta. Handtaget startar sortering via
  `beginSort` och stoppar både svep och kalenderdrag. Kalenderns
  `data-slot-day`/`data-slot-time` och `ScheduleDialog` är oförändrade.
- **Avvikelser från förlagorna, medvetet:** förlagans demo har `max-w-md` runt
  listan och en `ul` med delningslinjer; hos oss fyller korten panelen och
  ligger 8 px isär (Item Action List-korten), eftersom listan delar panel med
  kalendern. **…** syns alltid dämpad (0,75) på touch (`@media (hover: none)`)
  och följer annars förlagans hover/focus-regel; annars gick menyn inte att nå
  på telefon. Ikonrutans 32 px är kvar men har en osynlig 44 px-träffyta.
  Menyknappen ligger ovanför dockan (`z-index: 65`). Den smala kolumnen
  700–1000 px och skärmar ≤350 px radbryter som förlagans `flex-wrap`: texten
  på första raden och åtgärd + **…** längst ner till höger. På 390 px och
  bredare står allt på en rad.
- **CSS:** reglerna ligger i `src/styles/tasks.css` (`.task*`, `.task-menu*`,
  `.task-status*`, `.task-repeat*`), tokens `--danger-solid`,
  `--danger-solid-ink`, `--moss-ink`, `--shadow-sm` i `base.css`, och
  kompaktare gap/fyllnad + radbrytning i `responsive.css`. Gamla regler för
  `.task__row`, `.task__peek`, `.task__swipe`, `.task__schedule`,
  `.task__actions` (fem verktyg) och den gamla `.task-menu__*` är borta.
- **Prov:** `scripts/browser-test.mjs` avsnitt 5–6e är skrivna om för den nya
  DOM:en (radens mått och färger, menyns portaler/rader/fokus, upprepa,
  schemalägg, svep åt båda håll, helt svep, ångra, en rad öppen i taget).
  Webbläsarsviten kan inte köras i sandlådan; den är kontrollerad för hand i
  molnwebbläsaren på 390 × 844, 320 × 568, 768 × 1024 och 1280 × 800 i ljust
  och mörkt, med mus och touch.

## Stilarket uppdelat 2026-12-14

- `src/style.css` är bara en ingång med `@import`. Reglerna ligger i
  `src/styles/` i den här ordningen: `base` (tokens, reset, rörelse), `shell`
  (skal, sidhuvud, ark, docka, sidfot), `note`, `habits`, `panels` (den
  gemensamma panelramen), `tasks`, `calendar`, `board`, `timer`, `sync`,
  `global` och sist `responsive` med alla mediafrågor samlade per brytpunkt.
- Ordningen är en del av utseendet. `panels` måste ligga efter `note` och
  `habits`, annars vinner `.surface` över `.panel` och panelerna får en annan
  fyllnad. Lägg en ny panel som en egen fil **före** `tasks`, och lägg nya
  mediafrågor i `responsive.css`, inte i panelfilen.
- `responsive.css` ordnar brytpunkterna: max-width från bred till smal
  (1000, 860, 620, 400), sedan min-width från smal till bred (621, 700–1000,
  720, 900, 1001), sist `hover`, `prefers-reduced-motion` och
  `pointer: coarse`. Därför vinner en mobilregel alltid över en basregel med
  samma styrka — det var felet som anteckningarna beskrev.
- En död regel togs bort i flytten: `.cal__new` i 620 px-blocket (34 px,
  `padding: 5px 9px`, 12.5 px) förlorade alltid mot `.button`, och på telefon
  är knappen ändå gömd. Med mediafrågorna sist hade den plötsligt vunnit.
- Kontrollerat: alla element jämfördes före och efter på 390, 768 och 1280 px i
  ljust och mörkt läge, och på 390 px med pekskärm (`hover: none`). Noll
  skillnader i boxar och beräknade stilar; bara klockans live-text skilde.

## iPad: två kolumner 700–1000 px 2026-12-14

- Mellan 700 och 1000 px är `.shell` ett rutnät med två lika kolumner:
  **Att göra** till vänster (rad 2–3) och **Vanor** + **Timer** till höger.
  **Kalendern** och **Anteckningen** tar hela raden under, eftersom en
  halvplatta är för smal för ett månadsrutnät. Tavlan tar alltid hela bredden.
- `.layout:not(.layout--board)`, `.left-column` och `.surface-strip` blir
  `display: contents` i det blocket, så panelerna kan placeras var för sig.
  Alla `.shell`-barn som inte är paneler (install, offline, `.sync-tab`,
  `.sync`, `.foot`) får `grid-column: 1 / -1`. Ett nytt `.shell`-barn måste få
  detsamma, annars hamnar det i en kolumn.
- Uppgiftsraden och vaneraden använder telefonens kompakta former i det här
  läget (texten på egen rad, verktygen under; vanans sju dagar på rad 2).
  Kalendern är full bredd och behåller den breda layouten.
- `:has(.tasks .week)` lyfter **Vecka** till hela raden, eftersom sju dagar
  inte får plats i en halv kolumn; vanorna och timern flyttar då ned.
- `.app[data-view='board'] .shell` är flex, så tabletblocket ger
  `align-items: stretch` tillbaka där och `width: 100%` på `.layout--board`.
  Utan det krympte tavlan till sin egen bredd (576 px i stället för 707 px).
- Under 700 px är allt som förut (en kolumn, telefonordningen), och över
  1000 px gäller den breda layouten. Kontrollerat i webbläsaren på 390, 620,
  699, 700, 768, 860, 861, 900, 1000, 1001, 1024 och 1280 px: ingen sidledes
  scroll, inga paneler utanför kanten, kalendern minst 629 px och varje
  halvkolumn minst 304 px.

## Vanefältets autoFocus 2026-12-14

- `autoFocus` på fältet i `HabitBoard` **behålls**, men det körs bara när
  formuläret öppnas med **Lägg till** / **Lägg till en vana** — aldrig när
  panelen ritas eller när man scrollar till Vanor. Vanor är ingen egen vy, så
  inget tangentbord öppnas av sig självt (kontrollerat på 390 × 844 med
  pekskärm: `document.activeElement` är `BODY` innan man trycker).
- Ett tryck på **Lägg till** betyder att man vill skriva namnet direkt;
  fältet får fokus, tangentbordet öppnas och ett tryck sparas. Fältet är 16 px
  och 38 px högt och hamnar på mitten av skärmen (y ≈ 403 av 844), alltså
  ovanför tangentbordet. Ta inte bort autoFocus utan att först mäta att
  tangentbordet inte täcker fältet.
