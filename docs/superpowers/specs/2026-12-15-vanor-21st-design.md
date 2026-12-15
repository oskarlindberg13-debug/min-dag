# Vanor som förlagans veckotavla — kort design (2026-12-15)

## Varför

Förra rundan lånade bara idén från 21st.dev-förlagan (habit-tracker av
infiniterraetincelle). Ägaren säger nu att varje funktion och läge i förlagan
ska finnas och fungera med Min dags riktiga data, och att förlagan vinner när
den krockar med tidigare önskemål. Utseendet ska vara Min dags egen stil med
vanlig CSS (ingen Tailwind, inga shadcn- eller motionspaket).

Förlagan lästes från dess live-förhandsvisning (`bundle.…html`) och sidans
demokod. Den har: kort med ikon, titel, beskrivning och vecka; **Clear week**
med 5 sekunders ångra; sammanfattning med antal avbockningar, vanor i mål och
veckans genomförande i procent; en tabell med vanekolumn (färgpunkt, namn,
målstapel, `klara/mål`), sju dagkolumner (28 px kryssrutor, idag markerad i
rubrik och ruta), en **Klart**-kolumn (`klara/mål` med bock i mossa när målet
är nått); piltangenter, Home/End och mellanslag i rutnätet; animerade bockar
och staplar; tomt läge; en hjälprad om tangenterna.

## Val av väg

1. **Bygga förlagans tavla i appens CSS och data (vald).** Samma struktur,
   mått och beteenden som förlagan, men färger och typsnitt från Min dag och
   allt sparat i `habits` / `habitMarks` så det följer med synken.
2. Bara sminka om förra rundans kort. Lämnar bort sammanfattning, mål, tabell,
   rensa vecka, piltangenter och ångra. Räcker inte.
3. Ta in förlagans React-kod och `motion`/`lucide-react`. Bryter mot regeln om
   inga nya paket och mot appens data; förkastad.

## Vad som byggs

### Data

- `SyncHabit` får två valfria fält: `target` (heltal 1–7, mål per vecka) och
  `accent` (`sky`, `violet`, `amber`, `emerald`, `rose`). Gamla vanor saknar
  dem och får då mål 7 och färg efter plats i listan, precis som förlagans
  `clampTarget` och `accentFor`.
- `useTasks` får `updateHabit` (namn, mål, färg), `clearHabitWeek(days)` och
  `restoreHabitMarks(keys)`. `addHabit(name, { target, accent })` sparar målet
  och färgen. Borttagning och ångra-raden är oförändrade.
- Validering i `src/lib/merge.ts`, `src/lib/sync.ts` och `worker/index.ts`
  godtar och behåller de valfria fälten; trasiga värden avvisas.

### Funktioner i Min dag

- **Veckan** är den aktuella kalenderveckan måndag–söndag från `days.ts`
  (`startOfWeek`, `weekDays`, `weekLabel`). Idag räknas ut från riktigt datum
  och markeras i dagrubriken (mossa och prick) och i dagens rutor (ring).
- **Rutnätet**: varje dag är en 28 px knapp med `role="checkbox"` och
  `aria-checked`, `aria-label` med vanans namn, dag och läge. Bock och stämpel
  animeras; fokusring syns. Piltangenter flyttar mellan dagar och vanor,
  Home/End till första/sista dagen, mellanslag bockar av (roving `tabIndex`).
- **Mål och framsteg**: målet är 1–7 dagar i veckan. Varje vana visar en
  målstapel och `klara/mål`; Klart-kolumnen visar samma sak med bock när målet
  är nått. Sammanfattningen visar avbockningar/alla rutor, vanor i mål/antal
  vanor och veckans genomförande i procent med en förloppsstapel
  (`role="progressbar"`). Alla tal räknas i `src/lib/habits.ts`.
- **Rensa veckan**: knappen är avstängd när inget är avbockat. Ett tryck nollställer veckans avbockningar för alla vanor och visar
  `Veckan rensad.` med **Ångra** i 5 sekunder; ångra lägger tillbaka de
  avbockade dagarna. Besked läses i en tyst statusregion.
- **Lägga till, ändra, ta bort**: formuläret under tavlan har namn, mål
  (1–7 dagar) och färg. Pennan i Klart-kolumnen öppnar samma formulär för
  ändring; krysset tar bort och appens ångra-rad tar tillbaka vanan med dess
  dagar. Alla rader sparas och synkas direkt.
- **Svit**: förlagans metadata har taggen Streak men ingen sviträkning i
  koden. Appens svit (`N dagar i rad`) behålls som en liten rad i vanecellen så
  kravet på svit och framsteg båda finns.

### Utseende

- Appens papper, mossa och typsnitt; förlagans layout och mått: 28 px rutor,
  12 px tabelltext, 24 px siffror i sammanfattningen, 56 px målstapel,
  sammanfattning i två kolumner på smal skärm och tre på bred.
- Fem färger ligger som variabler i `src/styles/base.css` (ljust och mörkt) och
  styr punkt, målstapel och gjorda rutor. Mossa betyder fortfarande klart och
  handling; bocken i Klart-kolumnen och förloppsstapeln är mossa.
- Tabellen har `min-width: 560px` inuti en rullruta med kant, som förlagan.
  På smala skärmar rullar tabellen i sidled inuti kortet; sidan själv får
  aldrig sidledes scroll. Ytan får lite bredare plats på datorn så tabellen
  ryms utan rullning vid 1280 px.
- Texten är svensk: rubriken **Vanor**, beskrivning, veckochip, `Avbockat i veckan`, `Vanor i mål`, `Veckans genomförande`, `Vana`, `Klart`,
  `Rensa veckan`, `Ångra` och hjälpraden om tangenterna.

## Vad som avviker från förlagan och varför

- Data och vecka är riktiga i stället för demots fasta vanor och datum.
- Inga `motion`- eller `lucide-react`-paket; CSS-övergångar, keyframes och
  appens egna SVG-ikoner (en ny `TargetIcon`).
- Tomt läge är appens kort med knappen **Lägg till en vana** i stället för
  texten `No habits were provided.`.
- Förlagan har inget sätt att lägga till, ändra eller ta bort vanor; appens
  formulär och radverktyg finns kvar och utökas med mål och färg.
- Förloppsstapeln animeras med `transform: scaleX` (billigare än bredd) och
  stängs av vid `prefers-reduced-motion`; bocken animeras med keyframes.
- Tabellens hjälprad och alla etiketter är svenska.

## Prov

- Enhetsprov i `habits.test.ts`: veckans dagar och idag, mål och färg med
  standardvärden, sammanfattning (samma demo-siffror som förlagan: 23/35,
  2/5 i mål, 66 %), tomt läge, svit och mål.
- Typkontroll, bygge och sync-proven.
- Riktig webbläsare på 390 × 844, 320 × 568, 768 × 1024 och 1280 × 800 i
  ljust och mörkt: bocka, avmarkera, piltangenter, rensa och ångra, lägga
  till, ändra och ta bort, inget utanför skärmen, ingen sidledes scroll på
  sidan, och skärmbilder.
