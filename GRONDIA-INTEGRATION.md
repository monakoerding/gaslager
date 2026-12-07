# Inventur-App (Uhlenköper-Camp) – Übersicht für die Integration in Grondia

Stand: Dezember 2026, Branch `main`. Dieses Dokument beschreibt, was die App kann, wie sie
aufgebaut ist und welche Stellen für eine Anbindung an Grondia (Datenbank oder API) angepasst
werden müssen. Es ist so geschrieben, dass eine Person oder KI schnell entscheiden kann, ob und
wie sich die App einbinden lässt.

## 1. Kurzfassung

- Mobile Web-App für einen Hausmeister, die vier Erfassungen bündelt: **Gas, Müll, Zählerstände, Pellets**.
- Reines Frontend ohne Build-Schritt: statisches HTML, CSS und Vanilla-JavaScript (keine Frameworks, kein npm, kein Bundler). Läuft aus jedem statischen Webspace (bisher GitHub Pages).
- Die Texte und Bezeichnungen sind deutsch.
- Das Backend ist bisher **Google Apps Script** (Google Sheets, Drive, Mail). Das ist die Stelle, die durch Grondia ersetzt wird.
- Alle Daten, die die App erzeugt, sind klein und klar strukturiert (siehe Abschnitt 4). Nur die Zählerfotos sind Binärdaten (JPEG).
- Es gibt keine Benutzerverwaltung und keine Anmeldung. Der Endpunkt ist öffentlich, die App kennt keine Rollen.
- Es gibt 20 automatisierte Backend-Tests (Node) und zwei Browser-Tests (Playwright).

## 2. Was die App kann

Startseite mit vier Blöcken. Jeder Block hat einen großen Start-Button und einen Button für den Verlauf.

| Bereich | Zweck | Eingabe | Ziel heute |
|---|---|---|---|
| **Gas zählen** | Inventur der Gasflaschen | 12 Zähler: 6 Flaschentypen jeweils voll und leer | E-Mail über EmailJS (direkt aus dem Browser) |
| **Müll zählen** | Zählung der Abfallbehälter | 11 Zähler, teils mit Bruchschritten | Google Sheet (Abfallprotokoll) + E-Mail mit Excel-Anhang |
| **Zählerstände erfassen** | Strom-, Wasser- und Gaszähler ablesen | Zählerart, Zähler/Standort, Datum, Stand, Pflichtfoto, Notiz | Google Drive (Ordner pro Erfassung) + E-Mail mit Fotos und CSV |
| **Pellets erfassen** | Nachgefüllte Pelletsäcke | Standort (UC oder Hojo), Datum, Anzahl Säcke | Google Sheet (Pelletprotokoll) + E-Mail mit Excel-Anhang |

Dazu kommt eine **tägliche Erinnerungsmail** an den Hausmeister (ab 12:00 Uhr, Europe/Berlin), die ebenfalls im Apps Script läuft.

### 2.1 Gas
- Schritt-für-Schritt-Zählung: pro Posten Überschrift, Foto der Flasche, großer Zähler mit Plus und Minus, „Weiter“. Man kann jederzeit zurück oder über die Listenansicht springen.
- Postenliste: 33 kg Rot, 33 kg Grau, 11 kg Alu, 11 kg Grau, 8,2 kg Schwarz, 5 kg Grau, jeweils **Voll** und **Leer**.
- **Mindestbestand** je vollem Flaschentyp, einstellbar auf einer eigenen Seite. Leer lassen heißt: keine Prüfung.
- Während der Zählung wird die letzte Zählung und der Mindestbestand angezeigt. Beim Senden erscheint eine Warnung mit Rückfrage, falls ein Mindestbestand unterschritten ist.
- Übersicht am Ende, dann „Fertig, senden“. Die Mail enthält alle Werte, Vergleich zur letzten Zählung und die Mindestbestandsprüfung.
- Berechnung in `stock.js` (reine Funktionen, mit Tests).

