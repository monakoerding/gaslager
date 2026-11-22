"""Run against the local HTTP server; all external requests are intercepted."""
import json
import os
import shutil
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('STOCK_TEST_URL', 'http://127.0.0.1:8000')
SDK = """window.emailjs = {
  init() {},
  async send(service, template, payload) {
    window.testMail = payload;
    if (window.failMail) throw new Error('Simulated send failure');
  }
};"""

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'), headless=True)
    page = browser.new_page(viewport={'width': 320, 'height': 740})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def route_request(route):
        if route.request.url.startswith(BASE + '/'):
            route.continue_()
        elif route.request.url.startswith('https://cdn.jsdelivr.net/npm/@emailjs/'):
            route.fulfill(content_type='application/javascript', body=SDK)
        else:
            route.abort()

    page.route('**/*', route_request)
    page.goto(BASE + '/', wait_until='networkidle')
    page.click('#btn-start-gas')
    expect(page.locator('#count-stock')).to_contain_text('kein Wert')
    page.click('#btn-list')
    expect(page.locator('.stock-panel')).to_contain_text('Noch kein Mindestbestand')
    expect(page.locator('.stock-panel')).to_contain_text('Noch keine letzte Zählung')
    page.reload()

    # Legacy history remains a comparison, never an implicit minimum.
    page.evaluate("""() => localStorage.setItem('gaslager_history', JSON.stringify([{
      date:'18. November 2026', timestamp:1, mode:'gas',
      counts:{voll_33_rot:5, leer_33_rot:4}
    }]))""")
    page.click('#btn-stock')
    assert page.locator('#stock-fields input').count() == 6
    expect(page.locator('#minimum-voll_33_rot')).to_have_value('')
    field = page.locator('#minimum-voll_33_rot')
    for invalid in ['-1', '1.5']:
        field.fill(invalid)
        assert not field.evaluate('(el) => el.checkValidity()')
        page.click('#stock-form button[type=submit]')
        expect(page.locator('#screen-stock')).to_have_class('screen active')
    field.fill('3')
    page.locator('#minimum-voll_11_alu').fill('0')
    page.click('#stock-form button[type=submit]')
    page.reload()
    page.click('#btn-stock')
    expect(page.locator('#minimum-voll_33_rot')).to_have_value('3')
    expect(page.locator('#minimum-voll_11_alu')).to_have_value('0')
    assert not page.evaluate('document.documentElement.scrollWidth > innerWidth')
    page.click('#stock-back')
    page.click('#btn-start-gas')
    expect(page.locator('#count-stock')).to_contain_text('Letzte Zählung: 5')
    expect(page.locator('#count-stock')).to_contain_text('Mindestbestand: 3')
    page.click('#btn-plus')
    page.click('#btn-list')
    expect(page.locator('.stock-panel')).to_contain_text('2 fehlen')
    expect(page.locator('.stock-comparison').first).to_contain_text('Veränderung: -4')
    assert not page.evaluate('document.documentElement.scrollWidth > innerWidth')
    page.screenshot(path='/tmp/gaslager-stock-summary.png', full_page=True)

    # Cancelling the warning sends nothing and preserves history.
    def cancel(dialog):
        assert 'Mindestbestand unterschritten' in dialog.message
        dialog.dismiss()
    page.once('dialog', cancel)
    page.click('#btn-send')
    assert page.evaluate('typeof window.testMail') == 'undefined'
    assert page.evaluate("JSON.parse(localStorage.gaslager_history).length") == 1

    # A failed send cannot become the reference for the next count.
    page.evaluate('window.failMail = true')
    page.once('dialog', lambda dialog: dialog.accept())
    page.click('#btn-send')
    expect(page.locator('#toast')).to_have_text('Fehler. Bitte erneut versuchen.')
    assert page.evaluate("JSON.parse(localStorage.gaslager_history).length") == 1
    expect(page.locator('#screen-summary')).to_have_class('screen active')
    page.evaluate('window.failMail = false')
    page.once('dialog', lambda dialog: dialog.accept())
    page.click('#btn-send')
    expect(page.locator('#screen-home')).to_have_class('screen active')
    message = page.evaluate('window.testMail.message')
    assert 'Mindestbestand unterschritten' in message and '2 fehlen' in message
    assert 'Veränderung: -4' in message and '18. November 2026' in message
    entries = page.evaluate('JSON.parse(localStorage.gaslager_history)')
    assert len(entries) == 2
    assert entries[0]['stock']['minimums']['voll_33_rot'] == 3
    assert entries[0]['stock']['previous']['counts']['voll_33_rot'] == 5

    # Editing the minimum later must not rewrite historical assessments.
    page.click('#btn-stock')
    page.locator('#minimum-voll_33_rot').fill('9')
    page.click('#stock-form button[type=submit]')
    page.click('#btn-history-gas')
    page.locator('.history-card').first.click()
    expect(page.locator('#detail-body .stock-panel')).to_contain_text('Mindestbestand 3')
    expect(page.locator('#detail-body .stock-comparison').first).to_contain_text('Letzte Zählung: 5')
    page.click('#detail-back')
    page.locator('.history-card').nth(1).click()
    expect(page.locator('#detail-body .stock-panel')).to_contain_text('ältere Zählung')
    page.reload()
    page.click('#btn-start-gas')
    expect(page.locator('#count-stock')).to_contain_text('Letzte Zählung: 1')
    expect(page.locator('#count-stock')).to_contain_text('Mindestbestand: 9')
    page.click('#count-back')
    page.click('#btn-start-muell')
    expect(page.locator('#count-stock')).to_be_hidden()
    page.click('#btn-list')
    expect(page.locator('#summary-body .stock-panel')).to_have_count(0)
    assert not errors, errors
    print('PASS: thresholds, validation, persistence, previous values, shortage, cancel/failure/retry, mail payload, historical snapshots, legacy history, mobile layout and waste isolation; no external writes')
    browser.close()
