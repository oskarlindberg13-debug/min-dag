# Utseende och gränssnitt — Min dag

Den här filen är referensen för hur Min dag ser ut och hur gränssnittet ska
bete sig. Läs den innan du ändrar något som syns. Uppdatera den när en regel
ändras, så att nästa ändring följer samma linje.

Granskningen längst ner gjordes **2026-12-07** och rättades **2026-12-08**.
Alla fynd i A, B och C är åtgärdade. Det som återstår är att prova dem i en
riktig webbläsare.

## 1. Riktningen

- Varm papperston, mossa som accent, och en lugn yta med få linjer.
- Typsnitt: **Bricolage Grotesque** för rubriker och knappar, **Newsreader**
  för löpande text och kursiva små rader. Faller tillbaka på systemtypsnitt
  utan nät — ta inte bort systemnamnen sist i `--sans`/`--serif`.
- Två lägen: ljust och mörkt. Båda ska kännas som samma papper, inte som två
  appar.
- Grönt betyder handling och klart. Rött betyder slut eller fel. Inget annat
  använder rött.
- Kontrast går före diskretion: `--ink-soft` och `--ink-faint` ska klara 4,5:1
  mot alla tre papperstoner, i båda lägena. En liten grå rad som knappt syns är
  ett fel, inte en nyans.
- Färger och mått ligger som variabler i `src/styles/base.css` (`--paper`,
  `--paper-2`, `--ink`, `--ink-faint`, `--moss`, `--claude`, `--line`). Lägg nya
  färger där, aldrig som lösa värden i en komponent. Stilarket är sedan
  2026-12-14 uppdelat: `src/style.css` importerar en fil per panel under
  `src/styles/`, och alla mediafrågor ligger sist i `responsive.css` samlade per
  brytpunkt. Radhänvisningarna i granskningslistan nedan gäller den gamla enda
  filen.
- Formen: rundade kort, mjuka skuggor, små etiketter i versaler med luft.
  Inga hårda kanter och inget skimmer.
- Tonen i text: svenska, kort och vardaglig, tilltal med **du**. Inga
  utropstecken i besked från appen.

## 2. Regler som alltid gäller

1. **Träffyta.** Minst 44 × 44 px där det går. 24 px är golvet, aldrig mindre.
   En liten prick får större träffyta med luft runt om, utan att raden blir
   högre.
2. **Fokus ska synas.** Den globala `:focus-visible` i `src/style.css` ger 2 px
   mossa och 3 px luft. Skriv aldrig `outline: none` utan en egen ring
   (`box-shadow`) i stället.
3. **Ingen handling bara på hover.** Telefonen har ingen hover. Det som bara
   syns vid hover måste också finnas i en meny eller som vanlig knapp.
4. **Ingen rå data i text.** Skriv "torsdag 3 december", inte "2026-12-03".
   Använd `dayLabel`, `weekLabel`, `monthLabel` och `timeLabel` från `src/lib/`.
5. **Riktig HTML först.** `button`, `a` och `input` före allt annat. Använd
   `role` bara när hela mönstret är byggt. Ett rutnät behöver rader, en meny
   behöver menyval. En halv roll lurar skärmläsaren mer än ingen roll.
6. **Säg till när något ändras av sig själv.** "Sparat", "Borttagen" och
   "Uppgift tillagd" ska ligga i en statusregion (`role="status"` eller
   `aria-live="polite"`).
7. **Borttagning ska gå att ångra eller bekräftas.** Undo-raden i uppgiftslistan
   är mönstret.
8. **Fält ska ha `type`, `name` och `autoComplete`.** Adressfältet använder
   dessutom `inputMode="url"`.
9. **`aria-expanded` ska peka på något som finns.** Sätt `aria-controls` bara
   mot ett id som är monterat i sidan just då.
10. **Nya ytor får plats i mobilordningen.** Alla `.shell`-barn har egen `order`
    under 860 px: listan först, kalendern sedan, korten sist. Lägg till den nya
    ytan i samma block, annars hamnar den överst av misstag.
11. **Rörelse är kort och mjuk.** 130–320 ms. Rörelse får aldrig flytta fokus
    eller göra att något hoppar.
12. **Mörkt läge räknas som en egen yta.** Byt du en färg, kontrollera båda
    lägena.
13. **Kontroller syns utan hover.** En knapp som bara blir synlig när musen är
    över raden finns inte på en telefon och hittas inte av en ny besökare.
    Radverktyg och pilar ligger alltid framme, i dämpad färg, med minst 30 px
    yta. Undantag: uppgiftsradens **…** följer Swipe Actions-förlagan (hover
    och fokus med mus, alltid synlig dämpad på touch).
14. **Dagens ytor först.** Uppgiftslistan och kalendern ligger före de små
    korten i DOM-ordningen, på alla bredder. Det som hör till dagen läses
    först.
15. **Ett tomt läge säger vad man kan göra.** Rubrik, en kort mening och en
    knapp (`.empty`, `.empty__title`, `.empty__text`, `.empty__action`).
    Textknappar och små knappar har minst 32 px höjd, huvudknappar 40 px.
16. **Ett flytande fält får aldrig skymma sista raden.** Sidan har plats under
    sista innehållet som är lika hög som fältet, och fältet stannar ovanför
    hemindikatorn (`env(safe-area-inset-bottom)`). Det viker undan för ett ark,
    en notis och ett drag i stället för att staplas på dem.
17. **En knapp säger vad den gör.** Varje ikonknapp i bottenfältet har en
    `aria-label` och `title`. Plusknappen heter **Lägg till** och öppnar en meny
    med **Ny uppgift**, **Ny händelse** och **Ny vana**. En ikon utan ord kräver
    alltid en etikett.

## 3. Mönster som redan finns — återanvänd dem