### 2.2 Müll
- Gleicher Ablauf wie Gas, aber eine flache Liste mit Firmenlogos (AWB, Kewitz) und Behälterfotos.
- Posten (siehe `MUELL_ITEMS` in `app.js`): Restmüll AWB 240 L, Restmüll Kewitz 660 L und 240 L, Papier blaue Tonne 240 L, Papier/Kartons in cbm (Schritt 0,25), Gelbe Tonne 1100 L und 240 L, Biomüll 120 L, Glas in Kisten, Elektro-/Sonder-Müll, Fett in Liter (Schritt 10 L).
- Die App zählt Behälter. Das Protokoll führt Liter. Die Umrechnung steht in `EXCEL_COLUMNS` in `app.js` (z. B. 3 Behälter à 240 L = 720 L).
- Nur 7 Spalten kommen in die Tabelle. Elektro-/Sonder-Müll und Fett stehen bewusst nur im Mailtext, nicht in der Tabelle.
- Das Backend legt pro Jahr ein Blatt an, hängt eine Zeile pro Zählung an, pflegt eine Summenzeile und erkennt doppeltes Absenden (gleiches Datum und gleiche Werte).

### 2.3 Zählerstände
- Mehrere Ablesungen sammeln (maximal 50 je Erfassung), dann gemeinsam senden.
- Pro Ablesung: Zählerart (Strom kWh, Wasser m³, Gas m³), Zählernummer/Standort (max. 80 Zeichen), Datum (nicht in der Zukunft), Stand (bis 6 Nachkommastellen, Komma oder Punkt), **Pflichtfoto**, optionale Notiz (max. 500 Zeichen).
- Fotos werden im Browser auf maximal 1600 px und JPEG verkleinert. Eine Erfassung darf höchstens 8 MB Fotos enthalten.
- Entwürfe werden lokal in IndexedDB gespeichert und überleben ein Neuladen. Entwürfe lassen sich bearbeiten (Ablesung entfernen).
- Robuste Zustellung: Statusfolge `draft → pending → stored → sending → sent` (oder `uncertain`). Werte und Fotos werden zuerst zentral gespeichert, erst danach geht die Mail raus. Wiederholtes Senden löst keine zweite Mail aus (Idempotenz über Erfassungs-ID und `receiptToken`).

### 2.4 Pellets
- Zwei Standorte: **UC** (täglich eine Gesamtzahl, auch 0) und **Hojo** (bei Bedarf, mehrere Nachfüllungen pro Tag möglich).
- UC: eine Erfassung pro Tag, eine erneute Eingabe am selben Tag gilt als Korrektur und ersetzt den Wert (die Mail weist darauf hin).
- Auf der Startseite steht ein Tageshinweis, ob UC heute schon erfasst wurde.
- Gleiche Zustellsicherheit wie bei den Zählerständen: Status `pending/stored/sending/uncertain/sent`, Idempotenz über `requestId`.

### 2.5 Verlauf und Speicherung im Browser
- „Letzte …“ zeigt je Bereich die bisherigen Erfassungen mit Datum und öffnet die Detailansicht.
- Die Verläufe liegen nur im Browser des Geräts (siehe Abschnitt 4). Ein anderes Gerät sieht sie nicht. Das ist eine Lücke, die Grondia schließen kann.

## 3. Dateiübersicht

