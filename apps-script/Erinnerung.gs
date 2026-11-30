/** Daily caretaker email, independent of the public web-app endpoints. */
const ERINNERUNG_EMPFAENGER = 'markus.meier.mm14@gmail.com';
const ERINNERUNG_APP_URL = 'https://monakoerding.github.io/gaslager/';
const ERINNERUNG_ZEITZONE = 'Europe/Berlin';
const ERINNERUNG_STATUS_KEY = 'INVENTUR_ERINNERUNG_LETZTER_VERSAND';

/** Run once in the Apps Script editor. Installs the timer without sending mail. */
function erinnerungEinrichten() {
  const vorherige = ScriptApp.getProjectTriggers().filter(function(trigger) {
    return trigger.getHandlerFunction() === 'erinnerungTaeglich';
  });
  // Create first so a failed installation leaves the previous timer intact.
  ScriptApp.newTrigger('erinnerungTaeglich').timeBased().everyMinutes(5).create();
  vorherige.forEach(function(trigger) { ScriptApp.deleteTrigger(trigger); });
  Logger.log('Tägliche Erinnerung eingerichtet: ab 12:00 Uhr Europe/Berlin an ' + ERINNERUNG_EMPFAENGER);
  Logger.log('App-Link vor dem ersten Versand prüfen: ' + ERINNERUNG_APP_URL);
  Logger.log('Google-Zeitgeber laufen ungefähr alle fünf Minuten; ein exakter Versand um 12:00 ist nicht garantiert.');
}

/** Removes only this account's reminder timers; leaves inventory timers alone. */
function erinnerungDeaktivieren() {
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === 'erinnerungTaeglich') ScriptApp.deleteTrigger(trigger);
  });
  Logger.log('Tägliche Inventur-Erinnerung für dieses ausführende Google-Konto deaktiviert.');
}

function erinnerungNachricht() {
  return {
    to: ERINNERUNG_EMPFAENGER,
    subject: 'Tägliche Erinnerung – Inventur ausfüllen',
    body: 'Hallo Markus,\n\nbitte die heute fälligen Erfassungen in der Inventur-App ausfüllen und absenden.\n\nApp öffnen:\n' + ERINNERUNG_APP_URL + '\n\nVielen Dank!',
  };
}

/** Called by the timer; manual execution before noon sends nothing. */
function erinnerungTaeglich() {
  const jetzt = new Date();
  const uhrzeit = Utilities.formatDate(jetzt, ERINNERUNG_ZEITZONE, 'HH:mm');
  if (uhrzeit < '12:00') return;
  const heute = Utilities.formatDate(jetzt, ERINNERUNG_ZEITZONE, 'yyyy-MM-dd');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const vorher = JSON.parse(props.getProperty(ERINNERUNG_STATUS_KEY) || 'null');
    if (vorher && vorher.date === heute) return;
    // No attempt recorded while quota is exhausted: the next timer may retry.
    if (MailApp.getRemainingDailyQuota() < 1) return;
    const status = { date: heute, status: 'sending', attemptedAt: jetzt.toISOString() };
    props.setProperty(ERINNERUNG_STATUS_KEY, JSON.stringify(status));
    try {
      MailApp.sendEmail(erinnerungNachricht());
    } catch (error) {
      // A thrown transport error does not establish that no mail was delivered.
      status.status = 'uncertain';
      props.setProperty(ERINNERUNG_STATUS_KEY, JSON.stringify(status));
      throw error;
    }
    status.status = 'sent';
    props.setProperty(ERINNERUNG_STATUS_KEY, JSON.stringify(status));
  } finally {
    lock.releaseLock();
  }
}

/** Sends one explicit test email without changing the daily reminder marker. */
function erinnerungTesten() {
  const mail = erinnerungNachricht();
  mail.subject = 'Test – ' + mail.subject;
  MailApp.sendEmail(mail);
  Logger.log('Test-Erinnerung an ' + ERINNERUNG_EMPFAENGER + ' übergeben.');
}
