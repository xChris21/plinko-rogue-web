/* ============================================================
   Plinko Rogue · PC-Fassung
   ------------------------------------------------------------
   Auf dem Handy ist das Spiel eine hochkante Spalte. Auf einem
   Monitor im Querformat blieb davon ein schmaler Streifen mit viel
   Schwarz links und rechts — das sah nach hochgeladenem Handyspiel
   aus. Dieses Modul macht daraus ein Querformat:

   - links und rechts Seitenleisten mit Run-Werten, Artefakten (mit
     Namen und Tooltip), Gegenständen und Run-Statistik
   - die Schmiede als breites Fenster in drei Spalten, ohne Scrollen
   - der 6-Reiter-Shop (Boni, 50 Hüllen mit Vorschau, Einschlag,
     Pins, Kisten, Splitter-Tausch) als breites PC-Fenster mit Tooltips
   - das 3-Reiter-Menü (Spiel, Optionen zweispaltig, 50 Skins) mit
     getrenntem Ton, Anzeigemodus, Fenstergröße, Renderqualität,
     Hintergrund-Pause und Tastenbelegung
   - die geführte 8-Schritte-Anleitung (ONBOARD) mit Maus- und
     Tastaturunterstützung
   - Maus zielt ohne Gedrückthalten, Klick wirft
   - Tastatur: Leertaste, Pfeile/A-D, B, 1/2, M, Esc
   - Texte mit "Klicke" statt "Tippe" (Schlüssel mit Endung .pc)

   Aktiv nur in der Desktop-Fassung (Electron) oder im Browser mit
   ?pc in der Adresse — Letzteres für Tests und Layoutprüfung. Das
   Layout selbst steht in styles.css unter html.pc und greift erst
   bei einem Fenster im Querformat; wer das Fenster hochkant zieht,
   bekommt wieder die Handy-Spalte.

   Läuft NACH game.js und greift auf dessen globale Namen zu (S,
   balls, ARTIFACTS, …). Spiellogik wird hier nicht verändert.
   ============================================================ */