- `.panel` för en rubrik med innehåll, `.surface` för de små korten,
  `.text-button` för en tyst textlänk, `.status-dot` för läget, `.empty` för
  ett tomt läge med en knapp, `.field-error` för ett fel.
- `.skip-link` ("Hoppa till uppgifterna") och `.update-bar` längst ner.
- `.theme-switch` och `.view-tabs` är samma `SegmentedControl`
  (se avsnitt 13): ett 40 px spår med 32 px etiketter, en 32 px tumme som glider
  och en etikett inuti tummen som rör sig åt motsatt håll. Varje val är en
  `<button role="radio">` med `aria-checked` och roving `tabindex` i en
  `radiogroup`, aldrig en `div`. Klick på valt val gör inget; pilar och
  Home/End flyttar. Kalenderns vyval är en meny (`.cal__view-trigger`).
- `.account-chip` i sidhuvudet är 44 px med en 30 px avatar. Den öppnar
  kontopanelen längst ner och sätter fokus på rubriken.
- `.dock` är det flytande fältet längst ner (avsnitt 13): fem ikonknappar på
  36 px med 16 px ikoner — Idag, Konto, Lägg till, Anteckning och Meny — i en
  glasig pill med den primära plusknappen i mitten. Plus och Meny öppnar menyer
  ovanför fältet. Fältet flyter över sidan, så `.shell` har bottenfyllnad och
  fältet viker undan för ark, notiser och drag.
- Undo-raden i `TaskList` (`.undo`) för allt som tas bort.
- Fokusläget (`data-focus="on"` på `.app`): listan till vänster och kalendern till höger i 40/60 över 1000 px (minst 52vh, högre dagceller), utan sökfält, små ytor och timer. Under 1000 px staplar de, listan först.
- Datum och tid räknas alltid i `src/lib/days.ts` och `src/lib/time.ts`.
  Räkna aldrig veckor eller månader själv i en komponent.
- Månadsrutnätet börjar på söndag som 21st.dev-förlagan och skriver
  veckodagarna Sön Mån Tis Ons Tors Fre Lör (tre bokstäver, aldrig en bokstav).
- Månadsrutnätet har tunna linjer och 29 px-höga färgade etiketter
  (`.cal__chip`) med tid före titel, 10 px på telefon och 12 px från 621 px.
  En `ResizeObserver` ger plats för 2, 3 respektive 4 etiketter (telefon,
  surfplatta, bred skärm); fler än så blir `+N fler` (bara `+N` synlig under
  620 px) och öppnar en popover med alla dagens händelser. Flerdygn ritas som
  sammanhängande etiketter med blödning mellan celler, och förflutna händelser
  genomstryks. Färgen kommer från händelsens kategori (`etc`, `personal`,
  `business`, `family`, `holiday` → appens fem pasteller) och faller tillbaka
  på id-hashen för äldre rader. Dagens siffra är en fylld 24 px-cirkel i mossa;
  den valda dagen har mossa-tonad cell och ram. Cellen är ca 100 px hög på
  telefon, 135 px på surfplatta och 168 px på bred skärm.
- Vecko- och dagvyn har en tunn nu-linje i mossa vid aktuell tid (`.tl__now`),
  bara i idag-kolumnen (vecka) eller dagens kolumn (dag). Den är dekorativ och
  får inte ersätta "Nu"-raden ovanför kalendern.
- Tid skrivs i två vanliga fält, **Starttid** och **Sluttid**, med bara
  siffror och automatisk kolon ("1430" → 14:30). Inga `input[type=time]`, inga
  tabeller och inga utfällda väljare. Två små stegknappar flyttar 15 minuter och
  är avstängda när fältet är tomt. Ett fel tid ger röd kant och ett besked.
- Ett klick på en tom timme frågar först **Händelse** eller **Uppgift**
  (`.slot-choice` under rutnätet). Frågan ersätts inte av ett formulär som
  öppnas direkt, och Escape stänger den.
- En upprepad händelse syns på varje dag som regeln träffar: en etikett i
  månadsrutnätet, en rad i daglistan och ett block i vecko- och dagvyn. Serien
  är en rad i datan, aldrig flera kopior.
- En händelse med sluttid ritar ett block över hela tiden mellan start och stopp
  (`.tl__block`) på en 00–24-tidslinje med 72 px per timme och fyra
  kvartstider per timme. Block under 45 minuter visar titel och starttid på en
  rad; 45 minuter eller mer visar titel och start–slut på två rader. Överlapp
  kaskaderar (lane n börjar på n × 10 % och är 100 − n × 10 % bred), inte lika
  delning. Heldagsraden visas bara när veckan/dagen har en heldags- eller
  flerdygnshändelse.
- Escape stänger ett öppet formulär utan att spara. Det gäller händelser och
  mallar, och ska gälla nya formulär också.
- Per enhet: tema, fokusläge och timer. Per konto: uppgifter, mallar,
  anteckningar, vanor och kalender. Bokmärken finns kvar i datat men syns
  inte längre i gränssnittet. Lägg nya saker på rätt sida.
- Veckovyn är sju kolumner (söndag–lördag) på alla bredder och har samma
  72 px-timrader som datorn. Den ryms alltid i kortet: ingen sidledes scroll
  (`.tl__scroll` har `overflow: visible`). Dagvyn har 24 rader × 72 px,
  timkolumn 3 rem på telefon och 4 rem från 621 px, och ingen egen dagrubrikrad;
  dagens titel står i verktygsraden. `.tl` använder `overflow: clip` för de
  rundade hörnen.
- Kalenderns verktygsrad följer förlagan: **+ Ny händelse** och **Idag** till
  vänster, `‹ titel ›` i mitten och vyvalet till höger. Under 620 px (och i den
  smala högerspalten 1001–1160 px) är de två vänstra knapparna 36 px
  ikonknappar; vyn visar sin första bokstav (M/V/D) och titeln får brytas.
