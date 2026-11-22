"""Run with the local HTTP server. No external services are contacted."""
import os
import shutil
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('PELLETS_TEST_URL', 'http://127.0.0.1:8000')

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'), headless=True)
    page = browser.new_page(viewport={'width': 320, 'height': 740}, timezone_id='America/Los_Angeles')
    page.clock.install(time='2026-11-22T10:00:00Z')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def route_request(route):
        if route.request.url.startswith(BASE + '/'):
            route.continue_()
        elif route.request.url.startswith('https://cdn.jsdelivr.net/npm/@emailjs/'):
            route.fulfill(content_type='application/javascript', body='''
              window.testMails = [];
              window.emailjs = { init(){}, async send(service, template, payload){
                window.testMails.push({service, template, payload});
                if (window.failMail) throw new Error('Simulated email failure');
              }};
            ''')
        else:
            route.abort()

    page.route('**/*', route_request)
    page.goto(BASE + '/', wait_until='networkidle')
    expect(page.locator('#pellets-daily')).to_contain_text('heute nachgefüllt?')
    page.click('#btn-history-pellets')
    expect(page.locator('#pellets-history-list')).to_contain_text('Noch keine Pellet-Erfassungen')
    page.click('#pellets-history-back')
    page.click('#btn-start-pellets')
    expect(page.locator('#pellets-site')).to_have_value('UC')
    expect(page.locator('#pellets-date')).to_have_value('2026-11-22')
    expect(page.locator('#pellets-bags')).to_have_value('')
    # Blank, negative, fractional and future-date records must not save.
    for invalid in ['', '-1', '1.5']:
        page.locator('#pellets-bags').fill(invalid)
        page.click('#pellets-save')
        expect(page.locator('#screen-pellets')).to_have_class('screen active')
        assert page.evaluate("localStorage.getItem('pellets_history')") is None
    page.locator('#pellets-date').fill('2026-11-23')
    page.locator('#pellets-bags').fill('2')
    page.click('#pellets-save')
    expect(page.locator('#screen-pellets')).to_have_class('screen active')
    page.locator('#pellets-date').fill('2026-11-22')
    page.locator('#pellets-bags').fill('0')
    page.click('#pellets-save')
    expect(page.locator('#pellets-daily')).to_have_text('UC heute erfasst: 0 Säcke nachgefüllt.')
    assert page.evaluate("JSON.parse(localStorage.pellets_history).length") == 1
    mail = page.evaluate('window.testMails[0]')
    assert mail['payload']['to_email'] == 'info@uhlenkoeper-camp.de'
    assert 'UC' in mail['payload']['message'] and 'Nachgefüllte Säcke: 0' in mail['payload']['message']
    assert '22.11.2026' in mail['payload']['message']
    page.reload()
    expect(page.locator('#pellets-daily')).to_contain_text('UC heute erfasst: 0')

    # Revising a UC daily total replaces that day, preserving its identity.
    original_id = page.evaluate('JSON.parse(localStorage.pellets_history)[0].id')
    page.click('#btn-start-pellets')
    expect(page.locator('#pellets-save')).to_have_text('Tageserfassung aktualisieren und senden')
    page.click('#pellets-save')
    expect(page.locator('#pellets-status')).to_contain_text('bereits per E-Mail übergeben')
    assert page.evaluate('window.testMails.length') == 0
    page.locator('#pellets-bags').fill('4')
    page.click('#pellets-save')
    saved = page.evaluate('JSON.parse(localStorage.pellets_history)')
    assert len(saved) == 1 and saved[0]['bags'] == 4 and saved[0]['id'] == original_id
    assert saved[0]['status'] == 'sent'
    assert 'Korrektur' in page.evaluate('window.testMails[0].payload.message')
    assert 'bisherige Angabe von 0 Säcken' in page.evaluate('window.testMails[0].payload.message')

    # Hojo is optional and supports multiple separate refills on one day.
    for amount in ['2', '3']:
        page.click('#btn-start-pellets')
        page.locator('#pellets-site').select_option('Hojo')
        expect(page.locator('#pellets-bags')).to_have_value('')
        expect(page.locator('#pellets-hint')).to_contain_text('Bei jeder Nachfüllung')
        page.locator('#pellets-bags').fill(amount)
        page.click('#pellets-save')
        expect(page.locator('#screen-home')).to_have_class('screen active')
    saved = page.evaluate('JSON.parse(localStorage.pellets_history)')
    assert len(saved) == 3
    assert sorted(entry['bags'] for entry in saved if entry['site'] == 'Hojo') == [2, 3]
    assert 'Hojo' in page.evaluate('window.testMails.at(-1).payload.message')
    expect(page.locator('#pellets-daily')).to_contain_text('UC heute erfasst: 4')
    page.click('#btn-history-pellets')
    expect(page.locator('#pellets-history-list article')).to_have_count(3)
    expect(page.locator('#pellets-history-list')).to_contain_text('UC · 22.11.2026')
    expect(page.locator('#pellets-history-list')).to_contain_text('Hojo · 22.11.2026')
    assert not page.evaluate('document.documentElement.scrollWidth > innerWidth')
    page.click('#pellets-history-back')

    # An open app requests UC again on the next Berlin calendar day.
    page.clock.set_system_time('2026-11-22T23:00:01Z')
    page.clock.run_for(60000)
    expect(page.locator('#pellets-daily')).to_contain_text('heute nachgefüllt?')
    page.click('#btn-start-pellets')
    expect(page.locator('#pellets-date')).to_have_value('2026-11-23')
    expect(page.locator('#pellets-bags')).to_have_value('')
    assert not page.evaluate('document.documentElement.scrollWidth > innerWidth')
    page.screenshot(path='/tmp/gaslager-pellets.png', full_page=True)

    # Failed storage must retain input and keep the daily request outstanding.
    page.evaluate("""() => {
      window.originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'pellets_history') throw new Error('Simulated storage failure');
        return window.originalSetItem.call(this, key, value);
      };
    }""")
    page.locator('#pellets-bags').fill('7')
    mail_count = page.evaluate('window.testMails.length')
    page.click('#pellets-save')
    expect(page.locator('#pellets-status')).to_contain_text('Speichern fehlgeschlagen')
    expect(page.locator('#pellets-bags')).to_have_value('7')
    assert page.evaluate('JSON.parse(localStorage.pellets_history).length') == 3
    assert page.evaluate('window.testMails.length') == mail_count
    page.evaluate('() => { Storage.prototype.setItem = window.originalSetItem; }')
    page.click('#pellets-save')
    expect(page.locator('#pellets-daily')).to_contain_text('UC heute erfasst: 7')

    # Failed Hojo mail survives a reload and can be retried without another record.
    page.click('#btn-start-pellets')
    page.locator('#pellets-site').select_option('Hojo')
    page.locator('#pellets-bags').fill('8')
    page.evaluate('window.failMail = true')
    page.click('#pellets-save')
    expect(page.locator('#pellets-status')).to_contain_text('E-Mail-Versand nicht bestätigt')
    expect(page.locator('#pellets-bags')).to_have_value('8')
    pending = page.evaluate('JSON.parse(localStorage.pellets_history)[0]')
    assert pending['status'] == 'pending' and pending['site'] == 'Hojo'
    page.reload()
    page.click('#btn-history-pellets')
    page.locator('#pellets-history-list button').click()
    expect(page.locator('#pellets-site')).to_have_value('Hojo')
    expect(page.locator('#pellets-bags')).to_have_value('8')
    page.click('#pellets-save')
    expect(page.locator('#screen-home')).to_have_class('screen active')
    retried = page.evaluate('JSON.parse(localStorage.pellets_history)')
    assert len(retried) == 5
    assert retried[0]['id'] == pending['id'] and retried[0]['status'] == 'sent'

    # If only the receipt fails to save, retry saving without resending the mail.
    page.click('#btn-start-pellets')
    page.locator('#pellets-site').select_option('Hojo')
    page.locator('#pellets-bags').fill('9')
    page.evaluate('''() => {
      window.originalSetItem = Storage.prototype.setItem;
      let saves = 0;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'pellets_history' && ++saves === 2) throw new Error('Receipt save failure');
        return window.originalSetItem.call(this, key, value);
      };
    }''')
    mail_count = page.evaluate('window.testMails.length')
    page.click('#pellets-save')
    expect(page.locator('#pellets-status')).to_contain_text('Versandstatus konnte nicht gespeichert')
    expect(page.locator('#pellets-bags')).to_be_disabled()
    expect(page.locator('#pellets-save')).to_have_text('Versandstatus erneut speichern')
    page.evaluate('() => { Storage.prototype.setItem = window.originalSetItem; }')
    page.click('#pellets-save')
    expect(page.locator('#screen-home')).to_have_class('screen active')
    assert page.evaluate('window.testMails.length') == mail_count + 1
    assert page.evaluate("JSON.parse(localStorage.pellets_history)[0].status") == 'sent'
    assert not errors, errors
    print('PASS: UC daily request/zero/correction/day rollover, Hojo refills, email payload/recipient, failure/reload/retry, receipt persistence without resend, validation/history/storage/mobile; all email simulated')
    browser.close()
