/* ============================================================
   Plinko Rogue · Handel
   ------------------------------------------------------------
   DIE EINZIGE Stelle, an der echtes Geld ins Spiel kommt. Alles
   andere ruft COMMERCE.kaufen() und wertet die Antwort aus.

   Angebunden ist cordova-plugin-purchase 13 (`CdvPurchase`). Der
   Ablauf dort ist NICHT "kaufen, fertig", sondern eine Kette, und
   jedes Glied kann daneben liegen:

       register  →  initialize  →  order
                                     ↓
                   approved → verify → verified → finish
                                     ↓
                                  gutschreiben

   Drei Dinge daran sind leicht falsch zu machen, und alle drei
   kosten Geld — entweder das des Spielers oder das des Anbieters:

   1. GUTSCHREIBEN GEHOERT HINTER `verified`, nicht hinter `order`
      oder `approved`. Ein abgebrochener oder abgelehnter Kauf
      durchlaeuft `order`, aber nie `verified`.

   2. `finish()` MUSS gerufen werden. Ohne das nimmt Google Play den
      Kauf nach drei Tagen automatisch zurueck — der Spieler hat
      bezahlt, das Geld kommt zurueck, die Splitter bleiben. Bei
      verbrauchbaren Produkten verbraucht `finish()` sie zugleich;
      ohne das kann man dasselbe Paket nie wieder kaufen.

   3. EIN VORGANG DARF NUR EINMAL GUTSCHREIBEN. Das Plugin liefert
      unabgeschlossene Vorgaenge beim naechsten Start ERNEUT aus —
      das ist Absicht und rettet einen Kauf, dessen Gutschrift beim
      Absturz verlorenging. Ohne Gedaechtnis wird daraus eine
      Gelddruckmaschine: App killen, neu starten, nochmal
      gutgeschrieben. Deshalb `meta.vorgaenge`.

   BELEGPRUEFUNG. Ohne eigenen Server prueft das Plugin lokal. Das
   erkennt Abbrueche und Fehler zuverlaessig, aber keinen
   entschlossenen Angreifer mit gerootetem Geraet. Fuer ein
   Einzelspieler-Spiel ohne Bestenliste ist das die uebliche
   Abwaegung: Wer sich selbst Splitter schenkt, schadet niemandem.
   Wer das aendern will, setzt `store.validator` auf die Adresse
   eines eigenen Pruefdienstes — die Stelle ist unten markiert.
   Beachte: Damit verlaesst die App zum ersten Mal das Geraet, und
   die Datenschutzerklaerung muss das nennen.
   ============================================================ */
'use strict';