- Vyvalet är en meny (`.cal__view-trigger`, `.cal__view-option`), inte en
  trelägesomkopplare. Tangenterna M/W/D byter vy när inget fält har fokus.
  Den gamla `.cal__switch` finns kvar i `shell.css` men används inte.
- På telefon radbryts och centreras knappraderna (`.panel__tools` undantaget
  kalendern, `.cal__actions`, `.timer__actions`, `.task__actions`). Träffytan är
  minst 32 px. På den smala raden (≤350 px och iPadens halvkolumn) radbryts
  åtgärdsknappen och **…** till en egen rad längst ner till höger.
  Kalenderns pilar och **Idag** är 36 px höga: raden ska rymmas på en rad på
  390 px, och 36 px är över 24 px-golvet.
- Vanorna är en veckotavla efter förlagan på 21st.dev (2026-12-15): rubrikrad
  med kalenderikon, **Vanor**, beskrivning och veckochip; **Rensa veckan** med
  en ångra-banner i 5 sekunder; sammanfattning med avbockat i veckan, vanor i
  mål och veckans genomförande (procent och progressbar); tabell med kolumnerna
  Vana, Mån–Sön och Klart.
- Varje vana har en färg (fem accenter) och ett mål 1–7 dagar. Vanecellen visar
  färgpunkt, namn med ellips, målstapel och `klara/mål`; sviten står som liten
  rad under. Klart-kolumnen visar `klara/mål` med bock och grönt när målet är
  nått, plus pennan (ändra) och krysset (ta bort med Undo-raden).
- Dagrutorna är 28 × 28 px knappar med `role="checkbox"` och `aria-checked`.
  Idag har mossa-ruta, prick i rubriken och ring i cellen; en gjord dag fyller
  rutan med sin färg och en bock. Piltangenter, Home/End och mellanslag flyttar
  och växlar; rutnätet har ett tabbstopp.
- Tabellen är minst 560 px och rullar inuti kortet på smal skärm — sidan får
  aldrig sidledes scroll. Formuläret för att lägga till eller ändra en vana
  (namn, mål, fem färgval) ligger under tavlan; Escape stänger. Tomt läge är
  `.empty` med knapp.
- Räkna veckan, mål, färg och procent i `src/lib/habits.ts`, aldrig i
  komponenten. Rörelser respekterar `prefers-reduced-motion`.
- Bokmärkeshyllan är dold sedan 2026-12-09. `bookmarks`, `bookmarksAt` och
  `bookmarksDeleted` ligger kvar i state och synkas; ta inte bort fälten utan
  att migrera först.

## 4. Granskning 2026-12-07 — rättat 2026-12-08

Granskningen är gjord mot Web Interface Guidelines på `src` och `index.html`.
Fynden står kvar som historik, med det som byggdes i stället.

### A. Allvarligast — rättat

**A1. Kalendern och tidslinjen säger att de är rutnät, men har inga rader.**
`src/components/MonthView.tsx:103` och `src/components/TimelineView.tsx:200`
sätter `role="grid"` direkt på en `div` med knappar. Ett rutnät måste ha rader
(`role="row"`), annars får skärmläsaren en trasig karta.
**Rättelse:** ta bort `role="grid"` och låt dagarna vara knappar i en grupp
(`role="group"` med `aria-label`). Det är enklare och fungerar redan med
tangentbord. Vill du behålla rutnätet måste varje vecka bli en `role="row"`.

**A2. Redigeringsfältet för en uppgift har ingen synlig fokusring.**
`src/style.css:1542` sätter `outline: none` på `.task__edit` utan ersättning.
**Rättelse:** ta bort raden. Den globala `:focus-visible` räcker, och fältet har
redan en mossa-färgad kant.

**A3. Knappar under 24 px.** Vanornas dagprickar är 23 px (`.habits__day`) och
ta bort-krysset på mallarna är 22 px (`.templates__remove`). Leta också igenom
`src/style.css` efter fler `width: 2x px` när du rättar.
**Rättelse:** höj den synliga ytan till minst 24 px och ge knappen 44 px
träffyta med luft runt om, så raden behåller sin höjd.

**Rättat 2026-12-08:** båda vyerna är `role="group"` nu, och dagarna är
knappar med `aria-pressed`. `.task__edit` använder den vanliga fokusringen.
Dagprickarna, ta bort-krysset, vanornas kryss och uppgiftens kryssruta är
24 px.

### B. Bör rättas — rättat

