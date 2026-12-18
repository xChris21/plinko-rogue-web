/* ============================================================
   Plinko Rogue · Werbung (AdMob, nur Handy-App)
   ------------------------------------------------------------
   Kapselt @capacitor-community/admob. Das Spiel ruft nur
   WERBUNG.* auf und muss nichts vom Plugin wissen.

   Was laeuft:
   - Belohnte Videos an den zwei Stellen, die vorher nur einen
     Countdown zeigten: Schmiede-Bonus (+Gold) und Rettung im
     Game over (+3 Kugeln). Die Belohnung gibt es NUR nach dem
     Ereignis "Rewarded" — nicht nach Ablauf eines Zaehlers, nicht
     beim Schliessen. Bricht der Spieler ab, gibt es nichts und
     der Knopf bleibt nutzbar.
   - Zwischenwerbung beim Neustart nach einem Game over, hoechstens
     jeden ZWISCHEN_JE-ten Neustart und nie oefter als alle
     ZWISCHEN_ABSTAND_MS. Nicht, wenn im selben Lauf schon ein
     belohntes Video lief.

   Kein Plugin (Browser, PC, Steam) oder ads aus: WERBUNG.aktiv()
   ist false und das Spiel verhaelt sich wie vorher.

   Laedt eine Anzeige nicht (offline, keine Fuellung — vor der
   Store-Verknuepfung ist 0 % Fuellrate normal), liefert belohnt()
   'keine'. Das Spiel gibt die Belohnung dann ohne Video, damit
   niemand fuer ein leeres Werbenetz bestraft wird.

   Einwilligung: Vor der ersten Anzeige laeuft Googles UMP. Im EWR
   zeigt es die in AdMob angelegte Einwilligungs-Nachricht. Auf iOS
   folgt danach Apples Tracking-Dialog (ATT). Ob der Spieler seine
   Wahl spaeter aendern muss koennen, meldet datenschutzNoetig() —
   dann steht in den Einstellungen ein Knopf dafuer.
   ============================================================ */
'use strict';

const WERBUNG = (() => {
  /* In AdMob angelegt (Konto pub-2569961182313277). */
  const IDS = {
    android: {
      app: 'ca-app-pub-2569961182313277~2899844976',
      bonus: 'ca-app-pub-2569961182313277/7708997724',
      rettung: 'ca-app-pub-2569961182313277/6395916053',
      zwischen: 'ca-app-pub-2569961182313277/9577447316',
    },
    ios: {
      app: 'ca-app-pub-2569961182313277~1364236170',
      bonus: 'ca-app-pub-2569961182313277/2839126062',
      rettung: 'ca-app-pub-2569961182313277/9212962729',
      zwischen: 'ca-app-pub-2569961182313277/8091452740',
    },
  };
  const ZWISCHEN_JE = 3;
  const ZWISCHEN_ABSTAND_MS = 3 * 60 * 1000;

  let gestartet = null;          // Promise des Starts
  let darf = false;              // UMP: canRequestAds
  let datenschutz = false;       // UMP: privacyOptionsRequirementStatus REQUIRED
  let neustarts = 0;
  let letzteZwischen = 0;
  let belohntImLauf = false;

  const plugin = () => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AdMob) || null;
  const plattform = () => (window.Capacitor && window.Capacitor.getPlatform) ? window.Capacitor.getPlatform() : 'web';
  const ids = () => IDS[plattform()] || null;
  const test = () => !!CONFIG.monetization.adsTest;

  function aktiv() {
    return !!CONFIG.monetization.ads && !CONFIG.pc && !!plugin() && !!ids();
  }

  async function start() {
    if (!aktiv()) return false;
    if (gestartet) return gestartet;
    gestartet = (async () => {
      const A = plugin();
      try {
        let info = await A.requestConsentInfo({});
        if (info && info.isConsentFormAvailable && info.status === 'REQUIRED') {
          info = await A.showConsentForm();
        }
        darf = !!(info && info.canRequestAds);
        datenschutz = !!(info && info.privacyOptionsRequirementStatus === 'REQUIRED');
        if (darf && plattform() === 'ios') {
          const st = await A.trackingAuthorizationStatus().catch(() => null);
          if (st && st.status === 'notDetermined') await A.requestTrackingAuthorization().catch(() => {});
        }
      } catch (e) {
        /* UMP wirft z. B., solange in AdMob keine Einwilligungs-Nachricht
           fuer die App veroeffentlicht ist. */
        darf = false;
      }
      /* Testanzeigen sind keine echte Werbung und brauchen keine
         Einwilligung — ohne das zeigte die Test-APK vor dem Anlegen der
         UMP-Nachricht gar nichts. Echte Anzeigen bleiben streng. */
      if (!darf && test()) darf = true;
      if (darf) {
        try { await A.initialize({ initializeForTesting: test() }); } catch (e) { darf = false; }
      }
      return darf;
    })();
    return gestartet;
  }

  /* art: 'bonus' | 'rettung'. Ergebnis:
     'belohnt'  Video bis zur Belohnung geschaut
     'abbruch'  Video geschlossen, bevor die Belohnung kam
     'keine'    keine Anzeige verfuegbar (offline, keine Fuellung,
                keine Einwilligung) — das Spiel gibt dann ohne Video */
  async function belohnt(art) {
    if (!(await start())) return 'keine';
    const A = plugin();
    const hs = [];
    try {
      let bekommen = false;
      hs.push(await A.addListener('onRewardedVideoAdReward', () => { bekommen = true; }));
      await A.prepareRewardVideoAd({ adId: ids()[art], isTesting: test() });
      await A.showRewardVideoAd();
      /* showRewardVideoAd() kehrt nach dem Schliessen zurueck; das
         Belohnungs-Ereignis kann knapp davor oder danach eintreffen. */
      await new Promise(r => setTimeout(r, 300));
      if (bekommen) belohntImLauf = true;
      return bekommen ? 'belohnt' : 'abbruch';
    } catch (e) {
      return 'keine';
    } finally {
      for (const h of hs) { try { await h.remove(); } catch (e) { /* egal */ } }
    }
  }

  /* Beim Neustart nach einem Game over. Gibt erst zurueck, wenn die
     Anzeige geschlossen ist (oder keine kam). */
  async function zwischen() {
    const vorher = belohntImLauf;
    belohntImLauf = false;
    if (!aktiv()) return false;
    neustarts++;
    if (vorher || neustarts % ZWISCHEN_JE !== 0) return false;
    if (Date.now() - letzteZwischen < ZWISCHEN_ABSTAND_MS) return false;
    if (!(await start())) return false;
    const A = plugin();
    try {
      await A.prepareInterstitial({ adId: ids().zwischen, isTesting: test() });
      await A.showInterstitial();
      letzteZwischen = Date.now();
      return true;
    } catch (e) {
      return false;
    }
  }

  function datenschutzNoetig() { return aktiv() && datenschutz; }
  async function datenschutzZeigen() {
    if (!aktiv()) return;
    try {
      await plugin().showPrivacyOptionsForm();
      const info = await plugin().requestConsentInfo({});
      darf = !!(info && info.canRequestAds);
    } catch (e) { /* Formular nicht verfuegbar */ }
  }

  /* Nur fuer tools/smoke.mjs. */
  function _zuruecksetzen() {
    gestartet = null; darf = false; datenschutz = false;
    neustarts = 0; letzteZwischen = 0; belohntImLauf = false;
  }

  return { IDS, ZWISCHEN_JE, aktiv, start, belohnt, zwischen, datenschutzNoetig, datenschutzZeigen, _zuruecksetzen };
})();
