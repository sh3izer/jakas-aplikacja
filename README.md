# Kęs — kalorie i makroskładniki

Prosta, nowoczesna aplikacja do liczenia kalorii i makroskładników. **Bez reklam, bez trackerów, dane zostają na telefonie.**

Jeden kod źródłowy (React Native + TypeScript) działa w dwóch formach:

| Forma | Jak zainstalować | Wymagania |
|---|---|---|
| **PWA (zalecane na start)** | Safari → *Udostępnij* → *Do ekranu początkowego* | darmowy hosting HTTPS (np. Netlify), **bez Maca i bez konta Apple** |
| Natywna aplikacja iOS | TestFlight / App Store | konto Apple Developer (99 USD/rok), build w chmurze EAS |

---

## Funkcje

- **Ekran główny**: pasek dnia rozwijany w kalendarz (poprzednie/przyszłe dni, „Dziś”), pierścień kalorii (spożyto / cel / pozostało), animowane paski białka, węglowodanów, tłuszczów i błonnika (ilość, cel, pozostało, %), cukry i sól, lista zjedzonych produktów.
- **Dodawanie**: wyszukiwarka (lokalna baza + Open Food Facts online), ulubione, ostatnio używane, gramatura/ml/porcje z przeliczaniem na żywo.
- **Skaner kodów kreskowych** EAN-13, EAN-8, UPC-A/E (z walidacją sumy kontrolnej) → lokalna baza → Open Food Facts → gdy brak: dodanie ręczne lub skan tabeli. Przy słabym świetle: **„Zdjęcie kodu”** — kod odczytywany ze zwykłego zdjęcia (a gdy włączony jest odczyt AI, model odczytuje też cyfry pod kodem). Skaner kodów otwiera się przyciskiem przy polu „Kod kreskowy” w formularzu produktu.
- **Skan** (pierwszy przycisk w „Dodaj” i okrągły przycisk obok „Dodaj” na ekranie głównym): kamera od razu szuka kodu kreskowego — znany produkt (z telefonu, z bazy offline albo z Open Food Facts online) otwiera się sam. Gdy go nie ma, robisz zdjęcie tabeli, a produkt zapisuje się razem z tym kodem.
- **Produkty podstawowe** (warzywa, owoce, kasze, nabiał, orzechy… — ok. 110 pozycji): wpisz np. „cebula” — średnie wartości na 100 g z tabel **USDA FoodData Central** (dane publiczne), z typową wielkością sztuki dla owoców i warzyw. Węglowodany bez błonnika, jak na etykietach w UE. Listę nazw ma `data/generic/foods.json`; wartości pobiera automat (GitHub Actions → *Generic foods (USDA)*) z oficjalnego pliku USDA — nie są wpisywane ręcznie.
- **Baza produktów offline**: polskie produkty z Open Food Facts (oficjalny eksport danych, licencja ODbL), odświeżane automatycznie raz w miesiącu. Kod jest wyszukiwany w małej części bazy (1 plik); w Ustawieniach można pobrać całość na telefon, żeby skanowanie działało bez internetu.
- **Odczyt tabeli wartości odżywczych**: zdjęcie lub plik z galerii → **odczyt przez AI** (zalecany, wymaga konfiguracji — patrz niżej) albo rozpoznanie na urządzeniu (tryb podstawowy, mało dokładny na zdjęciach z telefonu) → kcal, białko, tłuszcz, węglowodany, cukry, błonnik, sól; wykrywanie 100 g / 100 ml / porcji; polskie przecinki, „< 0,5 g”, mg, kJ→kcal, sód→sól. **Niepewne pola są oznaczone i nie da się zapisać produktu, dopóki ich nie potwierdzisz.** Wartości fizycznie niemożliwe (np. 9900 kcal albo 3000 g soli na 100 g) są odrzucane — pole zostaje puste do wpisania. Pole **masa netto opakowania** pozwala potem dodać „całe opakowanie” jednym dotknięciem. Po zrobieniu zdjęcia kadr zostaje zamrożony — nie trzeba dalej celować w tabelę. Odczyt AI przepisuje też **kod kreskowy** widoczny na zdjęciu (tylko z poprawną cyfrą kontrolną); zapisany produkt jest potem od razu znajdowany po zeskanowaniu kodu (lokalna baza w telefonie).
- **Baza fast food (Polska)** z mechanizmem weryfikacji źródeł i aktualizacji (szczegóły niżej).
- **Historia**: edycja ilości, usuwanie, „dodaj ponownie”, kopiowanie produktu / posiłku / całego dnia na inny dzień.
- **Własne produkty i posiłki** (zestawy produktów dodawane jednym dotknięciem).
- **Cele**: kcal, białko, węglowodany, tłuszcze, opcjonalnie błonnik — ustawiane przy pierwszym uruchomieniu, edytowalne w ustawieniach. Bez wieku, wagi, płci, BMI.
- **Ładunek glikemiczny** (opcja w Ustawieniach → Insulinooporność, domyślnie wyłączona): ŁG = IG × węglowodany w porcji ÷ 100, z oceną porcji (≤ 10 niski, 11–19 średni, ≥ 20 wysoki) i sumą dnia (< 80 niski, 80–120 średni, > 120 wysoki). IG wpisujesz przy produkcie (np. z tabel IG) — aplikacja go nie zgaduje; produkty bez IG są pokazane jako „bez IG”, a suma dnia jest wtedy oznaczona „≥”.
- **Przypomnienia** (zakładka na górze ekranu głównego): suplementy, trening itp. — codziennie, w wybrane dni tygodnia albo jednorazowo (np. jutro 7:00), z listą „Dziś” do odhaczania (odhaczone przed czasem nie wysyła powiadomienia). Opcjonalnie powiadomienie wieczorem, gdy białko lub kalorie są poniżej celu. Powiadomienia przychodzą także przy zamkniętej aplikacji (Web Push z Twojej funkcji Netlify, szczegóły niżej).
- **Personalizacja**: tryb jasny/ciemny/systemowy, kolory pasków, kolejność i widoczność sekcji ekranu głównego, wibracje.
- **Kopia zapasowa** (PWA): eksport/import wszystkich danych do pliku.
- **Offline**: produkty, historia, baza fast food i OCR działają bez internetu (internet potrzebny tylko do Open Food Facts).