| Var | Vad som är fel | Rättelse |
|---|---|---|
| `src/components/TaskList.tsx:229` | Förloppsraden har `role="img"` fast den ändras | Använd `role="progressbar"` med `aria-valuenow`, `aria-valuemin` och `aria-valuemax`, eller ett `<progress>` |
| `src/components/TaskList.tsx:468` | **Rensa klara** tar bort många uppgifter utan fråga och utan ångra | Koppla den till undo-raden, eller fråga först och visa hur många som tas bort |
| `src/components/SyncPanel.tsx:154` | `aria-controls="sync-panel"` pekar på en panel som inte finns i sidan när raden är hopfälld | Ta bort attributet i hopfällt läge, eller montera panelen dold |
| `src/components/SyncPanel.tsx` (`open()` / `close()`) | Fokus tappas när panelen fälls ut och tillbaka | Flytta fokus till rubriken `#account-title` vid öppning och tillbaka till **Konto**-knappen vid stängning |
| `src/components/TaskList.tsx:263` | Mallens innehåll syns bara i `title`, som inte finns på telefon | Lägg samma text i `aria-label` |
| `src/components/WeekTaskRow.tsx:150`, `src/components/RepeatControl.tsx:84` | `aria-haspopup="true"` mot en meny som är `role="group"` | Använd `aria-haspopup="menu"` med `role="menu"`, eller ta bort `aria-haspopup` — `aria-expanded` räcker |
| `src/components/WeekTaskRow.tsx` (dagmenyn) | Fokus stannar på knappen när menyn öppnas | Flytta fokus till första valet när menyn öppnas |
| `src/components/TaskList.tsx:458` | `role="status"` ligger runt en Ångra-knapp. En statusregion ska bara läsas upp | Lägg texten i statusen och knappen utanför, eller sätt `aria-live` på texten |
| `src/components/TimelineView.tsx:207` | `aria-pressed` på en `columnheader`. En rubrik kan inte vara nedtryckt | Gör dagen till en knapp i stället för rubrik, eller använd `aria-current="date"` |
| `src/components/MonthView.tsx:170` | Knappen blir `disabled` efter **Gör en uppgift** och tappar då fokus | Låt den vara knapp och byt bara texten till **Uppgift tillagd** |
| `src/lib/events.ts` | `MONTHS` och `WEEKDAYS` är hårdkodade svenska namn, samtidigt som `src/lib/time.ts` använder `Intl` | Välj en väg. `Intl` ger rätt namn utan en lista att hålla |
| `src/components/BookmarkShelf.tsx:162` | Adressfältet saknar `type` och `name` | Lägg till `type="url"` och `name="bookmark-url"` |

**Rättat 2026-12-08:** hela tabellen är genomförd. Adressfältet fick
`type="text"` (inte `type="url"`, som skulle stoppa ett godkänt `dn.se`) och
`name="bookmark-url"`. **Rensa klara** frågar "Rensa N klara?" med **Ja,
rensa** och **Avbryt** i stället för att ta bort direkt. Kalenderns namn kommer
nu från `Intl` i `src/lib/events.ts`.

### C. Små saker — rättat

- `src/style.css:105`: `border-radius: 6px` i den globala `:focus-visible` rundar
  om varje fokuserat element, även de som redan är runda. Ta bort raden och sätt
  formen per element.
- `src/components/Header.tsx:83`: `aria-label` sitter på en `div` utan roll.
  Lägg `aria-hidden="true"` på klockan eller ge den `role="timer"`.
- `src/App.tsx`: skip-länken pekar på `#main`, men `<main>` saknar
  `tabIndex={-1}`. Lägg till det, annars flyttas inte fokus i alla webbläsare.
- Sökfältet (`SearchBar.tsx`) är borttaget 2026-12-13. Fyndet om dess
  `autoFocus` på telefon gäller därför ingen kod längre.
- Svag fokusring: `.cal__cell:focus-visible` (`src/style.css:1716`) och
  `.habits__day:focus-visible` (`src/style.css:800`) använder 3 px ring med 22 %
  mossa. Den syns knappt. Höj styrkan eller använd samma ring som resten.
- `outline: none` finns på fler ställen i `src/style.css` (413, 518, 701, 940,
  1279, 1952, 2886, 3239, 3683). Kontrollera att var och en har en egen ring.
- `.app` har `overflow: hidden`, som kan klippa en fokusring nära kanten.
  Använd `overflow: clip`, eller låt ringen gå inåt.
- Saknas i `src/style.css`: `-webkit-tap-highlight-color`, `overscroll-behavior`
  och `text-wrap` på rubriker.
- `index.html:14`: `apple-mobile-web-app-capable` är föråldrad.
  `mobile-web-app-capable` räcker.
- Typsnitten förladdas inte, så första målningen kan blinka. En
  `<link rel="preload">` för de två typsnitten räcker.
- `transition: max-width` (`.marks__tools`) och `transition: width`
  (`.progress span`) är dyra. `transform: scaleX()` är billigare. Sätt också
  `prefers-reduced-motion` runt rörelserna.

## 5. Dra en uppgift till kalendern, telefonmått och installerad app (2026-12-12)

- **Drag mellan listan och kalendern.** En uppgiftsrad lyfts med tryck och håll i
  300 ms, eller med mus efter några pixlars rörelse. Medan raden bärs: en bild av
  uppgiften följer fingret (`.drag-ghost`), målet får `data-over` och en grön
  ram, sidan slutar scrolla och text går inte att markera
  (`body.is-task-dragging`). Kalendern rullas i vy om den inte syns, så en telefon
  inte behöver scrolla och dra samtidigt. Ett klick som följer släppet äts upp,
  annars skulle uppgiften kryssas av misstag.
- **Dialogen.** `.sheet` ligger mitt på skärmen med säkra ytor, `.sheet__card`
  scrollar inuti fönstret så att tangentbordet inte puttar ut den. Fälten är dag,
  starttid och sluttid; tiderna flyttas 15 minuter i taget. Fel visas i
  `.field-error`: sluttiden måste vara efter starttiden. **Avbryt**, Escape och
  ett tryck utanför stänger utan att spara.
- **Utan drag** finns kalenderknappen på varje uppgiftsrad (**Lägg i kalendern**)
  och öppnar samma dialog. Den vägen fungerar med tangentbord och skärmläsare och
  får inte tas bort.
- **I kalendern** är en uppgift med tid ett block med streckad vänsterkant
  (`.tl__event--task`) i vecko- och dagsvyn och en rad i månadens daglista. Ett
  uppgiftsblock är inte en knapp; uppgiften kryssas i listan.
- **Telefonmått:** varje synlig knapp och träffyta är minst 44 × 44 px, fält har
  16 px text (annars zoomar iOS hela sidan), timraderna i veckovyn är 44 px, och
  sidan har inget sidledes spill. `.masthead` respekterar
  `env(safe-area-inset-top)` och `.shell` `env(safe-area-inset-bottom)`; inget
  innehåll hamnar under notchen eller hemindikatorn.
