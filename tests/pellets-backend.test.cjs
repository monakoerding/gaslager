const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { environment } = require('./meter-backend.test.cjs');

function setup() {
  const env = environment();
  const books = new Map();
  const exports = [];
  let mailFailure = false, exportCode = 200, exportType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  class Sheet {
    constructor() { this.rows = []; }
    getDataRange() { return { getValues: () => this.rows.map(row => [...row]) }; }
    getLastRow() { return this.rows.length; }
    setName() {}
    setFrozenRows() {}
    setColumnWidth() {}
    getRange(row, col, height = 1, width = 1) {
      const range = {
        setValues: values => {
          assert.equal(values.length, height);
          for (let i = 0; i < height; i++) {
            assert.equal(values[i].length, width);
            this.rows[row - 1 + i] ||= [];
            for (let j = 0; j < width; j++) this.rows[row - 1 + i][col - 1 + j] = values[i][j];
          }
          return range;
        },
        setFontWeight: () => range,
        setNumberFormat: () => range,
      };
      return range;
    }
  }
  env.context.SpreadsheetApp = {
    create: () => {
      const id = 'pellet-book-' + books.size;
      const sheet = new Sheet();
      const book = { getId: () => id, getUrl: () => 'https://docs.google.com/spreadsheets/d/' + id, getSheets: () => [sheet] };
      books.set(id, book);
      return book;
    },
    openById: id => books.get(id),
    flush() {},
  };
  env.context.ScriptApp = { getOAuthToken: () => 'test-only' };
  env.context.UrlFetchApp = { fetch: (url, options) => {
    exports.push({ url, options });
    return {
      getResponseCode: () => exportCode,
      getBlob: () => ({ getContentType: () => exportType, setName(name) { this.name = name; return this; } }),
    };
  } };
  env.context.MailApp.sendEmail = mail => {
    const folder = env.objects.get(env.properties.get('PELLETS_RECEIPTS_FOLDER_ID'));
    assert.ok(folder.files.some(file => JSON.parse(file.getBlob().getDataAsString()).status === 'sending'));
    assert.ok(books.values().next().value.getSheets()[0].rows.length >= 2);
    env.mails.push(mail);
    if (mailFailure) throw new Error('Mail result unknown');
  };
  vm.runInContext(fs.readFileSync(require.resolve('../apps-script/Pellets.gs'), 'utf8'), env.context);
  return { ...env, books, exports, failMail: () => { mailFailure = true; }, exportCode: code => { exportCode = code; },
    exportType: type => { exportType = type; }, rows: () => books.values().next().value.getSheets()[0].rows };
}

function refill(overrides = {}) {
  return { kind: 'pellet-refill', id: crypto.randomUUID(), requestId: crypto.randomUUID(), receiptToken: crypto.randomUUID() + crypto.randomUUID(), site: 'Hojo', date: '2026-01-01', bags: 2, previousBags: null, ...overrides };
}

test('Pellet capability is read-only; one dedicated ledger and XLSX attachment; retry sends once', () => {
  const env = setup();
  assert.equal(JSON.parse(env.context.doGet({ parameter: { feature: 'pellets' } }).text).feature, 'pellet-refills');
  assert.equal(env.objects.size, 0);
  const input = refill();
  assert.equal(env.post(input).status, 'sent');
  assert.equal(env.books.size, 1);
  assert.deepEqual(Array.from(env.rows()[1]), [input.date, 'Hojo', 2, input.id]);
  assert.equal(env.mails.length, 1);
  const mail = env.mails[0];
  assert.equal(mail.to, 'info@uhlenkoeper-camp.de');
  assert.match(mail.body, /Standort: Hojo/);
  assert.match(mail.body, /Nachgefüllte Säcke: 2/);
  assert.equal(mail.attachments.length, 1);
  assert.match(mail.attachments[0].name, /Pelletprotokoll\.xlsx$/);
  assert.match(env.exports[0].url, /pellet-book-0\/export\?format=xlsx$/);
  assert.equal(env.post(input).status, 'sent');
  assert.equal(env.mails.length, 1);
  assert.equal(env.rows().length, 2);
});

test('UC zero is retained; UC correction replaces daily total; Hojo refills remain separate', () => {
  const env = setup();
  const original = refill({ site: 'UC', bags: 0 });
  env.post(original);
  env.post({ ...refill(), id: original.id, site: 'UC', bags: 4, previousBags: 0 });
  assert.equal(env.rows().length, 2);
  assert.equal(env.rows()[1][2], 4);
  assert.match(env.mails[1].body, /Korrektur/);
  assert.match(env.mails[1].body, /bisherige Angabe von 0/);
  env.post(refill());
  env.post(refill());
  assert.equal(env.rows().length, 4);
  assert.equal(env.post(original).status, 'sent');
  assert.equal(env.rows()[1][2], 4, 'retry of an older revision cannot overwrite a correction');
});

test('Invalid inputs, changed requests and foreign receipts are rejected', () => {
  for (const invalid of [{ bags: -1 }, { bags: 1.5 }, { bags: '2' }, { site: '=formula' }, { date: '2026-02-30' }, { date: '9999-01-01' }, { requestId: 'bad' }, { receiptToken: '' }]) {
    const env = setup();
    assert.equal(env.post(refill(invalid)).ok, false);
    assert.equal(env.books.size, 0);
  }
  const env = setup();
  const input = refill();
  env.post(input);
  assert.equal(env.post({ ...input, bags: 3 }).ok, false);
  assert.equal(env.post({ ...input, receiptToken: crypto.randomUUID() + crypto.randomUUID() }).ok, false);
  assert.equal(env.mails.length, 1);
});

test('Quota and export failures keep the ledger and allow a safe retry', () => {
  const env = setup();
  env.setQuota(0);
  const input = refill();
  assert.equal(env.post(input).status, 'stored');
  assert.equal(env.mails.length, 0);
  env.setQuota(10);
  env.exportCode(403);
  assert.equal(env.post(input).ok, false);
  assert.equal(env.mails.length, 0);
  env.exportCode(200);
  env.exportType('text/html');
  assert.equal(env.post(input).ok, false);
  assert.equal(env.mails.length, 0, 'an HTML error response is never sent as XLSX');
  env.exportType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(env.post(input).status, 'sent');
  assert.equal(env.rows().length, 2);
  assert.equal(env.mails.length, 1);
});

test('Ambiguous mail errors and concurrent requests never trigger automatic duplicate delivery', () => {
  const env = setup();
  env.failMail();
  const input = refill();
  assert.equal(env.post(input).status, 'uncertain');
  assert.equal(env.post(input).status, 'uncertain');
  assert.equal(env.mails.length, 1);
  env.lock();
  assert.equal(env.post(refill()).ok, false);
  assert.equal(env.mails.length, 1);
});