```
index.html              Alle Bildschirme (Single Page, Screens werden per CSS-Klasse umgeschaltet)
style.css, meters.css   Gestaltung (mobiles Layout, große Bedienelemente)
app.js                  Konfiguration, Postenlisten, Gas- und Müll-Ablauf, Verlauf, Senden
stock.js                Mindestbestand und Vergleich zur letzten Gaszählung (reine Funktionen)
meters.js               Zählerstände: Erfassung, Foto-Verkleinerung, IndexedDB, Senden
pellets.js              Pellets: Erfassung, Tageslogik, Senden
Gasflaschenbilder/      Produktfotos der Gasflaschen
Müll Bilder/            Behälterfotos und Firmenlogos
apps-script/            Bisheriges Backend (Google Apps Script) samt Einrichtungsanleitungen
  Code.gs               Endpunkt (doGet/doPost), Abfallprotokoll, Router für alle Typen
  Pellets.gs            Pelletprotokoll
  Zaehlerstaende.gs     Zählerstände mit Fotos
  Erinnerung.gs         Tägliche Erinnerungsmail
  *.md                  Einrichtungsanleitungen (deutsch)
tests/                  Backend-Tests (Node, Google-Dienste simuliert) und Browser-Tests (Playwright)
Input.txt               Ursprüngliche Aufgabenbeschreibung des Auftraggebers
test.txt                Ohne Bedeutung
```

Skripte werden in dieser Reihenfolge geladen: `stock.js`, `app.js`, `meters.js`, `pellets.js`. `meters.js` und `pellets.js` nutzen globale Funktionen und Konstanten aus `app.js` (`showScreen`, `showToast`, `isoDate`, `GOOGLE_SCRIPT_URL`).

## 4. Datenmodell (was die App erzeugt)

### 4.1 Gaszählung (heute nur lokal und per Mail)
Lokal in `localStorage['gaslager_history']`, neueste zuerst:
```json
{ "date": "Montag, 7. Dezember 2026", "timestamp": 1796000000000, "mode": "gas",
  "counts": { "voll_33_rot": 4, "voll_33_grau": 2, "voll_11_alu": 0, "voll_11_grau": 5, "voll_82_schwarz": 1, "voll_5_grau": 3,
              "leer_33_rot": 1, "leer_33_grau": 0, "leer_11_alu": 0, "leer_11_grau": 2, "leer_82_schwarz": 0, "leer_5_grau": 1 },
  "stock": { "minimums": { "voll_33_rot": 3 }, "previous": { "date": "…", "counts": { } } } }
```
Mindestbestände: `localStorage['gaslager_minimums']`, z. B. `{ "voll_33_rot": 3 }`.
Hinweis: Das Datum ist ein deutscher Anzeigetext. Für die Datenbank sollte stattdessen `timestamp` bzw. ein ISO-Datum übernommen werden.

### 4.2 Müllzählung
Lokal in `localStorage['muell_history']` (gleiche Struktur wie Gas, `mode: "muell"`, Zähler je Posten-ID, Bruchwerte möglich).
An das Backend geht (aus `sendToSheet` in `app.js`):
```json
{ "date": "2026-12-07", "year": 2026,
  "headers": ["Restmüll in Liter (AWB)", "Restmüll in Litern (Kewitz)", "Papier blaue Tonne 240l", "Kartons in Liter (umrechnen)", "Gelbe Säcke in Liter", "Bioabfall in Liter", "Glas in Kisten"],
  "values":  [240, 660, 240, 250, 1340, 120, 3],
  "subject": "Müll Inventur – Montag, 7. Dezember 2026",
  "message": "Klartext der Zählung inklusive Elektro-/Sonder-Müll und Fett" }
```
Für Grondia ist es sauberer, die **rohen Zähler je Posten-ID** (`restmuell_awb_240`, …, `fett` in Litern, `papier_karton` in cbm) zu übertragen und die Umrechnung in Liter dort oder im Frontend zu machen, statt Spaltenüberschriften zu schicken.

### 4.3 Zählerstand-Erfassung
Lokal in IndexedDB (`gaslager-meter-readings`, Store `collections`). An das Backend (`kind: "meter-readings"`):
```json
{ "kind": "meter-readings", "id": "<uuid v4>", "receiptToken": "<72 Zeichen, zwei UUIDs>",
  "readings": [ { "id": "<uuid>", "type": "strom|wasser|gas", "meter": "Stellplatz 12 / Z-104",
                  "date": "2026-12-07", "value": 1234.56, "note": "", "photo": "<JPEG als Base64>" } ] }
```
Statusabfrage: `{ "kind": "meter-status", "id": "…", "receiptToken": "…" }`.
Antwort: `{ "ok": true, "id": "…", "stored": true, "status": "stored|sending|uncertain|sent", "sentAt": null }`.