- **Installationshjälpen** (`.install-card`) visar Dela → Lägg till på
  hemskärmen på iOS och **Installera** där Chrome ger `beforeinstallprompt`.
  Kortet göms när appen körs installerad (`display-mode: standalone` eller
  `navigator.standalone`) och efter **Inte nu**. Offline-raden säger **Du är
  offline** när nätet är borta; appen fungerar ändå.

## 6. Sökfältet bort och telefonpolish (2026-12-13)

- **Sökfältet är borta.** `SearchBar.tsx`, `src/lib/search.ts` och alla regler
  som började med `.search` är raderade. Rubriken följs direkt av `main.layout` —
  ingen tom rad, inget hål. Lägg inte tillbaka ett sökfält utan att ägaren ber om
  det.
- **Bottenraden** (`.dock`) från 2026-12-13 är ersatt av det flytande fältet
  med fem knappar och två menyer (se avsnitt 13). Den gamla tvåknappsraden
  fanns bara under 620 px; nu ligger fältet på alla bredder. `.shell` har
  bottenfyllnad (96 px + säker yta) så raden aldrig täcker innehåll. Fältet göms
  när ett ark eller ett drag är igång och när en notis ligger nederst.
- **Ark i stället för dialog:** schemadiologen (`.sheet`) ligger längst ner på
  telefon, med rundad överkant och ett handtag (`.sheet__grip`). Ett drag nedåt
  över 90 px stänger utan att spara. Escape, **Avbryt** och ett tryck utanför
  gör samma sak.
- **Veckan** har 92 px dagkolumner, en svag halvtimmeslinje i `.tl__slot`, och ett
  osynligt träffområde på minst 44 px runt varje händelseblock (`.tl__event::after`),
  så ett 30-minutersblock går att träffa med tummen. Dagens kolumn centreras igen
  vid rotation, men bara om man inte redan har scrollat i sidled.
- **Listor:** uppgiftsraderna har `min-height: 54px`, texten 16 px och
  `overflow-wrap: anywhere`. Tider, antal och sviterar står i fasta kolumner med
  `font-variant-numeric: tabular-nums`.
- **Tomma lägen:** vanornas tomma kort har en mening och knappen **Lägg till en
  vana**. Uppgiftslistan visar tre stilla platshållare medan kontot läses, så
  sidan inte hoppar när raderna kommer.
- **Mörkt läge:** `.tl__event` får 24 % mossa mot `--paper-2` så blocket syns mot
  den mörka rutan, och `.dock__button` har mörk text (`#17180f`) som övriga
  primärknappar.

## 7. Vision board (2026-12-13)

- **Fliken** ligger i `.view-tabs` i sidhuvudet, efter **Fokus**, och heter
  **Tavla** i `SegmentedControl` (tidigare Vision board). Öppen tavla sätter
  `data-view="board"` på `.app` och `#tavla` i adressen.
- **Ytan:** `.board__stage` är bordet (en ton mörkare papper, rundade hörn) och
  `.board__world` är själva brädan (papper, punktgrid, rundade hörn) på 2400 ×
  1600 bordspixlar. Skalan och förskjutningen sparas aldrig; de hör till skärmen.
- **Bred skärm:** hela brädan syns när tavlan öppnas, inne i ytan med en smal
  luft runt kanten, och **Passa** visar samma vy igen. Inget måste panoreras eller
  zoomas för att läsas, och ytan ger ingen sidledes skrollrad. En inzoomad vy får
  visa luft upp till halva rutan, så en sak nära kanten kan centreras, men brädan
  kan aldrig dras bort.
- **Med mus:** ett drag på en sak flyttar den, **hjulet** zoomar där pekaren är,
  **mellanslag + drag** panorerar en inzoomad bräda med handmarkören kvar, ett
  tryck på tom yta avmarkerar och **Klar** lämnar redigeringsläget. Varje rutnät
  ligger på brädan med sin egen ruta, så 3×2 högst upp till höger ligger innanför
  kanten och syns när brädan passas.
- **Telefon (≤620 px):** ytan tar formen 2:3 och brädan är 800 × 1200
  bordspixlar. Hela brädan syns på en gång, utan panorering i sidled och utan
  zoom; bara **Passa** finns kvar. Rutnäten kläms in i mobilbrädan, så alla rutor
  ligger innanför kanten, och en sak som sparats på bred skärm kläms in med en
  rad om att den flyttades in. Verktygsraden har samma knappar som förut på en
  rad, med **Klar** liten sist och **Passa** under.
- **Sakerna** är `.board__item` (en knapp, alltså Tab-bar) med `data-selected`,
  en ram och fyra `.board__handle`. Textkort har alltid ljust papper, även i
  mörkt läge, så palettens mörka färger syns. Kortet använder `--paper` och
  `--ink`.
- **Verktygsraden** `.board__tools` har Bild, Text, Kort, Rutnät, **Klar**, zoom
  och **Passa**. Över 900 px bryts den aldrig: en rad på 1280 px. Under 620 px
  har knapparna 12 px text och mindre fyllnad, och glyfen före **Rutnät** göms,
  så alla fem ryms på en rad med 44 px höjd och **Klar** liten sist; **Passa**
  ligger kvar på raden under. Den
  valda saken eller det valda rutnätet får `.board__actions` under ytan, aldrig
  över den.
- **Redigeraren** är `.board-sheet`, ett ark underifrån på telefon och en ruta i
  mitten över 720 px. Den har textfält, storlek, **Fet**, sex färger, **Klar** och
  **Ta bort**. Varje ändring sparas direkt.
- **Mörkt läge:** ytan går till `--paper-3` med ljusare punkter, så den syns mot
  sidan utan att blända.

