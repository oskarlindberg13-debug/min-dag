# Vanor som veckokort — kort design (2026-12-14)

## Varför

Förlagan på 21st.dev visar veckan som en rad kryssbara dagar, en stapel per
vana för hur mycket av veckan som är gjord, och en tydligt markerad dag för
idag. Min dag visar i dag sju små prickar, sviten och ett kryss. Veckan går
att räkna, men inte att läsa.

## Vad som byggs

Ett vanekort i stället för en rad:

```
┌──────────────────────────────────────────────┐
│ Röra på mig                               ×  │
│  M   T   O   T   F   L   S                   │
│  ·   ✓   ·   ✓   ·   ✓   ·                   │
│  3 av 7   ▓▓▓▓░░░░░░░░       3 dagar i rad   │
└──────────────────────────────────────────────┘
```

- Namnet ligger först och radbryts, aldrig klipps.
- Veckans sju dagar är knappar med veckodagsbokstav och en prick. Pricken
  fylls i mossa och får ett kryss när dagen är gjord. Dagens ruta har
  mossa-kant och `aria-current="date"`.
- Raden under säger hur många av veckans dagar som är gjorda, visar samma sak
  som en tunn stapel och behåller sviten till höger.
- Ta bort-krysset ligger kvar i hörnet och syns utan hover.
- På datorn är det samma kort, men brett: namn, vecka, veckans framsteg och
  svit på en rad. Inget annat på datorn ändras.

## Träffytor

44 × 44 px per dag på telefon. Sju sådana rutor kräver 308 px, och det får
plats från 375 px bredd. Under 375 px (till exempel 320 px) ligger veckan i
två rader, fyra och tre dagar, så alla sju dagar syns utan sidledes scroll och
varje ruta fortfarande är 44 px. Datorn behåller 34 px rutor, eftersom musen
är ett finpekare.

## Vad som inte ändras

Datamodellen (`habits`, `habitMarks`, `habitsAt`, gravstenar), sviträkningen,
sparandet, synken och ångra-raden. Inga uppgifter, anteckningar eller
kalenderkopplingar blandas in.

## Prov

`src/lib/habits.test.ts` får fall för `weekProgress` (0, delvis vecka, hel
vecka, annan vana räknas inte). Webbläsaren provas på 390 × 844 och
320 × 568 med touch och 1280 × 800 med mus, i ljust och mörkt: lägg till en
vana med långt namn, kryssa och avmarkera, läs om framstegen, ta bort.