### 4.4 Pellet-Erfassung
Lokal in `localStorage['pellets_history']`. An das Backend (`kind: "pellet-refill"`):
```json
{ "kind": "pellet-refill", "id": "<uuid>", "requestId": "<uuid>", "receiptToken": "<72 Zeichen>",
  "site": "UC|Hojo", "date": "2026-12-07", "bags": 3, "previousBags": null }
```
Antwort: `{ "ok": true, "requestId": "…", "stored": true, "status": "stored|sending|uncertain|sent", "sentAt": null }`.
Fachliche Schlüssel: UC ist je Datum eindeutig (neuer Wert ersetzt den alten), Hojo je Erfassungs-ID.

## 5. Heutige Schnittstellen nach außen (hier muss Grondia ansetzen)

Alle Aufrufe stehen im Frontend und gehen an die eine Konstante `GOOGLE_SCRIPT_URL` in `app.js`.

| Stelle | Datei | Was passiert | Auf Grondia umstellen? |
|---|---|---|---|
| `emailjs.send(...)` | `app.js` (Senden-Button) | Gaszählung als Textmail über EmailJS aus dem Browser | Ja: stattdessen API-Aufruf, Mail optional serverseitig |
| `sendToSheet()` | `app.js` | POST Müllzählung als `text/plain` JSON | Ja |
| `post()` und `verifyEndpoint()` | `meters.js` | POST Zählerstände, GET `?feature=meters` als Funktionsprüfung | Ja |
| `sendWithExcel()` | `pellets.js` | POST Pellets, GET `?feature=pellets` als Funktionsprüfung | Ja |
| `doPost`, `doGet` | `apps-script/Code.gs` | Router nach `kind` bzw. Müll als Standard | Entfällt, ersetzt durch Grondia-Endpunkte |
| Sheets, Drive, MailApp | `apps-script/*.gs` | Speicherung und Mail | Entfällt, ersetzt durch Datenbank und Grondia-Mail |
| `Erinnerung.gs` | `apps-script/` | Tägliche Erinnerung ab 12:00 Uhr | Als Grondia-Aufgabe nachbauen |

Technische Eigenheiten des heutigen Aufrufs: Der Content-Type ist `text/plain;charset=utf-8`, damit kein CORS-Preflight nötig ist (Apps Script beantwortet keinen). Bei einem eigenen Backend kann auf `application/json` gewechselt werden.

### Vorschlag für eine Grondia-API (nicht vorhanden, nur ein Entwurf)

Die Datenformen aus Abschnitt 4 lassen sich direkt übernehmen:

```
POST /api/inventur/gas        { date, counts{ id: n }, minimums? }
POST /api/inventur/muell      { date, counts{ id: n } }               (rohe Zähler, Umrechnung zentral)
POST /api/inventur/zaehler    { id, receiptToken, readings[] }        (Fotos als multipart statt Base64 empfehlenswert)
POST /api/inventur/pellets    { id, requestId, site, date, bags, previousBags }
GET  /api/inventur/…          Verlauf je Bereich (ersetzt die Browser-Historie)
GET  /api/inventur/minimums   PUT: Mindestbestände (ersetzt localStorage)
```

Wichtige Verhaltensweisen, die ein neues Backend nachbilden sollte:
1. **Idempotenz:** Dieselbe Erfassung darf bei Wiederholung nicht doppelt entstehen (Zählerstände über `id`+`receiptToken`, Pellets über `requestId`, Müll über Datum+Werte).
2. **Erst speichern, dann benachrichtigen:** Die App zeigt „Gespeichert“ nur, wenn `stored: true` zurückkommt, und behält Entwürfe lokal, bis das bestätigt ist.
3. **UC-Pellets:** eine Zeile je Tag, späteres Senden ersetzt den Wert.
4. **Statusmodell** (`stored`, `sending`, `uncertain`, `sent`) betrifft nur die Mail. Mit einer Datenbank genügt `stored`, die UI-Statusnamen können aber bleiben.

