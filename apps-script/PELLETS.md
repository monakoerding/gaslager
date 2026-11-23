# Pelletprotokoll mit Excel-Anhang aktivieren

„Fertig, senden“ für Pellets verwendet Google Apps Script, wie die Müll-Inventur.
Es wird eine E-Mail an **info@uhlenkoeper-camp.de** mit Standort, Datum,
Sackanzahl und dem **vollständigen Pelletprotokoll als `.xlsx`-Anhang** versandt.
Für Pellets wird keine zusätzliche EmailJS-Textmail ausgelöst.

## Bestehende Google-Web-App aktualisieren

Ein GitHub-Push aktualisiert die Google-Web-App nicht. Im Google-Konto, das auch
das Müllprotokoll betreibt, sind diese Schritte erforderlich:

1. Im bisherigen Google Sheet **Erweiterungen → Apps Script** öffnen.
2. Die Datei **Code.gs** durch die aktuelle [Code.gs](Code.gs) ersetzen.
   Sie erhält eine getrennte Pellet-Route. Bestehende Müll- und Zählerrouten
   bleiben enthalten; eine bereits vorhandene `Zaehlerstaende.gs` beibehalten.
3. Eine zusätzliche Script-Datei **Pellets.gs** anlegen und den Inhalt von
   [Pellets.gs](Pellets.gs) einfügen. Kein weiteres `doGet` oder `doPost` anlegen.
4. Im Editor **pelletsEinrichten** ausführen und die Google-Berechtigungen
   bestätigen. Das erstellt das separate Google Sheet
   **Uhlenköper-Camp · Pelletprotokoll** und einen privaten Ordner für
   Versandbelege. Es wird dabei keine E-Mail versandt. Die Tabellen-URL erscheint
   im Ausführungsprotokoll. Niemandem öffentlichen Zugriff auf diese Dateien geben.
5. **Bereitstellen → Bereitstellungen verwalten → bestehende Web-App bearbeiten
   → Version: Neu → Bereitstellen**. Einstellungen **Ausführen als: Ich** und
   **Zugriff: Jeder** sowie die bisherige `/exec`-URL beibehalten.
6. Die URL mit `?feature=pellets` öffnen. Erwartete Antwort:
   `{"ok":true,"feature":"pellet-refills","version":1}`.
7. Eine echte Pellet-Erfassung abschließen und im Camp-Postfach den Excel-Anhang
   öffnen. Datum, Standort und Sackanzahl prüfen. Dies wurde durch die lokalen
   Tests nicht produktiv ausgeführt.

Bis zur Aktivierung zeigt die App eine verständliche Fehlermeldung. Die Eingaben
bleiben lokal erhalten. Sie werden weder als Müllzählung übermittelt noch ohne
Anhang über EmailJS verschickt.

## Protokoll und Wiederholungen

- Das eigene Pellet-Sheet enthält Datum, Standort, nachgefüllte Säcke und
  Erfassungs-ID. Der Anhang enthält alle dort seit Aktivierung erfassten Mengen
  für UC und Hojo, keine Müll- oder Zählerdaten. Frühere lokale Pellet-Erfassungen
  werden nicht automatisch nachträglich versandt oder importiert.
- UC führt eine Tagesmenge, einschließlich 0 Säcken. Korrekturen ersetzen im
  Protokoll die bisherige UC-Tagesmenge. Hojo-Nachfüllungen sind einzelne Einträge.
- Jede Übermittlung hat eine eigene Versand-ID und eine zufällige lokale
  Empfangsbestätigung. Wiederholungen behalten beide bei. Google speichert nur
  den Hash der Empfangsbestätigung im privaten Versandbeleg.
- Ein Script-Lock und gespeicherte Versandbelege verhindern weitere Mails bei
  einer Wiederholung bereits abgeschlossener Übermittlungen. Korrekturen
  erhalten eine neue Versand-ID und lösen eine neue E-Mail aus.
- Ist das Google-Mailkontingent ausgeschöpft oder der Excel-Export fehlgeschlagen,
  bleibt der Protokolleintrag erhalten. Späteres erneutes Senden ist möglich.
  Bei einem unklaren Fehler während des Mailversands wird keine zweite Mail
  ausgelöst. Im Camp-Postfach nach der Versand-ID suchen; bis zur Klärung kann
  diese Erfassung nicht geändert werden. „E-Mail übergeben“ bestätigt Googles
  Rückmeldung, nicht den endgültigen Eingang im Postfach.
- Die Script-Eigenschaften `PELLETS_SHEET_ID` und `PELLETS_RECEIPTS_FOLDER_ID`
  verweisen auf die zentralen Dateien. Diese nicht löschen oder öffentlich teilen;
  auch die Versandbelege werden für die Wiederholungserkennung benötigt.

## Lokale Prüfungen

```sh
node --test tests/pellets-backend.test.cjs tests/meter-backend.test.cjs
# In einer zweiten Sitzung: python3 -m http.server 8000
python3 tests/pellets-browser.py
```

Die Browser-Tests benötigen Playwright und Chromium. Alle Google-Dienste und
E-Mail-Aufrufe werden simuliert; die Tests versenden keine echten E-Mails.