(function(){
  const aktiv = CONFIG.platform === 'desktop' || /[?&]pc\b/.test(location.search);
  CONFIG.pc = aktiv;
  if (!aktiv) return;

  document.documentElement.classList.add('pc');
  I18N.variante = 'pc';
  I18N.apply(document);         // statische Texte (data-i18n) mit PC-Variante
  onLanguageChanged();          // und die zur Laufzeit gebauten

  const $ = id => document.getElementById(id);
  const app = $('app');

  /* ---------- Seitenleisten ---------- */
  const links = document.createElement('aside');
  links.id = 'pcLeft'; links.className = 'pcside';
  const rechts = document.createElement('aside');
  rechts.id = 'pcRight'; rechts.className = 'pcside';
  app.appendChild(links); app.appendChild(rechts);

  const tip = document.createElement('div');
  tip.id = 'pcTip';
  document.body.appendChild(tip);

  function esc(s){ return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
  function zeile(label, id){
    return '<div class="pcrow"><span>' + label + '</span><b id="' + id + '"></b></div>';
  }

  /* Aufbau der Leisten. Läuft nur, wenn sich Sprache, Artefakte oder
     Gegenstände geändert haben — die Zahlen setzt zahlen() laufend. */
  function aufbauen(){
    let rel = '';
    for (const id of S.relics) {
      const a = ARTIFACTS.find(x => x.id === id); if (!a) continue;
      const ed = S.artEd[id] || 0;
      const zahl = S.artState[id];
      rel += '<div class="pcrelic r' + a.rar + (ed ? ' ed' + ed : '') + '" data-tip="' + esc(artTipp(id)) + '">'
        + '<span class="pcico">' + (ico(ikeyOf(a), 18) || a.icon) + '</span>'
        + '<span class="pcname">' + esc(artName(id)) + (ed ? ' <em>' + esc(t('ed.' + ed)) + '</em>' : '') + '</span>'
        + (zahl ? '<span class="pccount">' + I18N.kurz(zahl) + '</span>' : '')
        + '</div>';
    }
    if (!rel) rel = '<p class="pcnone">' + esc(t('pc.relicsNone')) + '</p>';

    links.innerHTML = '<div class="pcin">'
      + '<div class="pclogo">' + esc(t('app.name')) + '</div>'
      + '<section><h3>' + esc(t('pc.run')) + '</h3>'
      +   zeile(esc(t('pc.wave')), 'pcWave')
      +   zeile(ico('ico_gold', 12) + ' Gold', 'pcGold')
      +   zeile(esc(t('pc.balls')), 'pcBalls')
      +   zeile(esc(t('pc.heat')), 'pcHeat')
      + '</section>'
      + '<section><h3>' + esc(t('shop.artifacts')) + ' <span id="pcSlots"></span></h3>'
      +   '<div id="pcRelics">' + rel + '</div>'
      + '</section></div>';

    let it = '';
    S.items.forEach((id, i) => {
      const c = CONSUMABLES.find(x => x.id === id); if (!c) return;
      it += '<button class="pcitem' + (c.kann() ? '' : ' aus') + '" data-idx="' + i + '" data-tip="'
        + esc('<b>' + esc(useName(id)) + '</b><div>' + useDesc(id) + '</div>') + '">'
        + '<span class="kbd">' + (i + 1) + '</span>'
        + '<span class="pcico">' + (ico(c.ico, 16) || c.icon) + '</span>'
        + '<span class="pcname">' + esc(useName(id)) + '</span></button>';
    });
    if (!it) it = '<p class="pcnone">' + esc(t('pc.itemsNone')) + '</p>';

    rechts.innerHTML = '<div class="pcin">'
      + '<section><h3>' + esc(t('pc.items')) + '</h3><div id="pcItems">' + it + '</div></section>'
      + '<section><h3>' + esc(t('pc.thisRun')) + '</h3>'
      +   zeile(esc(t('pc.dmg')), 'pcDmg')
      +   zeile(esc(t('stats.combo')), 'pcCombo')
      +   zeile(esc(t('pc.pegs')), 'pcPegs')
      + '</section></div>';

    rechts.querySelectorAll('.pcitem').forEach(b => {
      b.onclick = () => { verstecken(); useItem(+b.dataset.idx); };
    });
  }

  function zahlen(){
    const set = (id, v) => { const el = $(id); if (el && el.textContent !== String(v)) el.textContent = v; };
    set('pcWave', S.endless ? S.wave + '∞' + (S.akt ? ' · ' + roemisch(S.akt) : '') : S.wave + ' / ' + CONFIG.winWave);
    set('pcGold', I18N.n(S.gold));
    set('pcBalls', S.ballsLeft + ' / ' + S.capacity);
    set('pcHeat', '×' + comboMult().toFixed(1));
    set('pcSlots', usedSlots() + '/' + S.relicSlots);
    set('pcDmg', I18N.kurz(Math.round(S.totalDmg || 0)));
    set('pcCombo', S.maxCombo || 0);
    set('pcPegs', String(pegs.length));
  }

  let sig = '';
  function pflegen(){
    const s = JSON.stringify([I18N.lang, S.relics, S.artEd, S.artState, S.items,
      S.items.map(id => { const c = CONSUMABLES.find(x => x.id === id); return c ? c.kann() : 0; })]);
    if (s !== sig) { sig = s; aufbauen(); }
    zahlen();
    tipPruefen();
  }

  /* ---------- Schmiede in drei Spalten ----------
     Auf dem Handy zwei Reiter (Kaufen / Besitz). Auf dem PC im
     Querformat liegen Besitz, Artefakte mit Gegenstand und Pins
     nebeneinander, Kopf und Knöpfe darüber und darunter. Die Knoten
     bleiben in #shopBesitz und #shopKaufen, damit ein hochkant
     gezogenes Fenster wieder sauber auf die Handy-Reiter zurückfällt. */
  (function schmiede(){
    const shop = $('ovShop');
    const vorher = el => el.previousElementSibling;
    const kopf = document.createElement('div'); kopf.className = 'pcshophead';
    const raster = document.createElement('div'); raster.className = 'pcshop';
    const machSpalte = (...els) => {
      const d = document.createElement('div'); d.className = 'pccol';
      els.forEach(e => e && d.appendChild(e));
      return d;
    };
    const besitz = $('shopBesitz'), kaufen = $('shopKaufen');
    const lblArt = vorher($('shopArt')), lblPins = vorher($('shopPins')), lblUse = vorher($('shopUse'));
    shop.insertBefore(kopf, shop.querySelector('.shophead'));
    kopf.append(shop.querySelector('.shophead'), $('shopIncome'));
    shop.insertBefore(raster, shop.querySelector('.shopbtns'));
    besitz.appendChild(machSpalte($('ownLbl'), $('shopOwned'), $('itemLbl'), $('itemRow')));
    kaufen.appendChild(machSpalte(lblArt, $('shopArt'), lblUse, $('shopUse')));
    kaufen.appendChild(machSpalte(lblPins, $('shopPins')));
    raster.append(besitz, kaufen);
  })();

  /* ---------- Menü / Optionen ----------
     Das vereinte Menü (#ovPause) hat drei Reiter: Spiel, Optionen und
     Skins (50 Hüllen). Den Optionen-Reiter (#menuEin) teilen wir am PC
     in zwei Spalten: Ton + Anzeige links, Steuerung + Sprache +
     Datenschutz rechts — so passt jeder Reiter ohne Scrollen. */
  const ein = $('menuEin');
  (function einstellungen(){
    const lbl = key => { const p = document.createElement('p'); p.className = 'shoplbl'; p.dataset.pcKey = key; return p; };
    const raster = document.createElement('div'); raster.className = 'pcshop pcset';
    const spalte = (...els) => {
      const d = document.createElement('div'); d.className = 'pccol';
      els.forEach(e => e && d.appendChild(e)); raster.appendChild(d);
    };
    $('rowToggles').style.display = 'none';
    ein.appendChild(raster);
    spalte(lbl('pc.audio'), $('rowVol'), $('rowMusic'), $('rowSfx'),
      lbl('pc.display'), $('rowShake'), $('rowFlash'),
      $('btnFullscreen'), $('btnRes'), $('btnQuality'), $('btnBgPause'));
    spalte(lbl('pc.controls'), $('pcKeys'), $('btnLangP'), $('btnPrivacy'));
  })();

  function tasten(){
    const z = (k, was) => '<div class="pckey"><span class="kbd">' + k + '</span><span>' + esc(was) + '</span></div>';
    let h = z(esc(t('pc.mouse')) + ' · ← →', t('pc.k.aim'))
      + z(esc(t('pc.click')) + ' · ' + esc(t('pc.space')), t('pc.k.drop'))
      + z(esc(t('pc.space')) + ' · Enter', t('pc.k.wave'))
      + z('B', t('pc.k.buy')) + z('1 · 2', t('pc.k.item'))
      + z('M', t('pc.k.mute')) + z('Esc', t('pc.k.pause'));
    if (window.PLINKO_DESKTOP) h += z('F11 · Alt+Enter', t('pc.k.full')) + z((I18N.lang === 'de' ? 'Strg' : 'Ctrl') + '+Q', t('pc.k.quit'));
    $('pcKeys').innerHTML = h;
  }

  let vollbild = false;
  /* Renderqualität: Hoch, Mittel, Niedrig — Klick schaltet weiter. */
  const QUALI = [[1, 'pc.q.high'], [.75, 'pc.q.mid'], [.5, 'pc.q.low']];
  let fensterInfo = null;

  function fensterZeile(){
    if (!window.PLINKO_DESKTOP || !window.PLINKO_DESKTOP.windowInfo) return;
    $('btnRes').style.display = '';
    const b = $('btnRes');
    if (vollbild) { b.disabled = true; $('resVal').textContent = t('pc.resFull'); return; }
    b.disabled = !(fensterInfo && fensterInfo.groessen.length);
    const a = fensterInfo && fensterInfo.aktuell;
    $('resVal').textContent = a ? a[0] + '×' + a[1] : '';
  }
  function schalterText(){
    const an = v => v ? t('pc.on') : t('pc.off');
    $('bgPauseVal').textContent = an(meta.bgPause !== false);
    $('btnBgPause').classList.toggle('on', meta.bgPause !== false);
    if (window.PLINKO_DESKTOP) {
      $('fullscreenVal').textContent = t(vollbild ? 'pc.mode.full' : 'pc.mode.win') + ' ›';
      $('btnFullscreen').classList.toggle('on', vollbild);
    }
    const q = QUALI.find(x => x[0] === (meta.renderQ || 1)) || QUALI[0];
    $('qualityVal').textContent = t(q[1]) + ' · ' + Math.round(q[0] * 100) + '%';
    fensterZeile();
  }
  async function fensterLaden(){
    if (!window.PLINKO_DESKTOP || !window.PLINKO_DESKTOP.windowInfo) return;
    fensterInfo = await window.PLINKO_DESKTOP.windowInfo();
    vollbild = fensterInfo.vollbild;
    schalterText();
  }

  $('btnQuality').onclick = () => {
    const i = QUALI.findIndex(x => x[0] === (meta.renderQ || 1));
    meta.renderQ = QUALI[(i + 1) % QUALI.length][0];
    saveMeta(); resize(); schalterText();
  };
  $('btnRes').onclick = async () => {
    if (!fensterInfo || vollbild) return;
    const g = fensterInfo.groessen, a = fensterInfo.aktuell || [0, 0];
    const i = g.findIndex(([w, h]) => w > a[0] || (w === a[0] && h > a[1]));
    const [w, h] = g[i < 0 ? 0 : i];
    await window.PLINKO_DESKTOP.setWindowSize(w, h);
    await fensterLaden();
  };

  function einstellungenFuellen(){
    const mv = music.on ? (meta.volMusic ?? 100) : 0;
    $('musicSlider').value = mv; $('musicVal').textContent = mv;
    $('sfxSlider').value = meta.volSfx ?? 100; $('sfxVal').textContent = meta.volSfx ?? 100;
    ein.querySelectorAll('[data-pc-key]').forEach(p => { p.textContent = t(p.dataset.pcKey); });
    tasten(); schalterText(); fensterLaden();
  }
  const openMenu0 = window.openMenu;
  window.openMenu = function(tab){ openMenu0(tab); einstellungenFuellen(); };

  $('musicSlider').oninput = e => {
    const v = +e.target.value;
    meta.volMusic = v; music.on = v > 0; meta.music = music.on;
    $('musicVal').textContent = v; audioPegel();
  };
  $('sfxSlider').oninput = e => {
    meta.volSfx = +e.target.value; $('sfxVal').textContent = meta.volSfx; audioPegel();
  };
  $('musicSlider').onchange = $('sfxSlider').onchange = () => saveMeta();
  $('btnBgPause').onclick = () => { meta.bgPause = meta.bgPause === false; saveMeta(); schalterText(); };
  if (window.PLINKO_DESKTOP && window.PLINKO_DESKTOP.isFullscreen) {
    window.PLINKO_DESKTOP.isFullscreen().then(v => { vollbild = v; schalterText(); });
    window.PLINKO_DESKTOP.onFullscreen(v => { vollbild = v; fensterLaden(); });
  }

  /* Pause, sobald das Fenster den Fokus verliert (Alt+Tab, Steam-
     Overlay). Während der geführten Anleitung bleibt das Spiel stehen,
     ohne die Maske mit dem Pausenmenü zu überdecken. */
  addEventListener('blur', () => {
    if (meta.bgPause === false || S.mode !== 'play' || obAktiv()) return;
    $('btnMenu').click();
  });

  /* Hüllen-Kacheln (Shop UND Garderobe): Name, Seltenheit/Preis und
     Wirkung als Tooltip, Klick öffnet weiterhin die Live-Vorschau. */
  const skinKachel0 = window.skinKachel;
  window.skinKachel = function(s){
    const el = skinKachel0(s);
    const hat = S.skins.includes(s.id);
    const an = S.skin === s.id;
    const status = an ? t('shop2.getragen')
      : hat ? t('shop2.besitzt')
      : (I18N.n(HUELLE_PREIS[s.rar]) + ' ' + t('shop2.splitter'));
    el.removeAttribute('title');
    el.setAttribute('data-tip', '<b>' + esc(skinName(s.id)) + '</b>'
      + '<div class="tipstat">' + esc(t('rar.' + s.rar) + ' · ' + status) + '</div>'
      + '<div>' + esc(skinFx(s.id)) + '</div>');
    return el;
  };

  /* ---------- Ton ab dem Hauptmenue ---------- */
  function tonAn(){
    initAudio();
    if (AC && AC.state === 'suspended') AC.resume();
  }
  if (window.PLINKO_DESKTOP) tonAn();
  ['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, tonAn, { capture: true, passive: true }));

  /* ---------- Tooltip ---------- */
  let tipZiel = null;
  function verstecken(){ tip.classList.remove('show'); tipZiel = null; }
  document.addEventListener('mouseover', e => {
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (!el) { if (tipZiel) verstecken(); return; }
    if (el === tipZiel) return;
    tipZiel = el;
    tip.innerHTML = el.getAttribute('data-tip');
    tip.classList.add('show');
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = r.left + r.width / 2 < innerWidth / 2 ? r.right + 10 : r.left - tw - 10;
    x = Math.max(8, Math.min(innerWidth - tw - 8, x));
    let y = Math.max(8, Math.min(innerHeight - th - 8, r.top + r.height / 2 - th / 2));
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  });
  let mx = -1, my = -1;
  document.addEventListener('mousemove', e => { mx = e.clientX; my = e.clientY; }, { passive: true });
  function tipPruefen(){
    if (!tipZiel) return;
    const unter = document.elementFromPoint(mx, my);
    if (!unter || unter.closest('[data-tip]') !== tipZiel) verstecken();
  }
  addEventListener('keydown', () => setTimeout(tipPruefen, 0));

  /* ---------- Maus: Zielen ohne Gedrückthalten ---------- */
  cv.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    if (S.mode === 'play' && obDarf('zielen')) S.aimX = Math.max(20, Math.min(W - 20, evtX(e)));
  });

  /* ---------- Tastatur ---------- */
  function werfen(){
    if (!obDarf('zielen')) return;
    initAudio(); if (AC && AC.state === 'suspended') AC.resume();
    if (S.mode === 'play' && S.ballsLeft > 0 && balls.length < 6 && S.dropCd <= 0) {
      dropBall(S.aimX); S.dropCd = .3; obMelde('drop');
    }
  }
  function sichtbar(id){ const el = $(id); return el && !el.classList.contains('hidden'); }

  /* Esc schließt das oberste Fenster, sonst öffnet es die Pause.
     Reihenfolge = Stapelreihenfolge in styles.css, oben zuerst. */
  const ZURUECK = [
    ['ovFrage', '#fNein'], ['ovSkin', '#btnSkinBack'], ['ovPrem', '#pOk'],
    ['ovPrivacy', '#btnPrivacyBack'], ['ovLang', '#btnLangBack'],
    ['ovCodex', '.codexClose'], ['ovStats', '.statsClose'],
    ['ovPause', '.settingsClose'], ['ovAltar', '#btnAltarBack'],
  ];
  function zurueck(){
    /* Die Relikt-Wahl muss getroffen werden — Esc schliesst sie nicht. */
    if (sichtbar('ovRelikt')) return;
    for (const [ov, knopf] of ZURUECK) {
      if (sichtbar(ov)) { const b = $(ov).querySelector(knopf); if (b) b.click(); return; }
    }
    if (S.mode === 'place' || S.mode === 'remove' || S.mode === 'fuse') {
      const b = $('btnCancelPlace');
      if (b && b.style.display !== 'none') { b.click(); return; }
    }
    if (S.mode !== 'title') $('btnMenu').click();
  }

  const gedrueckt = new Set();
  addEventListener('keydown', e => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key;
    if (obAktiv()) {
      const sc = obSchritt();
      if ((k === 'ArrowLeft' || k === 'ArrowRight' || k === 'a' || k === 'd' || k === 'A' || k === 'D') && obDarf('zielen')) {
        gedrueckt.add(k.toLowerCase()); e.preventDefault(); return;
      }
      if (!e.repeat && (k === ' ' || k === 'Enter')) {
        if (sc && sc.erlaubt === 'weiter') { e.preventDefault(); obNaechster(); return; }
        if (sc && sc.erlaubt === 'zielen' && S.mode === 'play') { e.preventDefault(); werfen(); return; }
      }
      return;
    }
    if (k === 'Escape') { e.preventDefault(); zurueck(); return; }
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'a' || k === 'd' || k === 'A' || k === 'D') {
      gedrueckt.add(k.toLowerCase()); e.preventDefault(); return;
    }
    if (e.repeat) return;
    if (k === ' ' || k === 'Enter') {
      if (e.target && e.target.tagName === 'BUTTON') return;
      if (sichtbar('ovWave')) { e.preventDefault(); $('btnWaveStart').click(); return; }
      if (S.mode === 'play') { e.preventDefault(); werfen(); }
      return;
    }
    if (k === 'b' || k === 'B') { $('btnBuyBall').click(); return; }
    if (k === 'm' || k === 'M') { $('btnMute').click(); return; }
    if ((k === '1' || k === '2') && (S.mode === 'play' || S.mode === 'shop')) { useItem(+k - 1); return; }
  });
  addEventListener('keyup', e => { gedrueckt.delete(e.key.toLowerCase()); });
  addEventListener('blur', () => gedrueckt.clear());

  /* Zielen mit den Pfeiltasten: gleichmäßig, unabhängig von der
     Wiederholrate der Tastatur. */
  let vorher = performance.now();
  function zielen(jetzt){
    requestAnimationFrame(zielen);
    const dt = Math.min(.05, (jetzt - vorher) / 1000); vorher = jetzt;
    if (S.mode !== 'play' || !obDarf('zielen') || !gedrueckt.size) return;
    let r = 0;
    if (gedrueckt.has('arrowleft') || gedrueckt.has('a')) r -= 1;
    if (gedrueckt.has('arrowright') || gedrueckt.has('d')) r += 1;
    S.aimX = Math.max(20, Math.min(W - 20, S.aimX + r * 340 * dt));
  }
  requestAnimationFrame(zielen);

  setInterval(pflegen, 200);
  pflegen();

  /* Die Spalte hat im Querformat eine andere Breite als vorher. */
  resize();
})();