## 6. Einbindung: drei mögliche Wege

1. **Nur Backend tauschen (geringster Aufwand):** Frontend bleibt als eigenständige Seite, die vier Sendestellen aus Abschnitt 5 zeigen auf Grondia-Endpunkte. Anmeldung kann Grondia per Cookie oder Token davor schalten.
2. **In Grondia einbetten:** Die App als eigene Seite oder iframe unter Grondia ausliefern. Die Bildpfade enthalten Leerzeichen und Umlaute (`Müll Bilder/…`), das sollte beim Hosting beachtet werden (die App kodiert sie mit `encodeURI`).
3. **Als Komponenten neu bauen:** Logik aus `stock.js` und die Postenlisten (`GAS_ITEMS`, `MUELL_ITEMS`) übernehmen und die Oberfläche im Grondia-Design nachbauen. Aufwändiger, dafür ohne globale Variablen.

## 7. Stolpersteine und Hinweise

- **Globale Variablen:** Die Skripte teilen sich den globalen Namensraum (keine Module). Beim Einbetten in eine bestehende Seite können Namen kollidieren (`counts`, `MODES`, `showScreen`, `showToast`).
- **Konfiguration im Quelltext:** `app.js` enthält die EmailJS-Zugangsdaten (öffentlicher Schlüssel, Service- und Template-ID), die Google-Script-URL und die Empfängeradresse. `apps-script/Erinnerung.gs` enthält die Adresse des Hausmeisters und die App-URL. Vor einer Weitergabe oder Veröffentlichung prüfen und durch Grondia-Konfiguration ersetzen.
- **Kein Datenexport:** Die Verläufe liegen pro Gerät im Browser. Bei Gerätewechsel oder gelöschtem Browserspeicher sind sie weg. Die Mindestbestände ebenso.
- **Öffentlicher Endpunkt:** Der heutige Google-Endpunkt hat keine Anmeldung. Für Grondia ist Authentifizierung sinnvoll, die App hat dafür noch keine Stelle (alle Aufrufe laufen über die vier Sendefunktionen).
- **Foto-Größe:** Base64-Fotos in einem JSON sind groß (bis 12 MB pro Aufruf). Bei einer eigenen API besser als Datei hochladen.
- **Browser-Anforderungen:** Aktueller Mobilbrowser mit IndexedDB, `crypto.randomUUID`, `AbortSignal.timeout` und Canvas.
- **Fest eingebaute Bezeichnungen:** Standorte (UC, Hojo), Zählerarten, Flaschentypen und Müllbehälter sind im Code fest hinterlegt, nicht konfigurierbar.
- **Mandant:** Die App ist auf ein Camp zugeschnitten (Uhlenköper-Camp Uelzen). Mehrere Camps oder Mandanten sind nicht vorgesehen.

## 8. Lokal ausprobieren und testen

```bash
# App starten (irgendein statischer Server, kein Build)
python3 -m http.server 8000      # dann http://127.0.0.1:8000 öffnen

# Backend-Tests (Node 20 oder neuer, keine Abhängigkeiten, Google-Dienste sind simuliert)
node --test tests/*.cjs          # 20 Tests, alle bestehen

# Browser-Tests (benötigen Python und Playwright, externe Aufrufe werden abgefangen)
python3 tests/stock-browser.py
python3 tests/pellets-browser.py
```

Beim Ausprobieren im Browser gehen die Sendeaufrufe an die Google-URL aus `app.js`. Für einen sicheren Test `GOOGLE_SCRIPT_URL` und `EMAILJS_*` leeren oder auf eine Test-Adresse setzen. Ohne URL meldet die App „Google-Tabelle noch nicht eingerichtet“, Entwürfe und Verläufe funktionieren trotzdem lokal.
