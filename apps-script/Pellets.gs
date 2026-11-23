/** Separate pellet ledger and XLSX mail; install alongside Code.gs. */
function pelletsHash(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function(b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function pelletsSpeicher() {
  const props = PropertiesService.getScriptProperties();
  let sheetId = props.getProperty('PELLETS_SHEET_ID');
  if (!sheetId) {
    const sheet = SpreadsheetApp.create('Uhlenköper-Camp · Pelletprotokoll');
    sheetId = sheet.getId();
    props.setProperty('PELLETS_SHEET_ID', sheetId);
  }
  let folderId = props.getProperty('PELLETS_RECEIPTS_FOLDER_ID');
  if (!folderId) {
    const folder = DriveApp.createFolder('Uhlenköper-Camp · Pellet-Versandbelege');
    folderId = folder.getId();
    props.setProperty('PELLETS_RECEIPTS_FOLDER_ID', folderId);
  }
  return { sheet: SpreadsheetApp.openById(sheetId), folder: DriveApp.getFolderById(folderId) };
}

// Run once in the Apps Script editor to authorize; sends no mail.
function pelletsEinrichten() {
  const storage = pelletsSpeicher();
  Logger.log('Pelletprotokoll: ' + storage.sheet.getUrl());
  Logger.log('Verbleibendes E-Mail-Kontingent: ' + MailApp.getRemainingDailyQuota());
}

function pelletsValidieren(daten) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!daten || typeof daten.id !== 'string' || !uuid.test(daten.id) || typeof daten.requestId !== 'string' || !uuid.test(daten.requestId)) throw new Error('Ungültige Erfassungsnummer.');
  if (typeof daten.receiptToken !== 'string' || !/^[0-9a-f-]{72}$/i.test(daten.receiptToken)) throw new Error('Die Empfangsbestätigung fehlt.');
  if (daten.site !== 'UC' && daten.site !== 'Hojo') throw new Error('Ungültiger Standort.');
  const heute = Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd');
  if (typeof daten.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(daten.date) || !Number.isFinite(Date.parse(daten.date)) || new Date(daten.date).toISOString().slice(0, 10) !== daten.date || daten.date > heute) throw new Error('Ungültiges Datum.');
  if (!Number.isSafeInteger(daten.bags) || daten.bags < 0) throw new Error('Ungültige Anzahl Säcke.');
  if (daten.previousBags !== null && (!Number.isSafeInteger(daten.previousBags) || daten.previousBags < 0)) throw new Error('Ungültige bisherige Tagesmenge.');
}

function pelletsAntwort(record) {
  return { ok: true, requestId: record.requestId, stored: record.stored, status: record.status, sentAt: record.sentAt || null };
}

function pelletsZeile(tabelle, daten) {
  const sheet = tabelle.getSheets()[0];
  const values = sheet.getDataRange().getValues();
  if (sheet.getLastRow() === 0) {
    sheet.setName('Pellets');
    sheet.getRange(1, 1, 1, 4).setValues([['Datum', 'Standort', 'Nachgefüllte Säcke', 'Erfassungs-ID']]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 120);
    sheet.setColumnWidth(2, 100);
    sheet.setColumnWidth(3, 180);
    sheet.setColumnWidth(4, 300);
  }
  let row = sheet.getLastRow() + 1;
  for (let i = 1; i < values.length; i++) {
    if ((daten.site === 'UC' && String(values[i][0]) === daten.date && values[i][1] === 'UC') ||
        (daten.site === 'Hojo' && values[i][3] === daten.id)) {
      row = i + 1;
      break;
    }
  }
  sheet.getRange(row, 1).setNumberFormat('@');
  sheet.getRange(row, 1, 1, 4).setValues([[daten.date, daten.site, daten.bags, daten.id]]);
  SpreadsheetApp.flush();
}

function pelletsEmpfangen(daten) {
  pelletsValidieren(daten);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('Eine Erfassung wird gerade verarbeitet. Bitte erneut versuchen.');
  try {
    const storage = pelletsSpeicher();
    const files = storage.folder.getFilesByName(daten.requestId + '.json');
    let file = files.hasNext() ? files.next() : null;
    const receiptHash = pelletsHash(daten.receiptToken);
    const digest = pelletsHash(JSON.stringify([daten.id, daten.site, daten.date, daten.bags, daten.previousBags]));
    let record = file ? JSON.parse(file.getBlob().getDataAsString('UTF-8')) : null;
    if (record) {
      if (record.receiptHash !== receiptHash || record.digest !== digest) throw new Error('Die begonnene Erfassung enthält andere Daten oder ist nicht verfügbar.');
      if (['sent', 'sending', 'uncertain'].indexOf(record.status) !== -1) return pelletsAntwort(record);
    } else {
      record = { requestId: daten.requestId, receiptHash: receiptHash, digest: digest, stored: false, status: 'received' };
      file = storage.folder.createFile(daten.requestId + '.json', JSON.stringify(record), MimeType.PLAIN_TEXT);
    }
    if (!record.stored) {
      pelletsZeile(storage.sheet, daten);
      record.stored = true;
      record.status = 'stored';
      file.setContent(JSON.stringify(record));
    }
    if (MailApp.getRemainingDailyQuota() < 1) return pelletsAntwort(record);
    const url = 'https://docs.google.com/spreadsheets/d/' + storage.sheet.getId() + '/export?format=xlsx';
    const response = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
    if (response.getResponseCode() !== 200) throw new Error('Das Excel-Protokoll konnte nicht erstellt werden.');
    const attachment = response.getBlob();
    if (attachment.getContentType() !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') throw new Error('Google hat keine Excel-Datei geliefert. Bitte später erneut versuchen.');
    attachment.setName(daten.date + ' Pelletprotokoll.xlsx');
    const correction = daten.previousBags === null ? '' : '\nKorrektur: Diese Tagesmenge ersetzt die bisherige Angabe von ' + daten.previousBags + ' Säcken. Nicht zusätzlich zählen.';
    record.status = 'sending';
    file.setContent(JSON.stringify(record));
    try {
      MailApp.sendEmail({
        to: EMPFAENGER,
        subject: 'Pellets Nachfüllung – ' + daten.site + ' – ' + daten.date,
        body: 'Standort: ' + daten.site + '\nDatum: ' + daten.date + '\nNachgefüllte Säcke: ' + daten.bags + correction + '\n\nIm Anhang: das vollständige Pelletprotokoll für UC und Hojo.\nErfassungs-ID: ' + daten.id + '\nVersand-ID: ' + daten.requestId,
        attachments: [attachment],
      });
    } catch (error) {
      record.status = 'uncertain';
      file.setContent(JSON.stringify(record));
      return pelletsAntwort(record);
    }
    record.status = 'sent';
    record.sentAt = new Date().toISOString();
    file.setContent(JSON.stringify(record));
    return pelletsAntwort(record);
  } finally {
    lock.releaseLock();
  }
}
