/* ============================================================
   Plinko Rogue · Internationalisierung
   ------------------------------------------------------------
   Alle sichtbaren Texte liegen in locales/<code>.js und werden
   dort in window.LOCALES eingehängt. Dieses Modul löst Schlüssel
   auf, formatiert Zahlen sprachrichtig und trägt Texte in das
   DOM ein (data-i18n / data-i18n-html / data-i18n-aria).
   ============================================================ */
'use strict';

const I18N = {
  lang: 'de',
  dict: {},
  fallback: {},
  /* Schlüssel, die zur Laufzeit fehlten. In der Konsole abrufbar
     über I18N.missingKeys() — nützlich beim Ergänzen neuer Sprachen. */
  _missing: new Set(),

  /* Fassungsvariante, z.B. 'pc'. Leer = Handy/Web. */
  variante: '',

  /* Gerätesprache auf eine unterstützte Sprache abbilden.
     "de-AT" → "de", "pt-BR" → (nicht unterstützt) → Fallback. */
  detect() {
    const stored = this._read();
    if (stored && window.LOCALES[stored]) return stored;
    const supported = CONFIG.languages.map(l => l.code);
    const candidates = (navigator.languages && navigator.languages.length)
      ? navigator.languages : [navigator.language || ''];
    for (const raw of candidates) {
      const code = String(raw).toLowerCase();
      if (supported.includes(code)) return code;
      const base = code.split('-')[0];
      if (supported.includes(base)) return base;
    }
    return CONFIG.fallbackLanguage;
  },

  _read() {
    try { return localStorage.getItem(CONFIG.storagePrefix + 'lang'); } catch (e) { return null; }
  },
  _write(code) {
    try { localStorage.setItem(CONFIG.storagePrefix + 'lang', code); } catch (e) { /* privater Modus */ }
  },

  init() {
    this.fallback = window.LOCALES[CONFIG.fallbackLanguage] || {};
    this.set(this.detect(), true);
  },

  set(code, silent) {
    if (!window.LOCALES[code]) code = CONFIG.fallbackLanguage;
    this.lang = code;
    this.dict = window.LOCALES[code];
    this._write(code);
    document.documentElement.lang = code;
    this.apply(document);
    if (!silent && typeof onLanguageChanged === 'function') onLanguageChanged();
  },

  /* Schlüssel auflösen. Fehlt er in der aktiven Sprache, greift die
     Fallback-Sprache; fehlt er auch dort, kommt der Schlüssel selbst
     zurück, damit im Test sofort sichtbar wird, was fehlt. */
  t(key, params) {
    /* Fassungsvariante: Auf dem PC (pc.js setzt variante='pc') gewinnt
       ein Schlüssel mit der Endung ".pc", falls es ihn gibt — "Klicke" statt "Tippe". */
    if (this.variante) {
      const kv = key + '.' + this.variante;
      if (this.dict[kv] !== undefined || this.fallback[kv] !== undefined) key = kv;
    }
    let v = this.dict[key];
    if (v === undefined) {
      v = this.fallback[key];
      if (v === undefined) { this._missing.add(key); return key; }
    }
    const p = params || {};
    /* {g}/{gem} sind Währungssymbole und haben in reinen Textkontexten
       (Canvas, aria-label) eine Zeichen-Entsprechung. */
    if (p.g === undefined) p.g = '◈';
    if (p.gem === undefined) p.gem = '◆';
    return v.replace(/\{(\w+)\}/g, (m, k) =>
      p[k] !== undefined ? p[k] : m);
  },

  /* Wie t(), aber für HTML-Kontexte: die Währungsplatzhalter werden zu
     Pixel-Sprites statt zu Textsymbolen. Auf Geräten ohne passende
     Systemschrift blieben ◈/◆ sonst leere Kästchen. */
  td(key, params) {
    const p = Object.assign({}, params, {
      g: this._img('ico_gold', 11),
      gem: this._img('ico_gem', 11),
    });
    return this.t(key, p);
  },

  _img(name, sz) {
    const b = SPRITE_B64[name];
    if (!b) return '';
    return '<img src="data:image/png;base64,' + b + '" style="width:' + sz +
      'px;height:' + sz + 'px;image-rendering:pixelated;vertical-align:middle" alt="">';
  },

  /* Existiert der Schlüssel? Für optionale Texte (z.B. Artefakt-Chips). */
  has(key) {
    return this.dict[key] !== undefined || this.fallback[key] !== undefined;
  },

  /* Für HTML in Attributen (data-tip). */
  esc(s) {
    return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  },

  missingKeys() { return Array.from(this._missing).sort(); },

  /* --- Formatierung ---------------------------------------- */
  locales: { de: 'de-DE', en: 'en-US', es: 'es-ES', fr: 'fr-FR' },
  _loc() { return this.locales[this.lang] || 'en-US'; },

  /* Ganzzahl mit Tausendertrennung: 12345 → "12.345" / "12,345" */
  n(v) {
    return Math.round(v || 0).toLocaleString(this._loc());
  },
  /* Kompakte Zahl fuer Werte, die im Endlos-Modus ins Unermessliche
     wachsen. Ohne sie zeigte die Boss-Leiste bei Welle 99
     "6.457525172344071E+21" — JavaScript schaltet ab 1e21 von selbst
     auf Exponentialschreibweise um, und die Zeile lief aus dem Bild.
     Die Kuerzel sind sprachneutral (K, M, B, T ...), damit sie in allen
     vier Sprachen ohne eigene Uebersetzung tragen. */
  kurz(v) {
    const n = Math.max(0, Math.round(v || 0));
    if (n < 10000) return n.toLocaleString(this._loc());
    const stufen = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
    let i = 0, x = n;
    while (x >= 1000 && i < stufen.length - 1) { x /= 1000; i++; }
    /* Jenseits der Kuerzelliste auf Zehnerpotenzen ausweichen. Ohne das
       stand bei Welle 99 "32.642.866.578Dc" in der Boss-Leiste: die
       Liste war erschoepft, der Vorfaktor wuchs einfach weiter und
       sprengte die Zeile. Die steile Endlos-Rampe erreicht solche
       Groessenordnungen tatsaechlich. */
    if (x >= 1000) {
      const e = Math.floor(Math.log10(n));
      return (n / Math.pow(10, e)).toLocaleString(this._loc(),
        { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + 'e' + e;
    }
    /* Drei bedeutsame Stellen: 12,3K statt 12,345K — mehr passt nicht
       in die Zeile und sagt auch nichts. */
    const nk = x < 10 ? 1 : 0;
    return x.toLocaleString(this._loc(),
      { minimumFractionDigits: nk, maximumFractionDigits: nk }) + stufen[i];
  },
  /* Dezimalzahl mit fester Nachkommastelle: 1.5 → "1,5" / "1.5" */
  d(v, digits) {
    const dg = digits === undefined ? 1 : digits;
    return Number(v || 0).toLocaleString(this._loc(),
      { minimumFractionDigits: dg, maximumFractionDigits: dg });
  },
  /* Der Daily-Seed bleibt ISO, das Anzeige-Datum dagegen lokalisiert. */
  date(ts) {
    return new Date(ts).toLocaleDateString(this._loc(),
      { day: '2-digit', month: '2-digit' });
  },

  /* --- DOM ------------------------------------------------- */
  apply(root) {
    root.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = this.t(el.getAttribute('data-i18n'));
    });
    root.querySelectorAll('[data-i18n-html]').forEach(el => {
      el.innerHTML = this.t(el.getAttribute('data-i18n-html'));
    });
    root.querySelectorAll('[data-i18n-aria]').forEach(el => {
      el.setAttribute('aria-label', this.t(el.getAttribute('data-i18n-aria')));
    });
    this.icons(root);
  },

  /* Sprite-Platzhalter <i data-ico="key" data-sz="16"> befüllen.
     Läuft mit im apply(), damit auch nachgerenderte Bereiche
     (Shop, Kompendium) ihre Icons bekommen. */
  icons(root) {
    root.querySelectorAll('i[data-ico]:empty').forEach(el => {
      const key = el.getAttribute('data-ico');
      const sz = el.getAttribute('data-sz') || 14;
      const b = SPRITE_B64[key];
      if (b) el.innerHTML = '<img src="data:image/png;base64,' + b + '" style="width:' + sz +
        'px;height:' + sz + 'px;image-rendering:pixelated;vertical-align:middle" alt="">';
    });
  },
};

/* Kurzformen für den Spielcode.
   t()  → reiner Text (Canvas, textContent, aria-label)
   td() → HTML, Währungsplatzhalter werden zu Sprites (innerHTML) */
function t(key, params) { return I18N.t(key, params); }
function td(key, params) { return I18N.td(key, params); }