---

## 1. Instalacja jako PWA (bez Maca, bez konta Apple)

### Krok 1 — opublikuj aplikację (jednorazowo, ~5 minut, za darmo)

**Netlify (zalecane, działa z prywatnym repozytorium):**
1. Załóż konto na https://app.netlify.com (logowanie przez GitHub).
2. *Add new site → Import an existing project → GitHub* → wybierz `jakas-aplikacja` i gałąź z kodem.
3. Ustawienia buildu wczytają się same z `netlify.toml` (`npm run build:pwa`, katalog `dist`). Kliknij *Deploy*.
4. Po kilku minutach dostaniesz adres `https://<nazwa>.netlify.app` (nazwę zmienisz w *Site settings*).

Alternatywy: **Cloudflare Pages** (build command `npm run build:pwa`, output `dist`) lub **GitHub Pages** — gotowy workflow `.github/workflows/pages.yml` (dla repozytorium prywatnego GitHub Pages wymaga płatnego planu GitHub).

> Aparat w przeglądarce działa tylko przez **HTTPS** — dlatego potrzebny jest hosting (każdy z powyższych daje HTTPS).

### Krok 2 — zainstaluj na iPhonie
1. Otwórz adres w **Safari**.
2. *Udostępnij* (kwadrat ze strzałką) → **Do ekranu początkowego** → *Dodaj*.
3. Uruchamiaj z ikony „Kęs” — działa pełnoekranowo, jak aplikacja, także offline.
4. Przy pierwszym skanowaniu zezwól na dostęp do aparatu.

Aktualizacje: każdy push do repozytorium = nowa wersja na Netlify; aplikacja pobierze ją przy następnym uruchomieniu z internetem.


### Krok 3 (zalecany) — odczyt tabel ze zdjęcia przez AI

Rozpoznawanie tekstu na telefonie (Tesseract) słabo radzi sobie ze zdjęciami opakowań: krzywo, cień, drobny druk. W naszym teście na realistycznych zdjęciach poprawnie odczytało prawie nic. Dokładny odczyt zapewnia model AI z obsługą obrazu. Zdjęcie trafia do niego przez funkcję serwerową na Twoim Netlify (`netlify/functions/scan-label.mts`). Do wyboru:

**A. Google Gemini — za darmo (darmowy limit, bez karty)**
1. Wejdź na **https://aistudio.google.com**, zaloguj się kontem Google → **Get API key** → **Create API key** → skopiuj.
2. W Netlify: *Settings / Site configuration → Environment variables → Add a variable*:
   - `GEMINI_API_KEY` = skopiowany klucz,
   - `KES_ACCESS_CODE` = dowolne hasło, np. `kes-7f3k9q` (bez niego obcy, którzy znajdą adres, mogliby zużywać Twój limit).