## 8. Schemalägg med en knapp och händelseark (2026-12-13)

- **Vägen in i kalendern** är radens **…**-meny (**Schemalägg**), svepets
  **Kalender** och drag och släpp (långtryck 300 ms). Den egna
  `.task__schedule`-knappen finns inte längre (ersatt 2026-12-15). Den som
  startar ett drag från en knapp i raden drar inget; bara text och kortets yta.
- **Arket** (`.sheet`, `.sheet__card`) ritas i en portal längst ner i `<body>`:
  `.layout` har en `transform` från `rise`-animationen, och den gör annars rutan
  till ram för sina fasta barn. Arket ligger längst ner på telefon (rundad
  överkant, `.sheet__grip`) och som en 420 px ruta i mitten över 620 px.
- **Schemaläggningen** har dag som tre val (`.sheet__chip`), starttid, sluttid och
  en stor primär **Lägg i kalendern** längst ner med **Avbryt** som textknapp.
  Tiderna är telefonens egen väljare i steg om 15 minuter; en vald start fyller i
  sluttiden 30 minuter senare.
- **Händelseformuläret** är samma ark på telefon: en sak per rad, etiketten över
  fältet, 16 px text och 48 px höjd, så datum och tid alltid syns helt.
  **Spara händelse** är stor och sist; **Avbryt** är en textknapp bredvid. Över
  620 px är formuläret kvar i panelen (`.cal__edit`).
- **Bottenraden** göms när ett ark är öppet (`body.is-sheet-open`), så den kan
  aldrig läcka över innehållet.

## 9. Telefonordning och ihopfälld timer (2026-12-13)

- **Ordningen på telefon:** anteckningar, att göra, kalender, vanor, timer.
  Därefter installationshjälpen, offline-raden, kontoraden och sidfoten som
  förut. `.layout` och `.surface-strip` löses upp (`display: contents`) under
  860 px, så panelerna får egna `order` i `.shell`. Varje annat barn har också
  en `order`, annars hoppar det högst upp. Tavelläget har kvar sin rad.
- **Datorn behåller** två kolumner: listan och kalendern sida vid sida, timern
  under listan och de små korten under dem.
- **Timern fälls ihop** med rubriken som knapp (`.timer__toggle`):
  `aria-expanded`, `aria-controls="timer-body"`, minst 44 px på telefon och en
  cirkel med + / − som bild. Ihopfälld syns bara rubriken, kroppen göms med
  `hidden` så timern rinner vidare. Läget sparas per enhet och är öppet första
  gången.
- **Bottenraden:** `.shell` har kvar sin bottenfyllnad, så kontoraden och
  sidfoten slutar ovanför bottenraden (mätt 748 px mot 770 px på 390 px).

## 10. Tavlan på telefon: vägen ut och kanterna (2026-12-13)

- **Klar** ligger i tavlans översta rad (`.board__tool--done`), alltid synlig,
  med mossfärg och 44 px på telefon. Den avmarkerar, tar bort handtag och menyrad
  och lämnar en halvfärdig gest. Ett tryck på tom yta gör samma sak.
- **Bakknappen** lämnar redigeringsläget först och går till dagen sedan. Tavlan
  har en egen historikpost, och en länk rakt till `#tavla` får en dag bakom sig.
- **Kanter:** kanten är fast redan under draget, så inget glider ut. En sak som
  är några pixlar från brädans kant, mitt eller en annan sakes kant dras dit och
  landar exakt kant i kant. En sak som sparats utanför rättas när tavlan öppnas
  och en mening i `.board__notice` säger det.
- **Rutnät:** knappen **Rutnät** visar med mossfärg och storlek (3×2) när det
  finns rutnät. Arket har tre steg med en rubrik var: **1. Storlek** (Hela
  tavlan, Halva tavlan, Liten), **2. Rutor** (2×2, 3×2, 3×3, 4×3) och **3.
  Plats** (de nio platserna). Sedan kommer **Lägg till rutnät**, som är det enda
  sättet att lägga till; det finns ingen egen väg för ett litet rutnät. Arket
  börjar på Hela tavlan, 3×2 och I mitten, så trycker man utan att välja något
  får man samma stora rutor som förut. Platsknapparna är gråa bara när valet är
  Hela tavlan, och då står det `Hela tavlan behöver ingen plats.`; annars är de
  valbara direkt och den valda platsen har mossfärg. Under knappen står listan
  `Rutnät på tavlan` med en rad per rutnät (`3×2 · Hela tavlan`, `2×2 · Liten ·
  Nere höger`) och **Ta bort** per rad; utan rutnät står `Inga rutnät än.`
  Varje rutnät är en egen sak med egen ruta och tunna linjer i
  `--grid-line`/`--grid-line-strong`, egna värden för ljust och mörkt läge;
  linjerna tar aldrig ett tryck. Handtaget i hörnet är en liten prick med 44 px
  träffyta, och storleken syns som chip när rutnätet är valt. Menyn vid en ruta
  har fyra rader med 44 px träffyta; arkets storlekar, de nio platserna, **Lägg
  till rutnät** och **Ta bort** är också 44 px, och knappen syns utan att man
  skrollar på 390 px. En bild i en ruta beskärs som en bakgrundsbild; text och
  kort har orden i mitten. Flera rutnät kan ligga på samma tavla och de tar inte
  över bilden: bara linjer och en prick.
- **Mörkt läge:** kortets papper (`.board__card`) är ljust i båda lägena, eftersom
  orden har palettens mörka färg.

## 10b. Upprepningspilen och 320 px (2026-12-14)

Provat i den riktiga webbläsaren på 390 × 844 med touch och på 320 px.

