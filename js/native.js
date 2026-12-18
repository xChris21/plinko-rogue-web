/* ============================================================
   Plinko Rogue · Brücke zu den nativen Plugins
   ------------------------------------------------------------
   Kapselt alles, was im Browser anders funktioniert als in der
   App. Jede Funktion hier hat einen Browser-Weg und einen
   Capacitor-Weg und entscheidet selbst, welcher greift — der
   Spielcode ruft nur noch NATIVE.* auf und muss nichts wissen.

   Derzeit ist das nur die Haptik. Datei-Sichern und Teilen lagen
   ebenfalls hier, solange es die Highlight-Aufnahme gab.
   ============================================================ */
'use strict';

const NATIVE = {
  get plugins() {
    return (window.Capacitor && window.Capacitor.Plugins) || {};
  },

  /* --- Haptik ------------------------------------------------
     navigator.vibrate gibt es in der WKWebView von iOS nicht.
     Ohne diese Brücke bliebe das iPhone stumm, obwohl das
     Pausenmenü einen Schalter für Vibration anbietet.

     Das Web-API nimmt Millisekunden oder ein Muster; die
     iOS-Haptik kennt nur drei Stärken. Die Dauer wird deshalb auf
     die nächstliegende Stärke abgebildet. */
  vibrate(pattern) {
    const H = this.plugins.Haptics;
    if (!H) {
      if (navigator.vibrate) navigator.vibrate(pattern);
      return;
    }
    /* Bei einem Muster zählt die Gesamtdauer: ein dreiteiliges
       Muster ist im Spiel immer ein „großer" Moment. */
    const ms = Array.isArray(pattern)
      ? pattern.reduce((a, b) => a + b, 0)
      : pattern;
    if (ms >= 60) H.impact({ style: 'HEAVY' }).catch(() => {});
    else if (ms >= 20) H.impact({ style: 'MEDIUM' }).catch(() => {});
    else H.impact({ style: 'LIGHT' }).catch(() => {});
  },
};
