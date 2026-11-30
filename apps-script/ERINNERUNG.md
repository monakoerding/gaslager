# Tägliche Erinnerung auf Markus’ Android-Handy

Die Erinnerung kommt täglich per E-Mail an **markus.meier.mm14@gmail.com** und
enthält einen Link zur Inventur-App. Sie wird auch bei geschlossener App versandt.
Es wird nicht geprüft, ob im Browser bereits eine Erfassung abgeschlossen wurde.

## Einmalige Aktivierung

1. Im bestehenden Google Sheet **Erweiterungen → Apps Script** öffnen.
2. Im selben Projekt eine zusätzliche Script-Datei **Erinnerung.gs** anlegen und
   den vollständigen Inhalt von [Erinnerung.gs](Erinnerung.gs) einfügen.
   `Code.gs`, `Pellets.gs` und `Zaehlerstaende.gs` bleiben unverändert.
3. Die Adresse `ERINNERUNG_APP_URL` prüfen: Der voreingestellte Link lautet
   `https://monakoerding.github.io/gaslager/`. Falls ihr die App unter einer
   anderen Adresse öffnet, diese hier vor dem Aktivieren eintragen.
4. Speichern. Oben **erinnerungEinrichten** auswählen, ausführen und die
   Google-Berechtigungen bestätigen. Diese Funktion versendet keine E-Mail.
5. Unter **Trigger** (Uhr-Symbol links) muss ein zeitgesteuerter Trigger für
   `erinnerungTaeglich` erscheinen. Die Einrichtung nur in einem ausführenden
   Camp-Google-Konto vornehmen. Wiederholtes Einrichten durch dasselbe Konto
   ersetzt dessen bisherigen Erinnerungs-Trigger.
6. Optional **erinnerungTesten** ausführen. Das sendet sofort eine Test-E-Mail
   an Markus; es ersetzt nicht die reguläre Tageserinnerung. App-Link aus der
   Mail öffnen und auf dem Android-Handy den Eingang prüfen.

**Eine erneute Web-App-Bereitstellung ist nicht erforderlich.** Zeitgesteuerte
Trigger führen den gespeicherten Projektcode aus, nicht die veröffentlichte
Web-App-Version. Die bestehenden `/exec`-URLs müssen nicht geändert werden.

## Uhrzeit und Zustellung

- Gewünscht ist **12:00 Uhr deutscher Zeit**. Der Trigger prüft ungefähr alle
  fünf Minuten und sendet ab 12:00 Uhr beim nächsten verfügbaren Lauf. Google
  garantiert keine minutengenaue Ausführung; normalerweise kommt die Mail kurz
  nach 12:00 Uhr. Nach einer Unterbrechung kann sie später am selben Tag kommen.
- Die Zeitzone ist ausdrücklich `Europe/Berlin`; Sommer- und Winterzeit werden
  berücksichtigt, unabhängig von der Projekt- oder Handy-Zeitzone.
- Markus muss für dieses Konto in der Gmail-App Benachrichtigungen aktivieren
  und Android-Benachrichtigungen für Gmail erlauben. Gegebenenfalls Spamordner
  prüfen. Die App selbst verschickt keine Android-Push-Mitteilung.
- Absender ist das Google-Konto, das den Trigger einrichtet. Dieses Konto
  benötigt ein verfügbares Apps-Script-Mailkontingent.
- Ein gespeicherter Tagesstatus und ein Script-Lock verhindern mehrere
  Versandversuche am selben Tag. Bei ausgeschöpftem Kontingent wird später erneut
  geprüft. Ein unklarer Mailfehler wird an diesem Tag nicht automatisch wiederholt,
  damit Markus nicht alle fünf Minuten möglicherweise dieselbe Mail erhält.
  Fehler sind unter **Ausführungen** im Apps-Script-Editor sichtbar.

## Deaktivieren

**erinnerungDeaktivieren** mit dem Konto ausführen, das die Erinnerung eingerichtet
hat. Es werden nur die zugehörigen Erinnerungs-Trigger dieses Kontos entfernt;
andere Funktionen und Erfassungen bleiben erhalten.

## Lokale Prüfung ohne echte E-Mails

```sh
node --test tests/reminder-backend.test.cjs
```
