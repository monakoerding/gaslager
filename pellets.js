// Pellet refills are independent of gas bottle counts and meter readings.
(() => {
  const KEY = 'pellets_history';
  const $ = id => document.getElementById(id);
  const form = $('pellets-form');
  const site = $('pellets-site');
  const date = $('pellets-date');
  const bags = $('pellets-bags');
  let activeId = null;
  let busy = false;
  // If the mail succeeded but saving its receipt failed, retry only that save.
  let deliveredEntry = null;
  let endpointReady = false;

  async function sendWithExcel(entry) {
    if (!endpointReady) {
      try {
        const url = new URL(GOOGLE_SCRIPT_URL);
        url.searchParams.set('feature', 'pellets');
        const response = await fetch(url.toString(), { signal: AbortSignal.timeout(20000) });
        const capability = await response.json();
        if (!response.ok || capability.feature !== 'pellet-refills' || capability.version !== 1) throw new Error();
        endpointReady = true;
      } catch {
        throw new Error('Der Pellet-Versand mit Excel-Anhang ist noch nicht freigeschaltet oder nicht erreichbar. Bitte das Google-Script aktualisieren.');
      }
    }
    const response = await fetch(GOOGLE_SCRIPT_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        kind: 'pellet-refill', id: entry.id, requestId: entry.requestId, receiptToken: entry.receiptToken,
        site: entry.site, date: entry.date, bags: entry.bags, previousBags: entry.previousBags,
      }), signal: AbortSignal.timeout(110000),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || 'Die Übermittlung ist fehlgeschlagen.');
    if (result.requestId !== entry.requestId || result.stored !== true || !['stored', 'sending', 'uncertain', 'sent'].includes(result.status)) {
      throw new Error('Speicherung und E-Mail-Versand konnten noch nicht bestätigt werden.');
    }
    return result;
  }

  function persist(entry) {
    const entries = read().filter(item => item.id !== entry.id &&
      !(entry.site === 'UC' && item.site === 'UC' && item.date === entry.date));
    localStorage.setItem(KEY, JSON.stringify([entry, ...entries]));
  }

  function setBusy(value) {
    busy = value;
    for (const input of [site, date, bags]) input.disabled = value || Boolean(deliveredEntry);
    $('pellets-save').disabled = value;
    $('pellets-back').disabled = value;
  }

  function today() {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const part = type => parts.find(p => p.type === type).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
  }

  function read() {
    const entries = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(entries)) throw new Error('Invalid pellet history');
    return entries;
  }

  function displayDate(value) {
    return new Date(value + 'T12:00:00Z').toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
  }

  function status(text, error = false) {
    $('pellets-status').textContent = text;
    $('pellets-status').dataset.error = String(error);
  }

  function refreshDaily() {
    date.max = today();
    try {
      const entry = read().find(entry => entry.site === 'UC' && entry.date === today());
      $('pellets-daily').textContent = entry
        ? `UC heute erfasst: ${entry.bags} Säcke nachgefüllt.` + (entry.status === 'sent' ? '' : ' E-Mail noch nicht bestätigt.')
        : 'UC: Wie viele Säcke Pellets wurden heute nachgefüllt?';
      $('pellets-daily').classList.toggle('pellets-due', !entry || entry.status !== 'sent');
    } catch {
      $('pellets-daily').textContent = 'UC: Tageserfassung konnte nicht geprüft werden. Bitte Browserspeicher prüfen.';
    }
  }

  function loadDay() {
    status('');
    activeId = null;
    bags.value = '';
    $('pellets-save').textContent = 'Fertig, senden';
    $('pellets-hint').textContent = site.value === 'UC'
      ? 'Täglich die Gesamtzahl nachgefüllter Säcke eintragen. Wenn nichts nachgefüllt wurde, bitte 0 eintragen.'
      : 'Bei jeder Nachfüllung die Anzahl Säcke erfassen. Mehrere Nachfüllungen am selben Tag sind möglich.';
    try {
      if (site.value !== 'UC') return;
      const existing = read().find(entry => entry.site === 'UC' && entry.date === date.value);
      if (existing) {
        activeId = existing.id;
        bags.value = existing.bags;
        $('pellets-save').textContent = existing.status === 'sent' ? 'Tageserfassung aktualisieren und senden' : 'Erneut senden';
        $('pellets-hint').textContent = 'Für diesen Tag ist bereits eine UC-Erfassung gespeichert. Eine Änderung wird als Korrektur per E-Mail gesendet und ersetzt die bisherige Tagesmenge.';
      }
    } catch {
      status('Vorhandene Erfassungen konnten nicht geladen werden. Bitte Browserspeicher prüfen.', true);
    }
  }

  $('btn-start-pellets').addEventListener('click', () => {
    if (deliveredEntry) {
      showScreen('screen-pellets');
      return;
    }
    form.reset();
    refreshDaily();
    date.value = today();
    loadDay();
    showScreen('screen-pellets');
  });
  site.addEventListener('change', loadDay);
  date.addEventListener('change', loadDay);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    if (deliveredEntry) {
      try {
        persist(deliveredEntry);
        deliveredEntry = null;
        setBusy(false);
        refreshDaily();
        showScreen('screen-home');
        showToast('Versandstatus gespeichert.');
      } catch {
        status('Die E-Mail wurde bereits übergeben. Der Versandstatus konnte noch nicht gespeichert werden. Bitte erneut speichern; die E-Mail wird dabei nicht erneut gesendet.', true);
      }
      return;
    }
    refreshDaily();
    if (!form.reportValidity()) return;
    const quantity = bags.valueAsNumber;
    if (!['UC', 'Hojo'].includes(site.value) || !Number.isSafeInteger(quantity) || quantity < 0) {
      status('Bitte eine ganze, nicht negative Anzahl Säcke eingeben.', true);
      return;
    }
    let entry;
    setBusy(true);
    try {
      const entries = read();
      const existing = activeId ? entries.find(item => item.id === activeId) : site.value === 'UC'
        ? entries.find(entry => entry.site === 'UC' && entry.date === date.value)
        : null;
      if (existing?.status === 'sent' && existing.bags === quantity) {
        status('Diese Erfassung wurde bereits per E-Mail übergeben. Es wurde keine weitere E-Mail gesendet.');
        return;
      }
      if (['sending', 'uncertain'].includes(existing?.status) && existing.bags !== quantity) {
        status('Der vorherige Versand ist noch unklar. Bitte zuerst anhand der Versand-ID im Camp-Postfach prüfen; die Menge kann bis dahin nicht geändert werden.', true);
        return;
      }
      const sameRequest = existing?.deliveryVersion === 1 && existing.bags === quantity;
      entry = {
        id: existing?.id || crypto.randomUUID(),
        site: site.value, date: date.value, bags: quantity,
        updatedAt: Date.now(), status: sameRequest ? existing.status : 'pending',
        deliveryVersion: 1,
        requestId: sameRequest ? existing.requestId : crypto.randomUUID(),
        receiptToken: sameRequest ? existing.receiptToken : crypto.randomUUID() + crypto.randomUUID(),
        previousBags: existing?.status === 'sent' ? existing.bags : existing?.previousBags ?? null,
      };
      persist(entry);
      activeId = entry.id;
    } catch {
      status('Speichern fehlgeschlagen. Deine Eingaben bleiben erhalten. Bitte Browserspeicher prüfen und erneut versuchen.', true);
      setBusy(false);
      return;
    } finally {
      if (!entry) setBusy(false);
    }

    $('pellets-save').textContent = 'Wird gesendet …';
    status('Lokal gespeichert. Pelletprotokoll und E-Mail mit Excel-Anhang werden erstellt …');
    try {
      const result = await sendWithExcel(entry);
      if (result.status !== 'sent') {
        entry = { ...entry, status: result.status };
        persist(entry);
        status(result.status === 'stored'
          ? 'Pelletprotokoll gespeichert. Der Versand steht noch aus, z. B. wegen des Google-Mailkontingents. Bitte später erneut senden.'
          : `Pelletprotokoll gespeichert. Der Versandstatus ist unklar. Bitte im Camp-Postfach nach Versand-ID ${entry.requestId} suchen. Erneutes Prüfen löst keine zweite E-Mail aus.`, true);
        return;
      }
      deliveredEntry = { ...entry, status: 'sent', sentAt: result.sentAt };
      try {
        persist(deliveredEntry);
        deliveredEntry = null;
        refreshDaily();
        showScreen('screen-home');
        showToast('Gespeichert und E-Mail übergeben.');
      } catch {
        status('Die E-Mail wurde übergeben, aber der Versandstatus konnte nicht gespeichert werden. Bitte erneut speichern; es wird keine weitere E-Mail gesendet.', true);
      }
    } catch (error) {
      status(`${error.message} E-Mail-Versand nicht bestätigt. Die Erfassung bleibt lokal gespeichert. Bitte erneut versuchen.`, true);
    } finally {
      setBusy(false);
      $('pellets-save').textContent = deliveredEntry ? 'Versandstatus erneut speichern' : ['uncertain', 'sending'].includes(entry.status) ? 'Versandstatus prüfen' : 'Erneut senden';
      refreshDaily();
    }
  });

  $('btn-history-pellets').addEventListener('click', () => {
    const list = $('pellets-history-list');
    list.replaceChildren();
    try {
      const entries = read().sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
      if (!entries.length) {
        const empty = document.createElement('p');
        empty.className = 'history-empty';
        empty.textContent = 'Noch keine Pellet-Erfassungen vorhanden.';
        list.append(empty);
      }
      for (const entry of entries) {
        const card = document.createElement('article');
        card.className = 'meters-record';
        const heading = document.createElement('h3');
        heading.textContent = `${entry.site} · ${displayDate(entry.date)}`;
        const amount = document.createElement('p');
        amount.textContent = `${entry.bags} Säcke nachgefüllt`;
        const delivery = document.createElement('p');
        delivery.textContent = entry.status === 'sent' ? 'E-Mail übergeben' : entry.status === 'pending' ? 'E-Mail-Versand nicht bestätigt' : 'Nur lokal gespeichert';
        card.append(heading, amount, delivery);
        if (entry.status !== 'sent') {
          const retry = document.createElement('button');
          retry.className = 'meters-text-button';
          retry.type = 'button';
          retry.textContent = 'Erfassung öffnen und senden';
          retry.addEventListener('click', () => {
            if (deliveredEntry) { showScreen('screen-pellets'); return; }
            site.value = entry.site;
            date.value = entry.date;
            loadDay();
            bags.value = entry.bags;
            activeId = entry.id;
            $('pellets-save').textContent = 'Erneut senden';
            showScreen('screen-pellets');
          });
          card.append(retry);
        }
        list.append(card);
      }
    } catch {
      list.textContent = 'Pellet-Erfassungen konnten nicht geladen werden. Bitte Browserspeicher prüfen.';
    }
    showScreen('screen-pellet-history');
  });

  $('pellets-back').addEventListener('click', () => { refreshDaily(); showScreen('screen-home'); });
  $('pellets-history-back').addEventListener('click', () => { refreshDaily(); showScreen('screen-home'); });
  window.addEventListener('focus', refreshDaily);
  window.addEventListener('storage', event => { if (event.key === KEY || event.key === null) refreshDaily(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDaily(); });
  // Recheck at a day change even when the app remains open overnight.
  setInterval(refreshDaily, 60000);
  refreshDaily();
})();