- **Upprepningspilen syntes inte på telefon.** Basregeln `.repeat__button` har
  `opacity: 0`, och telefonregeln som skulle visa den låg före basregeln och
  förlorade. Pilen syntes därför bara på en uppgift som redan upprepades. Regeln
  ligger nu efter basreglerna. **Lägg en telefonregel efter den basregel den ska
  vinna över** — samma fälla finns för andra regler som ligger högt i filen.
- **Sex 44 px-knappar fick inte plats i en 320 px-rad.** Upprepa, kalender,
  redigera, ta bort, upp och ner gick 9 px över panelkanten och låg dikt an.
  `.task__actions` får nu brytas under 620 px, så raden blir 4 + 2 knappar på
  en smal telefon och en rad på 390 px.

## 11. Så gör vi nästa gång

1. Läs avsnitt 1 och 2 innan du rör gränssnittet.
2. Rätta A först, sedan B, sist C. En sak i taget, så varje del går att se.
3. Kontrollera varje rättelse i ljust läge, mörkt läge och på telefonbredd.
4. Gå igenom listan: syns fokus, är träffytan stor nog, finns ingen
   hover-only-väg, sägs status högt, går borttagningen att ångra, stämmer
   mobilordningen.
5. Uppdatera den här filen när en regel ändras eller ett fynd är rättat.

**Rättat 2026-12-08:** fokushörnen är borta, klockan har `role="timer"`,
`<main>` tar emot fokus, sökfältet tar bara fokus på bred skärm, båda svaga
ringarna är utbytta, `.app` klipper bara i sidled, `tap-highlight`,
`overscroll-behavior` och `text-wrap` är tillagda, appmetan heter
`mobile-web-app-capable`, typsnittsfilen förladdas, och förloppsraden rör sig
med `scaleX`. De övriga ställena med `outline: none` hade redan en egen ring.
Rörelser dämpas redan globalt av `prefers-reduced-motion`.

Granskningen var statisk. Rättelserna är typkontrollerade och byggda
2026-12-08, men fokusordning och kontrast är fortfarande inte provade i en
riktig webbläsare. Gör det nästa gång, i båda lägena och på telefonbredd.

## 6. Mobilrunda 2026-12-14 — hemskärmen

Kontrollerat: manifestet (namn, `start_url`, `display: standalone`, färger),
`apple-touch-icon` (180 × 180, utan genomskinlighet), `apple-mobile-web-app-title`,
ikoner i 192 och 512 plus maskable, service workern och offline-läget.

1. **Fält under 16 px zoomar sidan på iPhone.** `.task-add__input` var 15 px och
   kalenderns, bokmärkenas och mallarnas fält 13–14 px. Ett tryck gjorde att hela
   sidan hoppade. Nu får alla fält 16 px på pekskärm (`@media (hover: none) and
   (pointer: coarse)` sist i `src/styles/responsive.css`); musen behåller de
   mindre storlekarna. Nya fält läggs i samma lista.
2. **Bottenraden kunde hamna under hemindikatorn.** `.app` hade bara säkra ytor
   i sidled. `.shell` har nu `env(safe-area-inset-bottom)` i både basregeln och
   under 620 px. I en vanlig flik är insetten 0, så inget flyttas där.
3. **Hemskärmen saknade äldre iOS-vägen.** `apple-mobile-web-app-capable` är
   tillbaka vid sidan av `mobile-web-app-capable`, och service workern precachar
   även `icon-maskable-512.png` så ikonen finns offline.

**Provat i webbläsare** (390 × 844 med touch, och 1365 px med mus): fältet är
16 px på touch och 15 px med mus, ingen sidledes scrollning (390 av 390 px),
service workern är aktiv och styr sidan, cachen har 13 filer inklusive den
maskable ikonen, och sidan öppnas och ritas om offline.

**Kvar:** en riktig iPhone i hemskärmsläge, eftersom notch och hemindikator
inte går att simulera här.

**Startbild (2026-12-14):** `apple-touch-startup-image` finns nu i båda teman.
`scripts/make-splash.mjs` ritar sju skärmstorlekar (375×812, 390×844, 393×852,
402×874, 414×896, 430×932 och en iPad på 768×1024) i ljust och mörkt läge, med
papperstonen som bakgrund och **Min dag** lugnt i mitten. Ordet är ritat som
linjer i stället för text, eftersom maskinen saknar typsnittsfiler — rör
glyferna i skriptet och kör om det, inte PNG-filerna. Filerna ligger i
`public/splash/`, kopieras till `dist/splash/` av bygget och precachas av
service workern. En ny storlek läggs i skriptets `devices` **och** som en
`<link>` i `index.html`.
## 12. Uppgiftsraden: Item Action List och Swipe Actions (2026-12-15)

Det här avsnittet ersätter det gamla avsnittet om en knapp och ett svep på
telefon. Raden följer två förlagor från 21st.dev och är likadan på telefon och
dator.

