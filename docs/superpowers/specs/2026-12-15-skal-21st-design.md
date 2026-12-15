# Skal och navigering enligt 21st-förlagorna — kort design (2026-12-15)

## Varför

Förra rundan byggde två reglage och ett flytande fält, men flera av förlagornas
egna funktioner saknades: de riktiga etiketterna, radiogruppens semantik och
tangentbord, tummen som glider med en motglidande etikett, och det flytande
fältets fem ikoner, primära mittknapp och meny. Ägaren vill att förlagorna ska
gå före tidigare önskemål och att varje funktion som syns där ska finnas i
Min dag.

Underlaget är de två sidorna på 21st.dev, deras live-förhandsvisningar och
källkoden i förhandsvisningarnas paket:

- `21st.dev/@arihantcodes_1f7b8c4d/components/floating-navbar`
- `21st.dev/@ddoemonn/components/segmented-control`

## Vad som byggs

### En gemensam omkopplare: `SegmentedControl<T>`

`src/components/SegmentedControl.tsx` ersätter både sidhuvudets två reglage och
kalenderns egen omkopplare. Den följer förlagan:

- Ett spår på 40 px: 1 px ram, 3 px fyllnad, 9 px yttre hörn, svag inre skugga.
- Etiketter på 32 px: 7 × 12 px fyllnad, 13 px / 18 px, vikt 500, bokstavsavstånd
  -0.01em. Vald text är 1 px mindre eller samma storlek som förlagan men har
  samma mått och radhöjd.
- En tumme på 32 px med 6 px hörn. Tummen är mörk (`--ink`) med ljus text i
  ljust läge och ljus (`--ink`) med mörk text i mörkt läge. Etiketten inne i
  tummen rör sig åt motsatt håll när tummen glider, så ordet glider in i tummen
  och byter färg på vägen.
- Roller: `role="radiogroup"` med `aria-label`, varje val är en `<button
  role="radio">` med `aria-checked`, roving `tabindex` (valt val 0, övriga -1).
  Etiketten ligger i en visuellt dold span inuti knappen, och den synliga
  etiketten är `aria-hidden`.
- Tangentbord: piltangenter höger/ner och vänster/upp flyttar och går runt,
  Home/End går till första/sista, inaktiverade val hoppas över.
- Klick på redan valt val gör inget. Det tar bort den gamla regeln att ett
  andra tryck på **Fokus** gick tillbaka till Idag.
- Hover: en annan etikett än den valda mörknar till `--ink`. Fokus: 1 px inre
  ring i tummens textfärg (ljus på mörk tumme, mörk på ljus) och en svag
  mossfärgad ton, bara vid tangentbord (`.segmented__option:focus-visible`).
  Förlagans blå ring blir appens färger, men med hög kontrast på tummen.
- Glidningen är 380 ms med kurvan `cubic-bezier(0.22, 1, 0.36, 1)`. Förlagan
  använder en fjäder i framer-motion; Min dag har inget animationsbibliotek, så
  kurvan är närmaste rena CSS-motsvarighet. `prefers-reduced-motion` stänger av
  rörelsen.

Sidhuvudet har:

- `.theme-switch`: **Ljust / Mörkt** (kontrollerad av `useTheme`).
- `.view-tabs`: **Idag / Fokus / Tavla** (kontrollerad av `view` och `focus` i
  `App.tsx`). **Tavla** valdes i stället för **Vision board** för att rymmas på
  320 px; vyn heter fortfarande `board` och adressen `#tavla`.

Kalendern använder samma komponent i `.cal__switch` med **Månad / Vecka / Dag**.
Den håller 40 px även bredvid **Ny händelse** (`align-self: center`). Under
620 px bryts kalenderns rubrikrad och verktygsraden får hela bredden; omkopplaren
är 205 px bred och står kvar till höger även på 320 px.

### Det flytande fältet: `MobileDock`

Efter *floating-navbar*:

- En glasig pill, 262 × 54 px: 8 px fyllnad, 16 px mellanrum, 1 px ram, full
  rundning, mjuk skugga och `backdrop-filter: blur(16px) saturate(1.15)` med
  appens papperston i 86 % (82 % i mörkt läge).
- Fem ikonknappar på 36 × 36 px med 16 px lucide-ikoner: **House, Users, Plus,
  MessageSquare, Menu**. Den mellersta är primär, mörk i ljust läge och ljus i
  mörkt läge, med en lätt skugga.