const COMMERCE = {
  /* Produktkennungen. Genau diese Zeichenketten müssen in beiden
     Stores angelegt werden — siehe store/STORE_SETUP.md.
     `shard` ist die Menge Splitter, die das Produkt gutschreibt.
     `preis` ist nur ein Rückfall für die Anzeige: Sobald der Store
     antwortet, steht dort sein eigener, in Landeswährung
     formatierter Preis. Ein fest verdrahtetes "0,99 €" wäre in der
     Schweiz, in Polen oder in Japan schlicht falsch. */
  produkte: [
    { id: 'shards_small',  shard: 100,  bonus: 0,   preis: '0,99' },
    { id: 'shards_medium', shard: 550,  bonus: 10,  preis: '4,99' },
    { id: 'shards_large',  shard: 1200, bonus: 20,  preis: '9,99' },
    { id: 'shards_huge',   shard: 2600, bonus: 30,  preis: '19,99' },
    { id: 'starter_pack',  shard: 300,  bonus: 0,   preis: '2,99', einmalig: true },
  ],

  /* Zustand des Anschlusses. `bereit` wird erst true, wenn der Store
     geantwortet HAT — vorher weiß niemand, ob es die Produkte
     überhaupt gibt. */
  bereit: false,
  fehler: null,
  _preise: {},          // id -> lokalisierter Preistext
  _micros: {},          // id -> Preis in Millionstel der Waehrungseinheit
  _waehrung: {},        // id -> Waehrungskuerzel des Stores
  _offen: new Map(),    // id -> {resolve} des laufenden Kaufs
  _gutschrift: null,    // Rückruf, den das Spiel setzt

  produkt(id) {
    return this.produkte.find(p => p.id === id) || null;
  },

  /* Ist ein echter Kauf gerade möglich? Drei Bedingungen: das Flag im
     Build, ein eingebundenes Plugin, und ein Store, der geantwortet
     hat. Nur das Flag zu prüfen hieße, einen Kauf anzubieten, der nie
     ankommt. */
  verfuegbar() {
    if (CONFIG.platform === 'desktop') return false;
    return !!(CONFIG.monetization.iap && window.CdvPurchase && this.bereit);
  },

  /* Testbetrieb: Kauf ohne Bezahlung. Getrennt von verfuegbar(), damit
     der Unterschied im Code sichtbar bleibt — das eine ist ein echter
     Kauf, das andere ein Geschenk. */
  testet() {
    if (CONFIG.platform === 'desktop') return false;
    return !CONFIG.monetization.iap && !!CONFIG.monetization.testGutschrift;
  },

  /* Der Preis, den der Store nennt. Fällt auf den Wert aus der Tabelle
     zurück, solange der Store nicht geantwortet hat. */
  preisText(id) {
    const p = this.produkt(id);
    return this._preise[id] || (p ? p.preis + ' €' : '');
  },

  /* Preis als ZAHL und die Währung dazu — für den Vergleich "wieviel
     bekomme ich je Geldeinheit". Ein fest verdrahtetes "je Euro" wäre
     in der Schweiz oder in Polen schlicht falsch, und die Zahl davor
     ebenso: Der Store rechnet Preispunkte je Land eigen um. */
  preisZahl(id) {
    if (this._micros[id] != null) return this._micros[id] / 1e6;
    const p = this.produkt(id);
    return p ? parseFloat(String(p.preis).replace(',', '.')) : 0;
  },
  waehrung(id) {
    return this._waehrung[id] || 'EUR';
  },

  /* ---------------------------------------------------------------
     Anschluss herstellen. Wird einmal beim Start gerufen und ist
     gutmütig: Ohne Plugin, ohne Flag oder bei jedem Fehler bleibt
     `bereit` false, und die Oberfläche zeigt weiterhin keine Preise.
     --------------------------------------------------------------- */
  async start(gutschrift) {
    this._gutschrift = gutschrift || null;
    if (!CONFIG.monetization.iap) return false;
    if (!window.CdvPurchase) { this.fehler = 'kein-plugin'; return false; }

    try {
      const CP = window.CdvPurchase;
      const store = CP.store;

      /* Plattform wählen. Auf einem Gerät ist genau eine richtig; im
         Browser gibt es keine, dann bleibt es beim Rückfall. */
      const plattform = CP.Platform &&
        (this._istIOS() ? CP.Platform.APPLE_APPSTORE : CP.Platform.GOOGLE_PLAY);
      if (!plattform) { this.fehler = 'keine-plattform'; return false; }

      /* Vier Verbrauchsprodukte und ein einmaliges. Der Starter ist
         NICHT verbrauchbar: Er soll genau einmal kaufbar sein, und
         genau das leistet ein nicht-verbrauchbares Produkt. */
      store.register(this.produkte.map(p => ({
        id: p.id,
        type: p.einmalig ? CP.ProductType.NON_CONSUMABLE : CP.ProductType.CONSUMABLE,
        platform: plattform,
      })));

      /* HIER kommt eine eigene Belegprüfung hin, falls gewünscht:
         store.validator auf die Adresse des eigenen Dienstes setzen.
         Absichtlich steht hier KEINE Beispieladresse: Die
         Freigabeprüfung sucht nach externen Adressen in der App und
         soll an einer echten hängenbleiben, nicht an einer erfundenen.
         Ohne Prüfdienst prüft das Plugin lokal — siehe Kopf der Datei. */

      store.when()
        .approved(t => t.verify())
        .verified(r => {
          /* Erst gutschreiben, dann abschließen. Andersherum wäre die
             Gutschrift verloren, wenn die App zwischen finish() und
             Gutschrift stirbt — finish() nimmt den Vorgang aus der
             Auslieferung, er käme nie wieder. */
          try { this._einloesen(r); } finally { r.finish(); }
        })
        .receiptsReady(() => { this.bereit = true; });

      store.error(e => {
        /* Ein Abbruch durch den Nutzer ist KEIN Fehler, den man ihm
           als Störung meldet. */
        const abbruch = CP.ErrorCode && e && e.code === CP.ErrorCode.PAYMENT_CANCELLED;
        this._alleOffenen(abbruch ? 'abbruch' : 'fehler', e && e.message);
        if (!abbruch) this.fehler = (e && e.message) || 'unbekannt';
      });

      await store.initialize([plattform]);

      /* Preise übernehmen, sobald der Store sie kennt. */
      for (const p of this.produkte) {
        const prod = store.get(p.id, plattform);
        const angebot = prod && prod.pricing;
        if (angebot && angebot.price) this._preise[p.id] = angebot.price;
        if (angebot && angebot.priceMicros != null) this._micros[p.id] = angebot.priceMicros;
        if (angebot && angebot.currency) this._waehrung[p.id] = angebot.currency;
      }
      this.bereit = true;
      return true;
    } catch (e) {
      this.fehler = (e && e.message) || 'start-fehlgeschlagen';
      this.bereit = false;
      return false;
    }
  },

  _istIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent || '');
  },

  /* Einen bestätigten Vorgang einlösen — höchstens einmal.
     `meta.vorgaenge` merkt sich die Kennungen. Das Plugin liefert
     unabgeschlossene Vorgänge beim nächsten Start erneut aus; ohne
     dieses Gedächtnis schriebe jeder Neustart erneut gut. */
  _einloesen(beleg) {
    /* `collection` ist eine Liste von VerifiedPurchase — je Eintrag EIN
       gekauftes Produkt, dessen Kennung in `.id` steht. Kein
       verschachteltes `products`; siehe store.d.ts, VerifiedPurchase. */
    for (const kauf of ((beleg && beleg.collection) || [])) {
      const p = this.produkt(kauf.id);
      if (!p) continue;

      /* Der Schlüssel muss über Neustarts hinweg derselbe bleiben,
         sonst greift das Gedächtnis nicht. `transactionId` leistet
         das; der Rückfall setzt sich aus zwei ebenfalls festen
         Werten zusammen. */
      const schluessel = kauf.transactionId ||
        ((kauf.purchaseId || kauf.id) + ':' + (kauf.purchaseDate || 0));
      if (meta.vorgaenge && meta.vorgaenge.includes(schluessel)) continue;

      meta.vorgaenge = (meta.vorgaenge || []).concat(schluessel);
      /* Nur die letzten fünfzig behalten — die Liste liegt im
         Spielstand und soll nicht unbegrenzt wachsen. */
      if (meta.vorgaenge.length > 50) meta.vorgaenge = meta.vorgaenge.slice(-50);
      if (this._gutschrift) this._gutschrift(p);
      const warte = this._offen.get(p.id);
      if (warte) { this._offen.delete(p.id); warte({ ok: true, produkt: p }); }
    }
  },

  _alleOffenen(grund, text) {
    for (const [, warte] of this._offen) warte({ ok: false, grund, text });
    this._offen.clear();
  },

  /* Kauf anstoßen. Gibt IMMER ein Ergebnisobjekt zurück, nie eine
     Ausnahme — der Aufrufer steht mitten in der Oberfläche.

     { ok: true,  produkt }              Kauf durch, Gutschrift erfolgt
     { ok: false, grund: 'gesperrt' }    kein Plugin / Flag aus
     { ok: false, grund: 'unbekannt' }   Produktkennung existiert nicht
     { ok: false, grund: 'abbruch' }     Nutzer hat abgebrochen
     { ok: false, grund: 'offen' }       haengt in Pruefung, Ausgang offen
     { ok: false, grund: 'fehler', text } Store meldet einen Fehler

     Aufgelöst wird ERST, wenn der Vorgang bestätigt ist. Ein Kauf
     kann Sekunden dauern (Passwortabfrage, langsames Netz) oder in
     Prüfung hängen; wer sofort auflöst, schreibt zu früh gut. */
  async kaufen(id) {
    const p = this.produkt(id);
    if (!p) return { ok: false, grund: 'unbekannt' };

    /* Testbetrieb vor der Sperre: Der Aufrufer bekommt ein normales
       Erfolgsergebnis und schreibt gut, als wäre bezahlt worden. */
    if (this.testet()) return { ok: true, produkt: p, test: true };
    if (!this.verfuegbar()) return { ok: false, grund: 'gesperrt' };

    try {
      const CP = window.CdvPurchase;
      const plattform = this._istIOS() ? CP.Platform.APPLE_APPSTORE : CP.Platform.GOOGLE_PLAY;
      const prod = CP.store.get(id, plattform);
      const angebot = prod && prod.getOffer && prod.getOffer();
      if (!angebot) return { ok: false, grund: 'fehler', text: 'Produkt nicht im Store' };

      /* Wartezeit begrenzt. Ein Kauf kann in Pruefung haengen bleiben —
         Familienfreigabe, langsame Bank —, und dann kommt WEDER
         verified NOCH ein Fehler. Ohne Frist wartet der Aufrufer
         ewig und der Spieler bekommt nie eine Rueckmeldung. Die
         Gutschrift geht dadurch nicht verloren: Sie laeuft ueber den
         Rueckruf, auch Minuten spaeter oder beim naechsten Start. */
      let frist;
      const ergebnis = new Promise(resolve => {
        this._offen.set(id, resolve);
        frist = setTimeout(() => {
          if (this._offen.get(id) === resolve) {
            this._offen.delete(id);
            resolve({ ok: false, grund: 'offen' });
          }
        }, 90000);
      }).then(r => { clearTimeout(frist); return r; });
      const fehler = await angebot.order();
      /* order() liefert im Fehlerfall ein Fehlerobjekt zurück, sonst
         undefined. Der Erfolg kommt über verified(), nicht hier. */
      if (fehler) {
        this._offen.delete(id);
        const abbruch = CP.ErrorCode && fehler.code === CP.ErrorCode.PAYMENT_CANCELLED;
        return { ok: false, grund: abbruch ? 'abbruch' : 'fehler', text: fehler.message };
      }
      return await ergebnis;
    } catch (e) {
      this._offen.delete(id);
      return { ok: false, grund: 'fehler', text: (e && e.message) || 'unbekannt' };
    }
  },

  /* Frühere Käufe zurückholen. Auf iOS Pflicht: Apple lehnt Apps mit
     nicht-verbrauchbaren Käufen ohne sichtbaren "Wiederherstellen"-Weg
     ab. Splitter sind verbrauchbar und dadurch nicht betroffen, das
     Starterpaket schon. */
  async wiederherstellen() {
    if (!this.verfuegbar()) return { ok: false, grund: 'gesperrt' };
    try {
      await window.CdvPurchase.store.restorePurchases();
      return { ok: true };
    } catch (e) {
      return { ok: false, grund: 'fehler', text: (e && e.message) || 'unbekannt' };
    }
  },
};
