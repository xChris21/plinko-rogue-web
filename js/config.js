/* ============================================================
   Plinko Rogue · Build-Konfiguration
   ------------------------------------------------------------
   Zentrale Feature-Flags. In-App-Käufe sind aus; Werbung
   (AdMob) ist in der Handy-App an (siehe monetization).
   ============================================================ */
'use strict';

const CONFIG = {
  /* Anzeigename und Version. Muss zu android/app/build.gradle
     (versionName) und ios/App/App/Info.plist (CFBundleShortVersionString)
     passen. */
  appName: 'Plinko Rogue',
  appId: 'com.plinkorogue.game',
  version: '1.0.0',

  /* localStorage-Präfix. NICHT mehr ändern, sonst verlieren
     bestehende Spieler ihren Fortschritt. */
  storagePrefix: 'plr_',

  /* --- Monetarisierung -------------------------------------
     false = Auslieferungszustand: Premium-Bereich im Shop ist
     ausgeblendet, Kapsel-Hüllen werden stattdessen über
     Seelenglut am Altar freigeschaltet, und der frühere
     "Werbung schauen"-Knopf ist ein kostenloser Schmiede-Bonus
     mit Abklingzeit.

     Der Kaufweg ist FERTIG gebaut — Plugin eingebunden,
     js/commerce.js wickelt ihn vollstaendig ab. `iap: true`
     schaltet ihn scharf, sonst nichts.

     Erst umlegen, wenn die fuenf Produkte in Play Console UND
     App Store Connect angelegt und aktiv sind. Ein Flag auf
     true ohne die Produkte ergibt eine App, die einen Kauf
     anbietet, der ins Leere laeuft — beide Stores lehnen das
     ab. Anleitung: store/STORE_SETUP.md.

     Werbung (AdMob) ist gebaut: js/ads.js, nur in der Handy-App
     (am PC und im Browser fehlt das Plugin, dann ist sie aus).
     Belohnte Videos an Schmiede-Bonus und Rettung, Zwischenwerbung
     beim Neustart nach Game over. Pflichten vor der Einreichung:
     store/MONETIZATION.md. */
  monetization: {
    iap: false,
    ads: true,

    /* Testanzeigen von Google statt echter. MUSS waehrend der
       Entwicklung an bleiben: Wer eigene echte Anzeigen ansieht oder
       antippt, riskiert die Sperre des AdMob-Kontos. Vor der
       Einreichung auf false — `npm run check:release` haelt sonst an. */
    adsTest: true,

    /* NUR ZUM TESTEN. Ist das an, schreibt ein Tipp auf ein Paket die
       Waehrung sofort gut — ohne Bezahlung, ohne Store, ohne Beleg.
       Gedacht, um Shop, Kisten und Angebote durchspielen zu koennen,
       solange die Store-Produkte noch nicht angelegt sind.

       MUSS VOR DER EINREICHUNG AUF false. Bleibt es an, verschenkt die
       App ihre Hartwaehrung an jeden. `npm run check:release` schlaegt
       deshalb fehl, solange es true ist — die Freigabe-Pruefliste haelt
       dich also auf, auch wenn du es hier vergisst. */
    testGutschrift: false,
  },

  /* Sprachen. Reihenfolge = Reihenfolge im Sprachmenü.
     Eine neue Sprache braucht nur locales/<code>.js plus einen
     Eintrag hier und ein <script>-Tag in index.html. */
  languages: [
    { code: 'de', name: 'Deutsch' },
    { code: 'en', name: 'English' },
    { code: 'es', name: 'Español' },
    { code: 'fr', name: 'Français' },
  ],
  fallbackLanguage: 'en',

  /* Endgegner-Welle: danach ist der Run gewonnen, Endlos ist optional. */
  winWave: 16,
};

/* Läuft die App nativ in einer Capacitor-Hülle? */
CONFIG.isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
CONFIG.platform = (window.Capacitor && window.Capacitor.getPlatform) ? window.Capacitor.getPlatform() : 'web';
/* Steam-Fassung: Die Electron-Hülle (desktop/preload.js) stellt
   window.PLINKO_DESKTOP bereit. Plattform "desktop" heißt: Spiel ist
   gekauft, keine Handy-In-App-Käufe, Fenster lässt sich beenden und auf Vollbild schalten. */
if (window.PLINKO_DESKTOP) CONFIG.platform = 'desktop';
