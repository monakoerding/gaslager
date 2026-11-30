const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function environment() {
  let now = '2026-11-30T10:59:00Z', quota = 99, failure = false, locked = false, failCreate = false;
  const props = new Map(), mails = [], triggers = [];
  const key = 'INVENTUR_ERINNERUNG_LETZTER_VERSAND';
  const format = (date, zone, pattern) => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date);
    const part = name => parts.find(p => p.type === name).value;
    return pattern === 'HH:mm' ? `${part('hour')}:${part('minute')}` : `${part('year')}-${part('month')}-${part('day')}`;
  };
  const trigger = name => ({ getHandlerFunction: () => name });
  const ctx = vm.createContext({
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [now])); } },
    Logger: { log() {} },
    Utilities: { formatDate: format },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k), setProperty: (k, value) => props.set(k, value) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (locked) return false; locked = true; return true; }, releaseLock: () => { locked = false; } }) },
    MailApp: { getRemainingDailyQuota: () => quota, sendEmail: mail => { mails.push(mail); if (failure) throw new Error('Mail result unknown'); } },
    ScriptApp: {
      getProjectTriggers: () => [...triggers],
      deleteTrigger: item => triggers.splice(triggers.indexOf(item), 1),
      newTrigger: name => ({ timeBased: () => ({ everyMinutes: minutes => ({ create: () => {
        if (failCreate) throw new Error('Cannot install timer');
        assert.equal(minutes, 5);
        const item = trigger(name); triggers.push(item); return item;
      } }) }) }),
    },
  });
  vm.runInContext(fs.readFileSync(require.resolve('../apps-script/Erinnerung.gs'), 'utf8'), ctx);
  return { ctx, mails, props, triggers, trigger, key,
    time: value => { now = value; }, quota: value => { quota = value; },
    fail: () => { failure = true; }, lock: value => { locked = value; }, failCreate: () => { failCreate = true; } };
}

test('Installation is repeatable, sends nothing and preserves unrelated triggers', () => {
  const e = environment();
  const other = e.trigger('otherInventoryTask'); e.triggers.push(other);
  e.ctx.erinnerungEinrichten(); e.ctx.erinnerungEinrichten();
  assert.equal(e.triggers.length, 2);
  assert.ok(e.triggers.includes(other));
  assert.equal(e.mails.length, 0);
  e.failCreate();
  assert.throws(() => e.ctx.erinnerungEinrichten());
  assert.equal(e.triggers.length, 2, 'failed installation keeps the old timer');
  e.ctx.erinnerungDeaktivieren();
  assert.deepEqual(e.triggers, [other]);
});

test('Sends once after Berlin noon to the fixed recipient with the app link', () => {
  const e = environment();
  e.ctx.erinnerungTaeglich(); assert.equal(e.mails.length, 0);
  e.time('2026-11-30T11:00:00Z');
  e.ctx.erinnerungTaeglich(); e.ctx.erinnerungTaeglich();
  assert.equal(e.mails.length, 1);
  assert.equal(e.mails[0].to, 'markus.meier.mm14@gmail.com');
  assert.match(e.mails[0].body, /https:\/\/monakoerding.github.io\/gaslager\//);
  assert.equal(JSON.parse(e.props.get(e.key)).status, 'sent');
  e.time('2026-12-01T10:59:00Z'); e.ctx.erinnerungTaeglich();
  assert.equal(e.mails.length, 1);
  e.time('2026-12-01T11:05:00Z'); e.ctx.erinnerungTaeglich();
  assert.equal(e.mails.length, 2);
});

test('Berlin summer time and weekend reminders use the same local noon', () => {
  const e = environment();
  e.time('2027-06-05T09:59:00Z'); e.ctx.erinnerungTaeglich();
  assert.equal(e.mails.length, 0);
  e.time('2027-06-05T10:00:00Z'); e.ctx.erinnerungTaeglich();
  assert.equal(e.mails.length, 1);
});

test('Quota exhaustion and a held lock allow later retry', () => {
  const e = environment(); e.time('2026-11-30T11:00:00Z');
  e.quota(0); e.ctx.erinnerungTaeglich();
  assert.equal(e.mails.length, 0); assert.equal(e.props.size, 0);
  e.quota(1); e.lock(true); e.ctx.erinnerungTaeglich();
  assert.equal(e.mails.length, 0);
  e.lock(false); e.ctx.erinnerungTaeglich(); assert.equal(e.mails.length, 1);
});

test('Uncertain delivery is recorded and cannot cause repeated daily attempts', () => {
  const e = environment(); e.time('2026-11-30T11:00:00Z'); e.fail();
  assert.throws(() => e.ctx.erinnerungTaeglich(), /Mail result unknown/);
  assert.equal(JSON.parse(e.props.get(e.key)).status, 'uncertain');
  e.ctx.erinnerungTaeglich(); assert.equal(e.mails.length, 1);
});

test('Explicit test mail does not consume the daily reminder', () => {
  const e = environment(); e.ctx.erinnerungTesten();
  assert.equal(e.mails.length, 1); assert.match(e.mails[0].subject, /^Test/);
  assert.equal(e.props.size, 0);
  e.time('2026-11-30T11:00:00Z'); e.ctx.erinnerungTaeglich();
  assert.equal(e.mails.length, 2);
});