- **Kortet:** 1 px ram, 8 px radie, 16 px fyllnad, 8 px mellan korten. Ikonruta 32 × 32 px med 6 px radie, titel 14 px/500, beskrivning 14 px/400 med två rader (Klar/Upprepas/dag från uppgiftens riktiga fält), och en åtgärdsknapp på 32 px med 12 px text. **Klar** är fylld i mossa, **Ej klar** är outline.
- **More-menyn:** 32 px **…** öppnar en meny i portalen (minst 160 px bred, 36 px rader, 14 px text) med Klar/Ej klar, Ta bort (röd), Schemalägg, Redigera, Upprepa… (ark med fyra val), Flytta upp och Flytta ner. Tangentbord: pilar, Home/End, Escape och Tab. På touch syns **…** alltid dämpad; med mus och tangentbord följer den förlagans hover/focus-regel.
- **Svepet:** åt höger en åtgärd (**Klar/Ej klar**, mossa). Åt vänster två (**Kalender** neutral, **Ta bort** röd ytterst). 76 px per åtgärd, gummiband, tröskel 60 % av bredden (minst åtgärderna + 72 px), fart öppnar, helt svep glider undan 220 ms och kör sedan åtgärden. Bara en rad öppen i taget; klick utanför eller på raden stänger utan att bocka av.
- **Statusraden:** `Borttagen “…”` med **Ångra**, annars `Svep en uppgift eller använd ….`.
- **Avvikelser:** listan är egna kort i stället för en `ul` med delningslinjer, och **…** syns på touch (förlagan visar den bara vid hover). Etiketten i svepet är **Kalender** för att rymmas i 76 px; menyn säger **Schemalägg**.
- **Rörelse:** 220 ms slide med kurvan `cubic-bezier(0.2, 0.9, 0.3, 1.15)`, 150 ms flex-grow, 160 ms armed-jump. Vid `prefers-reduced-motion` stängs övergångarna av och gummibandet klipps.

**iPad i stående (2026-12-14):** mellan 700 och 1000 px ligger panelerna i två
kolumner. **Att göra** står till vänster, **Vanor** och **Timer** till höger,
och **Kalendern** och **Anteckningen** tar hela raden under. Uppgiftsraden och
vaneraden använder samma kompakta form som på telefon (texten först, verktygen
under; vanans sju dagar på egen rad), eftersom en halv kolumn är ungefär lika
bred som en telefon. **Vecka** för uppgifterna tar hela raden, för sju dagar
får inte plats i en halv kolumn. Under 700 px och över 1000 px gäller samma
utseende som förut. Panelen är aldrig smalare än 304 px vid 700 px bredd.

## 13. Skal och navigering — 21st-förlagorna (2026-12-15)

- **Underlag:** live-förhandsvisningarna och källkoden till *floating-navbar*
  och *segmented-control* på 21st.dev. Designanteckningen ligger i
  `docs/superpowers/specs/2026-12-15-skal-21st-design.md`.
- **Omkopplaren:** `.theme-switch`, `.view-tabs` och `.cal__switch` är samma
  `SegmentedControl<T>`. Spåret är 40 px (1 px ram, 3 px fyllnad, 9 px hörn),
  etiketterna 32 px (7 × 12 px, 13/18 px, vikt 500), tummen 32 px med 6 px
  hörn. Tummen är mörk med ljus text i ljust läge och ljus med mörk text i
  mörkt läge; etiketten inuti tummen glider åt motsatt håll. Glidningen är
  380 ms `cubic-bezier(0.22, 1, 0.36, 1)` (förlagans fjäder utan paket).
- **Semantik:** `role="radiogroup"` och `<button role="radio">` med
  `aria-checked`, roving `tabindex`, pilar som går runt och hoppar över
  disabled, Home/End. Klick på valt val och Enter/mellanslag på valt val gör
  inget. Hover mörknar en annan etikett; `:focus-visible` ger 1 px inre ring i
  tummens textfärg (ljus på mörk tumme, mörk på ljus tumme) och en lätt
  mossfärgad ton (förlagan har blå ring).
- **Sidhuvudet:** **Ljust/Mörkt** och **Idag/Fokus/Tavla** (Tavla ryms på
  320 px; vyn är `board` och `#tavla`). Kontoknappen och klockan utan sekunder
  är oförändrade.
- **Kalendern:** samma komponent med **Månad/Vecka/Dag**, 40 px hög även bredvid
  **Ny händelse** (`align-self: center`). Under 620 px bryts rubrikraden och
  omkopplaren står kvar till höger även på 320 px.
- **Bottenfältet:** en glasig pill på 262 × 54 px (8 px fyllnad, 16 px gap,
  1 px ram, full rundning, mjuk skugga, `backdrop-filter: blur(16px)
  saturate(1.15)`), 24 px över nederkanten (eller säker yta + 12 px). Fem
  ikonknappar på 36 × 36 px med 16 px ikoner: Idag (House), Konto (Users),
  Lägg till (Plus, primär i mitten), Anteckning (MessageSquare) och Meny
  (Menu). Varje knapp har `aria-label` och `title`. Den primära knappen är
  `--ink` (ljus i mörkt läge), med skugga.
- **Menyerna:** Plusmenyn har **Ny uppgift**, **Ny händelse**, **Ny vana**;
  Meny har **Idag**, **Kalender**, **Vanor**, **Tavla**. Menyn är minst 128 px
  bred, 4 px fyllnad, 8 px hörn, 32 px rader med 16 px ikoner och tonar in med
  fade + skala 95→100 % på 140 ms. Den öppnas ovanför fältet; menyn längst till
  höger är högerjusterad så den ryms på 320 px. Första punkten får fokus, pilar
  och Home/End flyttar, Escape stänger och sätter fokus tillbaka på knappen,
  klick utanför stänger.
- **Avvikelser från förlagan:** inga Tailwind-, shadcn- eller framer-paket,
  appens papper/bläck/mossa i stället för sten/grå/blå, fältet är `fixed` i
  stället för statiskt, menyerna öppnas uppåt, demoknapparna har fått riktiga
  mål, och ingen aktiv markering finns i fältet eftersom förlagan saknar en.
  Förlagans små mått (36 px knappar, 32 px val) behålls över 44 px-regeln men
  ligger över 24 px-golvet.
- **Prov:** typkontroll, bygge och enhetsprov (timer 29, days 97, habits 34,
  events 121, board 210) gröna. Webbläsaren: 390 × 844, 320 × 568, 768 × 1024
  och 1280 × 800 i ljust och mörkt, skärmbilder i `artifacts/21st-*` och
  `artifacts/samlad-*`.
  Webbläsarsviten är uppdaterad men kan inte köras i sandlådan.