- Fältet ligger `position: fixed` i mitten och 24 px över nederkanten (eller
  säker yta + 12 px om det behövs). Det rör sig som förlagan men stannar kvar
  när sidan scrollar; förlagans demo saknade `fixed` och var en statisk rad.
- Varje knapp har `aria-label` och `title` eftersom ikonerna inte har synlig
  text, som i förlagan. Primärknappen öppnar en meny; menyknappen öppnar en
  meny. Menyn: 128 px minsta bredd, 4 px fyllnad, 8 px hörn, rader på 32 px med
  16 px ikoner, fade + skala från 95 % till 100 % på 140 ms.
- Menyn öppnas ovanför fältet (Radix skulle vända den åt samma håll nära
  nederkanten). Den högra menyn är högerjusterad så den ryms på 320 px.
- Tangentbord och fokus: första menypunkten får fokus när menyn öppnas, pilar
  och Home/End flyttar mellan punkterna, Escape stänger och sätter fokus tillbaka
  på knappen, klick utanför eller fokus någon annanstans stänger.
- Förlagans demoknappar saknar handlingar och har ingen aktiv markering. Här har
  varje knapp ett verkligt mål i Min dag:

| Knapp | Handling |
|---|---|
| House (Idag) | går till Idag, lämnar Fokus och scrollar till toppen |
| Users (Konto) | öppnar kontopanelen och sätter fokus på rubriken |
| Plus (Lägg till) | meny: **Ny uppgift**, **Ny händelse**, **Ny vana** |
| MessageSquare (Anteckning) | scrollar till anteckningen |
| Menu (Meny) | meny: **Idag**, **Kalender**, **Vanor**, **Tavla** |

**Ny uppgift** sätter fokus i uppgiftsfältet, **Ny händelse** öppnar samma
händelseformulär (ark på telefon, i panelen på dator), **Ny vana** öppnar
vanornas formulär och sätter fokus i fältet via `COMPOSE_HABIT_EVENT`.
**Tavla** öppnar tavlan och fältet göms där som förut.

Fältet viker undan för ark, drag, notiser, uppdateringsrad, tavlans ark och
tavlan. `.shell` har 96 px bottenfyllnad så sista raden kan scrollas ovanför.

## Vad som avviker och varför

- **Inga Tailwind-, shadcn- eller framer-motion-paket.** Allt är vanlig CSS och
  React i appens stil. Fjädern blir en CSS-kurva; utseende och mått är desamma.
- **Färger från appens tokens** i stället för förlagans sten/grå/Blå:
  papper, bläck och mossa. Tummen inverteras i mörkt läge som i förlagan.
- **Förlagans bottenfält är statiskt; här är det fast.** Det ska följa med när
  sidan scrollar, precis som en bottennavigation.
- **Ingen aktiv markering i bottenfältet.** Förlagan har ingen sådan; vi lade
  inte till en egen. Primärknappen skiljer sig som i förlagan.
- **Menyerna öppnas uppåt** och höger menyn högerjusteras för att aldrig sticka
  ut utanför skärmen.
- **Förlagans tomma demoknappar har fått riktiga mål** enligt tabellen ovan.
- **Etiketten Vision board heter Tavla** för att rymmas på 320 px.
- **Mått under 44 px behålls enligt förlagan:** bottenfältets knappar 36 px och
  omkopplamas val 32 px. Det är över golvet 24 px. Förlagan vinner över äldre
  önskemål om större träffyta.
- **Tummen är 32 px och spåret 40 px** även i kalendern; den tidigare regeln om
  36 px-rad för kalenderns verktyg gäller inte omkopplaren.

## Prov

Typkontroll, bygge och enhetsprov (`timer`, `days`, `habits`, `events`, `board`).
I den riktiga webbläsaren på 390 × 844, 320 × 568, 768 × 1024 och 1280 × 800 i
ljust och mörkt: mått, ingen sidledes scroll, inget utanför skärmen, klick,
tangentbord (pilar, Home/End, Escape), hover, fokus, alla fem knappar och båda
menyerna, samt kalenderns tre vyer. Skärmbilder ligger i `artifacts/21st-*`.

Webbläsarsviten (`scripts/browser-test.mjs`) är uppdaterad med nya väljare och
fall för radiogrupper, fältets mått, menyerna och tangentbord, men kan inte
köras i sandlådan (Chromium saknas). Riktig iPhone med säker yta och skärmläsare
går inte att simulera fullt ut; inloggat konto kan inte provas lokalt eftersom
dev-servern saknar `/api`.