3. Opublikuj ponownie (*Deploys → Trigger deploy*), bo zmienne działają dopiero po wdrożeniu.
4. W aplikacji: *Ustawienia → Odczyt tabel przez AI* → wpisz to samo hasło → *Zapisz*.

Darmowy plan ma dzienny limit zapytań (z zapasem na prywatne użycie). **Prywatność:** w darmowym planie Google może wykorzystywać przesłane treści (tu: zdjęcia tabel) do ulepszania swoich usług. Model wybierany jest automatycznie (najnowszy „flash”); można go wymusić zmienną `GEMINI_MODEL`.

**B. Anthropic Claude — płatny (ok. 1–4 grosze za zdjęcie)**
Zamiast `GEMINI_API_KEY` ustaw `ANTHROPIC_API_KEY` (klucz z **https://console.anthropic.com**, wymaga doładowania konta). Opcjonalnie `KES_SCAN_MODEL` (domyślnie `claude-opus-5-5`). Jeśli ustawione są oba klucze, używany jest Claude.

W obu przypadkach zdjęcie nie jest zapisywane ani na serwerze, ani w aplikacji, a odczytane wartości zawsze sprawdzasz przed zapisaniem. Gdy AI nie zadziała (brak internetu, limit, błąd), aplikacja proponuje odczyt na telefonie, wklejenie tekstu albo ręczne wpisanie.

**Gdzie są dane?** W pamięci aplikacji na telefonie (IndexedDB). Uwaga: usunięcie ikony z ekranu początkowego usuwa też dane PWA — dlatego w *Ustawienia → Kopia zapasowa* jest **Eksportuj** (plik JSON do Plików / iCloud Drive) i **Przywróć**.

---

### Baza produktów offline (Open Food Facts)

Pliki `public/off/` (meta.json + 100 części według dwóch ostatnich cyfr kodu) buduje `scripts/build-off-pack.mts` z oficjalnego eksportu Open Food Facts (CSV, ok. 1 GB, przetwarzany strumieniowo — bez scrapowania). Zostają produkty sprzedawane w Polsce (albo z prefiksem 590) z nazwą i wartością energetyczną.

- Automatycznie: GitHub Actions → **Open Food Facts pack** — 3. dnia każdego miesiąca buduje bazę, robi commit, a Netlify publikuje nową wersję.
- Ręcznie (np. pierwszy raz): GitHub → zakładka **Actions** → **Open Food Facts pack** → **Run workflow**.
- Lokalnie: `node scripts/build-off-pack.mts` (Node 22.18+).

Dane: © współtwórcy Open Food Facts, licencja Open Database License — podpis jest w Ustawieniach. Wartości wpisują użytkownicy OFF, więc są oznaczone jako „Open Food Facts” / „Niezweryfikowane”, nie jako zweryfikowane.

### Powiadomienia (przypomnienia)

Działają bez dodatkowej konfiguracji poza `KES_ACCESS_CODE` (ten sam kod co do odczytu AI):

- `netlify/functions/reminders.mts` — aplikacja zapisuje tu listę przypomnień telefonu (Netlify Blobs, magazyn `kes-reminders`). Klucze push (VAPID) tworzą się same przy pierwszym użyciu i są tam przechowywane; można je też podać w zmiennych `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`.
- `netlify/functions/reminders-cron.mts` — funkcja harmonogramu (co minutę) wysyła przypomnienia, których czas właśnie minął (opóźnienie do ~1 min; po przerwie w działaniu do 20 min).
- iPhone: powiadomienia działają tylko w aplikacji **dodanej do ekranu początkowego** (iOS 16.4+), włączane przyciskiem w zakładce Przypomnienia. Dźwięk i wibrację ustawia system (Ustawienia → Powiadomienia → Kęs) — aplikacja internetowa nie może ustawić długości wibracji (na Androidzie wysyła własny wzór).
- Na serwerze są tylko: subskrypcja powiadomień telefonu, nazwy/godziny przypomnień, cele kcal/białka i dzisiejsze sumy kcal/białka (dla alertów „poniżej celu”). Dziennik i produkty zostają w telefonie.

## 2. Uruchomienie deweloperskie

Wymagania: Node.js ≥ 22.18.

```bash
npm install
```

```bash
npm run web
```
(podgląd w przeglądarce z odświeżaniem na żywo)

```bash
npm test
```
(testy jednostkowe + OCR end-to-end)

```bash
npm run build:pwa
```

```bash
npm run preview
```
(serwuje zbudowane `dist/` na http://localhost:8080)

Test interfejsu (3 rozmiary iPhone'a, skaner przez wirtualną kamerę, OCR w PWA, offline) — wymaga Chromium/Playwright:

```bash
node scripts/make-fake-camera.cjs ean:5901234123457 /tmp/barcode.mjpeg
```

```bash
node scripts/make-fake-camera.cjs src/__tests__/fixtures/pl-100g-porcja.png /tmp/table.mjpeg
```

```bash
npm run preview & node scripts/ui-smoke.cjs http://localhost:8080 /tmp/shots /tmp/barcode.mjpeg /tmp/table.mjpeg
```

---

## 3. Natywna aplikacja iOS (opcjonalnie, później)

Kod jest gotowy (konfiguracja w `app.json` / `eas.json`, uprawnienia aparatu, ikona, splash, manifest prywatności, natywny moduł OCR na Apple Vision w `modules/nutrition-ocr`). **Wymaga zewnętrznych usług:**

- **Apple Developer Program** — 99 USD/rok (bez niego nie ma TestFlight ani App Store),
- **konto Expo** (darmowe) — buildy w chmurze EAS, **Mac nie jest potrzebny**.

```bash
npx eas-cli@latest login
```

```bash
npx eas-cli@latest build --platform ios --profile production
```
(EAS poprowadzi przez logowanie do Apple i sam utworzy certyfikaty oraz profile)

```bash
npx eas-cli@latest submit --platform ios --latest
```
(wysyła build do App Store Connect → zakładka TestFlight → instalacja przez aplikację TestFlight)

Przed publikacją w App Store: zmień `ios.bundleIdentifier` w `app.json` (np. `pl.twojanazwa.kes`), w App Store Connect uzupełnij opis, zrzuty ekranu, politykę prywatności (URL) i ankietę „App Privacy” (aplikacja nie zbiera danych), kategoria *Health & Fitness*. Alternatywa bez opłaty: Mac + Xcode + darmowe Apple ID (`npx expo run:ios --device`) — aplikacja wygasa po 7 dniach.

> Natywny moduł Swift (`modules/nutrition-ocr/ios`) nie mógł zostać skompilowany w środowisku, w którym powstał projekt (Linux, brak Xcode). `expo prebuild` przechodzi i moduł jest poprawnie linkowany, ale pierwszy build EAS jest jego pierwszą kompilacją.

---

## 4. Architektura

```
src/
  app/                  ekrany (expo-router): index (główny), add, portion, scan, ocr,
                        product-form, meals, meal-form, copy, settings, my-products, onboarding
  components/           UI: DayPicker, Summary (pierścień + paski), Lists, GoalsForm, DialogHost, ui.tsx
  core/                 czysta logika (bez React, w pełni testowana)
    nutrition.ts        przeliczenia, zaokrąglanie, parsowanie liczb PL, walidacja
    ocr/parseNutritionTable.ts   parser tabel odżywczych
    off.ts              mapowanie Open Food Facts, walidacja kodów EAN/UPC
    fastfood/           schemat i walidator bazy fast food
    dates.ts, text.ts, types.ts
  db/schema.ts, repo.ts SQLite: migracje + repozytorium (jedyne miejsce z SQL)
  services/             database(.web).ts, openFoodFacts.ts, fastFoodUpdates.ts, webInit(.web).ts
  state/                ustawienia, wybrany dzień, sygnał odświeżania
modules/nutrition-ocr/  OCR: index.ts (iOS, Apple Vision) / index.web.ts (PWA, Tesseract.js)
data/fastfood/pl.json   baza fast food
public/                 zasoby PWA (manifest, ikony, modele OCR pol+eng)
scripts/                build PWA, administracja bazy fast food, testy UI, generowanie ikon
```

**Stack i uzasadnienie:** React Native + Expo + TypeScript — jeden kod dla PWA i natywnego iOS (prawdziwe natywne komponenty, nie WebView); expo-router — nawigacja i modale; SQLite (expo-sqlite na iOS, sql.js/WebAssembly + IndexedDB w PWA) — relacyjna, szybka, offline; react-native-reanimated — płynne animacje na wątku UI; expo-camera — aparat i kody kreskowe (natywnie AVFoundation, w PWA ZXing/WebAssembly); OCR na urządzeniu (Apple Vision / Tesseract.js) — prywatność i praca offline. Backend nie jest potrzebny: dane są lokalne, a aktualizacje bazy fast food to statyczny plik JSON.

**Model danych** (`src/db/schema.ts`):
- `products` — wartości **referencyjne** (na 100 g / 100 ml / 1 porcję), porcje, źródło, status weryfikacji, data weryfikacji, ulubione.
- `entries` — wpis dnia: data (`YYYY-MM-DD`), **kopia wartości referencyjnych** produktu z chwili dodania + zjedzona ilość. Późniejsza edycja produktu nie zmienia historii.
- `meals`, `meal_items` — własne posiłki; `settings` — ustawienia (JSON).

**Dokładność:** wartości dla zjedzonej ilości są zawsze wyliczane na bieżąco: `wartość_ref × ilość / ilość_ref`. Wyniki przeliczeń **nigdy nie są zapisywane**, więc podwójne przeliczenie jest niemożliwe (test: wielokrotna edycja ilości). Sumy liczone są z wartości niezaokrąglonych; zaokrąglenie tylko do wyświetlania (kcal do 1, gramy do 0,1, sól do 0,01). Puste pole = „brak danych”, nie zero — braki są pokazywane przy paskach.

---

## 5. Baza fast food — zasady i aktualizacja

Plik: `data/fastfood/pl.json` (schemat i walidator: `src/core/fastfood/validate.ts`).

- `status: "verified"` — wartości przepisane z **oficjalnego źródła sieci**; wymagane `source_url` (https) i `verified_at`.
- `status: "unverified"` — produkt istnieje, ale wartości nie zostały potwierdzone; mogą być `null`. Aplikacja pokazuje „Niezweryfikowane”, **nie pozwala dodać produktu bez kalorii** i proponuje uzupełnienie danych z oficjalnej tabeli.
- Wartości są podawane tak jak publikuje sieć (zwykle na porcję) — nic nie jest szacowane.

**Stan obecny:** katalog zawiera 35 popularnych pozycji (KFC, McDonald's, Burger King, Subway, Max Premium Burgers, Żabka, Pizza Hut, North Fish), **wszystkie jako niezweryfikowane, bez wartości** — strony sieci nie były dostępne ze środowiska, w którym powstał projekt, a wartości z pamięci byłyby zmyślone. Należy je uzupełnić z oficjalnych tabel (np. „wartości odżywcze/alergeny” na stronach sieci).

Narzędzie administratora:

```bash
node scripts/fastfood.mjs validate
```

```bash
node scripts/fastfood.mjs stale 90
```

```bash
node scripts/fastfood.mjs set kfc-zinger-max patch.json
```

`patch.json` zawiera wartości z oficjalnego źródła, np. `{"status":"verified","portion_g":…,"per_portion":{"kcal":…,"protein":…,"carbs":…,"sugars":…,"fat":…,"fiber":…,"salt":…},"source":"…","source_url":"https://…","verified_at":"2026-12-11"}`. Skrypt waliduje dane i podbija wersję katalogu.

**Dystrybucja aktualizacji:**
- PWA: zmiana w repozytorium → nowy deploy → przy starcie aplikacja importuje nowszą wersję katalogu (produkty poprawione ręcznie przez użytkownika nie są nadpisywane, chyba że nowa wersja jest oficjalnie zweryfikowana).
- Opcjonalnie zdalnie (natywna aplikacja bez nowego buildu): ustaw `expo.extra.fastFoodCatalogUrl` w `app.json` na publiczny URL pliku JSON — aplikacja sprawdza go raz dziennie i stosuje tylko po pozytywnej walidacji.
- **Zaplanowane zadanie:** `.github/workflows/fastfood-review.yml` co poniedziałek waliduje katalog i otwiera/aktualizuje issue z listą pozycji niezweryfikowanych od ponad 90 dni.

---

## 6. Testy

| Obszar | Gdzie | Co sprawdza |
|---|---|---|
| Przeliczenia, zaokrąglanie, liczby PL | `src/__tests__/nutrition.test.ts` | m.in. przykład 100 g→150 g, brak podwójnego przeliczania |
| Dni / kalendarz | `dates.test.ts` | przejścia miesięcy, lat, zmiana czasu |
| Baza i historia | `repo.test.ts` | dodawanie/edycja/usuwanie, sumy dnia, kopiowanie dni i posiłków, ulubione, wyszukiwanie bez polskich znaków, synchronizacja fast food |
| Parser OCR | `ocr.test.ts` | układy tabel, kJ/kcal, mg, sód, „<”, ramki, kolumna porcji, typowe pomyłki OCR |
| OCR end-to-end | `ocr.e2e.test.ts` | prawdziwy silnik Tesseract + modele z PWA na obrazach tabel |
| Odczyt AI | `labelAi.test.ts` | mapowanie odpowiedzi modelu, kJ↔kcal, sód→sól, niepewne pola, odrzucanie niemożliwych wartości, zgodność schematu |
| Open Food Facts, kody | `off.test.ts` | mapowanie, EAN-13/EAN-8/UPC |
| Ładunek glikemiczny | `glycemic.test.ts`, `repo.test.ts` | wzór, progi porcji i dnia, brak zgadywania IG, migracja bazy, zachowanie IG przy aktualizacjach |
| Baza offline OFF | `offPack.test.ts` | filtr produktów z Polski, kJ/sód/ml, odrzucanie niemożliwych wartości, UPC→EAN, zgodność z mapowaniem API |
| Przypomnienia | `reminders.test.ts`, `reminderServer.test.ts` | godziny i strefa czasowa (zmiana czasu), codziennie / dni tygodnia / jednorazowo, odhaczone, alerty celu, nadrabianie i brak duplikatów, kod dostępu, walidacja danych z telefonu, szyfrowanie wiadomości push (RFC 8291) i podpis VAPID |
| Fast food | `fastfood.test.ts` | walidacja, brak zmyślonych wartości, sezonowość |
| UI (PWA) | `scripts/ui-smoke.cjs` | iPhone SE / 15 / 15 Pro Max (jako aplikacja z ekranu początkowego), iPhone SE 1. gen. i iPhone 15 w Safari, Android Pixel 7 i Galaxy S24 w Chrome; jasny/ciemny, pola bez obwódki wystającej poza ekran po kliknięciu, zamrożone zdjęcie przy odczycie AI, kod kreskowy z odczytu AI, kod ze zdjęcia → formularz, ładunek glikemiczny (porcja i dzień), Skan: kod przed kamerą → produkt z bazy offline od razu, pobranie bazy w Ustawieniach, onboarding → wyszukiwanie → produkt → porcja → bilans, kalendarz, kopiowanie dnia, posiłki, trwałość danych, eksport/przywracanie kopii, skan EAN-13 z kamery, OCR w PWA, odczyt AI (z symulowanym serwerem) → całe opakowanie, zakładka Przypomnienia (włączenie powiadomień, 3 rodzaje przypomnień, alert białka, odhaczanie, synchronizacja, trwałość, otwarcie z powiadomienia), offline |

**Czego nie dało się przetestować w środowisku budowy (zrób to na telefonie):** zapytania do Open Food Facts na żywo (sieć zablokowana; mapowanie odpowiedzi jest przetestowane jednostkowo), zachowanie w prawdziwym Safari na iOS i w Chrome na Androidzie (testy UI działały w Chromium z rozmiarami, user-agentem i dotykiem tych telefonów, ale nie na silniku WebKit), aparat iPhone'a przy „Zdjęcie kodu” (test używał pliku), kompilacja natywnego modułu Swift, **funkcja odczytu AI z prawdziwym kluczem** (Gemini i Claude sprawdzone na symulowanych API — format zapytania i odpowiedzi; prawdziwy odczyt i czas odpowiedzi na Netlify wymagają Twojego klucza), **dostarczenie powiadomień na iPhone'a** (serwer Apple niedostępny z tego środowiska; funkcje sprawdzone na lokalnym serwerze Netlify Blobs, a szyfrowanie wiadomości — testem).

---

## 7. Prywatność

Brak reklam, analityki i trackerów. Dane (historia, produkty, cele) są tylko na urządzeniu — wyjątek: po włączeniu powiadomień Twoja funkcja Netlify przechowuje przypomnienia, cele kcal/białka i dzisiejsze sumy kcal/białka (patrz „Powiadomienia”). Do internetu trafiają wyłącznie zapytania o produkty do Open Food Facts (wpisana nazwa lub kod kreskowy). Zdjęcia tabel są analizowane lokalnie, a po włączeniu odczytu AI — wysyłane jednorazowo przez Twoją funkcję Netlify do wybranego dostawcy AI — Google Gemini lub Anthropic (bez zapisywania w aplikacji ani na serwerze; w darmowym planie Gemini Google może używać przesłanych treści do ulepszania usług). Silniki OCR i skanera są serwowane z własnej domeny aplikacji (bez CDN).

Dane produktów z Open Food Facts są dostępne na licencji ODbL.
