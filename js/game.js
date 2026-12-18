"use strict";
/* ============================================================
   Plinko Rogue · Roguelike Forge
   ------------------------------------------------------------
   Spiellogik, Physik und Rendering. Sichtbare Texte kommen
   ausschliesslich ueber t()/td() aus js/i18n.js — keine
   Zeichenketten fuer Spieler direkt in dieser Datei.
   ============================================================ */
const W = 420;                 // logische Breite
let H = 640;                   // logische Höhe (aus Viewport)
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const stage = document.getElementById('stage');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- State ---------- */
const S = {
  mode:'title',            // title | play | draft | place | dead | ad
  wave:1, gold:0,
  capacity:4, ballsLeft:4, dropCd:0,
  pool:0, poolPop:0, slow:0,
  relics:[], relicSlots:5, rerollCost:15, shopBonusUsed:false, returnToShop:false, shopTab:'kaufen',
  artEd:{}, artState:{},      // Edition und mitwachsender Zaehler je Artefakt
  items:[], shopUse:[],       // Verbrauchsgegenstaende: Hand und Angebot
  shopArt:[], shopPins:[], forgeHits:0, flash:0,
  skins:['plasma'], skin:'plasma', pass:false, starterBought:false,
  ballBuys:0, phoenixUsed:false, firstSlamDone:false,
  daily:false, quench:0, endless:false, sogT:0,
  bossImpactMult:1, heavyStacks:0,
  combo:0, comboTimer:0, maxCombo:0, totalDmg:0,
  rescueUsed:false,
  shake:0, aimX:W/2, aiming:false,
  placing:null, placeGhost:null,
  /* Schritt der gefuehrten Anleitung, -1 = aus. */
  ob:-1,
  time:0, muted:false,
};
let balls=[], pegs=[], parts=[], floats=[], anims=[], bgMotes=[];
let boss=null, ballId=0;

/* ---------- Persistenz (localStorage mit Fallback) ---------- */
const store={
  get(k){ try{ const v=localStorage.getItem(CONFIG.storagePrefix+k); return v?JSON.parse(v):null; }catch(e){ return null; } },
  set(k,v){ try{ localStorage.setItem(CONFIG.storagePrefix+k,JSON.stringify(v)); }catch(e){} },
  del(k){ try{ localStorage.removeItem(CONFIG.storagePrefix+k); }catch(e){} }
};
let meta=Object.assign(
  /* shard = Hartwaehrung. Sie liegt schon im Spielstand, damit Anzeige und
     Preise gebaut werden koennen; GEKAUFT werden kann sie erst mit einem
     IAP-Plugin und angelegten Store-Produkten (siehe store/MONETIZATION.md
     und CONFIG.monetization.iap). */
  {skins:['plasma'],skin:'plasma',pass:false,starter:false,pity:0,soul:0,shard:0,tut:false,best:0,vol:75,shakeAmt:100,flashAmt:100,vib:true,
   angebot:null,erstAngebot:false,angebotTag:null,
   slamfx:'stern',pinset:'stahl',slams:['stern'],pinsets:['stahl'],
   /* Kennungen abgeschlossener Kaufvorgaenge. Verhindert, dass ein
      erneut ausgelieferter Vorgang ein zweites Mal gutschreibt. */
   vorgaenge:[],
   altar:{gold:0,ball:0,slot:0,disc:0}},
  store.get('meta')||{});
/* Jede Stufe am Altar braucht hier einen Standardwert. Fehlt einer,
   rechnet renderAltar() mit undefined weiter, der Preis wird NaN und
   der Kauf zieht NaN von der Seelenglut ab — der Spielstand waere
   unbrauchbar. Beim Ergaenzen einer neuen Stufe in ALTAR also immer
   auch hier eintragen. */
meta.altar=Object.assign({gold:0,ball:0,slot:0,disc:0,zins:0,soul2:0,skins:0},meta.altar);
meta.stats=Object.assign({runs:0,wins:0,bestSlam:0,slams:0,ballsDropped:0,pegsPlaced:0,mythFound:0,dailies:0,maxCombo:0,masterworks:0,artSeen:[]},meta.stats||{});
meta.achUnlocked=meta.achUnlocked||[];
function saveMeta(){
  meta.skins=S.skins; meta.skin=S.skin; meta.pass=S.pass; meta.starter=S.starterBought;
  meta.slams=S.slams; meta.slamfx=S.slamfx; meta.pinsets=S.pinsets; meta.pinset=S.pinset;
  store.set('meta',meta);
}
function applyMeta(){
  music.on=meta.music!==false;
  S.skins=meta.skins.slice(); S.skin=meta.skin;
  /* Vorgabewerte fuer Spielstaende, die vor den beiden neuen
     Warengruppen angelegt wurden. */
  S.slams=(meta.slams||['stern']).slice(); S.slamfx=meta.slamfx||'stern';
  S.pinsets=(meta.pinsets||['stahl']).slice(); S.pinset=meta.pinset||'stahl';
  S.pass=meta.pass; S.starterBought=meta.starter;
  if(S.pass) document.getElementById('passBadge').style.display='';
}
function saveRun(){
  if(S.daily) return;
  store.set('run',{wave:S.wave,gold:S.gold,relics:S.relics.slice(),relicSlots:S.relicSlots,
    artEd:Object.assign({},S.artEd), artState:Object.assign({},S.artState),
    items:S.items.slice(),
    capacity:S.capacity,ballBuys:S.ballBuys,endless:S.endless,brett:S.brett,
    akt:S.akt||0,aktRegel:S.aktRegel||null,legiert:legiertePaare().map(p=>p.slice()),
    /* y0 zusaetzlich zu y: die gezeichnete Lage haengt an der Bretthoehe
       beim Speichern — Gegenstand auf der Hand, anderes Geraet. Der
       Anteil y0 tut das nicht und wird deshalb beim Laden bevorzugt.
       Vier Nachkommastellen, gerundet waere er wertlos. */
    pegs:pegs.map(p=>({x:Math.round(p.wx!==undefined?p.wx:p.x),y:Math.round(p.y),y0:+p.y0.toFixed(4),type:p.type,ed:p.ed||0}))});
}
function clearRun(){ store.del('run'); }
function resumeRun(){
  const r=store.get('run'); if(!r) return false;
  restartBase();
  S.gold=r.gold; S.relics=r.relics.slice(); S.relicSlots=r.relicSlots;
  S.artEd=Object.assign({},r.artEd||{}); S.artState=Object.assign({},r.artState||{});
  S.items=(r.items||[]).slice();
  S.capacity=r.capacity; S.ballBuys=r.ballBuys; S.endless=!!r.endless;
  S.brett=r.brett||'gitter';
  S.akt=r.akt||0; S.aktRegel=r.aktRegel||null;
  S.legiert=(r.legiert||[]).map(p=>p.slice());
  /* Spielstaende aus einer Fassung vor dem 26.08.2026 kennen kein y0, und
     ihr y stammt aus dem damals rund 14 % zu grossen Spielfeld — gegen das
     heutige Feld gerechnet ergaebe es Anteile ueber 1, also Pins unter dem
     Boden. Der Bezug kommt deshalb aus dem Spielstand selbst: dem tiefsten
     Pin darin. So bleibt das gebaute Brett in seinen Verhaeltnissen
     erhalten, statt unten zusammengedrueckt zu werden. */
  const altBoden=r.pegs.some(p=>p.y0===undefined)
    ? Math.max(playBottom(), ...r.pegs.map(p=>p.y)) : 0;
  pegs=r.pegs.map(p=>makePeg(p.x,p.y,p.type,p.ed,
    p.y0!==undefined ? p.y0
      : (altBoden>BAND_OBEN ? (p.y-BAND_OBEN)/(altBoden-BAND_OBEN) : 0)));
  boardEinpassen();
  renderRelics(); renderItems(); startWave(r.wave);
  return true;
}

/* ---------- Board-Themes (wechseln alle 3 Wellen) ---------- */
const THEMES=[
  {key:'theme.0', sky:['#121826','#0d1119','#0a0d13'], sp1:'#1c2434', sp2:'#2a2018',
   bossHi:'#ff6a3a', bossA:'#3a2a22', bossB:'#241a16', bossC:'#12100e', seam:'#ffcf5c', seamF:'#ff4d2e00'},
  {key:'theme.1', sky:['#150a2e','#0c0620','#070313'], sp1:'#2a1650', sp2:'#0e3a4a',
   bossHi:'#ff3df0', bossA:'#2c1450', bossB:'#1a0c33', bossC:'#0d0620', seam:'#ff3df0', seamF:'#00e5ff00'},
  {key:'theme.2', sky:['#0d1f18','#091712','#06100c'], sp1:'#14301f', sp2:'#2c2a14',
   bossHi:'#9dff6c', bossA:'#243522', bossB:'#182415', bossC:'#0c130b', seam:'#d8ffb0', seamF:'#4dcf6c00'},
  {key:'theme.3', sky:['#10102a','#0a0a1c','#060612'], sp1:'#262650', sp2:'#3a1420',
   bossHi:'#ff4d4d', bossA:'#2a2038', bossB:'#1a1426', bossC:'#0d0a14', seam:'#ffe14d', seamF:'#ff4d4d00'},
];
function themeOf(){ return THEMES[Math.floor((S.wave-1)/3)%THEMES.length]; }

/* ---------- Boss-Modifikatoren ("Blinds") ---------- */
const MODS=[
  {id:'zaeh'}, {id:'kalt'}, {id:'dieb'}, {id:'nebel'}, {id:'wut'}, {id:'stoer'},
];
function modName(id){ return t('mod.'+id+'.n'); }
/* Der Elite-Boss traegt zwei Modifikatoren — S.mod und S.mod2. */
function hatMod(id){ return S.mod===id||S.mod2===id; }
function istElite(w){
  return S.endless&&w>CONFIG.winWave&&(w-CONFIG.winWave)%AKT_LAENGE===0;
}
const ELITE_HP = 1.5;
function modDesc(id){ return t('mod.'+id+'.d'); }

/* ---------- Akte im Endlos ----------
   Gemeldet: "irgendwann kann man nichts mehr machen" — jenseits der
   Siegwelle sah jede Welle aus wie die davor. Jetzt zaehlt das Endlos in
   Akten zu zehn Wellen (Akt I = 17-26, Akt II = 27-36 ...). Jeder Akt
   zieht eine Regel, die fuer alle seine Wellen gilt, und nie zweimal
   dieselbe hintereinander. Der Pool ist vom Inhaber gewaehlt.
   Dazu darf je Akt ein Pin enger stehen (MIN_PEG_DIST - 1 je Akt):
   PEG_R 9 + BALL_R 7 heisst, bei 36 bleiben 18 Punkte Luecke, bei 33
   noch 15 — eine Kugel (14) passt gerade noch durch. Darunter blieben
   Kugeln haengen, deshalb endet das Schrumpfen dort. */
const AKT_LAENGE = 10;
const AKT_REGELN = ['schwere', 'wind', 'wander', 'steuer'];
const AKT_SCHWERE = 1.25;   // Schwerkraft x1,25: weniger Treffer je Kugel
const AKT_WIND = 110;       // Punkte/s² seitlich
const AKT_WANDER = 10;      // Ausschlag der Spezial-Pins in Punkten
const AKT_ENGER_MAX = 3;    // 36 -> 33, siehe oben
function aktVon(w){
  return (S.endless&&w>CONFIG.winWave) ? Math.floor((w-CONFIG.winWave-1)/AKT_LAENGE)+1 : 0;
}
function aktRegel(){ return S.akt>0 ? S.aktRegel : null; }
function minPegDist(){ return MIN_PEG_DIST-Math.min(AKT_ENGER_MAX, S.akt||0); }
/* Endlos-Relikte, die an der Pin-Art haengen. */
function reliktPinFaktor(p){
  let f=1;
  if(has('kettenbrecher')) f*= p.type==='ember'?2 : p.type==='bumper'?0 : 1;
  if(has('nullpunkt')) f*= p.type==='std'?2 : .5;
  return f;
}
function aktPinFaktor(p){
  if(aktRegel()!=='steuer') return 1;
  return p.type==='std' ? .5 : 1.5;
}
function roemisch(n){
  const z=[[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']]; let r='';
  for(const [w,c] of z) while(n>=w){ r+=c; n-=w; }
  return r;
}
/* Feste Schluessel statt 'akt.'+id: tools/check findet so jeden Text. */
const AKT_TEXT = {
  schwere: ['akt.schwere.n', 'akt.schwere.d'], wind:   ['akt.wind.n', 'akt.wind.d'],
  wander:  ['akt.wander.n', 'akt.wander.d'],   steuer: ['akt.steuer.n', 'akt.steuer.d'],
};
function aktName(id){ return t(AKT_TEXT[id][0]); }
function aktDesc(id){ return t(AKT_TEXT[id][1]); }
/* Wanderpins: nur waehrend gespielt wird. Die Grundlage merkt sich p.wx,
   damit Setzen, Speichern und der Platzcache ein ruhiges Brett sehen. */
function pinsWandern(){
  for(const p of pegs){
    if(p.type==='std') continue;
    if(p.wx===undefined) p.wx=p.x;
    p.x=Math.max(24,Math.min(W-24,p.wx+AKT_WANDER*Math.sin(S.time*.8+p.phase)));
  }
}
function pinsZurueck(){
  for(const p of pegs) if(p.wx!==undefined){ p.x=p.wx; delete p.wx; }
}
/* Beim Wellenstart: Akt bestimmen, bei einem neuen Akt die Regel ziehen.
   Gibt true zurueck, wenn ein Akt beginnt. */
function aktPruefen(w){
  const akt=aktVon(w);
  if(akt===S.akt) return false;
  S.akt=akt;
  if(!akt){ S.aktRegel=null; return false; }
  const pool=AKT_REGELN.filter(r=>r!==S.aktRegel);
  S.aktRegel=pool[Math.floor(rng()*pool.length)];
  spotCache.key='';
  return true;
}

/* ---------- Meta-Progression: Schmiede-Altar ---------- */
/* Permanente Meta-Upgrades. Namen/Beschreibungen liegen unter
   altar.<id>.n / altar.<id>.d in den Sprachdateien.
   "skins" ersetzt die frueheren Kapsel-Kaeufe: Kugel-Huellen werden
   jetzt ueber Seelenglut freigeschaltet statt ueber Echtgeld. */
/* Preise auf ein Fünftel der ursprünglichen Werte gesenkt. Vorher kostete
   der volle Ausbau 2.845 Seelenglut — bei 3 bis 5 je Lauf über 500 Runs,
   obwohl das Spiel den Altar zum Gewinnen praktisch braucht. Jetzt ist
   die erste Stufe nach dem ersten Lauf drin, ein spürbarer Grundstock
   (Gold 2, Kugel 1, Slot 1) nach rund acht Läufen. */
const ALTAR=[
  {id:'gold',  icon:'💰', ico:'ico_coins',    max:5, cost:l=>[6,12,24,40,65][l]},
  {id:'ball',  icon:'◉',  ico:'ball_plasma',  max:2, cost:l=>[32,80][l]},
  {id:'slot',  icon:'🗝', ico:'ico_key',      max:2, cost:l=>[40,90][l]},
  {id:'disc',  icon:'🏷', ico:'ico_tag',      max:3, cost:l=>[24,48,80][l]},
  {id:'zins',  icon:'🏦', ico:'ico_interest', max:2, cost:l=>[20,50][l]},
  {id:'soul2', icon:'💠', ico:'ico_gem',      max:2, cost:l=>[36,84][l]},
];
/* ---------- Shop (frueher "Altar") ----------------------------------
   Vier Reiter: Aufwertungen, Huellen, Kisten, Splitter.

   Zwei Waehrungen mit klaren Rollen:
     Seelenglut (meta.soul)  — wird erspielt, kauft Aufwertungen.
     Splitter   (meta.shard) — wird mit Echtgeld gekauft, kauft Kisten
                               und Huellen.

   Jede Aufwertung ist AUCH mit Splittern zu haben, und Splitter sind
   auch mit Seelenglut zu bekommen — dann aber zu einem Kurs, der weh
   tut. So bleibt alles ohne Zahlung erreichbar, nur eben langsam.

   Huellen gibt es NICHT fuer Seelenglut. Sie sind reine Kosmetik und
   der einzige Grund, eine Kiste zu oeffnen; waeren sie erspielbar,
   haette die Kiste keinen Zweck. */

/* Kurs Seelenglut -> Splitter. Bewusst unfreundlich: Er ist der Notweg
   fuer Spieler, die nichts zahlen wollen, kein zweiter Hauptweg. */
const SOUL_JE_SPLITTER = 6;

/* ---------- Angebote ----------
   Ein Angebot lebt 24 Stunden und wird gezogen, sobald das alte
   abgelaufen ist. Es liegt in meta, damit es einen App-Neustart
   ueberlebt — ein Angebot, das beim Neustart wechselt, laedt zum
   Wuerfeln ein, bis das beste dasteht.

   Das ERSTE Angebot ist gesondert: Es erscheint einmalig beim ersten
   Start nach der Anleitung und ist das guenstigste. */
/* Der Vorteil ist ZUSAETZLICHE Ware, kein gesenkter Preis. Preise sind
   Store-Produkte mit festen Preispunkten — die App kann sie nicht
   herunterrechnen. Ein "-20%"-Schild an einem unveraenderten Preis waere
   schlicht gelogen; "+20% Splitter" ist wahr und im Spiel einloesbar. */
const ANGEBOTE=[
  {id:'start',  produkt:'starter_pack',  bonus:50, einmalig:true},
  {id:'klein',  produkt:'shards_small',  bonus:20},
  {id:'mittel', produkt:'shards_medium', bonus:25},
  {id:'gross',  produkt:'shards_large',  bonus:30},
];
const ANGEBOT_DAUER = 24*60*60*1000;
/* Wieviel Ware das Produkt gerade bringt — mit laufendem Angebot mehr.
   Eine Stelle, damit Anzeige und Gutschrift nie auseinanderlaufen. */
function angebotMenge(p,ang){
  if(!p) return 0;
  const b=(ang&&ang.produkt===p.id)?ang.bonus:0;
  return Math.round(p.shard*(1+b/100));
}
function angebotAktuell(){
  const a=meta.angebot;
  /* Ein gekauftes Angebot ist verbraucht. Vorher stand es bis zum
     Ablauf der 24 Stunden weiter da — man sah einen Rabatt, den man
     schon eingeloest hatte, und haette ihn ein zweites Mal gekauft. */
  if(a&&a.gekauft) return null;
  if(a&&a.bis>Date.now()) return ANGEBOTE.find(x=>x.id===a.id)||null;
  return null;
}
/* Angebot als verbraucht kennzeichnen. Nicht loeschen: angebotZiehen()
   wuerde sonst sofort ein neues wuerfeln und der Rabatt waere endlos. */
function angebotVerbraucht(){
  if(meta.angebot){ meta.angebot.gekauft=true; saveMeta(); }
}
function angebotZiehen(){
  if(angebotAktuell()) return;
  const wahl=ANGEBOTE.filter(a=>!a.einmalig);
  const a=wahl[Math.floor(Math.random()*wahl.length)];
  meta.angebot={id:a.id, bis:Date.now()+ANGEBOT_DAUER};
  saveMeta();
}
/* Verbleibende Zeit als "5h 12m" — ohne Sekunden, die nur flackern. */
function angebotRest(){
  const ms=Math.max(0,(meta.angebot?meta.angebot.bis:0)-Date.now());
  const h=Math.floor(ms/3600000), m=Math.floor(ms%3600000/60000);
  return h?h+'h '+m+'m':m+'m';
}
/* Hat der Spieler heute schon ein Angebot gesehen?
   KALENDERTAG, nicht "24 Stunden seit dem letzten Mal": Wer abends spielt,
   bekaeme es sonst jeden Tag ein paar Minuten spaeter und irgendwann gar
   nicht mehr. todayStr() ist dasselbe, mit dem der Daily-Run rechnet. */
function angebotHeuteGezeigt(){ return meta.angebotTag===todayStr(); }
function angebotHeuteStempeln(){ meta.angebotTag=todayStr(); saveMeta(); }

/* Einmaliges Erstangebot nach der Anleitung. Es erscheint genau einmal;
   danach uebernehmen die taeglichen Angebote. */
function erstAngebotZeigen(){
  if(!COMMERCE.verfuegbar()&&!COMMERCE.testet()) return false;
  if(meta.erstAngebot||!meta.tut) return false;
  meta.erstAngebot=true; angebotHeuteStempeln();
  const a=ANGEBOTE.find(x=>x.id==='start');
  const p=COMMERCE.produkt(a.produkt);
  if(!p) return false;
  const c=document.getElementById('premContent');
  c.innerHTML='<div class="angebotBadge">+'+a.bonus+'%</div>'+
    '<div style="margin-bottom:10px">'+ico('ico_bag',44)+'</div>'+
    '<h2 class="ovh" style="color:var(--gold)">'+t('shop2.erst.t')+'</h2>'+
    '<p class="desc">'+td('shop2.erst.d',{n:I18N.n(angebotMenge(p,a))})+'</p>'+
    '<button class="btn" id="pBuy">'+t('shop2.holen',{preis:COMMERCE.preisText(p.id)})+'</button>'+
    '<button class="btn ghost" id="pCancel">'+t('common.close')+'</button>';
  show('ovPrem');
  document.getElementById('pCancel').onclick=()=>hide('ovPrem');
  document.getElementById('pBuy').onclick=()=>{ hide('ovPrem'); echtgeldKauf(a.produkt); };
  return true;
}
/* Was eine Aufwertung in Splittern kostet, wenn man die Seelenglut
   ueberspringt. Etwas guenstiger als der Kurs oben — sonst waere der
   Umweg ueber die Umtauschtheke immer besser als der direkte Kauf. */
function splitterPreis(soulKosten){ return Math.max(10, Math.round(soulKosten*SOUL_JE_SPLITTER*0.8)); }
/* Huellenpreise nach Seltenheit. Nur in Splittern. */
const HUELLE_PREIS = [220, 480, 950];

/* ---------- Zwei weitere Warengruppen ----------
   Aus dem Gespraech: Ausser Huellen sollen der EINSCHLAG UNTEN und das
   AUSSEHEN DER PINS verkauft werden. Brett-Themen ausdruecklich nicht.

   Beides ist rein kosmetisch — wie die Huellen. Ein Kauf, der das Spiel
   leichter macht, haengt die eingemessene Balance aus. */

/* Der Slam ist der lauteste Moment im Spiel und sah bisher fuer jeden
   gleich aus. `key` ist das 24x24-Sprite, `c` faerbt den Funkenkranz,
   `form` gibt ihm eine Gestalt aus PARTIKEL_FORM. */
const SLAMS = [
  {id:'stern',    preis:0,   key:'fx_slam',          c:'#ffcf5c', form:'strich'},
  {id:'ring',     preis:260, key:'fx_slam_ring',     c:'#9de0ff', form:'ring'},
  {id:'blitz',    preis:340, key:'fx_slam_blitz',    c:'#fff08c', form:'strich'},
  {id:'kreuz',    preis:420, key:'fx_slam_kreuz',    c:'#e0b0ff', form:'kreuz'},
  {id:'splitter', preis:520, key:'fx_slam_splitter', c:'#ff9d5c', form:'raute'},
];
function slamAktuell(){ return SLAMS.find(x=>x.id===S.slamfx)||SLAMS[0]; }

/* Pin-Saetze tauschen NUR den Ring der Pins. Fassung, Typ-Glyphe und
   Schatten bleiben — ob ein Pin ein Bumper oder ein Gold-Pin ist, ist
   Spielinformation und darf von einem kosmetischen Kauf nicht verdeckt
   werden. Die Sprites entstehen in tools/make_icons.py aus genau dieser
   Regel, die Lesbarkeit haengt also nicht an Sorgfalt. */
const PINSETS = [
  {id:'stahl',     preis:0,   probe:'peg_gold'},
  {id:'kupfer',    preis:240, probe:'peg_kupfer_gold'},
  {id:'obsidian',  preis:320, probe:'peg_obsidian_gold'},
  {id:'kristall',  preis:400, probe:'peg_kristall_gold'},
  {id:'giftgruen', preis:400, probe:'peg_giftgruen_gold'},
];
/* Sprite-Schluessel eines Pins unter dem getragenen Satz. "stahl" ist die
   Vorgabe und traegt keinen Praefix — das sind die Sprites, die es schon
   immer gab. */
function pegKey(typ){
  return (S.pinset&&S.pinset!=='stahl') ? 'peg_'+S.pinset+'_'+typ : 'peg_'+typ;
}
/* Eine Kiste. Der Preis liegt bewusst unter der billigsten Huelle:
   Ziehen soll sich guenstiger anfuehlen als kaufen — die Kiste kann
   aber auch ein Duplikat bringen. */
const KISTE_PREIS = 150;
/* Was das Entfernen eines Pins kostet. Stand an vier Stellen als nackte
   15 im Code — Knopftext, Sperre, Abbuchung und Erstattung. Vier Zahlen,
   die auseinanderlaufen koennen, ohne dass es auffaellt.
   Der Preis WAECHST NICHT. Der Eindruck, er tue es, kommt vom Knopf
   daneben: Der Neuwurf beginnt ebenfalls bei 15 und steigt um 10 je
   Nutzung. */
const PIN_WEG_KOSTEN = 15;
/* Ziehungswahrscheinlichkeiten. Sie stehen im Spiel sichtbar, weil
   Google Play und Apple das BEIDE verlangen — ohne Angabe wird die App
   abgelehnt. Die Zahlen hier sind die einzige Quelle: Der Text im Shop
   wird daraus erzeugt, damit Anzeige und Ziehung nie auseinanderlaufen. */
const KISTE_CHANCEN = [0.60, 0.30, 0.10];
const KISTE_PITY = 10;   // spaetestens der 10. Zug ist legendaer

let altarTab='auf';

function altarWaehrung(){
  document.getElementById('altarWallet').innerHTML=
    '<span class="wsoul">'+ico('ico_gem',12)+' '+I18N.n(meta.soul)+'</span>'+
    '<span class="wshard">'+ico('ico_shard',12)+' '+I18N.n(meta.shard||0)+'</span>';
}

function renderAltar(){
  altarWaehrung();
  const tabs={auf:'tabAuf',huellen:'tabHuellen',einschlag:'tabEinschlag',
              pins:'tabPins',kisten:'tabKisten',splitter:'tabSplitter'};
  for(const [k,id] of Object.entries(tabs)){
    const b=document.getElementById(id);
    b.textContent=t('shop2.tab.'+k);
    b.classList.toggle('on',altarTab===k);
    b.onclick=()=>{ altarTab=k; renderAltar(); };
  }
  const l=document.getElementById('altarBody'); l.innerHTML='';
  const fuss=document.getElementById('altarFuss'); fuss.innerHTML='';
  if(altarTab==='auf')      altarAufwertungen(l);
  if(altarTab==='huellen')  altarHuellen(l);
  if(altarTab==='einschlag') warenReihe(l,SLAMS,'slams','slamfx',
                               x=>ico(x.key,26), x=>t('slam.'+x.id));
  if(altarTab==='pins')     warenReihe(l,PINSETS,'pinsets','pinset',
                               x=>ico(x.probe,22), x=>t('pinset.'+x.id));
  if(altarTab==='kisten')   altarKisten(l,fuss);
  if(altarTab==='splitter') altarSplitter(l,fuss);
}

function altarAufwertungen(l){
  for(const u of ALTAR){
    const lvl=meta.altar[u.id]||0, maxed=lvl>=u.max;
    const kosten=maxed?0:u.cost(lvl);
    const sp=maxed?0:splitterPreis(kosten);
    const el=document.createElement('button');
    el.className='card'+(maxed?' sold':(meta.soul<kosten?' cant':''));
    el.innerHTML='<span class="aicon">'+(ico(u.ico,24)||u.icon)+'</span>'+
      '<span style="flex:1;min-width:0"><span class="cname">'+t('altar.'+u.id+'.n')+
        (u.max>1?' '+lvl+'/'+u.max:(maxed?' ✓':''))+'</span>'+
      '<span class="cdesc">'+td('altar.'+u.id+'.d')+'</span></span>'+
      '<span class="price">'+(maxed?t('common.max'):I18N.n(kosten)+' '+ico('ico_gem',10))+'</span>';
    el.onclick=()=>{
      if(maxed) return;
      if(meta.soul<kosten){ toast(t('shop2.zuwenigSoul')); return; }
      meta.soul-=kosten; altarStufe(u);
    };
    /* Zweiter Weg auf derselben Karte, wie das Veredeln in der Schmiede:
       dieselbe Stufe sofort gegen Splitter. */
    if(!maxed){
      const up=document.createElement('span');
      up.className='ocup'+((meta.shard||0)<sp?' zu':'');
      up.innerHTML=ico('ico_shard',10)+' '+I18N.n(sp);
      up.onclick=(e)=>{
        e.stopPropagation();
        if((meta.shard||0)<sp){ toast(t('shop2.zuwenigShard')); return; }
        meta.shard-=sp; altarStufe(u);
      };
      el.appendChild(up);
    }
    l.appendChild(el);
  }
}
function altarStufe(u){
  meta.altar[u.id]=(meta.altar[u.id]||0)+1; saveMeta();
  sfx.gold(); buzz(15); renderAltar(); updateTitleTiles();
  toast(t('altar.upgraded',{name:t('altar.'+u.id+'.n')}));
}

/* Der Huellen-Reiter zeigt dasselbe Raster wie die Garderobe.
   Vorher war jede Huelle eine vollbreite Karte mit Symbol, Namen,
   Wirkungstext und Preis. Bei achtzehn war das schon lang; bei fuenfzig
   waere es eine Liste ueber acht Bildschirme, durch die niemand
   scrollt. Alles, was auf der Karte stand, steht ohnehin in der
   Vorschau — die Karte war nur noch eine sehr lange Zwischenstufe. */
function altarHuellen(l){
  skinRaster(l,true);
}

/* Eine Warengruppe als Kartenliste: Slam-Effekte, Pin-Saetze.
   Jede hat einen EIGENEN REITER. Erst standen beide unter den fuenfzig
   Huellen im selben Reiter — die Huellen gingen dort unter, man scrollte
   an ihnen vorbei und sah weder Namen noch Preise.

   Anders als die Huellen sind das eine Handvoll, deshalb Karten mit
   sichtbarem Preis statt eines Rasters — und gekauft wird direkt, wie
   bei den Boni. KEINE VORSCHAU: Ein Slam-Effekt zeigt sich erst beim
   Einschlag, ein Pin-Satz auf dem ganzen Brett; beide liessen sich in
   einem 200x260-Fenster nicht ehrlich zeigen.
   `feldBesitz` und `feldGetragen` sind die Namen in S — ueber S, nicht
   ueber meta: saveMeta() schreibt von S nach meta und wuerde jede
   Zuweisung an meta sofort ueberschreiben. */
function warenReihe(l, liste, feldBesitz, feldGetragen, symbol, name){
  for(const w of liste){
    const hat=w.preis===0||S[feldBesitz].includes(w.id);
    const an=S[feldGetragen]===w.id;
    const el=document.createElement('button');
    el.className='card ware'+(an?' sold':(hat?'':((meta.shard||0)<w.preis?' cant':'')));
    el.innerHTML='<span class="aicon">'+symbol(w)+'</span>'+
      '<span style="flex:1;min-width:0"><span class="cname">'+name(w)+'</span></span>'+
      '<span class="price">'+(an?t('shop2.getragen')
        :(hat?t('shop2.besitzt'):I18N.n(w.preis)+' '+ico('ico_shard',10)))+'</span>';
    const anlegen=()=>{
      S[feldGetragen]=w.id; saveMeta(); sfx.gold(); renderAltar();
      toast(t('shop2.angelegt',{name:name(w)}));
    };
    el.onclick=()=>{
      if(an) return;
      if(hat){ anlegen(); return; }
      if((meta.shard||0)<w.preis){ toast(t('shop2.zuwenigShard')); return; }
      /* Dieselbe Rueckfrage wie bei den Huellen — hier war der Fehltipp
         sogar wahrscheinlicher, weil die Karte direkt kaufte. */
      kaufFrage(name(w),w.preis,symbol(w),()=>{
        meta.shard-=w.preis; S[feldBesitz].push(w.id);
        sfx.win(); buzz([20,40]); updateTitleTiles();
        anlegen();
      });
    };
    l.appendChild(el);
  }
}

function altarKisten(l,fuss){
  const offen=SKINS.filter(s=>!meta.skins.includes(s.id)).length;
  const el=document.createElement('button');
  el.className='card r2'+((meta.shard||0)<KISTE_PREIS?' cant':'');
  /* Der Name steht als UEBERSCHRIFT ueber der Karte, nicht darin. In der
     Karte teilen sich Symbol, Name, zwei Preise und das Info-Zeichen die
     Breite — "SCHMIEDE-KISTE" brach dort auf mehrere Zeilen um, in
     Franzoesisch noch schlimmer. Ueber der Karte hat er die volle Breite.
     Ohne Beschreibungssatz: Er sagte "eine zufaellige Huelle, die dir noch
     fehlt" und stand damit dreimal auf demselben Bildschirm. */
  const titel=document.createElement('p');
  titel.className='shoplbl';
  titel.textContent=t('shop2.kiste.n');
  l.appendChild(titel);
  el.innerHTML='<span class="aicon">'+ico('capsule_closed',28)+'</span>'+
    '<span style="flex:1;min-width:0"></span>'+
    '<span class="price">'+I18N.n(KISTE_PREIS)+' '+ico('ico_shard',10)+'</span>';
  el.onclick=()=>{
    if(offen===0){ toast(t('shop2.alleHuellen')); return; }
    if((meta.shard||0)<KISTE_PREIS){ toast(t('shop2.zuwenigShard')); return; }
    meta.shard-=KISTE_PREIS; saveMeta(); kisteOeffnen();
  };
  /* Zweiter Kaufweg auf derselben Karte, wie bei den Boni: dieselbe Kiste
     gegen Seelenglut. Der Kurs ist der der Umtauschtheke — sonst waere es
     billiger, erst zu tauschen und dann zu kaufen. */
  const soulPreis=KISTE_PREIS*SOUL_JE_SPLITTER;
  const up=document.createElement('span');
  up.className='ocup'+(meta.soul<soulPreis?' zu':'');
  up.innerHTML=ico('ico_gem',10)+' '+I18N.n(soulPreis);
  up.onclick=(e)=>{
    e.stopPropagation();
    if(offen===0){ toast(t('shop2.alleHuellen')); return; }
    if(meta.soul<soulPreis){ toast(t('shop2.zuwenigSoul')); return; }
    meta.soul-=soulPreis; saveMeta(); kisteOeffnen();
  };
  el.appendChild(up);
  l.appendChild(el);
  /* Ziehungswahrscheinlichkeiten hinter ein "i", nicht dauerhaft im
     Reiter. Google Play und Apple verlangen, dass die Angabe in der App
     ERREICHBAR ist — nicht, dass sie staendig dasteht. Der Text wird aus
     KISTE_CHANCEN erzeugt, damit er nicht irgendwann etwas anderes
     behauptet als die Ziehung tut. */
  const info=document.createElement('button');
  info.className='obinfo'; info.textContent='i';
  info.setAttribute('aria-label',t('shop2.chancen'));
  info.onclick=(e)=>{
    e.stopPropagation();
    const chancen=KISTE_CHANCEN.map((c,i)=>t('rar.'+i)+' '+Math.round(c*100)+'%').join(' · ');
    toast(t('shop2.chancen')+'<br>'+chancen+'<br>'+t('shop2.pity',{n:KISTE_PITY}));
  };
  el.appendChild(info);

  /* Unter der Karte lag bisher NICHTS — 380 Punkte leerer Bildschirm,
     ausgerechnet im Reiter mit der staerksten Sogwirkung. Dabei liegen
     die drei Dinge, die zum Weiterziehen bewegen, alle schon im
     Spielstand und wurden nur nicht gezeigt:
       1. wie weit die Sammlung ist,
       2. wie nah der garantierte legendaere Zug ist,
       3. was ueberhaupt drin sein kann.
     Der Pity-Zaehler ist der wichtigste davon: Ohne ihn zieht man ins
     Blaue, mit ihm sieht man das Ziel naeherkommen. */
  const rest=KISTE_PITY-(meta.pity||0);

  const stand=document.createElement('p');
  stand.className='shoplbl kistenstand';
  stand.innerHTML=t('shop2.sammlung')+' <b>'+(SKINS.length-offen)+' / '+SKINS.length+'</b>';
  l.appendChild(stand);

  /* Fortschrittsbalken bis zum garantierten legendaeren Zug. */
  const pity=document.createElement('div');
  pity.className='kistenpity';
  pity.innerHTML='<span>'+td('shop2.pityRest',{n:rest})+'</span>'+
    '<div class="pitybar"><div style="width:'+
      Math.round((meta.pity||0)/KISTE_PITY*100)+'%"></div></div>';
  l.appendChild(pity);

  fuss.textContent=t('shop2.offen',{n:offen});
}

function altarSplitter(l,fuss){
  /* OHNE ZAHLUNGSWEG KEINE EUROPREISE.
     Der Reiter zeigte Pakete zu 0,99 bis 19,99 € und darunter "Kaeufe
     sind in dieser Fassung noch nicht freigeschaltet" — waehrend die
     Freigabeunterlagen "keine In-App-Kaeufe" angeben. Ein Pruefer sieht
     beides und hat recht, wenn er nachfragt. Solange COMMERCE keinen
     Kauf durchfuehren kann, gibt es hier nur die Umtauschtheke; die
     laeuft ausschliesslich ueber erspielte Seelenglut. */
  if(!COMMERCE.verfuegbar()&&!COMMERCE.testet()){
    umtauschTheke(l);
    fuss.textContent=t('shop2.keinKauf');
    return;
  }
  angebotZiehen();
  const ang=angebotAktuell();
  if(ang){
    const p=COMMERCE.produkt(ang.produkt);
    if(p){
      const el=document.createElement('button');
      el.className='card r2 angebot';
      el.innerHTML='<span class="angebotBadge">+'+ang.bonus+'%</span>'+
        '<span class="aicon">'+ico('ico_shard',26)+'</span>'+
        '<span style="flex:1;min-width:0"><span class="cname">'+t('shop2.angebot')+'</span>'+
        '<span class="cdesc">'+td('shop2.paket.d',{n:I18N.n(angebotMenge(p,ang))})+' · '+
          t('shop2.laeuftAb',{zeit:angebotRest()})+'</span></span>'+
        '<span class="price">'+COMMERCE.preisText(p.id)+'</span>';
      el.onclick=()=>echtgeldKauf(p.id);
      l.appendChild(el);
    }
  }
  /* Welches Paket gibt am meisten fuers Geld? Berechnet, nicht von Hand
     ausgezeichnet — sonst zeigt die Marke irgendwann auf das falsche.
     Der Starter faellt raus: Er ist einmalig und damit kein Paket, mit
     dem man dauerhaft nachkauft. */
  /* Wieviel Splitter je Geldeinheit. UEBER COMMERCE, nicht ueber die
     Tabelle: Der Store rechnet Preispunkte je Land eigen um, und
     "je Euro" waere in der Schweiz oder in Polen falsch — die Zahl
     davor ebenso. */
  const jeEuro=(p)=>p.shard/(COMMERCE.preisZahl(p.id)||1);
  const dauerhaft=COMMERCE.produkte.filter(p=>!p.einmalig);
  const bestes=dauerhaft.reduce((a,b)=>jeEuro(b)>jeEuro(a)?b:a,dauerhaft[0]);

  for(const p of COMMERCE.produkte){
    if(p.einmalig&&meta.starter) continue;
    const el=document.createElement('button');
    el.className='card'+(p.bonus?' r1':'')+(p===bestes?' r2':'');
    /* Der Beschreibungssatz stand fuenfmal untereinander und sagte
       jedesmal dasselbe wie der Name daneben ("550 Splitter" / "550
       Splitter fuer dein Konto"). An seiner Stelle steht jetzt, was man
       ohne Taschenrechner nicht sieht: wieviel Splitter der Euro bringt.
       Der Bonus ist von einem Kleintext zu einer Marke geworden — er ist
       das Kaufargument und war fast unsichtbar. */
    const marken=(p.einmalig?'<span class="rtag r2">'+t('shop2.einmalig')+'</span> ':'')
      +(p.bonus?'<span class="rtag r1">+'+p.bonus+'%</span> ':'')
      +(p===bestes?'<span class="rtag r3">'+t('shop2.bestes')+'</span>':'');
    el.innerHTML='<span class="aicon">'+ico('ico_shard',26)+'</span>'+
      '<span style="flex:1;min-width:0"><span class="cname">'+
        (p.einmalig?t('shop2.starter.n'):I18N.n(p.shard)+' '+t('shop2.splitter'))+'</span>'+
      '<span class="cdesc">'+marken+'<br>'+
        td('shop2.jeEuro',{n:Math.round(jeEuro(p)),w:COMMERCE.waehrung(p.id)})+'</span></span>'+
      '<span class="price">'+COMMERCE.preisText(p.id)+'</span>';
    el.onclick=()=>echtgeldKauf(p.id);
    l.appendChild(el);
  }
  umtauschTheke(l);

  /* Apple lehnt Apps mit nicht-verbrauchbaren Kaeufen ohne sichtbaren
     Weg zum Wiederherstellen ab — das Starterpaket ist einer.

     Die Bedingung ist bewusst das FLAG und nicht COMMERCE.verfuegbar():
     verfuegbar() wird erst wahr, wenn der Store geantwortet hat. Wer
     den Shop direkt nach dem Start oeffnet, saehe den Knopf sonst
     nicht — und ein Pruefer bei Apple, der ihn nicht findet, lehnt ab.
     Ist der Store noch nicht so weit, sagt der Knopf das eben.
     Ohne Kaeufe im Build gibt es nichts wiederherzustellen. */
  if(CONFIG.monetization.iap){
    const wh=document.createElement('button');
    wh.className='btn ghost';
    wh.textContent=t('shop2.wiederher');
    wh.onclick=kaeufeWiederherstellen;
    l.appendChild(wh);
  }

  if(!COMMERCE.verfuegbar()) fuss.textContent=t('shop2.keinKauf');
}

/* Umtausch fuer alle, die nicht zahlen wollen. Bewusst schlechter
   Kurs — ein Notweg, kein zweiter Hauptweg. Herausgezogen, weil er der
   EINZIGE Inhalt des Reiters ist, solange Kaeufe aus sind. */
function umtauschTheke(l){
  const menge=50, kosten=menge*SOUL_JE_SPLITTER;
  const um=document.createElement('button');
  um.className='card use'+(meta.soul<kosten?' cant':'');
  um.innerHTML='<span class="aicon">'+ico('ico_gem',26)+'</span>'+
    '<span style="flex:1;min-width:0"><span class="cname">'+t('shop2.umtausch.n')+'</span>'+
    '<span class="cdesc">'+td('shop2.umtausch.d',{n:menge,soul:I18N.n(kosten)})+'</span></span>'+
    '<span class="price">'+I18N.n(kosten)+' '+ico('ico_gem',10)+'</span>';
  um.onclick=()=>{
    if(meta.soul<kosten){ toast(t('shop2.zuwenigSoul')); return; }
    meta.soul-=kosten; meta.shard=(meta.shard||0)+menge; saveMeta();
    sfx.coin3(); buzz(15); renderAltar(); updateTitleTiles();
    toast(t('shop2.umgetauscht',{n:menge}));
  };
  l.appendChild(um);
}

/* Ein bestaetigtes Produkt gutschreiben. EINE Stelle, und zwar die,
   die COMMERCE selbst ruft — sowohl fuer einen gerade getaetigten Kauf
   als auch fuer einen Vorgang, der ohne laufenden Kauf hereinkommt:
   ein Nachzuegler aus einem Absturz, ein wiederhergestellter Kauf, ein
   Kauf, der beim Store in Pruefung hing. Alle drei Wege muessen
   gutschreiben, und keiner darf es doppelt tun — dagegen fuehrt
   COMMERCE ein Gedaechtnis der Vorgangskennungen. */
function shardsGutschreiben(p, test){
  /* Dieselbe Rechnung wie in der Anzeige — sonst verspricht die Karte
     mehr, als das Konto bekommt. */
  const ang=angebotAktuell();
  const menge=angebotMenge(p,ang);
  meta.shard=(meta.shard||0)+menge;
  if(p.einmalig) meta.starter=true;
  /* Wurde das Angebot eingeloest, ist es weg — sonst stuende der
     Rabatt bis zum Ablauf weiter im Reiter. */
  if(ang&&ang.produkt===p.id) angebotVerbraucht();
  saveMeta(); sfx.win(); buzz([20,40,60]);
  renderAltar(); updateTitleTiles();
  /* Im Testbetrieb ausdruecklich sagen, dass nichts bezahlt wurde —
     sonst haelt man beim Durchspielen einen echten Kauf fuer erfolgt. */
  toast(t('shop2.erhalten',{n:I18N.n(menge)})+(test?' ('+t('shop2.testKauf')+')':''));
}

/* Echtgeldkauf anstossen. Die Gutschrift macht COMMERCE ueber den
   Rueckruf oben — hier bleiben nur die Fehlerwege. */
async function echtgeldKauf(id){
  const erg=await COMMERCE.kaufen(id);
  /* Im Testbetrieb gibt es keinen Vorgang und damit keinen Rueckruf. */
  if(erg.ok&&erg.test){ shardsGutschreiben(erg.produkt,true); return; }
  if(erg.ok) return;                       // echte Gutschrift lief ueber den Rueckruf
  if(erg.grund==='abbruch') return;
  if(erg.grund==='offen'){ toast(t('shop2.kaufOffen')); return; }
  toast(t(erg.grund==='gesperrt'?'shop2.keinKauf':'shop2.kaufFehler'));
}

/* Frueher gekauftes zurueckholen. Apple verlangt einen sichtbaren Weg
   dafuer, sobald es nicht-verbrauchbare Kaeufe gibt — das Starterpaket
   ist einer. */
async function kaeufeWiederherstellen(){
  toast(t('shop2.stelltWieder'));
  const erg=await COMMERCE.wiederherstellen();
  if(!erg.ok) toast(t(erg.grund==='gesperrt'?'shop2.keinKauf':'shop2.kaufFehler'));
  else renderAltar();
}

/* ---------- Daily Challenge (Seed) ---------- */
let rng=Math.random;
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function strHash(s){let h=7;for(const c of s)h=(h*31+c.charCodeAt(0))|0;return h}
function todayStr(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
/* Beschriftet die vier Kacheln im Titelbildschirm: Seelenglut am Altar,
   heutiger Daily-Stand, beste Welle, aktives Sprachkürzel. Alles an
   einer Stelle, damit keine Kachel veraltete Werte zeigt. */
function updateTitleTiles(){
  document.getElementById('twSoulVal').textContent=I18N.n(meta.soul);
  document.getElementById('twShardVal').textContent=I18N.n(meta.shard||0);
  const heute=meta.daily&&meta.daily.date===todayStr();
  document.getElementById('dailyTval').textContent=heute?('✓ '+meta.daily.wave):'–';
  document.getElementById('bestTval').textContent=meta.best?('W'+meta.best):'–';
  /* Flagge statt Kuerzel. Der Wert darunter bleibt leer — der Sprachname
     stuende doppelt, sobald die Flagge ihn schon sagt. */
  document.getElementById('langFlag').innerHTML=ico('flag_'+I18N.lang,22)||'🌐';
  document.getElementById('langTval').textContent='';
}
function startDaily(){
  if(meta.daily&&meta.daily.date===todayStr()){
    toast(t('daily.already',{wave:meta.daily.wave}));
    return;
  }
  rng=mulberry32(strHash(todayStr()));
  meta.stats.runs++; meta.stats.dailies++;
  restartBase(); S.daily=true; clearRun();
  renderRelics(); generateBoard();
  hide('ovTitle'); startWave(1);
  toast(t('daily.start'));
}

/* ---------- Tutorial ---------- */

const BOSS_COUNT=12;   // Namen: boss.1 .. boss.12 in den Sprachdateien
const PENTA=[392,440,523,587,659,784,880,1047,1175,1319,1568,1760,2093];

/* ---------- Audio ---------- */
let AC=null, master=null, musicGain=null, sfxGain=null;
const music={on:true,next:0,step:0};
function initAudio(){
  if(AC) return;
  try{
    /* iOS: WebAudio laeuft in WKWebView sonst als "playback" — es
       ignoriert den Stummschalter und beendet die Musik, die der Spieler
       nebenher hoert. "ambient" verhaelt sich wie ein Gelegenheitsspiel
       soll: still bei Stummschalter, mischt sich unter fremde Musik. */
    if(navigator.audioSession) navigator.audioSession.type='ambient';
    AC=new (window.AudioContext||window.webkitAudioContext)();
    const comp=AC.createDynamicsCompressor();
    comp.threshold.value=-18; comp.ratio.value=4;
    comp.connect(AC.destination);
    master=AC.createGain(); master.gain.value=(meta.vol??75)/100; master.connect(comp);
    musicGain=AC.createGain(); musicGain.connect(master);
    sfxGain=AC.createGain(); sfxGain.connect(master);
    audioPegel();
    music.next=AC.currentTime;
    setInterval(musicTick,80);
  }catch(e){}
}
/* Chiptune-Hook: 140 BPM, synkopierte Lead + Groove-Bass + Drums.
   A/B-Songstruktur (A A B A), Tempo & Intensität steigen mit Welle/Fieber. */
const NT={'0':0,A2:110,C3:130.81,D3:146.83,E3:164.81,F3:174.61,G3:196,A3:220,B3:246.94,
  C4:261.63,D4:293.66,E4:329.63,F4:349.23,G4:392,A4:440,B4:493.88,
  C5:523.25,D5:587.33,E5:659.25,F5:698.46,G5:783.99,A5:880};
const LEAD_A=['A4','0','A4','C5','E5','0','C5','A4','B4','0','G4','B4','D5','0','B4','0'];
const LEAD_B=['C5','0','C5','E5','G5','0','E5','C5','A4','B4','C5','D5','E5','0','D5','B4'];
const BASS=['A2','A2','A2','E3','F3','F3','C3','C3','G3','G3','G3','D3','A2','A2','E3','E3'];
const SONG=[LEAD_A,LEAD_A,LEAD_B,LEAD_A];   // Songform
function mtone(f,dur,type,vol,when,detune,duty){
  if(!AC||S.muted||!f) return;
  const o=AC.createOscillator(),g=AC.createGain();
  o.type=type; o.frequency.value=f; if(detune)o.detune.value=detune;
  g.gain.setValueAtTime(0,when);
  g.gain.linearRampToValueAtTime(vol,when+.006);
  g.gain.exponentialRampToValueAtTime(.0001,when+dur);
  o.connect(g); g.connect(musicGain);
  o.start(when); o.stop(when+dur+.02);
}
function mnoise(dur,vol,when,hp){
  if(!AC||S.muted) return;
  const n=Math.max(1,Math.floor(AC.sampleRate*dur)),buf=AC.createBuffer(1,n,AC.sampleRate),d=buf.getChannelData(0);
  for(let i=0;i<n;i++) d[i]=(Math.random()*2-1)*Math.exp(-i/n*(hp>7000?20:9));
  const src=AC.createBufferSource(); src.buffer=buf;
  const f=AC.createBiquadFilter(); f.type='highpass'; f.frequency.value=hp||6000;
  const g=AC.createGain(); g.gain.value=vol;
  src.connect(f); f.connect(g); g.connect(musicGain); src.start(when);
}
function musicTick(){
  if(!AC) return;
  /* PC: Musik auch im Hauptmenue, wie man es von PC-Spielen kennt. Am
     Handy bleibt das Menue still (Ton erst nach dem ersten Tippen). */
  const active=(S.mode==='play'||S.mode==='place'||S.mode==='shop'||S.mode==='waveintro'
    ||(CONFIG.pc&&S.mode==='title'));
  if(!active||S.muted||!music.on){ music.next=Math.max(music.next,AC.currentTime); return; }
  const t=AC.currentTime, ff=fever();
  while(music.next<t+.3){
    const bpm=140+Math.min(28,S.wave*2)+(ff?22:0);
    const dur=60/bpm/2;                       // Achtel
    const st=music.step++, s=st%16, w=music.next;
    const bar=Math.floor(st/16)%SONG.length;
    const lead=SONG[bar];
    const shop=(S.mode==='shop');
    // Lead (Square + verstimmter Tri-Layer)
    if(!shop||s%2===0){
      const ln=lead[s];
      if(ln&&ln!=='0'){
        mtone(NT[ln],dur*1.6,'square',ff?.11:.085,w,0,.35);
        mtone(NT[ln]*1.003,dur*1.6,'triangle',.035,w);
      }
    }
    // Bass: Saw + Tri
    const bn=BASS[s];
    mtone(NT[bn]/2,dur*1.1,'sawtooth',.085,w);
    mtone(NT[bn]/2,dur*1.1,'triangle',.05,w);
    // Drums
    if(!shop){
      if(s%4===0) mtone(70,.14,'sine',.28,w,-680);   // Kick
      if(s%4===2) mnoise(.15,ff?.1:.075,w,3000);     // Snare
      mnoise(.035,(s%2?.09:.13)*(ff?1.3:1),w,9000);  // Hi-Hat
    }
    music.next+=dur;
  }
}
/* Getrennte Regler fuer Musik und Effekte (PC-Einstellungen). Auf dem
   Handy gibt es nur den Gesamtregler; dort bleiben beide bei 100 %. */
function audioPegel(){
  if(!AC) return;
  master.gain.value=(meta.vol??75)/100;
  musicGain.gain.value=.5*(meta.volMusic??100)/100;
  sfxGain.gain.value=(meta.volSfx??100)/100;
}
function tone(f,dur=.16,type='triangle',vol=.4,slide=0){
  if(!AC||S.muted) return;
  const o=AC.createOscillator(), g=AC.createGain();
  o.type=type; o.frequency.value=f;
  if(slide) o.frequency.exponentialRampToValueAtTime(Math.max(30,f+slide),AC.currentTime+dur);
  g.gain.setValueAtTime(vol,AC.currentTime);
  g.gain.exponentialRampToValueAtTime(.0001,AC.currentTime+dur);
  o.connect(g); g.connect(sfxGain); o.start(); o.stop(AC.currentTime+dur+.02);
}
function noiseBurst(dur=.25,vol=.5,freq=800){
  if(!AC||S.muted) return;
  const n=AC.sampleRate*dur, buf=AC.createBuffer(1,n,AC.sampleRate), d=buf.getChannelData(0);
  for(let i=0;i<n;i++) d[i]=(Math.random()*2-1)*(1-i/n);
  const src=AC.createBufferSource(); src.buffer=buf;
  const f=AC.createBiquadFilter(); f.type='lowpass'; f.frequency.value=freq;
  const g=AC.createGain(); g.gain.value=vol;
  src.connect(f); f.connect(g); g.connect(sfxGain); src.start();
}
const sfx={
  plink(){ const i=Math.min(S.combo,PENTA.length-1); tone(PENTA[i],.15,'triangle',.35);
    const ps=(typeof skinOf==='function')?skinOf():null; if(ps&&ps.note) tone(ps.note*2,.06,'sine',.05);
    if(fever()) tone(PENTA[i]*2,.12,'sine',.15); },
  gold(){ tone(1319,.1,'sine',.3); setTimeout(()=>tone(1760,.14,'sine',.28),60); },
  boom(){ noiseBurst(.35,.55,600); tone(110,.3,'sine',.5,-70); },
  thud(){ tone(85,.22,'sine',.6,-45); noiseBurst(.12,.25,300); },
  split(){ tone(880,.08,'square',.18); tone(1175,.12,'square',.15); },
  mult(){ tone(660,.1,'sawtooth',.15); tone(990,.16,'sawtooth',.15); },
  win(){ [523,659,784,1047,1319,1568].forEach((f,i)=>setTimeout(()=>tone(f,.22,'triangle',.33),i*90)); },
  lose(){ [440,349,262,196].forEach((f,i)=>setTimeout(()=>tone(f,.32,'sine',.2),i*170)); },
  drop(){ tone(300,.07,'sine',.2,120); },
  wall(){ tone(240,.05,'sine',.1); },
  clang(){ noiseBurst(.18,.4,900); tone(220,.2,'square',.25,-80); },
  ice(){ tone(1568,.25,'sine',.2,-600); tone(2093,.18,'sine',.12,-800); },
  coin3(){ [1319,1568,2093].forEach((f,i)=>setTimeout(()=>tone(f,.12,'sine',.25),i*70)); },
  riser(){ [392,523,659,880,1175].forEach((f,i)=>setTimeout(()=>tone(f,.15,'triangle',.22),i*55)); },
  steal(){ tone(600,.3,'sawtooth',.2,-450); },
  rumble(){ tone(55,.6,'sine',.4,-15); noiseBurst(.5,.15,220); },
  slam(){ noiseBurst(.4,.7,420); tone(60,.45,'sine',.7,-25); setTimeout(()=>tone(392,.12,'triangle',.3),80); },
};
/* Haptisches Feedback. Läuft über NATIVE, weil navigator.vibrate in der
   WKWebView von iOS fehlt — dort greift das Haptics-Plugin. */
function buzz(ms){ if(!reduceMotion && meta.vib!==false) NATIVE.vibrate(ms); }

/* ---------- Resize ---------- */
/* Hoehe des HUD als CSS-Variable. Die Overlays liegen in #stage und
   ziehen sich damit ueber das HUD hinauf, statt darunter eingesperrt zu
   sein — sonst kostet jeder Punkt HUD jedem Overlay einen Punkt Hoehe. */
function hudHoehe(){
  const h=document.getElementById('app').getBoundingClientRect().height
         -document.getElementById('stage').getBoundingClientRect().height;
  document.documentElement.style.setProperty('--hud-h',Math.max(0,Math.round(h))+'px');
}
/* Logische Hoehe OHNE die Gegenstandsleiste. Die Leiste erscheint und
   verschwindet mitten im Lauf. pegBottom() rechnet mit dieser
   leistenfreien Hoehe, das Zeichnen mit der echten. */
let H_FREI = H;
function resize(){
  const r=stage.getBoundingClientRect();
  /* Auf dem PC vergroessert das Fenster die ganze Seite (Zoomfaktor in
     desktop/main.js), devicePixelRatio steigt mit. Renderqualitaet
     (PC-Einstellung) rechnet das Brett bei Bedarf kleiner und skaliert hoch. */
  const dpr=Math.min(devicePixelRatio||1,CONFIG.platform==='desktop'?3:2)*(CONFIG.pc?(meta.renderQ||1):1);
  cv.classList.toggle('grob',dpr<1.5&&CONFIG.pc&&(meta.renderQ||1)<1);
  cv.width=Math.round(r.width*dpr); cv.height=Math.round(r.height*dpr);
  H=Math.round(W*r.height/r.width);
  /* Frueher wurde die Leistenhoehe herausgerechnet, weil die Leiste
     kam und ging. Sie ist jetzt immer da — die Bretthoehe schwankt
     nicht mehr, und H_FREI ist schlicht H. */
  H_FREI=H;
  const s=cv.width/W;
  ctx.setTransform(s,0,0,s,0,0);
  ctx.imageSmoothingEnabled=false;
  /* Die HUD-Reihe hängt an der Fensterbreite — beim Drehen des Geräts
     oder in einem geteilten Bildschirm neu einpassen. */
  if(typeof hudEinpassen==='function') hudEinpassen();
  hudHoehe();
  boardEinpassen();
  if(typeof obAktiv==='function'&&obAktiv()){
    const sc=obSchritt();
    obLochSetzen(sc&&(sc.erlaubt==='zielen'||sc.erlaubt==='setzen'));
  }
}
addEventListener('resize',resize);
/* #stage aendert seine Hoehe nicht nur beim Drehen des Geraets: Das HUD
   erscheint beim Spielstart, die Gegenstandsleiste kommt und geht mit den
   Verbrauchsgegenstaenden. Ohne Beobachter blieb die Leinwand auf der
   Groesse vom TITELBILD stehen — gemessen wurde das Brett dadurch
   dauerhaft um 13,8 % gestaucht gezeichnet, mit Gegenstand um 21,9 %.
   Der Vergleich mit der letzten Groesse bricht jede Rueckkopplung ab:
   Aendert resize() die Hoehe nicht, feuert der Beobachter kein zweites
   Mal. */
if(typeof ResizeObserver==='function'){
  let vorher='';
  new ResizeObserver(es=>{
    const r=es[0].contentRect, k=Math.round(r.width)+'x'+Math.round(r.height);
    if(k===vorher) return;
    vorher=k; resize();
  }).observe(stage);
}

/* ---------- Board ---------- */
const PEG_R=9, BALL_R=7;
/* Mindestabstand zwischen zwei Pins beim Platzieren. Die Lupe leitet
   ihren Ausschnitt davon ab, damit sie den blockierenden Nachbarn
   auch wirklich zeigt. */
const MIN_PEG_DIST=36;
function bossTop(){ return H-82; }
function playBottom(){ return bossTop()-46; }
/* Oberkante des Spielfelds. Sie haengt nicht an der Hoehe — nur der
   Boden wandert, wenn die Gegenstandsleiste kommt oder geht. */
const BAND_OBEN=100;
/* Boden des Referenzbands: so tief reichte das Brett ohne Leiste. */
function pegBottom(){ return H_FREI-82-46; }
/* Hoehe des Spielfelds beim letzten Einpassen — nur die Baelle brauchen
   sie, um relativ mitzuwandern. */
let bandAlt=0;
/* y0 ist ein ANTEIL zwischen 0 und 1, kein Punktwert: 0 ist die
   Oberkante, 1 der Boden. Ein Absolutwert haette nur die
   Gegenstandsleiste ueberlebt — beim Wechsel vom Titelbild ins Spiel
   aendert sich die ganze Bretthoehe, und dann waeren Oberkante und Boden
   gemeinsam gewandert, ohne dass ein Faktor das gemerkt haette. */
function refY(y){ const s=playBottom()-BAND_OBEN; return s>0?(y-BAND_OBEN)/s:0; }
/* 0 bis 1, ohne Ausnahme: Der Anteil ist die einzige Quelle der Pin-Lage,
   ein Wert darueber setzte den Pin dauerhaft unter das Brett. */
function klemmAnteil(a){ return a>1?1:(a>0?a:0); }
/* Das Brett neu einpassen, nachdem sich die Bretthoehe geaendert hat —
   Gegenstandsleiste, Spielstart, Geraetedrehung. Pins werden immer aus
   ihrem Anteil neu gerechnet, deshalb driftet nichts, egal wie oft.
   Baelle wandern nur relativ mit, damit keiner in einem Pin landet. */
function boardEinpassen(){
  const s=playBottom()-BAND_OBEN;
  if(!(s>0)) return;
  for(const p of pegs) p.y=BAND_OBEN+p.y0*s;
  if(bandAlt>0&&Math.abs(s-bandAlt)>1e-6){
    const rel=s/bandAlt;
    for(const b of balls) if(b.y>BAND_OBEN) b.y=BAND_OBEN+(b.y-BAND_OBEN)*rel;
  }
  bandAlt=s;
}
/* y ist die gezeichnete Lage, y0 derselbe Ort als Anteil am Spielfeld.
   Beim Laden eines Spielstands kommt y0 direkt mit, sonst wird er aus y
   gerechnet. */
function makePeg(x,y,type,ed,y0){ return {x,y,y0:klemmAnteil(y0===undefined?refY(y):y0),type,ed:ed||0,r:PEG_R,cd:0,flash:0,phase:Math.random()*6.28,id:'p'+(Math.random().toString(36).slice(2))}; }
/* ---------- Startbretter ----------
   Bis zum 26.08.2026 gab es genau EINE Bauart: ein versetztes Gitter. Der
   Zufall verteilte nur die Loecher, nie die Form — jeder Lauf begann
   gleich. Jetzt wird eine von fuenf Bauarten gezogen.

   Sie unterscheiden sich im WEG der Kugel, nicht in der Staerke. Das ist
   die Bedingung, unter der sie ueberhaupt gehen duerfen: Die HP-Kurve ist
   auf einen Schadenswert geeicht, und ein Brett, das schwaecher anfaengt,
   entschiede den Lauf vor dem ersten Wurf. Jede Bauart ist deshalb mit
   `node tools/bretter.mjs` gegen das Gitter eingemessen; die gemessenen
   Werte stehen bei den Bauarten. Wer hier eine Zahl aendert, misst neu —
   und zwar gross: Bei 120 Kugeln x 4 Seeds wanderte das UNVERAENDERTE
   Gitter zwischen zwei Laeufen um 5 %, bei 500 x 14 noch um 3,4 %. Die
   Werte unten stammen aus 500 Kugeln x 20 Seeds.

   ZWEITE Bedingung, teuer gelernt: Kein Brett darf DICHTER stehen als das
   Gitter. Trichter und Streuung hatten Spaltenabstaende bis herunter auf
   47,6 px (Gitter: 68), Kammern dichte Bodenreihen. Gemessen passten auf
   430x932 dadurch nur 120 eigene Pins bei einer Grenze von 123 — das
   Brett war voll, bevor die Grenze ueberhaupt griff. Schaden laesst sich
   ueber LUECKEN nachsteuern, ohne die Abstaende anzutasten: Eine gefuellte
   Luecke bringt einen Pin und nimmt zugleich einen Setzplatz, die
   Kapazitaet bleibt also stehen.

   Gezogen wird aus rng(): Im Tageslauf ist rng aus dem Datum gesetzt, alle
   bekommen also dasselbe Brett und es bleibt nachvollziehbar. Im normalen
   Lauf ist rng Math.random, das Brett wechselt jedes Mal. */
/* Wo die oberste Pin-Reihe sitzt. Nicht zu verwechseln mit BAND_OBEN
   (100): Das ist die Oberkante des Spielfelds, an der die Pin-Anteile
   gemessen werden. Hier beginnen nur die erzeugten Reihen. */
const ERSTE_REIHE=110;

/* Eine Zeile Pins zwischen zwei Raendern. Der Wackel bleibt bei allen
   Bauarten gleich, sonst waere er ein zweiter Unterschied. */
function pinReihe(raus,y,links,rechts,schritt,versatz,luecke){
  const start=links+((versatz%schritt)+schritt)%schritt;
  for(let x=start;x<=rechts;x+=schritt){
    if(rng()<luecke) continue;
    raus.push({x:x+(rng()-.5)*10, y:y+(rng()-.5)*8});
  }
}

const BRETTER=[
  /* Gitter — die bisherige Bauart, Massstab fuer alle anderen.
     Gemessen: 43 Pins, 6,69 Treffer/Kugel, 29,8 Schaden/Kugel. */
  {id:'gitter', bau:(top,bot)=>{
    const raus=[], n=Math.max(5,Math.floor((bot-top)/58));
    for(let r=0;r<n;r++)
      pinReihe(raus, top+r*((bot-top)/(n-1)), 40, W-38, 68, (r%2)?34:0, .14);
    return raus;
  }},

  /* Trichter — die Reihen ruecken nach unten zusammen. Die Kugel wird zur
     Mitte gefuehrt, trifft dort dicht und schlaegt gebuendelt ein.
     Gemessen: 42 Pins, 6,13 Treffer, 30,2 Schaden — +1,4 %. */
  {id:'trichter', bau:(top,bot)=>{
    const raus=[], n=Math.max(5,Math.floor((bot-top)/50));
    for(let r=0;r<n;r++){
      const t=r/(n-1), halb=(W/2-40)*(1-.42*t);
      pinReihe(raus, top+r*((bot-top)/(n-1)), W/2-halb, W/2+halb,
               68*(1-.12*t), (r%2)?34:0, .05);
    }
    return raus;
  }},

  /* Streuung — genau andersherum als der Trichter: oben eng, unten weit.
     Der Fall beginnt gebuendelt und faechert sich zum Boden hin auf.
     Gemessen: 46 Pins, 6,71 Treffer, 30,9 Schaden — +3,7 %.
     Die Bauart war pro Pin zunaechst die schwaechste: Kugeln an den
     Raendern verfehlten die schmalen oberen Reihen ganz. Deshalb ist die
     Oberkante auf 72 % der Breite geweitet und es gibt kaum Luecken.

     REIHENABSTAND VON 49 AUF 53. Seit die Gegenstandsleiste dauerhaft
     zwei Plaetze reserviert, ist das Band 50 Punkte kuerzer — und weil
     die Reihenzahl je Bauart mit einem EIGENEN Teiler gerechnet wird,
     verloren die weiten Bretter eine Reihe und die dichten keine. Die
     Streuung stand danach 11 % ueber dem Gitter statt der erlaubten 5 %
     (npm run bretter). Die Lueckenwahrscheinlichkeit ging dabei von 0,03
     auf 0,09 — sie ist der feine Hebel, wo der Reihenabstand nur in
     ganzen Reihen springt. */
  {id:'streuung', bau:(top,bot)=>{
    const raus=[], n=Math.max(5,Math.floor((bot-top)/53));
    for(let r=0;r<n;r++){
      const t=r/(n-1), halb=(W/2-40)*(.72+.28*t);
      pinReihe(raus, top+r*((bot-top)/(n-1)), W/2-halb, W/2+halb,
               68*(.88+.12*t), (r%2)?34:0, .09);
    }
    return raus;
  }},

  /* Drift — jede Reihe ist gegen die vorige verschoben, das Brett hat eine
     Maserung. Die Kugel zieht auf eine Seite, statt zu pendeln. Die Richtung
     wird gezogen, sonst waere eine Seite immer im Vorteil.

     Gemessen: 42 Pins, 6,54 Treffer, 28,9 Schaden — -3,0 %.

     Die Namen kommen ohne deutsche Umlaute aus: Die Pixelschrift zeichnet
     akzentuierte Grossbuchstaben klein (LAUTSTaeRKE), und Brettnamen stehen
     in Grossbuchstaben. */
  {id:'drift', bau:(top,bot)=>{
    const raus=[], n=Math.max(5,Math.floor((bot-top)/58)), dir=rng()<.5?-1:1;
    for(let r=0;r<n;r++)
      pinReihe(raus, top+r*((bot-top)/(n-1)), 40, W-38, 68, dir*r*23, .10);
    return raus;
  }},

  /* Kammern — oben duenn, unten dicht. Ein langer freier Fall, dann ein
     Gewitter kurz ueber dem Boss. Kugeln kommen schnell unten an.
     Aus demselben Grund wie bei der Streuung nachgestellt — aber NICHT
     ueber den Reihenabstand: Zwischen 52 und 58 springt die Reihenzahl
     von fuenf auf vier, 41 Pins auf 36, und die Bauart fiel damit von
     +12 % auf -7 %. Es gibt dazwischen nichts. Der feine Hebel ist die
     Lueckenwahrscheinlichkeit der unteren Reihen: 0,05 auf 0,13 duennt
     sie aus, ohne eine ganze Reihe zu opfern. */
  {id:'kammern', bau:(top,bot)=>{
    const raus=[], mitte=top+(bot-top)*.48;
    const oben=Math.max(2,Math.round((mitte-top)/128));
    for(let r=0;r<oben;r++)
      pinReihe(raus, top+r*((mitte-top)/oben), 40, W-38, 68, (r%2)?34:0, .16);
    const unten=Math.max(3,Math.round((bot-mitte)/52));
    for(let r=0;r<=unten;r++)
      pinReihe(raus, mitte+r*((bot-mitte)/unten), 40, W-38, 68, (r%2)?34:0, .13);
    return raus;
  }},
];

/* ---------- Gefuehrtes Onboarding ----------
   Vorher erklaerte sich das Spiel in vier Textkarten vor dem ersten Lauf.
   Jetzt wird die erste Welle an der Hand gespielt: zielen, droppen, Glut,
   Slam, Hitze, Shop, einen Pin kaufen und setzen. Ab Welle 2 ist frei.

   Kein zweiter Spielzustand neben S.mode — die Sequenz laeuft in den
   NORMALEN Modi und schraenkt sie nur ein. Alles andere hiesse, jede
   Spielregel doppelt zu haben.

   `erlaubt` sagt, was in diesem Schritt geht:
     zielen  — die Leinwand nimmt Zielen und Droppen an, sonst nichts
     setzen  — die Leinwand nimmt das Setzen eines Pins an
     dom     — genau EIN Bedienelement (Auswahl in `dom`) ist tippbar
     weiter  — ein Tipp irgendwohin schaltet weiter
     nichts  — zusehen; weitergeschaltet wird vom Spiel selbst

   `oben` heisst: Das Ziel liegt in der oberen Bildhaelfte, die
   Anweisungsleiste gehoert also nach UNTEN. Dieselbe Regel wie bei der
   Meldung — sie darf nie verdecken, worauf sie zeigt. */
const OB_SEED = 20260827;
const ONBOARD = [
  {id:'zielen', erlaubt:'zielen', oben:true,
   mark:()=>({x:S.aimX, y:26, r:34})},
  /* Tippen, nicht warten: Der Schritt hing vorher am Einschlag der Kugel.
     Wer den Satz gelesen hatte, sass trotzdem fest, bis sie unten war. */
  {id:'glut',   erlaubt:'weiter', oben:false},
  {id:'slam',   erlaubt:'weiter', oben:false,
   mark:()=>({x:W/2, y:bossTop()+22, r:54})},
  {id:'hitze',  erlaubt:'weiter', oben:true, dom:'#heatWrap'},
  {id:'rest',   erlaubt:'zielen', oben:true,
   mark:()=>({x:S.aimX, y:26, r:34})},
  {id:'kaufen', erlaubt:'dom',    oben:true, dom:'#shopPins .card'},
  {id:'setzen', erlaubt:'setzen', oben:false},
  /* OHNE MASKE. Der letzte Schritt fuehrt nichts mehr — er verabschiedet
     sich. Mit abgedunkeltem Bildschirm sah der ganze Shop aus wie
     gesperrt, obwohl gleich alles frei ist; der leuchtende Knopf allein
     genuegt. */
  {id:'weiter', erlaubt:'dom',    oben:false, dom:'#btnShopNext', ohneMaske:true},
];
function obAktiv(){ return S.ob>=0 && S.ob<ONBOARD.length; }
function obSchritt(){ return obAktiv()?ONBOARD[S.ob]:null; }
/* Darf die Leinwand diese Handlung gerade annehmen? Ausserhalb der
   Anleitung immer. */
function obDarf(was){ const s=obSchritt(); return !s || s.erlaubt===was; }

/* Das Spiel meldet, was passiert ist. Nur der Schritt, der genau darauf
   wartet, schaltet weiter — ein Ereignis aus einem anderen Schritt laeuft
   ins Leere, statt die Sequenz zu verschieben. */
/* "slam" steht nicht mehr drin: Schritt 2 wartet nicht mehr auf den
   Einschlag, sondern auf einen Tipp. */
const OB_AUSLOESER={drop:'zielen', shop:'rest',
                    kauf:'kaufen', gesetzt:'setzen', welle:'weiter'};
function obMelde(was){
  const s=obSchritt();
  if(s&&OB_AUSLOESER[was]===s.id) obNaechster();
}
function obNaechster(){
  S.ob++;
  if(S.ob>=ONBOARD.length){ obEnde(); return; }
  obZeichnen();
}
/* Vorgemerkt, aber noch nicht gestartet. Wird beim Wellenstart eingeloest.

   Warum nicht sofort: restartGefuehrt() endet in startWave(), und das
   zeigt das Wellen-Overlay. Startete die Anleitung schon dort, erlaubte
   Schritt 1 nur die Leinwand — "WELLE STARTEN" waere gesperrt, und ohne
   Wellenstart kommt man nicht ans Brett. Beides blockierte sich
   gegenseitig, das Spiel war an dieser Stelle nicht mehr spielbar. */
let obWartet=false;
function obStart(){ obWartet=true; }
function obLosgehen(){
  if(!obWartet) return;
  obWartet=false; S.ob=0; obZeichnen();
}
/* DER EINE AUSSTIEG. Ueberspringen, Ende, Zuruecktaste, Neustart und
   Hintergrundwechsel laufen alle hierher.
   Eine haengende Maske macht das Spiel unbedienbar — das waere schlimmer
   als gar keine Anleitung. Deshalb genau eine Stelle, die aufraeumt, und
   eine Rauchtestpruefung ueber jeden Weg dorthin. */
function obEnde(){
  obAufraeumen(); meta.tut=true; saveMeta();
  /* Das Erstangebot kommt NACH der Anleitung, nicht davor: Wer das Spiel
     noch nicht gesehen hat, kann mit einem Angebot nichts anfangen. */
  schedule(()=>{ if(S.mode==='title') erstAngebotZeigen(); },400);
}
/* Nur aufraeumen, ohne die Anleitung als erledigt zu markieren.
   Getrennt, weil restartBase() das hier braucht: Ein Neustart mitten in
   der Sequenz setzte zwar S.ob zurueck, liess aber Maske und Leiste
   stehen — das Spiel war danach unbedienbar. Die Anleitung deshalb hier
   NICHT abzuhaken, sonst gaebe jeder Neustart sie als gesehen aus. */
function obAufraeumen(){
  S.ob=-1; obWartet=false;
  const m=document.getElementById('obMask');
  if(m) m.hidden=true;
  const t=document.getElementById('obText');
  if(t) t.hidden=true;
  document.querySelectorAll('.ob-frei').forEach(e=>e.classList.remove('ob-frei'));
}
/* Maske, Hervorhebung und Anweisung fuer den aktuellen Schritt setzen. */
/* Die vier Streifen so legen, dass um das freigegebene Element ein Loch
   bleibt. Ohne Element (Leinwand-Schritte, reine Lesestufen) deckt der
   obere Streifen einfach die volle Flaeche ab.

   Warum vier Streifen und nicht ein Vorhang mit einem darueber gehobenen
   Element: Jedes Overlay hat position:absolute UND z-index, bildet also
   einen eigenen Stapelkontext — ein Element darin kommt per z-index nie
   ueber eine Maske ausserhalb. Gemeldet als "der Pin, der gekauft werden
   soll, ist dunkel hinterlegt wie der Rest". */
function obLochSetzen(nurHud){
  const app=document.getElementById('app').getBoundingClientRect();
  const teile={oben:'obOben',unten:'obUnten',links:'obLinks',rechts:'obRechts'};
  const setz=(id,l,t,b,r)=>{
    const e=document.getElementById(id); if(!e) return;
    e.style.left=l; e.style.top=t; e.style.bottom=b; e.style.right=r;
    e.style.display=(l===''&&t===''&&b===''&&r==='')?'none':'';
  };
  const schritt=obSchritt();
  /* Schritte mit ohneMaske zeigen gar keine Abdunklung. */
  if(schritt&&schritt.ohneMaske){
    for(const id of ['obOben','obUnten','obLinks','obRechts'])
      document.getElementById(id).style.display='none';
    return;
  }
  const ziel=schritt&&schritt.dom?document.querySelector(schritt.dom):null;
  if(nurHud||!ziel){
    /* Kein Loch: eine Flaeche, oben das HUD oder alles. */
    const h=nurHud?'var(--hud-h,0px)':'100%';
    setz('obOben','0','0','auto','0');
    document.getElementById('obOben').style.height=h;
    for(const id of ['obUnten','obLinks','obRechts'])
      document.getElementById(id).style.display='none';
    return;
  }
  const r=ziel.getBoundingClientRect();
  const luft=6;
  const o=Math.max(0,r.top-app.top-luft), u=Math.max(0,app.bottom-r.bottom-luft);
  const l=Math.max(0,r.left-app.left-luft), re=Math.max(0,app.right-r.right-luft);
  const E=(id,st)=>{ const e=document.getElementById(id); e.style.display=''; Object.assign(e.style,st); };
  E('obOben',  {left:'0',right:'0',top:'0',bottom:'auto',height:o+'px'});
  E('obUnten', {left:'0',right:'0',bottom:'0',top:'auto',height:u+'px'});
  E('obLinks', {left:'0',top:o+'px',bottom:u+'px',right:'auto',width:l+'px',height:'auto'});
  E('obRechts',{right:'0',top:o+'px',bottom:u+'px',left:'auto',width:re+'px',height:'auto'});
}
/* Nur die Hervorhebung, getrennt von obZeichnen(): Sie muss nach jedem
   Neuaufbau des Shops erneut gesetzt werden. */
function obMarkieren(){
  document.querySelectorAll('.ob-frei').forEach(e=>e.classList.remove('ob-frei'));
  const s=obSchritt();
  if(!s||!s.dom) return;
  const ziel=document.querySelector(s.dom);
  if(ziel) ziel.classList.add('ob-frei');
}
function obZeichnen(){
  const s=obSchritt(); if(!s) return;
  /* ZUERST das Angebot festsetzen, dann hervorheben: obKaufVorbereiten()
     ruft buildShopDOM(), und das baut die Karte neu — eine vorher
     gesetzte Markierung waere danach weg. */
  if(s.id==='kaufen') obKaufVorbereiten();
  const m=document.getElementById('obMask');
  const tx=document.getElementById('obText');
  /* Bei Leinwand-Schritten deckt die Maske NUR das HUD ab — sonst waere
     Zielen unmoeglich. Die Leinwand-Handler sperren sich selbst. */
  const nurHud=(s.erlaubt==='zielen'||s.erlaubt==='setzen');
  m.hidden=false;
  m.classList.toggle('nurhud',nurHud);
  obMarkieren();
  obLochSetzen(nurHud);
  tx.hidden=false;
  tx.classList.toggle('unten',!!s.oben);
  document.getElementById('obSatz').textContent=t('ob.'+s.id);
  document.getElementById('obNum').textContent=(S.ob+1)+'/'+ONBOARD.length;
}
function obKaufVorbereiten(){
  const pin=PIN_SHOP.find(x=>x.id==='bumper');
  if(!pin) return;
  const rest=S.shopPins.filter(o=>o.item.id!=='bumper').slice(0,2);
  S.shopPins=[{item:pin,sold:false,ed:0}].concat(rest);
  const kosten=offerCost(S.shopPins[0]);
  if(S.gold<kosten) S.gold=kosten;
  updateHUD(); buildShopDOM();
}
function generateBoard(){
  pegs=[];
  const top=ERSTE_REIHE, bot=playBottom();
  const brett=BRETTER[Math.floor(rng()*BRETTER.length)]||BRETTER[0];
  S.brett=brett.id;
  for(const q of brett.bau(top,bot)) pegs.push(makePeg(q.x,q.y,'std'));
  // zwei Starter-Specials, damit man das Potenzial sofort spürt
  const mid=pegs.filter(p=>p.y>top+60&&p.y<bot-40);
  if(mid.length>3){
    mid[Math.floor(rng()*mid.length)].type='ember';
    let g,guard=0;
    do{ g=mid[Math.floor(rng()*mid.length)]; }while(g.type!=='std'&&guard++<20);
    g.type='gold';
  }
}

/* ---------- Boss ---------- */
const ABIL=[
  {id:'frost', ic:'❄'},
  {id:'schlag',ic:'👊'},
  {id:'sog',   ic:'🌀'},
  {id:'fress', ic:'👅'},
];
function abilName(id){ return t('abil.'+id+'.n'); }
function abilDesc(id){ return t('abil.'+id+'.d'); }
function bossAbility(){
  const a=ABIL[boss.ab].id, bx=W/2, by=bossTop()+28;
  if(a==='frost'){
    if(has('frostguard')){
      floats.push({x:bx,y:by,txt:t('abil.frost.blocked'),c:'#ff9d6c',t:0,vy:-40});
      tone(880,.15,'triangle',.2); return;
    }
    const cand=pegs.filter(p=>!(p.frozen>0));
    for(let i=0;i<3&&cand.length;i++){
      const q=cand.splice(Math.floor(Math.random()*cand.length),1)[0];
      q.frozen=6; burst(q.x,q.y,'#9deeff',6);
    }
    floats.push({x:bx,y:by,txt:t('abil.frost.f'),c:'#9deeff',t:0,vy:-40}); sfx.ice();
  }
  if(a==='schlag'){
    for(const b of balls){ b.vy=-Math.abs(b.vy)*.4-480; b.vx+=(Math.random()-.5)*260; }
    S.shake=Math.max(S.shake,8); sfx.thud();
    floats.push({x:bx,y:by,txt:t('abil.schlag.f'),c:'#ff9d6c',t:0,vy:-40});
  }
  if(a==='sog'){
    S.sogT=4; sfx.rumble();
    floats.push({x:bx,y:by,txt:t('abil.sog.f'),c:'#c9a8ff',t:0,vy:-40});
  }
  if(a==='fress'){
    if(S.pool>0){
      const st=Math.max(10,Math.round(S.pool*.15));
      S.pool=Math.max(0,S.pool-st); S.poolPop=1;
      floats.push({x:bx,y:by,txt:t('abil.fress.f',{n:st}),c:'#ff5d5d',t:0,vy:-40}); sfx.steal();
    } else floats.push({x:bx,y:by,txt:t('abil.fress.none'),c:'#8b95a8',t:0,vy:-40});
  }
  buzz(25);
}
/* ---------- Schwierigkeitskurve ----------

   Gemessen mit tools/balance.mjs über viele simulierte Läufe.

   Das Problem war ein Sprung: bis Welle 6 wuchsen die Boss-HP mit ×1,35,
   ab Welle 7 schlagartig mit ×2,02 (früher als `hp *= 1.5^(w-6)`
   geschrieben). Die Wellen 1 bis 6 liefen dadurch bequem durch, und in
   Welle 7 stand ohne Vorwarnung eine Wand — in 96 Läufen starben fast
   alle zwischen Welle 7 und 10, nur ein einziger gewann.

   Strukturell dahinter: die Wirtschaft des Spielers wächst linear
   (+10 Gold je Welle, Zinsen gedeckelt), Kugel- und Hitze-Multiplikator
   sind gedeckelt. Nichts verdoppelt sich pro Welle. Eine Kurve, die das
   tut, läuft dem Spieler zwangsläufig davon.

   Die frühen Wellen bleiben deshalb unangetastet — die Messung zeigt sie
   als gut kalibriert (Spielerschaden wächst dort ebenfalls etwa ×1,4).
   Ersetzt wird nur der Sprung: ab Welle 7 steigt der Faktor gleichmäßig
   von ×1,50 auf ×2,00 an. Am Ende bleibt es also so steil wie vorher,
   nur ohne Klippe und von einer erreichbaren Höhe aus.

   Ein erster Versuch mit einer Rampe über ALLE Wellen war schlechter: er
   hob die Wellen 5 und 6 mit an, wo der Spieler noch keine Artefakte hat,
   und verlagerte das Massensterben auf Welle 5. Deshalb der Schnitt bei 6.

   Wer hier dreht: danach `node tools/balance.mjs` laufen lassen. */
/* Lebenspunkte des Bosses je Welle.
 *
 * Die Zahlen sind gemessen, nicht geschaetzt: tools/kurve.mjs spielt je
 * Welle vier Bauwege durch und vergleicht den erreichten Schaden mit den
 * Lebenspunkten. Zwei Befunde haben die Form bestimmt.
 *
 * ERSTENS hatte die alte Kurve ihren Knick an der falschen Stelle. Bis
 * Welle 12 stieg der Faktor auf 2,0, danach fiel er im Endlos-Modus auf
 * feste 1,6 zurueck — die schwerste Welle war ausgerechnet die des
 * Sieges, und danach wurde es RELATIV leichter, waehrend die Ausruestung
 * weiterwuchs. Genau das war zu spueren: Welle 22 ohne Muehe.
 *
 * ZWEITENS, und das war die Ueberraschung: die Schlagkraft eines
 * Bauwegs FLACHT AB. Gemessen waechst sie bis Welle 12 um rund 1,75 je
 * Welle, danach nur noch um 1,1 bis 1,2 — die neun Artefaktplaetze sind
 * voll, die Kugelzahl ist gedeckelt, und nur Editionen und Zaehler
 * wachsen noch langsam weiter. Eine immer steiler werdende HP-Kurve
 * kann dagegen nicht funktionieren; sie erzeugt keine Steigerung,
 * sondern eine Wand.
 *
 * Deshalb faellt der Faktor mit der Welle, statt zu steigen:
 *
 *   Wellen 2-6    1,35 — der Einstieg war stimmig und bleibt
 *   Wellen 7-16   2,10 bei 7, je Welle 0,07 weniger, 1,47 bei 16
 *   ab Welle 17   1,10 flach
 *
 * Der flache Endlos-Faktor ist kein Versehen. Seit die weglaufenden
 * Kanaele gedeckelt sind (Kugelzahl, Pinzahl, mitwachsende Zaehler),
 * PLATEAUT die Schlagkraft ab Welle 20 bei rund 200.000 Schaden je
 * Welle. Gegen eine feste Obergrenze braucht es keine steigende Rampe —
 * 1,10 je Welle reicht, um den Lauf nach zehn bis fuenfzehn weiteren
 * Wellen zu beenden. Ein steilerer Faktor waere nach zwei Wellen
 * Schluss.
 *
 * Die steilste Strecke liegt damit im Mittelspiel, wo die Bauwege
 * gerade anlaufen — und der Endlos-Modus mahlt langsam, statt nach zwei
 * Wellen zuzuschlagen.
 *
 * Der Messaufbau wirft ohne Zielen, ohne Verbrauchsgegenstaende und
 * ohne Kugelnachkauf. Ein Spieler liegt darueber, weshalb ein
 * gemessenes Verhaeltnis von 0,8 beim Sieg fordernd, aber machbar ist.
 */
/* Zweimal nach oben korrigiert, beide Male auf Zuruf aus echtem Spiel:
   "Welle 16 auch beim ersten Mal Spielen geschafft" und "das Spiel muss
   allgemein schwerer werden". Der Faktor ab Welle 7 ging dabei von 1,55
   ueber 1,65 auf 1,72, der fruehe von 1,35 auf 1,40 — die Siegwelle ist
   damit rund dreimal so hart wie in der Fassung, die beim ersten
   Versuch fiel.

   Die Simulation ist hier ausdruecklich NICHT der Massstab: tools/
   balance.mjs spielt mit einer KI, die schlechter wirft und dumm kauft,
   und wies schon bei 1,55 nur 2 von 20 Siegen aus — waehrend ein
   Mensch beim ERSTEN Anlauf gewann. Geeicht wird deshalb am Spieler,
   die KI dient nur noch als Untergrenze gegen "gar nicht schaffbar".

   Der fruehe Teil war lange absichtlich unveraendert.
 *
 * Ein Versuch, ihn zu straffen, ist gemessen gescheitert: tools/kurve.mjs
 * wies die Wellen 2 bis 6 als vier- bis neunfachen Ueberschuss aus, also
 * wurde HP_BASIS auf 135 und der Faktor auf 1,55 gesetzt. In echten
 * Laeufen fiel der Median daraufhin von Welle 8 auf Welle DREI.
 *
 * Der Grund ist eine Eigenschaft des Werkzeugs, keine des Spiels:
 * kurve.mjs stattet den Spieler mit den passenden Artefakten seines
 * Bauwegs aus, waehrend ein echter Spieler zufaellige Angebote bekommt
 * und auf Welle 3 zwei beliebige Artefakte hat. Fuer die Frage "traegt
 * dieser Bauweg?" ist kurve.mjs richtig, als Schwierigkeitsmass taugt
 * es nicht — dafuer zaehlt allein balance.mjs mit vollstaendigen
 * Laeufen. Die fruehen Wellen waren nie das Problem: gestorben wurde
 * ab Welle 7.
 *
 * Angefasst wird deshalb nur der spaete Teil. Dort stand ein Sprung
 * auf x2,10 je Welle, waehrend die Spielerkraft zwischen Welle 6 und 8
 * gemessen gar nicht wuchs. */
const HP_BASIS       = 90;     // Welle 1
const HP_FRUEH       = 1.40;   // Wellen 2 bis 6
const HP_FRUEH_BIS   = 6;
const HP_SPAET       = 1.80;   // ab Welle 7, frueher 2,10
/* NEGATIV: Die Steigung nimmt je Welle ab.
   Gemessen mit tools/kurve.mjs (bester Bauweg, ideale Artefakte):

     Welle    4     6     8    10    12    14    16
     vorher  4,13  6,80  5,22  1,92  1,90  0,59  0,44

   Bis Welle 12 trug jeder Bauweg, ab 14 brach es weg — die Siegwelle war
   selbst mit Wunschartefakten um das Zwei- bis Vierfache ausser
   Reichweite, und balance.mjs sah dazu passend 0 Siege in 56 Laeufen.

   Ursache ist keine einzelne Zahl, sondern die Form: Die Boss-HP wuchsen
   flach mit 1,80 je Welle, der Schaden des Spielers aber nur mit rund
   1,33 — gerechnet aus denselben Messungen. Zwei Exponentialkurven mit
   verschiedener Basis laufen zwangslaeufig auseinander; das ist keine
   Frage der Feinjustierung, sondern der Steigung.
   Deshalb faellt die Steigung jetzt: 1,80 auf Welle 7, 1,44 auf Welle 16. */
const HP_SPAET_PLUS  = -0.04;  // je Welle so viel FLACHER
/* Endlos-Rampe. Sie setzt die Steigung der Siegwelle FORT und flacht
   dann langsam ab — sie faengt nicht neu und niedriger an.

   Genau das war der Fehler davor: bis Welle 16 wuchsen die HP um 55 %
   je Welle, ab Welle 17 nur noch um 13 %. Aus Sicht des Spielers wurde
   das Spiel im Moment des Sieges schlagartig leichter. Gemeldet als
   "nachdem der Endless-Run anfaengt, wird es viel einfacher".
   Entstanden ist die Klippe beim Versuch, die Wand von Welle 28 auf 35
   zu schieben — die Rampe wurde flachgelegt, ohne zu pruefen, was das
   an der Nahtstelle anrichtet.
   Merksatz: Die Kurve darf an der Siegwelle keinen Knick haben. Wenn
   die Wand zu frueh kommt, gehoert die Abflachung ans ENDE, nicht an
   den Anfang.
   Abgeflacht wird trotzdem, denn die Schlagkraft laeuft irgendwann in
   die Deckel: 14 Kugeln, rund 99 Pins, 8 Plaetze. Danach traegt nur
   noch, was mitwaechst. */
/* Aus der Siegwelle ABGELEITET, nicht abgeschrieben: Seit die Steigung
   vor der Siegwelle faellt, waere ein fester Wert hier wieder ein Knick —
   genau der Fehler, den der Merksatz oben verbietet. */
const HP_ENDLOS      = HP_SPAET + HP_SPAET_PLUS*(CONFIG.winWave-HP_FRUEH_BIS-1);
/* Aus den gemessenen Schadenswerten gerechnet, nicht geschaetzt.
   tools/kurve.mjs, bester Bauweg, ideale Artefakte:

     Welle          20        25        30
     Schaden   219.494   451.750   729.342

   Das sind rund 1,15 je Welle zwischen 20 und 25 und nur noch 1,10
   zwischen 25 und 30 — die Schlagkraft laeuft in die Deckel (14 Kugeln,
   rund 108 Pins, 8 Plaetze), danach traegt nur noch, was mitwaechst.
   Eine Rampe von 1,38 lief dagegen weiter weg und mauerte schon bei
   Welle 20 statt bei 30 bis 40. */
/* Flacher abgeflacht und hoeher gedeckelt (vorher -0,060 und 1,12).
   Ein ausgereizter Spieler — volles Brett, 14 Kugeln, neun veredelte
   Artefakte — macht auf der Siegwelle rund 35x der Boss-HP (gemessen
   mit tools/endlos.mjs). Seine Kraft waechst danach kaum noch, also
   bestimmt allein diese Rampe, wo die Wand steht. Mit -0,060/1,12
   wuchsen die HP von Welle 16 bis 30 nur um x11 — selbst ein fester
   Glut-Bauweg kam bis Welle 40-50. Ziel ist eine Wand bei 30-40:
   -0,030/1,18 ergibt x27 bis Welle 30. Die neuen Endlos-Inhalte
   (Glutkern-Pins, Endlos-Relikte, Legierungen) tragen von dort weiter.
   Die Nahtstelle an der Siegwelle bleibt unberuehrt (1,44 auf 1,44). */
/* Zweiter Umbau (Inhaber: "muss frueher passieren — mehr muss immer
   moeglich sein, aber sehr unwahrscheinlich"). Mit -0,030/1,18 stand
   die Wand bei Welle 35-45, mit drei Relikten bei 60. Jetzt zwei Teile:
   - Bis Welle 28 bleibt die Steigung der Siegwelle (x1,44) stehen,
     statt abzuflachen. Das holt die Wand fuer einen ausgereizten
     Spieler auf Welle 26-28. Steiler als 1,44 darf sie nicht werden:
     eine WACHSENDE Steigung faengt smoke "Form der HP-Kurve".
   - Danach ein flacher SCHWANZ (x1,15 je Welle). Die Lage verschlechtert
     sich je Welle nur um wenige Prozent, nicht um ein Fuenftel. Ein Lauf,
     der knapp scheitert, kann mit Glueck (Fieber, passende Relikte,
     Legierung, Glutkern-Pins) noch Wellen weiter — wahrscheinlich ist
     es nicht. Zahlen: tools/endlos.mjs, siehe Commit. */
const HP_STEIL_WELLEN = 12;        // Welle 17-28 mit x1,44
const HP_SCHWANZ      = 1.15;      // danach je Welle
/* Warum die Rampe im Endlos hoch bleiben MUSS.
   Nachgemessen an einem echten Bauweg aus Welle 23 (neun Artefakte,
   drei davon veredelt, volles Brett, 14 Kugeln): der Schaden ist mit
   FESTEM Bauweg flach — 1,89 Mio auf Welle 16, 1,96 Mio auf Welle 34.
   Die mitwachsenden Artefakte sitzen laengst an ihren Deckeln.
   Die tatsaechliche Steigerung im Endlos kommt also nicht aus dem
   Bauweg, sondern aus dem SHOP: knapp 3000 Gold auf der Hand, +540 je
   Welle, und immer etwas zu kaufen — Politur, Meisterwerk, bessere
   Pins. Dieses Kaufwachstum haelt an, solange Gold da ist, und eine
   auf 1,14 abgeflachte Rampe bleibt weit dahinter zurueck. Gemeldet
   als "viel zu einfach noch" auf Welle 23.
   Abgeflacht wird nur noch bis 1,45 — dort ist irgendwann jeder Pin
   ein Meisterwerk und auch das Kaufwachstum laeuft aus. */

function bossHp(welle){
  let hp = HP_BASIS;
  const bis = Math.min(welle, CONFIG.winWave);
  for(let w=2; w<=bis; w++){
    hp *= w<=HP_FRUEH_BIS ? HP_FRUEH
      : HP_SPAET + HP_SPAET_PLUS*(w-HP_FRUEH_BIS-1);
  }
  for(let w=CONFIG.winWave+1; w<=welle; w++){
    const k=w-CONFIG.winWave-1;
    hp *= k<HP_STEIL_WELLEN ? HP_ENDLOS : HP_SCHWANZ;
  }
  return hp;
}


function spawnBoss(){
  S.mod=(S.mode!=='title'&&S.wave>=3&&rng()<(S.wave>=8?1:.6))
    ? MODS[Math.floor(rng()*MODS.length)].id : null;
  /* Elite am Aktende: zwei verschiedene Modifikatoren, x1,5 HP. Erst
     hier gewuerfelt, damit der Zufall vor dem Endlos unveraendert bleibt. */
  S.mod2=null;
  const elite=S.mode!=='title'&&istElite(S.wave);
  if(elite){
    if(!S.mod) S.mod=MODS[Math.floor(rng()*MODS.length)].id;
    const rest=MODS.filter(m=>m.id!==S.mod);
    S.mod2=rest[Math.floor(rng()*rest.length)].id;
  }
  let hp=bossHp(S.wave);
  if(hatMod('wut')) hp*=1.3;
  if(elite) hp*=ELITE_HP;
  hp=Math.round(hp);
  const bi=(S.wave-1)%BOSS_COUNT;
  boss={hp,max:hp,flash:0,nameKey:'boss.'+(bi+1),ab:bi%4,abT:8,elite};
  renderBossName();
  updateBossUI();
}
/* Bossname + Fähigkeits- und Modifikator-Marker. Eigene Funktion,
   damit ein Sprachwechsel mitten im Run die Leiste neu beschriften kann. */
function renderBossName(){
  if(!boss) return;
  const ab=ABIL[boss.ab];
  const mm=S.mod;
  document.getElementById('bossNameTxt').innerHTML=
    (boss.elite?t('boss.elite')+' ':'')+t(boss.nameKey)
    +(S.wave>=4?' '+(ico(ab.id==='schlag'?'ico_fist':'abil_'+ab.id,10)||ab.ic):'');
  /* Der Wellen-Modifikator steht in einer eigenen Zeile als Warnchip.
     Frueher haengte er hinter dem Bossnamen: dort wurde er entweder
     abgeschnitten ("GOLD THI…") oder riss den Namen ueber vier ausge-
     franste Zeilen. Als eigene Zeile ist er zugleich besser zu sehen —
     er sagt, was diese Welle anders macht. */
  const md=document.getElementById('bossMod');
  const ar=aktRegel();
  md.hidden=!mm&&!ar;
  md.innerHTML=(mm?ico('ico_warn',10)+' '+modName(mm)+(S.mod2?' + '+modName(S.mod2):''):'')
    +(mm&&ar?' · ':'')+(ar?roemisch(S.akt)+' '+aktName(ar):'');
}
function updateBossUI(){
  document.getElementById('bossHp').style.width=Math.max(0,boss.hp/boss.max*100)+'%';
  document.getElementById('bossHpTxt').textContent=I18N.kurz(Math.max(0,boss.hp))+' / '+I18N.kurz(boss.max);
}

/* ---------- Kugeln ---------- */
function dropBall(x){
  if(S.ballsLeft<=0) return;
  S.ballsLeft--;
  meta.stats.ballsDropped++;
  balls.push({id:++ballId,x:Math.max(20,Math.min(W-20,x)),y:26,vx:(Math.random()-.5)*30,vy:60,
              r:runHook('ballR',BALL_R,{}),mult:1,hits:{},still:0,once:{},trail:[]});
  if(S.quench){ addPool(S.quench,Math.max(40,Math.min(W-40,x)),58,'#9deeff'); sfx.ice(); S.quench=0; }
  const nsk=skinOf(); if(nsk.note&&!S.muted) tone(nsk.note,.12,'sine',.18,60);
  sfx.drop(); buzz(8); updateHUD();
}
function applyBossDamage(d){
  if(!boss||boss.hp<=0) return;
  boss.hp-=d; boss.flash=.12; S.totalDmg+=d;
  updateBossUI();
  if(boss.hp<=0&&S.mode==='play') waveClear();
}
/* GLUT sammeln (Chips), wird beim Boss-Einschlag × HITZE ausgezahlt */
function addPool(v,x,y,c){
  v=Math.round(v); if(v<1)v=1;
  v=runHook('pool',v,{x,y,c});
  if(hatMod('nebel')) v=Math.max(1,Math.round(v*.75));
  const before=S.pool;
  S.pool+=v; S.poolPop=1;
  floats.push({x,y,txt:'+'+v,c:c||'#ffd257',t:0,vy:-46});
  // Schwellen wachsen mit dem Boss, späte Wellen verlangen echte Builds
  const bm=boss?boss.max:100;
  const th=[.1,.25,.5,1,1.8,3,4.5].map(f=>Math.max(60,Math.round(f*bm)));
  for(let i=0;i<th.length;i++)
    if(before<th[i]&&S.pool>=th[i]) shout(t('shout.'+i),i);
}
function shout(txt,lvl){
  floats.push({x:W/2,y:H*.34,txt,shout:true,t:0,
    c:['#ffd257','#ffb347','#ff7a33','#ff4d2e','#ffffff'][Math.min(lvl,4)]});
  [660,880,1175,1568,2093].slice(0,lvl+2).forEach((f,i)=>setTimeout(()=>tone(f,.2,'sawtooth',.18),i*60));
  S.shake=Math.max(S.shake,reduceMotion?0:3+lvl*2); buzz(20+lvl*15);
}
/* Der Slam: Pool × Hitze × Legierung kracht in den Boss */
function cashOut(x){
  const heat=comboMult();
  let m=S.bossImpactMult;
  m=runHook('slam',m,{x});
  if(hatMod('zaeh')) m*=.75;
  const total=Math.round((S.pool+10)*heat*m);
  meta.stats.slams++;
  if(total>meta.stats.bestSlam){ meta.stats.bestSlam=total; checkAch(); }
  S.pool=0; S.poolPop=0;
  obMelde('slam');
  /* Anteil der Combo, der den Slam ueberlebt. Ohne Artefakt: nichts. */
  S.combo=Math.floor(S.combo*runHook('comboKeep',0,{}));
  S.comboTimer=S.combo>0?3:0;
  if(!reduceMotion) S.slow=total>=800?.7:.45;
  if(total>=800&&!reduceMotion){
    S.flash=1;
    setTimeout(()=>sfx.boom(),130);
    setTimeout(()=>sfx.boom(),280);
  }
  S.shake=Math.max(S.shake,reduceMotion?0:(total>=800?16:10));
  sfx.slam(); buzz([30,40,60]);
  const _sl=slamAktuell();
  burst(x,bossTop(),_sl.c,reduceMotion?8:26,true,_sl.form);
  spawnAnim(_sl.key,Math.max(30,Math.min(W-30,x)),bossTop()-8,S.pool>=500?2.4:1.5,.4);
  floats.push({x:Math.max(80,Math.min(W-80,x)),y:bossTop()-34,roll:total,shown:0,t:0,c:'#ffcf5c'});
  if(heat>=4) shout(t('fx.jackpot'),3);
  if(has('midas')&&boss&&total>=boss.max){
    const mg2=Math.round(20*goldFactor()); S.gold+=mg2; updateHUD();
    floats.push({x:W/2,y:bossTop()-60,txt:t('fx.midas',{n:mg2+'◈'}),c:'#ffd257',t:0,vy:-36}); sfx.coin3();
  }
  if(has('quench')) S.quench=50;
  if(has('void2')){
    for(const o of balls){
      const dx=x-o.x, dy=bossTop()-40-o.y, d=Math.hypot(dx,dy)||1;
      o.vx+=dx/d*420; o.vy+=dy/d*260;
    }
  }
}
function feverAt(){ return Math.max(8,Math.round(runHook('feverAt',30,{}))); }
function fever(){ return S.combo>=feverAt(); }
function comboMult(){
  let m=1+Math.min(S.combo,runHook('comboCap',40,{}))*.05;
  if(fever()) m*=2;
  return runHook('heat',m,{});
}
function addCombo(){
  S.combo++; S.comboTimer=3.0*runHook('comboZeit',1,{});
  S.maxCombo=Math.max(S.maxCombo,S.combo);
  S.forgeHits++;
  fireHook('pegHit',{});
  if(has('chain')&&S.forgeHits%10===0){
    S.pool+=25; S.poolPop=1;
    floats.push({x:W/2,y:94,txt:t('fx.chain'),c:'#ffb347',t:0,vy:-30});
    tone(784,.1,'triangle',.25);
  }
  if(S.combo===feverAt()){ toast(t('fx.overheat')); sfx.win(); buzz([15,30,15]); }
}

/* ---------- Peg-Treffer ---------- */
function pegColor(t){
  return {std:'#7c8aa5',bumper:'#ff9d6c',gold:'#ffd257',multi:'#f4f7ff',split:'#54e0ff',ember:'#ff7a33',zap:'#ffe14d',boost:'#7dffa5'}[t];
}
/* ---- Pixel-Sprites (eingebettet). Gleiche Schlüssel wie die Sprite-Liste,
   externe Assets koennen sie spaeter 1:1 ersetzen. Fehlt ein Sprite,
   greift das prozedurale Rendering. ---- */
const PIX={};
for(const k in SPRITE_B64){
  const im=new Image();
  im.onload=()=>{ PIX[k]=im; };
  im.src='data:image/png;base64,'+SPRITE_B64[k];
}
function ico(key,sz){
  const b=SPRITE_B64[key];
  return b?'<img src="data:image/png;base64,'+b+'" style="width:'+sz+'px;height:'+sz+'px;image-rendering:pixelated;vertical-align:middle">':'';
}
/* ---- Pin-Sprites: geschmiedete Nieten, einmal vorgerendert ---- */
let pegSprites={};
const PEG_PAD=7;
function buildPegSprite(type){
  const s=3, R=PEG_R, size=(R+PEG_PAD)*2*s;
  const c=document.createElement('canvas'); c.width=c.height=size;
  const g=c.getContext('2d'); g.scale(s,s);
  const cx=R+PEG_PAD, cy=R+PEG_PAD, col=pegColor(type);
  // Sockel-Schatten
  g.fillStyle='rgba(0,0,0,.5)';
  g.beginPath(); g.arc(cx,cy+1.6,R+2.4,0,7); g.fill();
  // Metall-Ring mit Bevel
  const rim=g.createLinearGradient(cx-R,cy-R,cx+R,cy+R);
  rim.addColorStop(0,'#b7c2d6'); rim.addColorStop(.5,'#4c5668'); rim.addColorStop(1,'#20283a');
  g.fillStyle=rim;
  g.beginPath(); g.arc(cx,cy,R,0,7); g.fill();
  // Innere Fassung
  g.fillStyle='#10141d';
  g.beginPath(); g.arc(cx,cy,R-2.4,0,7); g.fill();
  // Kern
  const core=g.createRadialGradient(cx-1.5,cy-2,.5,cx,cy,R-2.4);
  if(type==='std'){
    core.addColorStop(0,'#a9bad2'); core.addColorStop(.55,'#57657e'); core.addColorStop(1,'#1e2635');
  }else{
    core.addColorStop(0,'#ffffff'); core.addColorStop(.35,col); core.addColorStop(1,'rgba(0,0,0,.85)');
  }
  g.fillStyle=core;
  g.beginPath(); g.arc(cx,cy,R-2.4,0,7); g.fill();
  // Typ-Glyphe
  g.fillStyle='rgba(8,10,16,.85)'; g.strokeStyle='rgba(8,10,16,.85)';
  g.lineWidth=1.6; g.textAlign='center'; g.textBaseline='middle';
  g.font='7px "Press Start 2P",monospace';
  if(type==='multi') g.fillText('×',cx,cy+.5);
  if(type==='gold')  g.fillText('◈',cx,cy+.5);
  if(type==='split'){ g.beginPath(); g.moveTo(cx-3.4,cy+3.4); g.lineTo(cx+3.4,cy-3.4); g.stroke(); }
  if(type==='bumper'){ g.beginPath(); g.arc(cx,cy,R-5,0,7); g.stroke(); }
  if(type==='zap'){ g.beginPath(); g.moveTo(cx+1.5,cy-4); g.lineTo(cx-2,cy+.5); g.lineTo(cx+.5,cy+.5); g.lineTo(cx-1.5,cy+4); g.lineTo(cx+2.5,cy-1); g.lineTo(cx,cy-1); g.closePath(); g.fill(); }
  if(type==='boost'){ g.beginPath(); g.moveTo(cx,cy-4); g.lineTo(cx+3.5,cy+1); g.lineTo(cx+1.2,cy+1); g.lineTo(cx+1.2,cy+4); g.lineTo(cx-1.2,cy+4); g.lineTo(cx-1.2,cy+1); g.lineTo(cx-3.5,cy+1); g.closePath(); g.fill(); }
  if(type==='ember'){ g.beginPath(); g.moveTo(cx,cy-3.8);
    g.quadraticCurveTo(cx+3.2,cy-.5,cx,cy+3.4);
    g.quadraticCurveTo(cx-3.2,cy-.5,cx,cy-3.8); g.fill(); }
  // Glanzpunkt
  g.fillStyle='rgba(255,255,255,.75)';
  g.beginPath(); g.arc(cx-R*.4,cy-R*.45,1.6,0,7); g.fill();
  return c;
}
function pegSprite(t){ return pegSprites[t]||(pegSprites[t]=buildPegSprite(t)); }
if(document.fonts&&document.fonts.ready)
  document.fonts.ready.then(()=>{ pegSprites={}; });   // Glyphen mit geladener Schrift neu backen
function explodeEmber(p,power){
  p.cd=.8; p.flash=1;
  sfx.boom(); S.shake=Math.max(S.shake,reduceMotion?0:7); buzz([15,20,25]);
  burst(p.x,p.y,'#ff7a33',reduceMotion?8:22,true);
  spawnAnim('fx_explosion',p.x,p.y,1.6,.45);
  addPool(20*power*(has('pyro')?2:1),p.x,p.y,'#ff7a33');
  // Druckwelle auf alle Kugeln
  for(const o of balls){ const dx=o.x-p.x,dy=o.y-p.y,d=Math.hypot(dx,dy)||1;
    if(d<90){ o.vx+=dx/d*240; o.vy+=dy/d*240; } }
  // Kettenreaktion: zündet Glut-Pins in der Nähe
  for(const q of pegs){
    if(q!==p&&q.type==='ember'&&q.cd<=0&&Math.hypot(q.x-p.x,q.y-p.y)<110){
      q.cd=.8;
      setTimeout(()=>{ q.cd=0; explodeEmber(q,power*.8); },130);
    }
  }
}
function hitPeg(b,p){
  if(p.cd>0) return;
  if(p.frozen>0){ p.cd=.15; burst(p.x,p.y,'#9deeff',3); tone(210,.07,'sine',.12); return; }
  p.cd=.12; p.flash=1;
  const n=(b.hits[p.id]=(b.hits[p.id]||0)+1);
  const dim=Math.max(.15,Math.pow(.6,n-1));     // gleiche Kugel farmt Pin nicht endlos
  addCombo(); sfx.plink(); buzz(5);
  if(has('greed')&&S.forgeHits%15===0){
    const g=Math.round(2*goldFactor()); S.gold+=g; updateHUD();
    floats.push({x:p.x,y:p.y-16,txt:'+'+g+'◈',c:'#ffd257',t:0,vy:-40});
  }
  if(has('storm')&&S.forgeHits%25===0&&pegs.length){
    const q=pegs[Math.floor(Math.random()*pegs.length)];
    burst(q.x,q.y,'#54e0ff',reduceMotion?6:16,true);
    addPool(40,q.x,q.y,'#54e0ff');
    floats.push({x:q.x,y:q.y-18,txt:t('fx.lightning'),c:'#54e0ff',t:0,vy:-40});
    tone(1200,.15,'sawtooth',.2,-400); S.shake=Math.max(S.shake,5);
  }
  burst(p.x,p.y,pegColor(p.type),4);
  /* Zusaetzlich der Einschlag der getragenen Huelle, in IHRER Farbe.
     Der Funkenkranz darueber bleibt in der Pin-Farbe — er sagt, WAS
     getroffen wurde, und das ist Spielinformation. Die Huelle sagt,
     WOMIT, und das ist das Gekaufte.
     Nur bei einem echten Aufprall: Eine fast stehende Kugel, die einen
     Pin streift, soll nicht funken — das sieht falsch aus und ist in
     genau den Lagen am teuersten, in denen viele Kugeln herumkullern. */
  if(Math.hypot(b.vx,b.vy)>140) einschlagWerfen(skinOf(),p.x,p.y,S.time);

  const edm=pinFaktor(p)*aktPinFaktor(p)*reliktPinFaktor(p);   // Editionen ×1,5/×2/×3, Glutsteuer
  switch(p.type){
    case 'std':   addPool(3*b.mult*dim*edm,p.x,p.y); break;
    case 'bumper':addPool(8*b.mult*dim*edm,p.x,p.y,'#ff9d6c'); S.shake=Math.max(S.shake,3); break;
    case 'zap':
      addPool(2*b.mult*dim*edm,p.x,p.y,'#ffe14d');
      if(Math.random()<(has('sparkmage')?1:.3)){
        addPool(Math.round(10*edm),p.x,p.y-14,'#ffe14d');
        burst(p.x,p.y,'#ffe14d',8,true);
        tone(1760,.09,'square',.15);
      }
      break;
    case 'boost':
      addPool((has('rocket')?8:2)*b.mult*dim*edm,p.x,p.y,'#7dffa5');
      b.vy=-Math.max(500,Math.abs(b.vy)*1.05);
      burst(p.x,p.y+8,'#7dffa5',6);
      tone(600,.09,'sine',.18,300);
      break;
    case 'gold':{
      const g=Math.round(runHook('gold',8,{p,b})*dim*goldFactor()*edm);
      if(g>0){ S.gold+=g; sfx.gold();
        floats.push({x:p.x,y:p.y,txt:'+'+g+'◈',c:'#ffd257',t:0,vy:-46}); updateHUD(); }
      addPool(1*b.mult*dim*edm,p.x,p.y+16); break;
    }
    case 'multi':
      if(!b.once['m'+p.id]){ b.once['m'+p.id]=1;
        b.mult=Math.min(has('overdrive')?16:8,b.mult*((p.ed||0)>=3?4:(p.ed===2?3:2))); sfx.mult();
        floats.push({x:p.x,y:p.y,txt:'×'+b.mult,c:'#ffffff',t:0,vy:-50,big:true});
        S.shake=Math.max(S.shake,2);
      }
      addPool(1*b.mult*dim*edm,p.x,p.y+16); break;
    case 'split':
      if(!b.once['s'+p.id]){ b.once['s'+p.id]=1;
        const clones=(p.ed||0)>=3?3:p.ed===2?2:1;   // 🌟 Meisterwerk in DREI, Glutkern in VIER
        for(let ci=0;ci<clones&&balls.length<7;ci++){
          const c={id:++ballId,x:b.x,y:b.y,r:b.r,mult:has('twin')?Math.max(2,b.mult):b.mult,still:0,trail:[],
                   vx:(ci?1:-1)*(Math.abs(b.vx)+40),vy:b.vy*.9,
                   hits:Object.assign({},b.hits),once:Object.assign({},b.once)};
          balls.push(c);
        }
        sfx.split();
        floats.push({x:p.x,y:p.y,txt:t('fx.split'),c:'#54e0ff',t:0,vy:-48});
      }
      addPool(1*b.mult*dim*edm,p.x,p.y+16); break;
    case 'ember':
      explodeEmber(p, b.mult*dim*edm);
      break;
  }
}

function spawnAnim(key,x,y,scale,dur){
  if(PIX[key]) anims.push({key,x,y,t:0,scale:scale||1,dur:dur||.5});
}
/* ---------- Partikel ----------
   Ein Partikel ist {x,y,vx,vy,t,life,c,r} und darf zusaetzlich tragen:
     form  Zeichenmuster aus PARTIKEL_FORM, Vorgabe 'quad'
     g     Schwerkraftfaktor, Vorgabe 1 (Ringe stehen mit 0 still)

   OBERGRENZE: parts wuchs frueher unbegrenzt. Gemessen mit vierzehn
   Kugeln im Flug standen dauerhaft 400 bis 560 Partikel im Feld, und
   mit den Einschlaegen je Pin-Treffer kaemen weitere dazu. Gekappt
   wird einmal je Bild in step(), nicht bei jedem Einfuegen — ein
   shift() auf einem Feld dieser Groesse kostet mehr als das, was es
   spart. */
const PARTS_MAX=460;
function burst(x,y,c,n,hot,form){
  if(reduceMotion) n=Math.min(n,4);
  for(let i=0;i<n;i++){
    const a=Math.random()*6.283, sp=60+Math.random()*(hot?300:160);
    parts.push({x,y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-40,t:0,life:.4+Math.random()*.45,c,r:hot?2+Math.random()*3:1.5+Math.random()*2,form});
  }
}

/* ============================================================
   HUELLEN-OPTIK
   ------------------------------------------------------------
   Eine Huelle war lange nur eine Farbe: Vier hatten gar keinen
   Partikel, vier Paare teilten sich Schweif UND Partikel und
   unterschieden sich in nichts als dem Farbwert, Partikel waren
   ausnahmslos Quadrate, und der Einschlag am Pin sah fuer jede
   Huelle gleich aus. Wer 950 Splitter dafuer ausgibt, sieht
   hinterher fast dasselbe wie vorher.

   Deshalb drei Register statt Sonderfaellen im Zeichencode:
   SCHWEIF (Muster), PARTIKEL (Flugsprenkel), EINSCHLAG (Pin-Treffer).
   Die Huelle nennt nur Namen. Ein Name ohne Eintrag faellt still auf
   das Schlichteste zurueck und saehe im Spiel nach "wirkungslos" aus —
   genau wie ein fehlendes Sprite still zum Emoji wurde. Der Rauchtest
   prueft deshalb, dass jeder in SKINS genannte Name hier existiert.
   ============================================================ */

/* Schweifmuster. Zwei Bauarten, jedes Muster hat genau eine:
     punkt(g,o)  wird je Schweifpunkt gerufen
     bahn(g,o)   wird einmal fuer den ganzen Schweif gerufen
   o ist ein wiederverwendetes Feld {b,tp,k,c,zeit,ti,px}; k laeuft von
   0 (aeltester Punkt) bis 1 (juengster). `a` ist die Grunddeckkraft,
   `hell` schaltet das additive Zeichnen ab. */
const SCHWEIF={
  /* Kometenschweif: runde Punkte, nach vorn wachsend. */
  line:{a:.28,punkt(g,o){ g.beginPath(); g.arc(o.tp.x,o.tp.y,o.b.r*(.35+.65*o.k),0,7); g.fill(); }},

  /* Eiskristalle: harte Kanten, keine weichen Raender. */
  crystal:{a:.28,punkt(g,o){ const s=o.b.r*(.3+.6*o.k); g.fillRect(o.tp.x-s/2,o.tp.y-s/2,s,s); }},

  /* Funkeln: zwei gekreuzte Balken. */
  star:{a:.28,punkt(g,o){ const s=o.b.r*(.4+.7*o.k);
    g.fillRect(o.tp.x-s/2,o.tp.y-.7,s,1.4); g.fillRect(o.tp.x-.7,o.tp.y-s/2,1.4,s); }},

  /* Tropfen, die nach unten nachhaengen. */
  drip:{a:.28,punkt(g,o){ g.beginPath();
    g.arc(o.tp.x,o.tp.y+(1-o.k)*4,o.b.r*(.3+.6*o.k),0,7); g.fill(); }},

  /* Blasen, die seitlich wegtaumeln. */
  bubble:{a:.22,punkt(g,o){ g.beginPath();
    g.arc(o.tp.x+Math.sin(o.ti*1.7)*3,o.tp.y,o.b.r*(.25+.5*o.k),0,7); g.fill(); }},

  /* Herzen. */
  heart:{a:.28,punkt(g,o){ const s=o.b.r*(.35+.6*o.k);
    g.beginPath(); g.arc(o.tp.x-s*.3,o.tp.y-s*.2,s*.4,0,7); g.arc(o.tp.x+s*.3,o.tp.y-s*.2,s*.4,0,7);
    g.lineTo(o.tp.x,o.tp.y+s*.5); g.fill(); }},

  /* Rauch: Schwaden, die aufsteigen UND breiter werden, waehrend sie
     verblassen. Vorher war 'smoke' gar kein eigenes Muster — es setzte
     nur die Deckkraft herunter und zeichnete dann denselben runden
     Punkt wie 'line'. Schatten und Nebel unterschieden sich damit in
     nichts als der Farbe. */
  smoke:{a:.20,punkt(g,o){ const alt=1-o.k;
    g.beginPath(); g.arc(o.tp.x+Math.sin(o.ti*.9+o.zeit)*2.2,o.tp.y-alt*6,
      o.b.r*(.45+.75*alt),0,7); g.fill(); }},

  /* Stossringe, die hinter der Kugel auseinanderlaufen. */
  ring:{a:.34,punkt(g,o){ g.lineWidth=1.2;
    g.beginPath(); g.arc(o.tp.x,o.tp.y,o.b.r*(.35+1.15*(1-o.k)),0,7); g.stroke(); }},

  /* Nachbilder der Kugel selbst — das einzige Muster, das das Sprite
     der Huelle mehrfach zeigt. Bewusst NICHT additiv: Uebereinander
     addiert wird jedes Sprite zu einem weissen Fleck. */
  geist:{a:.55,hell:false,punkt(g,o){
    const s=(o.b.r*2+2)*(.55+.45*o.k);
    if(o.px) g.drawImage(o.px,o.tp.x-s/2,o.tp.y-s/2,s,s);
    else{ g.beginPath(); g.arc(o.tp.x,o.tp.y,o.b.r*o.k,0,7); g.fill(); } }},

  /* Zickzack: ein gezackter Streckenzug statt einzelner Punkte. Der
     Knick sitzt senkrecht zur Flugrichtung und wechselt je Punkt die
     Seite, damit er auch bei langsamer Kugel als Zacke lesbar ist. */
  blitz:{a:.5,bahn(g,o){
    const tr=o.b.trail, tl=tr.length; if(tl<2) return;
    g.lineWidth=1.6; g.beginPath(); g.moveTo(tr[0].x,tr[0].y);
    for(let i=1;i<tl;i++){
      const p=tr[i], q=tr[i-1];
      const dx=p.x-q.x, dy=p.y-q.y, l=Math.hypot(dx,dy)||1;
      const s=(i%2?1:-1)*Math.min(5,l*.55);
      g.lineTo((p.x+q.x)/2-dy/l*s,(p.y+q.y)/2+dx/l*s);
      g.lineTo(p.x,p.y);
    }
    g.stroke(); }},

  /* Flammenzungen: ziehen nach oben weg und laufen schmal aus. */
  flamme:{a:.30,punkt(g,o){ const alt=1-o.k;
    g.beginPath(); g.arc(o.tp.x+Math.sin(o.ti*1.3+o.zeit*6)*1.8,o.tp.y-alt*7,
      o.b.r*(.5*o.k+.12),0,7); g.fill(); }},

  /* Noten: Kopf mit Hals. */
  note:{a:.32,punkt(g,o){ const s=o.b.r*(.3+.45*o.k);
    g.beginPath(); g.arc(o.tp.x,o.tp.y,s,0,7); g.fill();
    g.fillRect(o.tp.x+s*.75,o.tp.y-s*2.6,1.3,s*2.8); }},

  /* Band: EIN durchgehender Streifen, vorn breit, hinten spitz.
     Gezeichnet als geschlossene Flaeche — einmal an der einen Seite
     entlang, zurueck an der anderen. */
  band:{a:.32,bahn(g,o){
    const tr=o.b.trail, tl=tr.length; if(tl<2) return;
    /* Senkrechte zur lokalen Richtung, Breite nach Alter. */
    const lot=(i)=>{
      const n=tr[Math.min(tl-1,i+1)], v=tr[Math.max(0,i-1)];
      const dx=n.x-v.x, dy=n.y-v.y, l=Math.hypot(dx,dy)||1;
      const w=o.b.r*(.15+.85*((i+1)/tl));
      return {x:-dy/l*w, y:dx/l*w};
    };
    g.beginPath();
    for(let i=0;i<tl;i++){ const q=lot(i);
      if(i===0) g.moveTo(tr[i].x+q.x,tr[i].y+q.y); else g.lineTo(tr[i].x+q.x,tr[i].y+q.y); }
    for(let i=tl-1;i>=0;i--){ const q=lot(i); g.lineTo(tr[i].x-q.x,tr[i].y-q.y); }
    g.closePath(); g.fill(); }},

  /* Wuerfel, die im Fallen kippen. Die Ecken werden von Hand gedreht
     statt ueber save/rotate/restore — bei neun Punkten mal vierzehn
     Kugeln je Bild ist das der billigere Weg. */
  wuerfel:{a:.30,punkt(g,o){
    const s=o.b.r*(.35+.6*o.k)/2, a=o.zeit*3+o.ti*.8;
    const co=Math.cos(a)*s, si=Math.sin(a)*s;
    g.beginPath();
    g.moveTo(o.tp.x-co+si,o.tp.y-si-co);
    g.lineTo(o.tp.x+co+si,o.tp.y+si-co);
    g.lineTo(o.tp.x+co-si,o.tp.y+si+co);
    g.lineTo(o.tp.x-co-si,o.tp.y-si+co);
    g.fill(); }},
};

/* Partikelformen. `alt` ist der Anteil der abgelaufenen Lebenszeit,
   den nur der wachsende Ring braucht. */
const PARTIKEL_FORM={
  quad(g,q){ g.fillRect(q.x-q.r/2,q.y-q.r/2,q.r,q.r); },
  kreis(g,q){ g.beginPath(); g.arc(q.x,q.y,q.r/2,0,7); g.fill(); },
  /* In Flugrichtung gestreckt — ein Sprenkel, der Tempo zeigt. */
  strich(g,q){
    const l=Math.hypot(q.vx,q.vy)||1, dx=q.vx/l, dy=q.vy/l, s=q.r*2.4;
    g.lineWidth=q.r*.7;
    g.beginPath(); g.moveTo(q.x-dx*s,q.y-dy*s); g.lineTo(q.x+dx*s*.3,q.y+dy*s*.3); g.stroke(); },
  /* Druckwelle: waechst ueber die Lebenszeit statt zu fliegen. */
  ring(g,q,alt){ g.lineWidth=1.2;
    g.beginPath(); g.arc(q.x,q.y,q.r*(.6+alt*3.2),0,7); g.stroke(); },
  kreuz(g,q){ const s=q.r*1.7;
    g.fillRect(q.x-s/2,q.y-.6,s,1.2); g.fillRect(q.x-.6,q.y-s/2,1.2,s); },
  raute(g,q){ const s=q.r;
    g.beginPath(); g.moveTo(q.x,q.y-s); g.lineTo(q.x+s*.7,q.y);
    g.lineTo(q.x,q.y+s); g.lineTo(q.x-s*.7,q.y); g.fill(); },
};

/* Flugpartikel je Huelle. Vorher stand hier eine reine Farbtabelle
   mitten in step() und jede Huelle bekam denselben Quadrat-Sprenkel in
   einer anderen Farbe. `vy` ist die Grundgeschwindigkeit nach unten,
   negativ heisst aufsteigend; `c:null` faerbt regenbogenfarben. */
const PARTIKEL={
  funke:     {c:'#9deeff', form:'strich', vy: 26},
  blase:     {c:'#4dffa1', form:'kreis',  vy: -8},
  ember:     {c:'#ff8a3a', form:'raute',  vy: 20},
  ice:       {c:'#9de0ff', form:'kreuz',  vy: 18},
  tox:       {c:'#c4ff4d', form:'kreis',  vy: 14},
  asche:     {c:'#a3907f', form:'quad',   vy:-22},
  star:      {c:'#ffd0f0', form:'kreuz',  vy: 16},
  staub:     {c:'#c0a0ff', form:'raute',  vy: 10},
  smoke:     {c:'#6a6478', form:'kreis',  vy:-30},
  ruby:      {c:'#ff4d80', form:'raute',  vy: 18},
  span:      {c:'#ffcf5c', form:'quad',   vy: 30},
  coin:      {c:'#ffd257', form:'quad',   vy: 42},
  funkel:    {c:'#b0a0ff', form:'kreuz',  vy:  6},
  zahn:      {c:'#d6a854', form:'quad',   vy: 24},
  blitzfunke:{c:'#fff08c', form:'strich', vy: 34},
  pixel:     {c:'#50ffdc', form:'quad',   vy: 12},
  iris:      {c:'#5abeff', form:'kreis',  vy: 20},
  rainbow:   {c:null,      form:'raute',  vy: 16},
};

/* Einschlag am Pin. Das eigentlich Neue: Bisher warf JEDER Treffer
   denselben Funkenkranz in der Pin-Farbe, gleichgueltig welche Huelle
   flog. Jetzt kommt der hier beschriebene Wurf in der Farbe der Huelle
   dazu — der Moment, in dem man die gekaufte Huelle am haeufigsten
   sieht.
     n     Partikel je Treffer (klein halten, ein Treffer ist haeufig)
     sp    Geschwindigkeitsband
     auf   Zusatz auf vy, negativ heisst aufsteigend
     g     Schwerkraftfaktor */
const EINSCHLAG={
  funken:     {n:4, form:'strich', sp:[80,240],  life:.30, auf:-20, g:1},
  splitter:   {n:4, form:'raute',  sp:[110,300], life:.32, auf:-10, g:1},
  ringwelle:  {n:1, form:'ring',   sp:[0,0],     life:.34, auf:  0, g:0},
  frostkreuz: {n:4, form:'kreuz',  sp:[40,110],  life:.44, auf: -6, g:.3},
  muenzen:    {n:4, form:'quad',   sp:[70,180],  life:.40, auf:-60, g:1},
  rauchstoss: {n:3, form:'kreis',  sp:[30,90],   life:.48, auf:-70, g:.15},
  sternschlag:{n:4, form:'kreuz',  sp:[60,200],  life:.38, auf:-14, g:.6},
  zackenblitz:{n:3, form:'strich', sp:[200,420], life:.20, auf:  0, g:.4},
};

/* Einschlag ausloesen. Die Farbe kommt aus der Huelle, nicht aus dem
   Pin — sie ist das, was der Spieler gekauft hat.
   `ziel` erlaubt eine eigene Partikelliste: Die Vorschau darf nicht in
   dieselbe Liste werfen wie das Spiel, sonst stehen ihre Funken hinter
   dem Overlay auf dem Brett. */
function einschlagWerfen(sk,x,y,zeit,ziel){
  if(reduceMotion) return;
  const e=EINSCHLAG[sk&&sk.einschlag]; if(!e) return;
  const c=sk.rainbow?'hsl('+Math.round(zeit*120%360)+',95%,68%)':sk.glow;
  const liste=ziel||parts;
  for(let i=0;i<e.n;i++){
    const a=Math.random()*6.283, sp=e.sp[0]+Math.random()*(e.sp[1]-e.sp[0]);
    liste.push({x,y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp+e.auf,
      t:0,life:e.life*(.8+Math.random()*.4),c,r:1.6+Math.random()*1.8,
      form:e.form,g:e.g});
  }
}

/* Flugpartikel der Huelle waehrend des Falls. Ebenfalls mit `ziel`,
   damit Spiel und Vorschau denselben Wurf benutzen. */
function flugPartikel(sk,b,zeit,ziel){
  if(reduceMotion||!sk.particle) return;
  const pd=PARTIKEL[sk.particle]; if(!pd) return;
  (ziel||parts).push({x:b.x,y:b.y,vx:(Math.random()-.5)*40,
    vy:pd.vy+Math.random()*30,t:0,life:.45+Math.random()*.4,
    c:pd.c||('hsl('+((zeit*120)%360)+',90%,65%)'),
    r:1.5+Math.random()*2,form:pd.form});
}

/* Partikel fortschreiben und ausmustern. q.g daempft die Schwerkraft:
   Eine Druckwelle steht still (0), Rauch steigt fast ungebremst (0,15).
   Ohne Angabe faellt alles wie bisher. */
function partikelSchritt(liste,dt,grenze){
  for(let i=liste.length-1;i>=0;i--){ const q=liste[i];
    q.t+=dt; q.vy+=800*(q.g===undefined?1:q.g)*dt; q.x+=q.vx*dt; q.y+=q.vy*dt;
    if(q.t>q.life) liste.splice(i,1);
  }
  /* Obergrenze einmal je Bild statt bei jedem Einfuegen. Die aeltesten
     weichen: Sie sind ohnehin die blassesten. */
  if(grenze&&liste.length>grenze) liste.splice(0,liste.length-grenze);
}

/* Partikel zeichnen. Ohne `form` das bisherige Quadrat — alles, was
   nicht aus einer Huelle kommt (Pin-Treffer, Slam, Schnee), sieht
   damit aus wie vorher. */
function partikelZeichnen(g,liste){
  for(const q of liste){
    const alt=Math.min(1,q.t/q.life);
    g.globalAlpha=Math.max(0,1-alt);
    g.fillStyle=q.c; g.strokeStyle=q.c;
    (PARTIKEL_FORM[q.form]||PARTIKEL_FORM.quad)(g,q,alt);
  }
  g.globalAlpha=1;
}

/* Eine Kugel zeichnen: Schweif, Aura, Kern.
   Herausgezogen aus render(), weil die Huellen-Vorschau DASSELBE
   zeichnen muss wie das Spiel. Zwei Zeichner waeren zwei Wahrheiten,
   und die Vorschau wuerde frueher oder spaeter etwas versprechen, das
   im Spiel anders aussieht.
   `zeit` wird uebergeben statt S.time gelesen: Die Vorschau bringt ihre
   eigene Uhr mit und laeuft weiter, waehrend das Spiel steht. */
const _kz={b:null,tp:null,k:0,c:'',zeit:0,ti:0,px:null};
function kugelZeichnen(g,b,sk,zeit){
  const molten=b.mult>1;
  let ca,cb,cc,cd,cGlow;
  if(molten){ ca='#fffbe8';cb='#ffd257';cc='#ff7a33';cd='#8a2f0a';cGlow='#ffb347'; }
  else if(sk.rainbow){
    const h=Math.round((zeit*90+b.id*47)%360);
    ca='hsl('+h+',100%,93%)'; cb='hsl('+h+',95%,72%)';
    cc='hsl('+h+',85%,50%)';  cd='hsl('+h+',70%,20%)';
    cGlow='hsl('+h+',95%,65%)';
  }
  else { cGlow=sk.glow; ca='#fff';cb=sk.glow;cc=sk.glow;cd='#111'; }

  const bkey=molten?'ball_molten':(sk.rainbow?null:'ball_'+sk.id);
  const bpx=bkey?PIX[bkey]:null;

  /* Schweif. Geschmolzene Kugeln zeigen immer denselben Kometenschweif —
     der Multiplikator ist Spielinformation und darf nicht hinter dem
     Muster der Huelle verschwinden. */
  const m=SCHWEIF[molten?'line':sk.trail]||SCHWEIF.line;
  const tl=b.trail.length;
  if(tl){
    if(m.hell!==false) g.globalCompositeOperation='lighter';
    g.fillStyle=cGlow; g.strokeStyle=cGlow;
    _kz.b=b; _kz.c=cGlow; _kz.zeit=zeit; _kz.px=bpx;
    if(m.bahn){ g.globalAlpha=m.a; m.bahn(g,_kz); }
    else for(let ti=0;ti<tl;ti++){
      _kz.tp=b.trail[ti]; _kz.ti=ti; _kz.k=(ti+1)/tl;
      g.globalAlpha=_kz.k*m.a;
      m.punkt(g,_kz);
    }
    g.globalCompositeOperation='lighter';
  } else g.globalCompositeOperation='lighter';

  // Aura
  g.globalAlpha=.5;
  const gl=g.createRadialGradient(b.x,b.y,1,b.x,b.y,b.r*2.6);
  gl.addColorStop(0,cGlow); gl.addColorStop(1,'rgba(0,0,0,0)');
  g.fillStyle=gl;
  g.beginPath(); g.arc(b.x,b.y,b.r*2.6,0,7); g.fill();
  g.globalCompositeOperation='source-over'; g.globalAlpha=1;

  // Kern: Pixel-Sprite, Fallback Verlauf
  if(bpx){
    const dsz=b.r*2+2;
    g.drawImage(bpx,b.x-dsz/2,b.y-dsz/2,dsz,dsz);
  }else{
    const bg2=g.createRadialGradient(b.x-b.r*.35,b.y-b.r*.45,b.r*.15,b.x,b.y,b.r);
    bg2.addColorStop(0,ca); bg2.addColorStop(.35,cb);
    bg2.addColorStop(.75,cc); bg2.addColorStop(1,cd);
    g.fillStyle=bg2;
    g.beginPath(); g.arc(b.x,b.y,b.r,0,7); g.fill();
    g.fillStyle='rgba(255,255,255,.9)';
    g.beginPath(); g.arc(b.x-b.r*.35,b.y-b.r*.42,b.r*.26,0,7); g.fill();
    g.strokeStyle=molten?'rgba(255,122,51,.5)':cGlow;
    g.globalAlpha=molten?1:.45;
    g.lineWidth=1.2;
    g.beginPath(); g.arc(b.x,b.y,b.r-.6,.6,2.5); g.stroke();
    g.globalAlpha=1;
  }
  if(molten){ g.fillStyle='#3a1502'; g.font='7px "Press Start 2P",monospace';
    g.textAlign='center'; g.fillText('×'+b.mult,b.x,b.y+3); }
}

/* ---------- Physik ---------- */
function step(dt){
  S.time+=dt;
  if(aktRegel()==='wander'&&S.mode==='play') pinsWandern();
  if(S.comboTimer>0){
    S.comboTimer-=dt*(hatMod('kalt')?2:1);
    if(S.comboTimer<=0){
      /* Anteil, der das Auslaufen ueberlebt. Ohne Artefakt: nichts. */
      S.combo=Math.floor(S.combo*runHook('comboAblauf',0,{}));
      S.comboTimer=S.combo>0?3.0*runHook('comboZeit',1,{}):0;
    }
  }
  for(const p of pegs){ if(p.cd>0)p.cd-=dt; if(p.flash>0)p.flash-=dt*4; if(p.frozen>0)p.frozen-=dt; }
  if(boss&&boss.flash>0) boss.flash-=dt;
  // Boss-Fähigkeiten ab Welle 4
  if(S.mode==='play'&&boss&&boss.hp>0&&S.wave>=4){
    boss.abT-=dt;
    if(boss.abT<=0){ bossAbility(); boss.abT=Math.max(6,11-S.wave*.3)*(has('timekeeper')?1.4:1)*(has('glaskanone')?.5:1); }
  }
  if(S.sogT>0) S.sogT-=dt;
  if(S.shake>0) S.shake=Math.max(0,S.shake-dt*18);
  if(S.flash>0) S.flash=Math.max(0,S.flash-dt*2.6);
  if(S.dropCd>0) S.dropCd-=dt;
  // Fieber: permanenter Funkenregen von oben
  if(fever()&&!reduceMotion&&Math.random()<.35)
    parts.push({x:Math.random()*W,y:-4,vx:(Math.random()-.5)*40,vy:120+Math.random()*160,
                t:0,life:.8+Math.random()*.5,c:Math.random()<.5?'#ff7a33':'#ffd257',r:1.5+Math.random()*2});

  const G=1500*(aktRegel()==='schwere'?AKT_SCHWERE:1), bt=bossTop();
  const wind=aktRegel()==='wind'?AKT_WIND*S.windDir:0;
  for(let i=balls.length-1;i>=0;i--){
    const b=balls[i];
    b.vy+=G*(S.sogT>0?1.7:1)*dt;
    if(wind) b.vx+=wind*dt;
    // Magnetfeld: sanfter Zug zu Spezial-Pins
    if(has('magnet')){
      let best=null,bd=10000;
      for(const p of pegs){
        if(p.type==='std') continue;
        const dx=p.x-b.x,dy=p.y-b.y,d2=dx*dx+dy*dy;
        if(d2<bd){bd=d2;best=p;}
      }
      if(best){ const d=Math.sqrt(bd)||1;
        b.vx+=(best.x-b.x)/d*95*dt; b.vy+=(best.y-b.y)/d*95*dt; }
    }
    let sp=Math.hypot(b.vx,b.vy);
    if(sp>1400){ b.vx*=1400/sp; b.vy*=1400/sp; sp=1400; }
    b.x+=b.vx*dt; b.y+=b.vy*dt;
    b.trail.push({x:b.x,y:b.y});
    if(b.trail.length>9) b.trail.shift();

    // Wände
    if(b.x<b.r){ b.x=b.r;
      if(has('bounce')&&Math.abs(b.vx)>160) addPool(3,b.x+10,b.y);
      b.vx=Math.abs(b.vx)*.75; sfx.wall(); }
    if(b.x>W-b.r){ b.x=W-b.r;
      if(has('bounce')&&Math.abs(b.vx)>160) addPool(3,b.x-10,b.y);
      b.vx=-Math.abs(b.vx)*.75; sfx.wall(); }
    if(b.y<b.r){ b.y=b.r; b.vy=Math.abs(b.vy)*.6; }

    // Pins
    for(const p of pegs){
      const dx=b.x-p.x, dy=b.y-p.y, min=b.r+p.r;
      if(Math.abs(dx)>min||Math.abs(dy)>min) continue;
      const d=Math.hypot(dx,dy);
      if(d<min&&d>0){
        const nx=dx/d, ny=dy/d;
        b.x=p.x+nx*min; b.y=p.y+ny*min;
        const vn=b.vx*nx+b.vy*ny;
        if(vn<0){
          const rest=p.type==='bumper'?1.08:(has('feather')?.74:.62);
          b.vx-=(1+rest)*vn*nx; b.vy-=(1+rest)*vn*ny;
          b.vx+=(Math.random()-.5)*40;
        }
        hitPeg(b,p);
      }
    }
    // Zweiter Separations-Pass + Keil-Erkennung
    let wedged=0, wx=0;
    for(const p of pegs){
      const dx=b.x-p.x, dy=b.y-p.y, min=b.r+p.r;
      if(Math.abs(dx)>min||Math.abs(dy)>min) continue;
      const d=Math.hypot(dx,dy);
      if(d<min&&d>0){ b.x=p.x+dx/d*min; b.y=p.y+dy/d*min; wedged++; wx+=p.x; }
    }
    if(b.popCd>0) b.popCd-=dt;
    if(wedged>=2&&Math.hypot(b.vx,b.vy)<140&&!(b.popCd>0)){
      // Kugel steckt im Keil zwischen zwei Pins → Popper-Impuls nach oben raus
      b.popCd=.6;
      b.vy=-440-Math.random()*120;
      b.vx=(b.x-wx/wedged)*14+(Math.random()-.5)*120;
      burst(b.x,b.y,'#ffffff',6);
      tone(520,.08,'sine',.15,180);
    }

    // Boss-Einschlag: CASH-OUT! Pool × Hitze kracht rein; 1. Treffer prallt ab
    if(b.y+b.r>=bt){
      b.bossHits=(b.bossHits||0)+(hatMod('stoer')?2:1);
      cashOut(b.x);
      if(b.bossHits>=2){
        if(has('phoenix')&&!S.phoenixUsed&&S.ballsLeft===0&&balls.length===1){
          S.phoenixUsed=true;
          b.bossHits=0; b.trail=[];
          b.x=Math.max(20,Math.min(W-20,b.x)); b.y=28;
          b.vx=(Math.random()-.5)*60; b.vy=80;
          shout(t('fx.phoenix'),2); sfx.riser(); buzz([20,40,60]);
          burst(b.x,b.y,'#ff7a33',reduceMotion?6:18,true);
        } else { balls.splice(i,1); continue; }
      } else {
        b.y=bt-b.r-1;
        b.vy=-Math.max(430,Math.abs(b.vy)*.7);
        b.vx+=(Math.random()-.5)*180;
      }
    }

    // Anti-Stuck
    if(sp<40){ b.still+=dt;
      if(b.still>2.6){
        // Not-Ausstieg: Kugel wird oben neu eingeworfen (behält Mult & Trail-Status)
        b.x=Math.max(20,Math.min(W-20,b.x)); b.y=28;
        b.vx=(Math.random()-.5)*80; b.vy=120; b.still=0; b.trail=[];
        burst(b.x,b.y,'#54e0ff',8); tone(700,.1,'sine',.15,200);
      } else if(b.still>1.2){ b.vx+=(Math.random()-.5)*160; b.vy=-260; b.still=.7; }
    } else b.still=0;
    // Flugpartikel der Huelle
    if(Math.random()<.18&&Math.hypot(b.vx,b.vy)>120) flugPartikel(skinOf(),b,S.time);
    if(b.y>H+40) balls.splice(i,1);
  }

  // Kugel-gegen-Kugel: sanfte Trennung, damit sich nichts stapelt
  for(let i=0;i<balls.length;i++)for(let j=i+1;j<balls.length;j++){
    const a=balls[i],c=balls[j];
    const dx=c.x-a.x,dy=c.y-a.y,mind=a.r+c.r,d=Math.hypot(dx,dy);
    if(d>0&&d<mind){
      const nx=dx/d,ny=dy/d,ov=(mind-d)/2;
      a.x-=nx*ov; a.y-=ny*ov; c.x+=nx*ov; c.y+=ny*ov;
      const rv=(c.vx-a.vx)*nx+(c.vy-a.vy)*ny;
      if(rv<0){ a.vx+=nx*rv*.5; a.vy+=ny*rv*.5; c.vx-=nx*rv*.5; c.vy-=ny*rv*.5; }
    }
  }

  // Runde verloren? Erst wenn kein Slam-Schaden mehr aussteht + kurze Schonfrist
  if(S.mode==='play'&&boss&&boss.hp>0&&S.ballsLeft<=0&&balls.length===0
     &&!floats.some(f=>f.roll!=null&&f.shown<f.roll)){
    S.loseT=(S.loseT||0)+dt;
    if(S.loseT>.8) runOver();
  } else S.loseT=0;

  // Partikel & Floats
  partikelSchritt(parts,dt,PARTS_MAX);
  for(let i=floats.length-1;i>=0;i--){ const f=floats[i];
    f.t+=dt;
    if(f.roll!=null){
      // Balatro-Moment: Zahl rollt hoch, HP-Balken blutet live mit
      const tgt=Math.min(f.roll,Math.round(f.roll*Math.min(1,f.t/.55)));
      if(tgt>f.shown){
        applyBossDamage(tgt-f.shown); f.shown=tgt;
        if(Math.random()<.35) tone(500+(f.shown*7)%900,.04,'square',.07);
      }
      if(f.t>1.5) floats.splice(i,1);
    } else if(f.shout){
      if(f.t>1.1) floats.splice(i,1);
    } else {
      f.y+=f.vy*dt; f.vy*=.96;
      if(f.t>.9) floats.splice(i,1);
    }
  }
  if(S.poolPop>0) S.poolPop=Math.max(0,S.poolPop-dt*5);
  for(let i=anims.length-1;i>=0;i--){ anims[i].t+=dt; if(anims[i].t>anims[i].dur) anims.splice(i,1); }
}

/* ---------- Render ---------- */
function drawGear(cx,cy,r,rot){
  const teeth=10;
  ctx.save(); ctx.translate(cx,cy); ctx.rotate(rot);
  ctx.beginPath();
  for(let i=0;i<teeth;i++){
    const a0=i/teeth*6.283, a1=(i+.5)/teeth*6.283;
    ctx.lineTo(Math.cos(a0)*r,Math.sin(a0)*r);
    ctx.lineTo(Math.cos(a0+.15)*r*1.2,Math.sin(a0+.15)*r*1.2);
    ctx.lineTo(Math.cos(a1-.15)*r*1.2,Math.sin(a1-.15)*r*1.2);
    ctx.lineTo(Math.cos(a1)*r,Math.sin(a1)*r);
  }
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(0,0,r*.45,0,6.283); ctx.fill();
  ctx.restore();
}
/* ---------- Vorgebackener Hintergrund ----------

   Gemessen mit tools/perf.mjs: von 88 ms je Bild gingen 68 ms an vier
   Vollbild-Füllungen — Grundverlauf 13 ms, Eisen-Kachel 21 ms,
   Esse-Glühen 15 ms, Vignette 18 ms. Die wurden 60-mal je Sekunde neu
   berechnet, obwohl sich an ihnen nichts ändert. Physik und alle
   beweglichen Objekte zusammen kosteten weniger als eine Millisekunde.

   Sie liegen jetzt in drei vorgezeichneten Ebenen, die nur bei einem
   Wechsel von Thema oder Bildgröße neu entstehen. Drei Ebenen und nicht
   eine, weil die Reihenfolge das Bild bestimmt: die Glutfunken liegen
   zwischen Glühen und Vignette, die Zahnräder und das Neon-Gitter
   bewegen sich und werden weiterhin live gezeichnet.

   Das Glühen pulsiert. Es ist bei GLUT_REF gebacken und wird über
   globalAlpha heruntergeregelt — das ist dasselbe Ergebnis wie ein neu
   berechneter Verlauf, kostet aber nur eine Bildkopie. */
const GLUT_REF = 0.25;      // Alpha, mit dem die Glut-Ebene gebacken ist
const bgCache = { key:'', unten:null, glut:null, oben:null };

function bgKey(){
  return [THEMES.indexOf(themeOf()), cv.width, cv.height,
          PIX.tile_iron?1:0, PIX.wall_l?1:0].join('|');
}

/* Rand, den jede Ebene über das Spielfeld hinausragt. Er muss das
   Bildschütteln (höchstens 7 Einheiten) abdecken, sonst blitzt beim
   Schütteln der leere Rand durch. */
const BG_RAND = 10;

/* Eine Ebene, gebacken in GERÄTE-Bildpunkten.
 *
 * Entscheidend ist, dass die Ebene später Bildpunkt für Bildpunkt
 * aufgesetzt wird. Der Maßstab s ist krumm (etwa 1,857 auf einem
 * 390er Gerät); backte man in Spieleinheiten und setzte in
 * Spieleinheiten auf, rechnete der Browser das Bild jedes Mal um —
 * das kostet Zeit und verschiebt Wandleisten und Verlauf um einen
 * Bruchteil eines Bildpunkts.
 *
 * Deshalb: Größe und Lage einmal auf ganze Geräte-Bildpunkte runden,
 * beim Backen die Spielkoordinaten dorthin verschieben, und beim
 * Aufsetzen die Transformation auf 1:1 stellen.
 */
function bgEbene(opt){
  const s     = cv.width/W;
  const hoehe = (opt&&opt.hoehe!==undefined) ? opt.hoehe : (H+2*BG_RAND);
  const oben  = (opt&&opt.oben !==undefined) ? opt.oben  : -BG_RAND;
  const dx = -Math.ceil(BG_RAND*s);          // Lage auf dem Bildschirm,
  const dy = Math.floor(oben*s);             // in ganzen Bildpunkten
  const c = document.createElement('canvas');
  c.width  = Math.ceil((W+2*BG_RAND)*s);
  c.height = Math.ceil(hoehe*s);
  /* alpha:false gibt dem Browser den schnellen Kopierpfad ohne
     Alpha-Mischung. Nur für die unterste Ebene möglich, die ohnehin
     alles überdeckt. */
  const g = c.getContext('2d', opt&&opt.deckend ? {alpha:false} : undefined);
  g.setTransform(s,0,0,s,-dx,-dy);      // (0,0) entspricht dem Spielursprung
  g.imageSmoothingEnabled = false;
  return { c, g, dx, dy };
}

function bgBacken(){
  const TH=themeOf(), thi=THEMES.indexOf(TH);
  const gc=[ '255,122,51','255,61,240','122,255,120','255,80,80' ][thi];

  // --- unten: Grundverlauf, Eisen-Kachel, Scanlines ---
  const u=bgEbene({deckend:true});
  const lg=u.g.createLinearGradient(0,0,0,H);
  lg.addColorStop(0,TH.sky[0]); lg.addColorStop(.55,TH.sky[1]); lg.addColorStop(1,TH.sky[2]);
  u.g.fillStyle=lg; u.g.fillRect(-BG_RAND,-BG_RAND,W+2*BG_RAND,H+2*BG_RAND);
  if(PIX.tile_iron){
    u.g.globalAlpha=.28;
    u.g.fillStyle=u.g.createPattern(PIX.tile_iron,'repeat');
    u.g.fillRect(0,0,W,H);
    u.g.globalAlpha=1;
  }
  if(thi===3){                          // Retro: Scanlines liegen fest
    u.g.globalAlpha=.08; u.g.fillStyle='#000';
    for(let y=0;y<H;y+=3) u.g.fillRect(0,y,W,1);
    u.g.globalAlpha=1;
  }

  /* --- Glut: das pulsierende Glühen von unten, bei voller Stärke.
     Es beginnt erst bei einem Viertel der Höhe — die Ebene deckt daher
     auch nur diesen Teil ab und spart ein Viertel der Bildpunkte. --- */
  const gl=bgEbene({oben:H*.25, hoehe:H*.75+BG_RAND});
  const eg=gl.g.createRadialGradient(W/2,H,10,W/2,H,H*.75);
  eg.addColorStop(0,'rgba('+gc+','+GLUT_REF+')');
  eg.addColorStop(1,'rgba('+gc+',0)');
  gl.g.fillStyle=eg; gl.g.fillRect(0,H*.25,W,H*.75);

  // --- oben: Vignette und Wandleisten ---
  const o=bgEbene();
  const vg=o.g.createRadialGradient(W/2,H/2,H*.35,W/2,H/2,H*.7);
  vg.addColorStop(0,'rgba(0,0,0,0)'); vg.addColorStop(1,'rgba(0,0,0,.4)');
  o.g.fillStyle=vg; o.g.fillRect(0,0,W,H);
  if(PIX.wall_l&&PIX.wall_r){
    for(let wy=0;wy<H;wy+=32){
      o.g.drawImage(PIX.wall_l,0,wy,8,32);
      o.g.drawImage(PIX.wall_r,W-8,wy,8,32);
    }
  }

  bgCache.unten=u; bgCache.glut=gl; bgCache.oben=o;
  bgCache.key=bgKey();
}

/* Versatz des Bildschüttelns, in ganzen Geräte-Bildpunkten. Die
   Hintergrundebenen schütteln mit, dürfen dabei aber nicht auf
   Zwischenpositionen landen — sonst wären sie wieder unscharf. */
const bgVersatz = { x:0, y:0 };

/* Eine gebackene Ebene aufsetzen — ohne Maßstab, Bildpunkt auf
   Bildpunkt. */
function bgZeichnen(ebene, alpha){
  if(!ebene) return;
  ctx.save();
  ctx.setTransform(1,0,0,1,bgVersatz.x,bgVersatz.y);
  if(alpha!==undefined) ctx.globalAlpha=alpha;
  ctx.drawImage(ebene.c,ebene.dx,ebene.dy);
  ctx.restore();
}

function render(){
  /* Kein clearRect: die unterste Hintergrundebene ist undurchsichtig und
     ragt BG_RAND Einheiten über den Rand hinaus, deckt also auch bei
     maximalem Bildschütteln (7 Einheiten) alles ab. */
  ctx.save();
  const eff=(Math.min(7,S.shake*.55)+((fever()&&!reduceMotion)?.6:0))*((meta.shakeAmt??100)/100);
  if(eff>0&&!reduceMotion){
    const rx=(Math.random()-.5)*eff, ry=(Math.random()-.5)*eff, sk=cv.width/W;
    ctx.translate(rx,ry);
    bgVersatz.x=Math.round(rx*sk); bgVersatz.y=Math.round(ry*sk);
  } else { bgVersatz.x=0; bgVersatz.y=0; }

  // ===== Mehrschichtiger Schmiede-Hintergrund =====
  const TH=themeOf(), thi=THEMES.indexOf(TH);
  const gc=[ '255,122,51','255,61,240','122,255,120','255,80,80' ][thi];
  if(bgCache.key!==bgKey()) bgBacken();

  bgZeichnen(bgCache.unten);

  // Ferne Parallax-Zahnräder (drehen langsam, Tiefe)
  ctx.globalAlpha=.06;
  ctx.fillStyle=TH.sp1;
  drawGear(W*0.2, H*0.22, 34, S.time*0.15);
  drawGear(W*0.82, H*0.38, 26, -S.time*0.2);
  drawGear(W*0.5, H*0.6, 44, S.time*0.1);
  ctx.globalAlpha=1;

  // Neon: bewegtes Gitter, muss live bleiben (es scrollt)
  if(thi===1){
    ctx.globalAlpha=.12; ctx.strokeStyle='#ff3df0'; ctx.lineWidth=1;
    const off=(S.time*20)%40;
    for(let y=-40+off;y<H;y+=40){ ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }
    for(let x=0;x<W;x+=40){ ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
    ctx.globalAlpha=1;
  }

  // Esse-Glühen: gebacken, nur die Stärke atmet
  const glowPulse=.5+.5*Math.sin(S.time*1.4);
  bgZeichnen(bgCache.glut, (0.16+glowPulse*0.09)/GLUT_REF);

  // Aufsteigende Glutfunken (Bokeh, mit Parallax)
  if(bgMotes.length===0) for(let i=0;i<26;i++) bgMotes.push({x:Math.random()*W,y:Math.random()*H,z:.3+Math.random()*.7,ph:Math.random()*6.28});
  for(const m of bgMotes){
    m.y-=(6+m.z*22)*0.016; m.x+=Math.sin(S.time*0.5+m.ph)*0.25;
    if(m.y<-4){ m.y=H+4; m.x=Math.random()*W; }
    const fl=.3+.5*Math.sin(S.time*2+m.ph);
    ctx.globalAlpha=(0.15+fl*0.35)*m.z;
    ctx.fillStyle=fl>.5?TH.seam||'#ffcf5c':'rgba('+gc+',1)';
    const sz=Math.round(1+m.z*2);
    ctx.fillRect(Math.round(m.x),Math.round(m.y),sz,sz);
  }
  ctx.globalAlpha=1;

  // Vignette und Wandleisten, ebenfalls gebacken
  bgZeichnen(bgCache.oben);

  const bt=bossTop();

  // Boss
  if(boss){
    const hb=Math.max(0,boss.hp/boss.max);
    const btx=PIX['boss_'+(['slag','rust','obsidian','reactor'][boss.ab||0])];
    if(btx){
      ctx.drawImage(btx,0,bt,W,H-bt);
      ctx.globalAlpha=boss.flash>0?.5:.22;
      ctx.fillStyle=boss.flash>0?TH.bossHi:TH.bossA;
      ctx.fillRect(0,bt,W,H-bt);
      ctx.globalAlpha=1;
    }else{
      const bg=ctx.createLinearGradient(0,bt,0,H);
      bg.addColorStop(0, boss.flash>0?TH.bossHi:TH.bossA);
      bg.addColorStop(.25,TH.bossB); bg.addColorStop(1,TH.bossC);
      ctx.fillStyle=bg; ctx.fillRect(0,bt,W,H-bt);
    }
    // Molten-Kante
    const smk=PIX['seam_'+THEMES.indexOf(TH)];
    if(smk){ for(let sx=0;sx<W;sx+=16) ctx.drawImage(smk,sx,bt-3,16,10); }
    else{
      const mg=ctx.createLinearGradient(0,bt-4,0,bt+10);
      mg.addColorStop(0,TH.seam); mg.addColorStop(1,TH.seamF);
      ctx.fillStyle=mg; ctx.fillRect(0,bt-2,W,12);
    }
    // Risse je nach HP
    ctx.strokeStyle=boss.flash>0?'#ff7a33':'#ff7a3366'; ctx.lineWidth=1.5;
    const cracks=Math.floor((1-hb)*6);
    for(let c=0;c<cracks;c++){
      const cx=40+c*(W-80)/6+((c*57)%23);
      ctx.beginPath(); ctx.moveTo(cx,bt+4);
      ctx.lineTo(cx+8,bt+18); ctx.lineTo(cx-4,bt+32); ctx.stroke();
    }
    // Augen folgen der Kugel
    let ex=W/2, tgt=balls[0];
    if(tgt) ex=Math.max(60,Math.min(W-60,tgt.x));
    ctx.fillStyle=boss.flash>0?'#fff':'#ffcf5c';
    ctx.beginPath(); ctx.arc(ex-22,bt+40,5,0,7); ctx.arc(ex+22,bt+40,5,0,7); ctx.fill();
    ctx.fillStyle='#12100e';
    ctx.beginPath(); ctx.arc(ex-20,bt+40,2.2,0,7); ctx.arc(ex+24,bt+40,2.2,0,7); ctx.fill();
  }

  // GLUT-Pool (der Balatro-Zähler)
  if(S.pool>0){
    const sc=1+S.poolPop*.3;
    const bmax=boss?boss.max:100, ratio=S.pool/bmax;
    const tier=ratio>=1.8?4:ratio>=1?3:ratio>=.5?2:ratio>=.25?1:0;
    const col=['#ffd257','#ffb347','#ff7a33','#ff4d2e','#fff6e8'][tier];
    ctx.save();
    ctx.translate(W/2,66); ctx.scale(sc,sc);
    ctx.textAlign='center';
    ctx.font='20px "Press Start 2P",monospace';
    /* Der Zahlenblock wird leicht nach rechts gesetzt, damit links das
       Amboss-Sprite Platz hat. Das Sprite ersetzt das frühere ⚒-Zeichen:
       die Pixelschrift kennt den Glyphen nicht, und auf Geräten ohne
       passende Systemschrift stand dort sonst ein leeres Kästchen. */
    const num=I18N.kurz(S.pool);
    const numW=ctx.measureText(num).width;
    ctx.strokeStyle='rgba(0,0,0,.7)'; ctx.lineWidth=5;
    ctx.strokeText(num,11,0);
    ctx.fillStyle=col; ctx.fillText(num,11,0);
    if(PIX.ico_anvil) ctx.drawImage(PIX.ico_anvil,-numW/2-8,-17,18,18);
    ctx.font='8px "Press Start 2P",monospace';
    ctx.fillStyle='#c7cfdd';
    ctx.fillText(t('fx.poolLabel',{v:I18N.d(comboMult(),1)}),0,18);
    ctx.restore();
    if(tier>=1&&!reduceMotion&&Math.random()<.35)
      parts.push({x:W/2+(Math.random()-.5)*100,y:56,vx:(Math.random()-.5)*30,vy:-60-Math.random()*70,t:0,life:.5,c:col,r:2});
  }

  /* Freie Plaetze aufleuchten lassen, solange gesetzt wird. Vor den
     Pins, damit die Pins obenauf liegen — und damit die Lupe, die das
     fertige Bild abgreift, sie mitzeigt. */
  if(S.mode==='place'&&S.placing){
    if(spotCache.key!==spotKey()) spotBacken();
    bgZeichnen(spotCache.ebene,.16);
  }

  // Pins: geschmiedete Nieten
  const PD=(PEG_R+PEG_PAD)*2;
  for(const p of pegs){
    const fl=Math.max(0,p.flash), c=pegColor(p.type);
    // Specials glühen atmend
    if(p.type!=='std'){
      const pulse=.22+.14*Math.sin(S.time*3+p.phase);
      ctx.globalAlpha=Math.min(1,pulse+fl*.5);
      ctx.fillStyle=c;
      ctx.beginPath(); ctx.arc(p.x,p.y,PEG_R+5+fl*5,0,7); ctx.fill();
      ctx.globalAlpha=1;
    }
    const ppx=PIX[pegKey(p.type)];
    if(ppx) ctx.drawImage(ppx,p.x-10,p.y-10,20,20);
    else ctx.drawImage(pegSprite(p.type),p.x-PD/2,p.y-PD/2,PD,PD);
    if(p.ed){
      const mw=p.ed>=2, gk=p.ed>=PIN_ED_MAX;
      ctx.globalAlpha=mw?(.6+.3*Math.sin(S.time*4+p.phase)):.8;
      ctx.strokeStyle=gk?'#ff7a2e':mw?'#ffe14d':'#bff4ff';
      ctx.lineWidth=mw?2:1.5;
      ctx.beginPath(); ctx.arc(p.x,p.y,PEG_R+3.5,0,7); ctx.stroke();
      /* Glutkern: zweiter, gegenlaeufig pulsierender Ring — unterscheidbar
         auch ohne Farbsehen. */
      if(gk){
        ctx.globalAlpha=.5+.4*Math.sin(S.time*4+p.phase+Math.PI);
        ctx.beginPath(); ctx.arc(p.x,p.y,PEG_R+6.5,0,7); ctx.stroke();
      }
      ctx.globalAlpha=1;
    }
    /* Verschmelzen: was keinen Partner hat, tritt zurueck; der gewaehlte
       Pin und seine Partner leuchten. */
    if(S.mode==='fuse'){
      const A=S.fuseA, an=A?(p===A||passtZum(A,p)):hatPartner(p);
      if(!an){
        ctx.globalAlpha=.6; ctx.fillStyle='#0a0d13';
        ctx.beginPath(); ctx.arc(p.x,p.y,PEG_R+2,0,7); ctx.fill(); ctx.globalAlpha=1;
      } else {
        ctx.globalAlpha=p===A?1:.55+.35*Math.sin(S.time*6);
        ctx.strokeStyle=p===A?'#ffffff':'#7dffa5'; ctx.lineWidth=2;
        ctx.beginPath(); ctx.arc(p.x,p.y,PEG_R+9,0,7); ctx.stroke(); ctx.globalAlpha=1;
      }
    }
    if(p.frozen>0){
      ctx.globalAlpha=.5; ctx.fillStyle='#9deeff';
      ctx.beginPath(); ctx.arc(p.x,p.y,PEG_R+1,0,7); ctx.fill();
      ctx.globalAlpha=.9; ctx.strokeStyle='#e8fbff'; ctx.lineWidth=1.5;
      ctx.beginPath(); ctx.arc(p.x,p.y,PEG_R+1,0,7); ctx.stroke();
      ctx.globalAlpha=1;
    }
    // Treffer: heißer Kern + expandierender Schockwellen-Ring
    if(fl>0){
      ctx.globalCompositeOperation='lighter';
      ctx.globalAlpha=fl*.85;
      ctx.fillStyle=c;
      ctx.beginPath(); ctx.arc(p.x,p.y,PEG_R-2.2,0,7); ctx.fill();
      ctx.globalAlpha=fl*.7;
      ctx.strokeStyle=c; ctx.lineWidth=2;
      ctx.beginPath(); ctx.arc(p.x,p.y,PEG_R+3+(1-fl)*15,0,7); ctx.stroke();
      ctx.globalCompositeOperation='source-over'; ctx.globalAlpha=1;
    }
  }

  // Platzier-Geist
  if(S.mode==='place'&&S.placeGhost&&S.placing){
    const gp=S.placeGhost, ok=validSpot(gp.x,gp.y);
    ctx.globalAlpha=.8;
    ctx.strokeStyle=ok?'#7dffa5':'#ff5d5d'; ctx.lineWidth=2; ctx.setLineDash([4,4]);
    ctx.beginPath(); ctx.arc(gp.x,gp.y,PEG_R+7,0,7); ctx.stroke(); ctx.setLineDash([]);
    ctx.globalAlpha=.85;
    const gpx=PIX[pegKey(S.placing)];
    if(gpx) ctx.drawImage(gpx,gp.x-10,gp.y-10,20,20);
    else ctx.drawImage(pegSprite(S.placing),gp.x-PD/2,gp.y-PD/2,PD,PD);
    if(S.placingEd){
      ctx.strokeStyle=S.placingEd===2?'#ffe14d':'#bff4ff'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.arc(gp.x,gp.y,PEG_R+3.5,0,7); ctx.stroke();
    }
    ctx.globalAlpha=1;
  }

  /* Anleitungs-Ring. Zeigt auf Leinwand-Ziele, fuer die es kein
     DOM-Element gibt — die Zielhilfe oben, der Boss unten. Gebaut wie der
     Platzier-Geist darueber, damit beides gleich aussieht. */
  const obs=obSchritt();
  if(obs&&obs.mark){
    const m=obs.mark();
    const puls=reduceMotion?1:(1+.12*Math.sin(S.time*4));
    ctx.save();
    ctx.strokeStyle='#ff7a33'; ctx.lineWidth=2.5; ctx.globalAlpha=.9;
    ctx.setLineDash([7,6]); ctx.lineDashOffset=reduceMotion?0:-S.time*30;
    ctx.beginPath(); ctx.arc(m.x,m.y,m.r*puls,0,7); ctx.stroke();
    ctx.setLineDash([]); ctx.restore();
  }

  // Kugeln: Plasma-Orbs in der getragenen Huelle. Gezeichnet von
  // kugelZeichnen() — demselben Zeichner, den die Huellen-Vorschau
  // benutzt, damit Vorschau und Spiel nicht auseinanderlaufen koennen.
  const sk=skinOf();
  for(const b of balls) kugelZeichnen(ctx,b,sk,S.time);

  // Fieber-Vignette
  if(fever()&&!reduceMotion&&(meta.flashAmt??100)>0){
    /* Die Fieber-Vignette pulsiert und gehoert damit zum selben Regler
       wie die Blitze — sonst stellt man die Blitze ab und das Bild
       atmet weiter. */
    const fa=(meta.flashAmt??100)/100;
    ctx.fillStyle='rgba(255,122,51,'+((0.05+0.04*Math.sin(S.time*8))*fa).toFixed(3)+')';
    ctx.fillRect(0,0,W,H);
  }

  // Ziel-Geist
  if(S.mode==='play'&&S.ballsLeft>0){
    const pulse=.5+.3*Math.sin(S.time*5);
    ctx.globalAlpha=pulse*.6;
    const gg=ctx.createRadialGradient(S.aimX,24,1,S.aimX,24,BALL_R*2.4);
    gg.addColorStop(0,'#54e0ff'); gg.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=gg;
    ctx.beginPath(); ctx.arc(S.aimX,24,BALL_R*2.4,0,7); ctx.fill();
    ctx.globalAlpha=pulse;
    const gsk=skinOf(), gkey=gsk.rainbow?'ball_plasma':'ball_'+gsk.id;
    if(PIX[gkey]) ctx.drawImage(PIX[gkey],S.aimX-8,16,16,16);
    else{ ctx.fillStyle='#9deeff'; ctx.beginPath(); ctx.arc(S.aimX,24,BALL_R,0,7); ctx.fill(); }
    ctx.strokeStyle='#54e0ff'; ctx.setLineDash([3,7]); ctx.lineWidth=1.5;
    ctx.beginPath(); ctx.moveTo(S.aimX,36); ctx.lineTo(S.aimX,96); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha=1;
  }

  // Partikel
  partikelZeichnen(ctx,parts);

  // Sprite-Animationen (Explosionen, Slam-Stern)
  for(const a of anims){
    const k=a.t/a.dur;
    if(a.key==='fx_explosion'&&PIX.fx_explosion){
      const fr=Math.min(5,Math.floor(k*6)), sz=24*a.scale;
      ctx.drawImage(PIX.fx_explosion,fr*24,0,24,24,a.x-sz/2,a.y-sz/2,sz,sz);
    }else if(a.key.startsWith('fx_slam')&&PIX[a.key]){
      /* Auf den Praefix statt auf den festen Namen: Der Slam-Effekt ist
         seit den Effekt-Saetzen austauschbar, und ein Vergleich auf
         'fx_slam' haette jeden gekauften Satz still verschluckt — die
         Animation waere einfach ausgeblieben. */
      const sz=24*a.scale*(1+k*1.6);
      ctx.globalAlpha=1-k;
      ctx.drawImage(PIX[a.key],a.x-sz/2,a.y-sz/2,sz,sz);
      ctx.globalAlpha=1;
    }
  }

  // Schadenszahlen, Slam-Zähler & Shouts
  for(const f of floats){
    if(f.roll!=null){
      ctx.globalAlpha=f.t<1.1?1:Math.max(0,1-(f.t-1.1)/.4);
      const size=Math.min(30,14+f.roll/60);
      ctx.font=size.toFixed(0)+'px "Press Start 2P",monospace';
      ctx.textAlign='center';
      ctx.strokeStyle='rgba(0,0,0,.75)'; ctx.lineWidth=6;
      const txt='-'+I18N.kurz(f.shown);
      ctx.strokeText(txt,f.x,f.y);
      ctx.fillStyle=f.roll>=300?'#ff7a33':'#ffcf5c';
      ctx.fillText(txt,f.x,f.y);
    } else if(f.shout){
      const gs=1+f.t*.6;
      ctx.globalAlpha=Math.max(0,1-f.t/1.1);
      ctx.save();
      ctx.translate(f.x,f.y); ctx.scale(gs,gs);
      ctx.font='18px "Press Start 2P",monospace'; ctx.textAlign='center';
      ctx.strokeStyle='rgba(0,0,0,.8)'; ctx.lineWidth=6; ctx.strokeText(f.txt,0,0);
      ctx.fillStyle=f.c; ctx.fillText(f.txt,0,0);
      ctx.restore();
    } else {
      ctx.globalAlpha=Math.max(0,1-f.t/.9);
      ctx.font=(f.big?'11px':'7px')+' "Press Start 2P",monospace';
      ctx.textAlign='center';
      ctx.strokeStyle='rgba(0,0,0,.65)'; ctx.lineWidth=3; ctx.strokeText(f.txt,f.x,f.y);
      ctx.fillStyle=f.c; ctx.fillText(f.txt,f.x,f.y);
    }
  }
  ctx.globalAlpha=1;
  // Mega-Slam-Blitz
  if(S.flash>0){
    /* Die Aufhellung laesst sich herunterregeln — sie ist der Teil der
       Darstellung, der bei Lichtempfindlichkeit stoert, und bisher liess
       sich nur das Schuetteln daempfen. */
    ctx.fillStyle='rgba(255,241,220,'+(S.flash*.55*((meta.flashAmt??100)/100)).toFixed(3)+')';
    ctx.fillRect(-10,-10,W+20,H+20);
  }

  // Lupe ganz zum Schluss, damit sie das fertige Bild abgreift
  /* Die Lupe gleicht den Finger aus, der die Stelle verdeckt. Am PC
     verdeckt der Mauszeiger nichts — dort waere sie nur im Weg. */
  if(S.mode==='place'&&S.placeGhost&&S.placing&&!CONFIG.pc) drawLoupe(S.placeGhost);

  ctx.restore();
}

/* ---------- Lupe beim Platzieren ----------
   Beim Setzen eines Pins liegt der Finger genau auf der Vorschau. Ob der
   Platz frei ist (grüner Ring) oder zu nah an einem Nachbarn (roter),
   sieht man darunter nicht. Die Lupe spiegelt den Ausschnitt vergrößert
   an den oberen Rand — auf die dem Finger abgewandte Seite, damit die
   Hand sie nicht gleich wieder verdeckt.

   Die Quelle ist die Zeichenfläche selbst. Deren Koordinaten sind
   Gerätepixel, während gezeichnet wird in logischen Einheiten — daher
   die Umrechnung über den Maßstab s. */
const LOUPE_R = 74;     // Radius im Bild (logisch)
/* Sichtweite im Spielmaßstab, also der Radius des gezeigten Ausschnitts.
   Er muss den nächsten Nachbarn GANZ enthalten: der liegt mindestens
   MIN_PEG_DIST entfernt und ist PEG_R breit.

   Vorher war der Ausschnitt an MIN_PEG_DIST-2 gekoppelt und damit
   kleiner als der Mindestabstand — ein gültiger Platz konnte deshalb
   gar keinen Nachbarn im Bild haben, und die Lupe zeigte fast nur leere
   Fläche um den Geisterpin. Jetzt sind die Nachbarn zu sehen, an denen
   man den Platz überhaupt beurteilt. */
const LOUPE_SICHT = MIN_PEG_DIST + PEG_R + 6;
const LOUPE_Z = LOUPE_R / LOUPE_SICHT;
function drawLoupe(gp){
  const ok = validSpot(gp.x, gp.y);
  const sicht = LOUPE_SICHT;                    // Radius des Ausschnitts

  const cx = gp.x < W / 2 ? W - LOUPE_R - 12 : LOUPE_R + 12;
  const cy = LOUPE_R + 12;

  ctx.save();
  // Schatten, damit die Lupe vom Brett abhebt
  ctx.globalAlpha = .45; ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.arc(cx, cy + 3, LOUPE_R + 3, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;

  ctx.beginPath(); ctx.arc(cx, cy, LOUPE_R, 0, 7); ctx.clip();
  ctx.fillStyle = '#141a26';
  ctx.fillRect(cx - LOUPE_R, cy - LOUPE_R, LOUPE_R * 2, LOUPE_R * 2);

  /* Der Ausschnitt wird GEZEICHNET, nicht von der Leinwand abfotografiert.
     Vorher stand hier drawImage(cv, ...) — eine Leinwand auf sich selbst
     zu kopieren zwingt den Zeichenstrom zum Anhalten und kostete
     gemessen 19,4 der 22,3 Millisekunden im Setz-Modus, also 87%.
     Im Ausschnitt liegen hoechstens eine Handvoll Pins; die neu zu
     zeichnen ist ungleich billiger. */
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(LOUPE_Z, LOUPE_Z);
  ctx.translate(-gp.x, -gp.y);
  ctx.imageSmoothingEnabled = false;

  // erlaubte Flaeche, damit die Lupe dieselbe Auskunft gibt wie das Brett
  ctx.globalAlpha = .16;
  ctx.fillStyle = '#7dffa5';
  ctx.fillRect(24, 100, W - 48, Math.max(0, playBottom() - 10 - 100));
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-out';
  for (const p of pegs) {
    if (Math.abs(p.x - gp.x) > sicht + MIN_PEG_DIST) continue;
    if (Math.abs(p.y - gp.y) > sicht + MIN_PEG_DIST) continue;
    ctx.beginPath(); ctx.arc(p.x, p.y, minPegDist(), 0, 7); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';

  // Pins im Ausschnitt
  for (const p of pegs) {
    if (Math.abs(p.x - gp.x) > sicht + PEG_R) continue;
    if (Math.abs(p.y - gp.y) > sicht + PEG_R) continue;
    const ppx = PIX[pegKey(p.type)];
    if (ppx) ctx.drawImage(ppx, p.x - 10, p.y - 10, 20, 20);
    else ctx.drawImage(pegSprite(p.type), p.x - PD / 2, p.y - PD / 2, PD, PD);
    if (p.ed) {
      ctx.strokeStyle = p.ed >= 3 ? '#ff7a2e' : p.ed === 2 ? '#ffe14d' : '#bff4ff';
      ctx.lineWidth = 1.5 / LOUPE_Z;
      ctx.beginPath(); ctx.arc(p.x, p.y, PEG_R + 3.5, 0, 7); ctx.stroke();
    }
  }

  // der Geisterpin selbst
  ctx.globalAlpha = .85;
  const gpx = PIX[pegKey(S.placing)];
  if (gpx) ctx.drawImage(gpx, gp.x - 10, gp.y - 10, 20, 20);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = ok ? '#7dffa5' : '#ff5d5d';
  ctx.lineWidth = 2 / LOUPE_Z;
  ctx.setLineDash([4 / LOUPE_Z, 4 / LOUPE_Z]);
  ctx.beginPath(); ctx.arc(gp.x, gp.y, PEG_R + 7, 0, 7); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  /* Fadenkreuz genau auf der Mitte: dort landet der Pin. */
  ctx.strokeStyle = ok ? '#7dffa5' : '#ff5d5d';
  ctx.globalAlpha = .9; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 9, cy); ctx.lineTo(cx - 3, cy);
  ctx.moveTo(cx + 3, cy); ctx.lineTo(cx + 9, cy);
  ctx.moveTo(cx, cy - 9); ctx.lineTo(cx, cy - 3);
  ctx.moveTo(cx, cy + 3); ctx.lineTo(cx, cy + 9);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();

  // Fassung in der Farbe der Gueltigkeit — die Antwort auf einen Blick
  ctx.strokeStyle = ok ? '#7dffa5' : '#ff5d5d';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(cx, cy, LOUPE_R, 0, 7); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.16)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cy, LOUPE_R - 3, 0, 7); ctx.stroke();
}


/* ---------- Artefakte (die "Joker") & Shop ---------- */
/* Artefakte ("Joker"). Name, Beschreibung und der Kurzwert auf der
   Karte kommen aus den Sprachdateien: art.<id>.n / .d / .s
   rar: 0 gewoehnlich, 1 selten, 2 legendaer, 3 mythisch. */
/* ---------- Artefakte -------------------------------------------
   rar 0..3 (gewoehnlich .. mythisch), tags = Archetyp(en), hooks =
   Wirkung als Daten (siehe Wirkungsregister weiter oben).
   Texte: art.<id>.n / .d / .s

   Einige Wirkungen greifen zu tief in die Physik oder den Ablauf, um
   sich in einen Haken zu fassen (Rettung, Magnetfeld, Abprall,
   Frost-Immunitaet, Faehigkeitstakt). Sie stehen weiterhin an ihrer
   Stelle im Code und lesen dort nur zusaetzlich artK(). */
const ARTIFACTS=[

  // ---- Glut: viele kleine Treffer, grosser Pool ----
  {id:'catcher',   icon:'🧲',  rar:0, price:45, tags:['glut'],
   hooks:{pool:[10,(v,c,k)=>v+Math.round(2*k)]}},
  {id:'echo',      icon:'🔁',  rar:1, price:65, tags:['glut'],
   hooks:{pool:[70,(v,c,k)=>{
     if(Math.random()>=.15*k) return v;
     floats.push({x:c.x,y:c.y-14,txt:t('fx.echo'),c:'#54e0ff',t:0,vy:-40});
     tone(1568,.1,'square',.15);
     return v*2;
   }]}},
  {id:'pyro',      icon:'💥',  rar:1, price:65, tags:['glut']},
  {id:'bounce',    icon:'🧱',  rar:1, price:60, tags:['glut']},
  {id:'precision', icon:'🎯',  rar:1, price:70, tags:['glut'],
   hooks:{pool:[50,(v,c,k)=>balls.length===1?Math.round(v*(1+.5*k)):v]}},
  {id:'quench',    icon:'🧊',  rar:1, price:60, tags:['glut']},
  {id:'rocket',    icon:'🚀',  rar:0, price:45, tags:['glut']},
  {id:'sun',       icon:'🌞',  rar:3, price:160, tags:['glut'],
   hooks:{pool:[60,(v,c,k)=>Math.round(v*(1+.3*k))]}},
  {id:'collector', icon:'🗃',  rar:1, price:75, tags:['glut'],
   hooks:{pool:[30,(v,c,k)=>v+Math.round(S.relics.length*k)]}},

  {id:'emberwell', icon:'🕳️',  rar:1, price:90, tags:['glut'],
   hooks:{pool:[25,(v,c,k)=>v+Math.round(tagCount('glut')*k)]}},
  {id:'smelter',   icon:'🏭',  rar:2, price:95, tags:['glut'],
   hooks:{pool:[26,(v,c,k)=>v+Math.round(artVal('smelter',0)*k)],
          waveEnd:[10,()=>artAdd('smelter',1,0,artMax(4,0.10))]}},
  {id:'cinder',    icon:'🌫️',  rar:0, price:40, tags:['glut'],
   hooks:{pool:[15,(v,c,k)=>v+Math.round(3*k)],
          gold:[50,(g)=>Math.round(g*.75)]}},
  {id:'furnace',   icon:'🔥',  rar:2, price:100, tags:['glut'],
   hooks:{pool:[62,(v,c,k)=>Math.round(v*(1+.07*tagCount('glut')*k))]}},
  {id:'sparkline', icon:'✨',  rar:1, price:65, tags:['glut'],
   hooks:{pool:[65,(v,c,k)=>S.forgeHits%7===0?Math.round(v*(1+1*k)):v]}},
  {id:'magma',     icon:'🌡',  rar:3, price:165, tags:['glut'],
   /* Deckel gesenkt (12 -> 8). Die mitwachsenden Artefakte bedienen
      alle drei Schadensfaktoren gleichzeitig und lagen dadurch beim
      Zwei- bis Viereinhalbfachen jedes Archetyps. Gesenkt wird der
      Endwert, nicht die Wachstumsrate — das Gefuehl "mein Artefakt
      wird staerker" bleibt. */
   hooks:{pool:[27,(v,c,k)=>v+Math.round(artVal('magma',0)*k)],
          waveEnd:[10,()=>artAdd('magma',2,0,artMax(8,0.10))]}},

  // ---- Hitze: lange Combo, Fieber ----
  {id:'keeper',    icon:'🌡️',  rar:1, price:60, tags:['hitze'],
   /* Das doppelte Zeitfenster allein war messbar wirkungslos: der Slam
      setzt die Combo nach jeder Kugel ohnehin zurueck, das Fenster
      greift also nur bei einer Flaute mitten im Flug. Der Waermespeicher
      haelt deshalb zusaetzlich die HAELFTE der Combo, wenn sie doch
      einmal auslaeuft. */
   hooks:{comboZeit:[10,(v,c,k)=>v+1*k],
          comboAblauf:[10,(v,c,k)=>v+.5*k]}},
  {id:'chain',     icon:'⛓️',  rar:1, price:70, tags:['hitze']},
  {id:'eternal',   icon:'♨️',  rar:1, price:70, tags:['hitze'],
   hooks:{feverAt:[10,(n,c,k)=>n-10*k]}},
  {id:'xheat',     icon:'🌋',  rar:2, price:100, tags:['hitze'],
   /* Zusaetzlich zum Faktor ein Stueck Combo-Deckel. Gemessen liegen
      nur 8 % der Slams ueber dem Deckel von 40, diese 8 % tragen aber
      77 % des Schadens — der Deckel ist damit der staerkste Hebel im
      Spiel und gehoerte nicht allein zwei Mythen. */
   hooks:{heat:[20,(m,c,k)=>m*(1+1*k)],
          comboCap:[15,(n,c,k)=>n+Math.round(10*k)]}},
  {id:'storm',     icon:'🌩',  rar:2, price:90, tags:['hitze']},
  {id:'sparkmage', icon:'⚡',  rar:1, price:60, tags:['hitze']},
  {id:'infinity',  icon:'♾',   rar:3, price:170, tags:['hitze'],
   hooks:{comboCap:[10,(n,c,k)=>n+Math.round(20*k)]}},

  {id:'bellows',   icon:'🎐',  rar:0, price:45, tags:['hitze'],
   /* Nicht das Combo-Fenster verlaengern: der Slam setzt die Combo nach
      jeder Kugel ohnehin zurueck, ein groesseres Fenster waere fast
      wirkungslos (siehe Combo-Halter). Stattdessen heizt der Blasebalg
      unmittelbar. */
   hooks:{pegHit:[10,(c,k)=>{
     if(S.forgeHits%5) return;
     S.combo+=Math.round(1*k);
     S.maxCombo=Math.max(S.maxCombo,S.combo);
   }]}},
  {id:'tempo',     icon:'🥁',  rar:1, price:70, tags:['hitze'],
   hooks:{heat:[30,(m,c,k)=>m*(1+.15*tagCount('hitze')*k)]}},
  {id:'afterburn', icon:'🌬️',  rar:1, price:70, tags:['hitze'],
   hooks:{comboKeep:[20,(v,c,k)=>v+.2*k]}},
  {id:'crescendo', icon:'📈',  rar:2, price:95, tags:['hitze'],
   hooks:{heat:[40,(m,c,k)=>m*(1+.05*artVal('crescendo',0)*k)],
          waveEnd:[10,()=>artAdd('crescendo',1,0,artMax(8,0.10))]}},
  {id:'flashpoint',icon:'🎇',  rar:2, price:90, tags:['hitze'],
   /* Gemessen 0,95x nach dem Veredeln: Die Schwelle sank so tief, dass
      sie am unteren Anschlag klebte und der zweite Schritt nichts mehr
      brachte. Untergrenze 6, damit Fieber nicht ab Combo 0 gilt — dann
      waere es kein Fieber mehr, sondern der Normalzustand. */
   hooks:{feverAt:[20,(n,c,k)=>Math.max(6,n-2*tagCount('hitze')*k)]}},
  {id:'everflame', icon:'🔆',  rar:3, price:170, tags:['hitze'],
   hooks:{comboCap:[20,(n,c,k)=>n+Math.round(20*k)],
          heat:[50,(m,c,k)=>m*(1+.35*k)]}},

  // ---- Amboss: wenige, gewaltige Slams ----
  /* Amboss und Hitze vervielfachen einmal je Slam, Pool-Haken feuern
     bei JEDEM Pin-Treffer. Gemessen bei Welle 16: Gold kommt damit auf
     Pool 1277, Amboss auf 455 — der Multiplikator war nie zu schwach,
     ihm fehlte die Grundlage. Ausgeglichen wird deshalb ueber die
     Faktoren, damit der Archetyp bleibt, was er ist. */
  {id:'anchor',    icon:'⚓',  rar:1, price:70, tags:['amboss'],
   hooks:{slam:[10,(m,c,k)=>m*(1+.6*k)]}},
  {id:'lastember', icon:'🕯️',  rar:2, price:90, tags:['amboss'],
   hooks:{slam:[20,(m,c,k)=>{
     if(!(S.ballsLeft===0&&balls.length===1)) return m;
     shout(t('fx.lastEmber'),2); return m*(1+1*k);
   }]}},
  {id:'firstslam', icon:'🥇',  rar:1, price:75, tags:['amboss'],
   hooks:{slam:[30,(m,c,k)=>{
     if(S.firstSlamDone) return m;
     S.firstSlamDone=true; shout(t('fx.firstSlam'),1); return m*(1+1*k);
   }]}},
  {id:'titan',     icon:'✊',  rar:2, price:100, tags:['hitze','amboss'],
   hooks:{comboKeep:[10,(v,c,k)=>v+.25*k]}},

  {id:'hammerhead',icon:'🔩',  rar:0, price:45, tags:['amboss'],
   hooks:{slam:[5,(m,c,k)=>m*(1+.25*k)]}},
  {id:'momentum',  icon:'💨',  rar:1, price:75, tags:['amboss'],
   hooks:{slam:[50,(m,c,k)=>m*(1+.12*tagCount('amboss')*k)]}},
  {id:'forgemaster',icon:'🛠️', rar:2, price:100, tags:['amboss'],
   hooks:{waveEnd:[10,(c,k)=>{
     /* Ueber einen eigenen Zaehler gedeckelt: der Einschlag waechst
        hoechstens auf das Dreifache, nicht unbegrenzt weiter. */
     const vor=artVal('forgemaster',0);
     const jetzt=artAdd('forgemaster',1,0,artMax(6,0.08));
     if(jetzt>vor) S.bossImpactMult+=.12*k;
   }]}},
  {id:'heavyplate',icon:'🛡️',  rar:1, price:70, tags:['amboss'], capDelta:-1,
   hooks:{slam:[6,(m,c,k)=>m*(1+.6*k)]}},
  {id:'singleblow',icon:'🗡️',  rar:2, price:95, tags:['amboss'],
   hooks:{slam:[55,(m,c,k)=>S.ballsLeft>=S.capacity-2?m*(1+1.5*k):m]}},
  {id:'worldbreaker',icon:'🌎',rar:3, price:175, tags:['amboss'],
   hooks:{slam:[60,(m,c,k)=>m*(1+Math.min(1.5,S.pool/2500)*k)]}},

  // ---- Schwarm: viele Kugeln ----
  {id:'twin',      icon:'👯',  rar:2, price:85, tags:['schwarm'],
   hooks:{slam:[45,(m,c,k)=>m*(1+.05*balls.length*k)]}},
  {id:'overdrive', icon:'☢️',  rar:2, price:95, tags:['schwarm']},
  {id:'feather',   icon:'🪶',  rar:0, price:40, tags:['schwarm']},
  {id:'magnet',    icon:'🧭',  rar:1, price:70, tags:['schwarm']},
  {id:'giant',     icon:'🔨',  rar:1, price:65, tags:['schwarm','glut'],
   hooks:{pool:[20,(v,c,k)=>v+Math.round(1*k)],
          ballR:[10,(r,c,k)=>BALL_R+1.5*k]}},
  {id:'tiny',      icon:'🪡',  rar:1, price:70, tags:['schwarm'], capDelta:1,
   /* Ebenfalls ohne Editionsfaktor auf der Verkleinerung: gemessen
      0,81x Schaden nach dem Veredeln. Kleiner heisst hier weniger
      Pin-Kontakt, und das ist der PREIS des Artefakts, nicht sein
      Nutzen — der Nutzen ist die zusaetzliche Kugel. Die Edition zahlt
      deshalb auf die Glut ein, nicht auf die Schrumpfung. */
   hooks:{ballR:[20,(r)=>has('giant')?r:BALL_R-1.5],
          pool:[20,(v,c,k)=>Math.round(v*(1+.12*(k-1)))]}},

  {id:'swarm',     icon:'🐝',  rar:1, price:70, tags:['schwarm'], capDelta:1,
   hooks:{pool:[36,(v,c,k)=>v+Math.round(tagCount('schwarm')*k)]}},
  {id:'hive',      icon:'🍯',  rar:2, price:95, tags:['schwarm'],
   /* Auch auf die Hitze, nicht nur auf den Pool: ein Schwarm-Bauweg
      hatte sonst gar keinen Vervielfacher und blieb dadurch weit hinter
      allen anderen zurueck (gemessen 0,22x gegen 0,81x). */
   hooks:{pool:[35,(v,c,k)=>v+Math.round(balls.length*2*k)],
          heat:[35,(m,c,k)=>m*(1+.035*balls.length*k)]}},
  {id:'featherfall',icon:'☁️', rar:0, price:40, tags:['schwarm'], capDelta:1,
   hooks:{slam:[70,(m)=>m*.9]}},
  {id:'ricochet',  icon:'🎱',  rar:1, price:65, tags:['schwarm'],
   /* Die Verkleinerung haengt BEWUSST nicht an der Edition. Vorher
      stand hier r-1*k: Veredeln machte die Kugel kleiner, sie traf
      weniger Pins und der Schaden fiel auf 0,70x (npm run editionen).
      Man zahlte 310 Gold dafuer, das Artefakt zu verschlechtern.
      Der Editionsfaktor wirkt jetzt auf den Nutzen — die Zahl der
      Abpraller —, nicht auf den Nachteil. */
   hooks:{ballR:[30,(r)=>Math.max(4,r-1)],
          pool:[30,(v,c,k)=>Math.round(v*(1+.15*(k-1)))]}},
  {id:'duplicant', icon:'👥',  rar:2, price:95, tags:['schwarm'],
   hooks:{waveEnd:[20,()=>{
     if(artAdd('duplicant',1,0)%2) return;
     if(S.capacity>=MAX_BALLS) return;
     S.capacity++; S.ballsLeft++;
   }]}},
  {id:'locust',    icon:'🦗',  rar:3, price:155, tags:['schwarm'], capDelta:3,
   hooks:{pool:[85,(v)=>Math.max(1,Math.round(v*.8))]}},

  // ---- Gold: Wirtschaft in Macht umwandeln ----
  {id:'vein',      icon:'⛏️',  rar:0, price:40, tags:['gold'],
   hooks:{gold:[10,(g,c,k)=>g+Math.round(6*k)]}},
  {id:'interest',  icon:'🏦',  rar:0, price:50, tags:['gold'],
   hooks:{zinsCap:[10,(n,c,k)=>n+Math.round(10*k)]}},
  {id:'alchemist', icon:'⚗️',  rar:0, price:40, tags:['gold']},
  {id:'greed',     icon:'🪙',  rar:0, price:45, tags:['gold']},
  {id:'midas',     icon:'👑',  rar:2, price:95, tags:['gold']},
  /* Die Teiler waren zu grob. Gemessen hat ein Spieler beim Wellenstart
     rund 25 + 10 je Welle in der Hand — der Shop nimmt ihm den Rest ab.
     Bei einem Teiler von 25 bzw. 40 zahlten diese beiden auf Welle 13
     also +6 und +3 Glut, waehrend ein magma dort +8 gibt. Der ganze
     Gold-Bauweg lag dadurch zwei- bis dreifach hinter den uebrigen.
     Wer horten WILL, kommt weiterhin schneller an die Deckel. */
  {id:'bull',      icon:'🐂',  rar:2, price:90, tags:['gold','glut'],
   hooks:{pool:[40,(v,c,k)=>v+Math.round(Math.min(20,Math.floor(S.gold/15))*k)]}},

  {id:'moneybags', icon:'💰',  rar:0, price:45, tags:['gold'],
   hooks:{gold:[30,(g,c,k)=>Math.round(g*(1+.5*k))]}},
  {id:'usury',     icon:'📜',  rar:1, price:70, tags:['gold'],
   hooks:{zinsCap:[20,(n,c,k)=>n+Math.round(6*tagCount('gold')*k)]}},
  {id:'goldrush',  icon:'⚒️',  rar:1, price:70, tags:['gold','glut'],
   hooks:{pool:[45,(v,c,k)=>v+Math.round(Math.min(25,Math.floor(S.gold/20))*k)]}},
  {id:'investor',  icon:'🏛️',  rar:2, price:90, tags:['gold'],
   hooks:{waveEnd:[20,(c,k)=>{ const n=artAdd('investor',1,0,15); S.gold+=Math.round(10*n*k); }]}},
  {id:'dragonhoard',icon:'🐉', rar:3, price:160, tags:['gold','amboss'],
   hooks:{slam:[65,(m,c,k)=>m*(1+Math.min(1.5,S.gold/1200)*k)]}},

  // ---- Risiko: hohe Varianz ----
  {id:'phoenix',   icon:'🐦‍🔥', rar:2, price:95, tags:['risiko']},
  {id:'frostguard',icon:'🔥',  rar:1, price:65, tags:['risiko']},
  {id:'timekeeper',icon:'⏳',  rar:2, price:90, tags:['risiko']},
  {id:'void2',     icon:'🕳',  rar:3, price:150, tags:['risiko']},
  {id:'dicecup',   icon:'🎰',  rar:1, price:70, tags:['risiko'],
   hooks:{pool:[75,(v,c,k)=>Math.random()<.25?Math.round(v*(1+2*k)):Math.round(v*.7)]}},
  {id:'pactstone', icon:'🪨',  rar:2, price:100, tags:['risiko'], slotDelta:-1,
   hooks:{slam:[7,(m,c,k)=>m*(1+1.2*k)]}},
  {id:'chaosmark', icon:'🌀',  rar:2, price:95, tags:['risiko'],
   hooks:{pool:[63,(v,c,k)=>Math.round(v*(1+.1*archetypeCount()*k))]}},
  {id:'oracle',    icon:'🔮',  rar:3, price:165, tags:['risiko'],
   hooks:{slam:[68,(m,c,k)=>m*(1+.08*tagCount('risiko')*artVal('oracle',1)*k)],
          waveEnd:[10,()=>artAdd('oracle',.5,1,artMax(2,0.04))]}},
  {id:'gamble',    icon:'🎲',  rar:3, price:150, tags:['risiko'],
   hooks:{slam:[40,(m,c,k)=>{
     if(Math.random()<.5){ shout(t('fx.gambleWin'),2); return m*(1+1*k); }
     floats.push({x:W/2,y:H*.4,txt:'×0,75 ...',c:'#8b95a8',t:0,vy:-30});
     return m*.75;
   }]}},
  /* ---- Endlos-Relikte (rar 4) ----
     Nur im Endlos: als Wahl nach dem Elite-Boss und selten im Angebot.
     Jedes ist sehr stark und hat einen spuerbaren Nachteil; sie belegen
     keinen Platz und lassen sich nicht veredeln (k bleibt unbenutzt).
     Gemessen mit tools/endlos.mjs --relikte=<id> (mitwachsender Bauweg,
     Welle 40, ohne Relikt 1,0x): glaskanone 2,4 · glutvertrag 2,3 ·
     sonnenschlund 1,7 · bleiherz 1,4 · kettenbrecher 1,2 · nullpunkt 1,2.
     Ein Relikt traegt also 1-6 Wellen weiter. Slam x3/x4 trugen zehn —
     zu viel fuer "das Endlos ist zu leicht". Die fieberkrone kam mit
     Slam x0,8 auf 0,87, schlechter als ohne, jetzt x0,9.
     Danach nochmals gesenkt (Slam x2->x1,5, x2,5->x1,75, Glut x2->x1,5,
     Pin x3->x2, Hitze x1,5->x1,3): Relikte multiplizieren sich. Die drei
     staerksten zusammen machten x10 und trugen von Welle 45 bis 60.
     Jetzt rund x4 — Wand ohne Relikte 26-29, mit diesen dreien 35-44.
     Nachteile, die nicht als Haken gehen, stehen im Code beim Namen:
     glutvertrag (waveClear), kettenbrecher/nullpunkt (reliktPinFaktor),
     glaskanone (Boss-Faehigkeit), gierschlund (priceOf). */
  {id:'sonnenschlund',icon:'🌑', ico:'ico_void2',   rar:4, price:220, tags:['amboss'], capDelta:-2,
   hooks:{slam:[90,(m)=>m*1.5]}},
  {id:'glutvertrag', icon:'📜', ico:'ico_brandmal', rar:4, price:220, tags:['glut'],
   hooks:{pool:[90,(v)=>v*1.5]}},
  {id:'kettenbrecher',icon:'⛓️', ico:'ico_chain',   rar:4, price:220, tags:['glut']},
  {id:'nullpunkt',   icon:'⚪', ico:'ico_anchor',   rar:4, price:220, tags:['glut']},
  {id:'glaskanone',  icon:'💥', ico:'ico_fist',     rar:4, price:220, tags:['amboss'],
   hooks:{slam:[91,(m)=>m*1.75]}},
  {id:'gierschlund', icon:'👄', ico:'ico_greed',    rar:4, price:220, tags:['gold'], slotDelta:2},
  {id:'bleiherz',    icon:'🫀', ico:'ico_aderlass', rar:4, price:220, tags:['hitze'],
   hooks:{heat:[90,(m)=>m*1.3], comboZeit:[90,(z)=>z*.5]}},
  {id:'fieberkrone', icon:'👑', ico:'ico_gamble',   rar:4, price:220, tags:['hitze'],
   hooks:{feverAt:[90,(f)=>f*.5], slam:[92,(m)=>m*.9]}},
];
function artName(id){ return t('art.'+id+'.n'); }
function artDesc(id){ return td('art.'+id+'.d'); }
function artStats(id){ return [td('art.'+id+'.s')]; }
/* Tooltip-Inhalt eines Artefakts (PC) als HTML. Fuer setAttribute so
   nehmen; in einem HTML-String gehoert I18N.esc() drumherum. */
function artTipp(id){
  const ed=S.artEd[id]||0;
  return ('<b>'+I18N.esc(artName(id))+(ed?' ['+I18N.esc(t('ed.'+ed))+']':'')+'</b>'
    +'<div class="tipstat">'+artStats(id).join(' · ')+'</div>'
    +'<div>'+artDesc(id)+'</div>');
}

/* Kugeln seltener im Angebot (Inhaber: "mehr Kugeln Items weniger
   Spawnrate"). "+1 Kugel" lag gleichverteilt unter zehn Angeboten bei
   rund jedem dritten Besuch (3 von 10) — mit 14 Kugeln als Deckel war
   das Brett frueh voller Kugeln und die Kugel kein Entschluss mehr. */
const KUGEL_GEWICHT = 0.3;
/* Kaufbare Pins und Dauer-Upgrades. Texte: pin.<id>.n / .d / .l */
const PIN_SHOP=[
  {id:'bumper', ci:'#ff9d6c', peg:true, price:25},
  {id:'gold',   ci:'#ffd257', peg:true, price:30},
  {id:'ember',  ci:'#ff7a33', peg:true, price:35},
  {id:'multi',  ci:'#f4f7ff', peg:true, price:45},
  {id:'split',  ci:'#54e0ff', peg:true, price:45},
  {id:'zap',    ci:'#ffe14d', peg:true, price:35},
  {id:'boost',  ci:'#7dffa5', peg:true, price:40},
  {id:'ballup', ci:'#7dffa5', price:60, gewicht:KUGEL_GEWICHT},
  {id:'slotup', ci:'#c9a8ff', price:75},
];
/* ---------- Verbrauchsgegenstaende ------------------------------
   Einmal nutzbar, hoechstens zwei auf der Hand. Sie sind der aktive
   Gegenpol zu den Artefakten: Artefakte wirken dauernd von selbst,
   diese hier verlangen eine Entscheidung, WANN man sie einloest.

   kann() sagt, ob der Gegenstand gerade etwas bewirken kann — ohne das
   liesse er sich in Lagen einloesen, in denen er verpufft (Veredeln
   ohne Artefakt, Umschmieden ohne freie Pins).
   Texte: use.<id>.n / .d */
const ITEM_SLOTS=2;
const CONSUMABLES=[
  {id:'veredeln',  icon:'✨', ico:'fx_slam',   price:60,
   kann:()=>S.relics.some(id=>(S.artEd[id]||0)<2&&S.artEd[id]!==3),
   tu:()=>{ const w=S.relics.filter(id=>(S.artEd[id]||0)<2&&S.artEd[id]!==3);
     const id=w[Math.floor(Math.random()*w.length)];
     S.artEd[id]=(S.artEd[id]||0)+1;
     return t('use.veredeln.ok',{name:artName(id),ed:t('ed.'+S.artEd[id])}); }},
  {id:'verdunkeln',icon:'🌑', ico:'ico_gem',   price:110,
   kann:()=>S.relics.some(id=>S.artEd[id]!==3),
   tu:()=>{ const w=S.relics.filter(id=>S.artEd[id]!==3);
     const id=w[Math.floor(Math.random()*w.length)];
     S.artEd[id]=3;
     return t('use.verdunkeln.ok',{name:artName(id)}); }},
  {id:'umschmieden',icon:'🔨',ico:'ico_anvil', price:50,
   kann:()=>pegs.some(p=>p.type==='std'),
   tu:()=>{ const arten=['ember','multi','split','gold','bumper','zap','boost'];
     const frei=pegs.filter(p=>p.type==='std'); let n=0;
     for(let i=0;i<3&&frei.length;i++){
       const p=frei.splice(Math.floor(Math.random()*frei.length),1)[0];
       p.type=arten[Math.floor(Math.random()*arten.length)]; n++;
     }
     return t('use.umschmieden.ok',{n}); }},
  {id:'neuwurf',   icon:'↻',  ico:'ico_key',   price:35,
   kann:()=>S.mode==='shop',
   tu:()=>{ rollShopOffers(); return t('use.neuwurf.ok'); }},
  {id:'glutbad',   icon:'🛁', ico:'peg_ember', price:55,
   kann:()=>true,
   tu:()=>{ S.pool+=250; S.poolPop=1; return t('use.glutbad.ok',{n:250}); }},
  {id:'nachschub', icon:'📦', ico:'ball_plasma',price:80, gewicht:KUGEL_GEWICHT,
   kann:()=>S.capacity<MAX_BALLS,
   tu:()=>{ S.capacity=Math.min(MAX_BALLS,S.capacity+2);
     S.ballsLeft=Math.min(S.capacity,S.ballsLeft+2);
     return t('use.nachschub.ok',{n:S.capacity}); }},
  {id:'zinsbrief', icon:'💵', ico:'ico_coins', price:30,
   kann:()=>true,
   tu:()=>{ S.gold+=60; return t('use.zinsbrief.ok',{n:60}); }},
  {id:'politur',   icon:'💎', ico:'ico_tag',   price:65,
   kann:()=>pegs.some(p=>(p.ed||0)<2),
   tu:()=>{ const w=pegs.filter(p=>(p.ed||0)<2); let n=0;
     for(let i=0;i<3&&w.length;i++){
       const p=w.splice(Math.floor(Math.random()*w.length),1)[0];
       p.ed=(p.ed||0)+1; n++;
     }
     return t('use.politur.ok',{n}); }},
  {id:'platzbrief',icon:'🗝', ico:'ico_key',   price:120,
   kann:()=>true,
   tu:()=>{ S.relicSlots++; return t('use.platzbrief.ok',{n:S.relicSlots}); }},
  {id:'brandmal',  icon:'🔥', ico:'peg_ember', price:60,
   kann:()=>pegs.some(p=>p.type!=='ember'),
   tu:()=>{ const w=pegs.filter(p=>p.type!=='ember'); let n=0;
     for(let i=0;i<4&&w.length;i++){
       const p=w.splice(Math.floor(Math.random()*w.length),1)[0];
       p.type='ember'; n++;
     }
     return t('use.brandmal.ok',{n}); }},
  {id:'wetzstein', icon:'🪒', ico:'ico_fist',  price:95,
   kann:()=>true,
   tu:()=>{ S.bossImpactMult+=.25;
     return t('use.wetzstein.ok',{n:Math.round(S.bossImpactMult*100)}); }},
  {id:'aderlass',  icon:'🩸', ico:'ico_warn',  price:25,
   kann:()=>S.relics.length>0,
   tu:()=>{ const id=S.relics[Math.floor(Math.random()*S.relics.length)];
     const g=sellValue(id);
     S.relics=S.relics.filter(r=>r!==id); applyArtDeltas(id,-1);
     delete S.artEd[id]; delete S.artState[id];
     S.gold+=g; renderRelics();
     return t('use.aderlass.ok',{name:artName(id),n:g}); }},
  /* --- Wirkungen mitten in der Welle. Sie machen den Zeitpunkt zur
         Entscheidung: der Zweitschlag lohnt bei vollem Pool, die
         Zeitlupe bei der letzten Kugel. --- */
  {id:'zweitschlag',icon:'⚡', ico:'ico_fist',   price:70,
   kann:()=>S.pool>0,
   tu:()=>{ const v=Math.round(S.pool*.6); S.pool+=v; S.poolPop=1;
     return t('use.zweitschlag.ok',{n:v}); }},
  {id:'zeitlupe',  icon:'⏱', ico:'ico_cal',    price:45,
   kann:()=>S.mode==='play'&&balls.length>0,
   tu:()=>{ S.slow=Math.max(S.slow,2.5); return t('use.zeitlupe.ok'); }},
  {id:'anziehung', icon:'🧲', ico:'ico_magnet', price:55,
   kann:()=>balls.length>0,
   tu:()=>{ let n=0;
     for(const b of balls){ const z=pegs.filter(p=>p.type!=='std');
       if(!z.length) break;
       const q=z[Math.floor(Math.random()*z.length)];
       const dx=q.x-b.x, dy=q.y-b.y, d=Math.hypot(dx,dy)||1;
       b.vx+=dx/d*260; b.vy+=dy/d*160; n++; }
     return t('use.anziehung.ok',{n}); }},
  {id:'zweitkugel',icon:'◉', ico:'ball_plasma', price:50,
   kann:()=>S.mode==='play'&&balls.length>0,
   tu:()=>{ const b=balls[0];
     balls.push({id:++ballId,x:Math.max(20,Math.min(W-20,b.x+14)),y:b.y,
       vx:-b.vx,vy:b.vy,r:b.r,mult:b.mult,hits:{},still:0,once:{},trail:[]});
     return t('use.zweitkugel.ok'); }},
  {id:'kuehlung',  icon:'❄', ico:'ico_gem',    price:40,
   kann:()=>S.combo>0,
   tu:()=>{ S.comboTimer=Math.max(S.comboTimer,12);
     return t('use.kuehlung.ok',{n:S.combo}); }},
  {id:'zuendung',  icon:'🔥', ico:'peg_ember',  price:60,
   kann:()=>S.combo<40,
   tu:()=>{ const v=Math.min(40,S.combo+15)-S.combo;
     S.combo+=v; S.maxCombo=Math.max(S.maxCombo,S.combo);
     S.comboTimer=3.0*runHook('comboZeit',1,{});
     updateHeat(); return t('use.zuendung.ok',{n:S.combo}); }},
  {id:'schroepfen',icon:'🩹', ico:'ico_medal',  price:85,
   kann:()=>!!boss&&boss.hp>0,
   tu:()=>{ const v=Math.round(boss.max*.08); applyBossDamage(v);
     return t('use.schroepfen.ok',{n:I18N.kurz(v)}); }},
  {id:'weitsicht', icon:'👁', ico:'ico_book',   price:35,
   kann:()=>S.mode==='shop',
   tu:()=>{ S.rerollCost=0; rollShopOffers();
     return t('use.weitsicht.ok'); }},
];
function useName(id){ return t('use.'+id+'.n'); }
function useDesc(id){ return td('use.'+id+'.d'); }

/* Die Hand im Spiel: waehrend einer Welle einloesbar.
   Ohne das waeren Verbrauchsgegenstaende reine Shop-Kaeufe — der Reiz
   liegt aber darin, den richtigen Moment zu waehlen (Glutbad kurz vor
   dem Slam, Nachschub wenn die Kugeln ausgehen). */
/* Zwei Handplaetze, IMMER sichtbar — auch leer.
   Die Leiste erschien frueher erst mit dem ersten Gegenstand und
   verschwand beim Einloesen wieder. Damit sprang die Hoehe des
   Spielfelds mitten im Lauf: Das Brett schrumpfte und wuchs, die Pins
   rueckten nach, und man zielte auf ein Feld, das sich unter dem Finger
   veraenderte. Zwei reservierte Plaetze kosten etwas Hoehe, dafuer
   steht das Brett still. */
const HAND_PLAETZE = 2;
function renderItems(){
  const bar=document.getElementById('itemBar');
  bar.innerHTML='';
  bar.hidden=false;
  for(let i=0;i<HAND_PLAETZE;i++){
    const id=S.items[i];
    if(!id){
      const leer=document.createElement('div');
      leer.className='itemchip leer';
      leer.setAttribute('aria-hidden','true');
      bar.appendChild(leer);
      continue;
    }
    const c=CONSUMABLES.find(x=>x.id===id); if(!c) continue;
    const el=document.createElement('button');
    el.className='itemchip'+(c.kann()?'':' aus');
    el.innerHTML=(ico(c.ico,16)||c.icon)+' '+useName(id);
    el.title=useName(id);
    el.onclick=()=>useItem(i);
    bar.appendChild(el);
  }
}

/* Einen Gegenstand von der Hand einloesen. */
function useItem(idx){
  const id=S.items[idx]; if(!id) return;
  const it=CONSUMABLES.find(c=>c.id===id); if(!it) return;
  if(!it.kann()){ toast(t('use.cant')); return; }
  const meldung=it.tu();
  S.items.splice(idx,1);
  sfx.win(); buzz([15,25]);
  toast(meldung);
  updateHUD(); renderRelics(); renderItems();
  if(S.mode==='shop') buildShopDOM();
}

function pinName(id){ return t('pin.'+id+'.n'); }
function pinDesc(id){ return td('pin.'+id+'.d'); }
/* Kurzwerte auf der Pin-Karte. Editionen skalieren die Zahlen:
   Poliert x1,5 · Meisterwerk x2 — deshalb wird hier lokalisiert
   formatiert statt fest mit Komma geschrieben. */
function pinStats(it,ed){
  const m=ed===2?2:ed===1?1.5:1;
  const f=v=>{ const x=v*m; return Number.isInteger(x)?String(x):I18N.d(x,1); };
  switch(it.id){
    case 'bumper': return [t('ps.plusEmber',{v:f(8)}), t('ps.hard')];
    // td(), weil der Kurzwert das Muenz-Sprite enthaelt und in
    // innerHTML landet (Shop-Karte und Kompendium).
    case 'gold':   return [td('ps.perHit',{v:'+'+f(8)}), t('ps.plusEmber',{v:f(1)})];
    case 'ember':  return [t('ps.aoe',{v:'+'+f(20)}), t('ps.chain')];
    case 'multi':  return [t('ps.ballMult',{v:(ed>=3?4:ed===2?3:2)}), t('ps.cap8')];
    case 'split':  return [ed===2?t('ps.split3'):t('ps.split2')];
    case 'zap':    return [t('ps.zapChance',{v:f(10)}), t('ps.base',{v:f(2)})];
    case 'boost':  return [t('ps.plusEmber',{v:f(2)}), t('ps.catapult')];
    case 'ballup': return [t('ps.ballWave')];
    case 'slotup': return [t('ps.slot')];
  }
  return [];
}
function pinLong(id){ return td('pin.'+id+'.l'); }
/* Erfolge. Titel/Text: ach.<id>.n / .d — f() ist die Bedingung. */
const ACH=[
  {id:'firstwin', f:()=>meta.stats.wins>=1},
  {id:'w15',      f:()=>meta.best>=15},
  {id:'slam10k',  f:()=>meta.stats.bestSlam>=10000},
  {id:'combo60',  f:()=>meta.stats.maxCombo>=60},
  {id:'art15',    f:()=>(meta.stats.artSeen||[]).length>=15},
  {id:'myth1',    f:()=>meta.stats.mythFound>=1},
  {id:'runs10',   f:()=>meta.stats.runs>=10},
  {id:'balls500', f:()=>meta.stats.ballsDropped>=500},
  {id:'daily5',   f:()=>meta.stats.dailies>=5},
  {id:'pegs50',   f:()=>meta.stats.pegsPlaced>=50},

  /* ---- mittel: erreicht man, wenn man das Spiel wirklich spielt ---- */
  {id:'wins5',    f:()=>meta.stats.wins>=5},
  {id:'w20',      f:()=>meta.best>=20},
  {id:'glutkern', f:()=>(meta.stats.glutkerne||0)>=1},
  {id:'slam100k', f:()=>meta.stats.bestSlam>=100000},
  {id:'skins25',  f:()=>(meta.skins||[]).length>=25},
  {id:'pegs300',  f:()=>meta.stats.pegsPlaced>=300},

  /* ---- schwer: verlangt gezieltes Sammeln oder viele Laeufe ---- */
  {id:'art40',    f:()=>(meta.stats.artSeen||[]).length>=40},
  {id:'myth10',   f:()=>meta.stats.mythFound>=10},
  {id:'meister5', f:()=>(meta.stats.masterworks||0)>=5},
  {id:'skinsAll', f:()=>(meta.skins||[]).length>=SKINS.length},

  /* ---- sehr schwer: EIN Erfolg, der wirklich weh tut ----
     Welle 40 im Endlos. Der Boss hat dort ueber zwei Millionen
     Lebenspunkte (gemessen mit `npm run smoke`, Pruefung "Form der
     HP-Kurve"); die Simulation kommt nie in die Naehe. Genau deshalb
     steht er hier: als Marke fuer die, die es trotzdem schaffen. */
  {id:'w40',      f:()=>meta.best>=40},
];
function checkAch(){
  for(const a of ACH){
    if(meta.achUnlocked.includes(a.id)) continue;
    if(a.f()){
      meta.achUnlocked.push(a.id);
      toast(ico('ico_medal',13)+' '+t('stats.achGot',{name:t('ach.'+a.id+'.n')}));
      sfx.coin3(); buzz([15,30,15]);
    }
  }
  saveMeta();
}
function has(id){ return S.relics.includes(id); }

/* ---------- Wirkungsregister --------------------------------------
   Frueher stand jede Artefaktwirkung als eigenes if mitten im Spielcode
   (rund 40 Stellen). Das trug, solange jedes Artefakt eine feste Zahl
   beisteuerte. Mit Editionen (dieselbe Wirkung staerker) und
   mitwachsenden Zaehlern braucht es aber EINE Stelle, an der die Zahl
   eines Artefakts entsteht — sonst muesste jeder Faktor an 40 Stellen
   einzeln eingewebt werden.

   Ein Artefakt beschreibt seine Wirkung deshalb als Daten:

     hooks:{ pool:[10, (v,c,k)=> v + 2*k] }

   10 ist die Reihenfolge, v der bisherige Wert, c der Zusammenhang
   (Pin, Kugel), k der Editionsfaktor.

   Die Reihenfolge ist bedeutsam und deshalb ausdruecklich angegeben:
   erst Zuschlaege, dann Vervielfacher — und zwischen zwei Vervielfachern
   entscheidet sie ueber die Rundung. Die Zahlen bilden genau die Abfolge
   ab, die vorher fest im Code stand. */

/* Die sechs Archetypen. Reihenfolge bestimmt die Gliederung im
   Kompendium und ist bewusst die des Schadensflusses: erst sammeln
   (Glut), dann steigern (Hitze), dann auszahlen (Amboss). */
const TAGS = ['glut','hitze','amboss','schwarm','gold','risiko'];

/* Obergrenzen gegen das Weglaufen.
   Gemessen an einem echten Run: bei Welle 46 standen 51 Kugeln und 120
   Pins auf dem Brett — jede Welle wurde damit von einer einzigen Kugel
   entschieden, und eine Welle zu spielen dauerte ewig. Beides ist
   jetzt begrenzt. */
const MAX_BALLS = 14;
const MAX_SLOTS = 8;    // ueber den Shop erreichbar

/* KEINE Pin-Grenze mehr (Wunsch des Inhabers, Dezember 2026).
   Bis hierher deckelte maxPegs() die Zahl je nach Bretthoehe bei 85 bis
   150 Pins — gemeldet als "die Plinko-Begrenzung ist schlecht": das
   Brett sah halb leer aus, war aber "voll", und ab da gab es nichts mehr
   zu bauen. Begrenzt wird jetzt nur noch der PLATZ (freieStelle(),
   validSpot() mit Mindestabstand). Ist er erschoepft, wird aus einem
   Pinkauf ein Umbau, und Pins verschmelzen schafft im Endlos Platz.
   Auf der Siegwelle hat ein Spieler gemessen rund 75 Pins; die Grenze
   griff im Lauf bis Welle 16 also nicht. */

/* ---------- Pins verschmelzen (nur Endlos) ----------
   Zwei Pins gleicher Art und Edition werden zu einem Pin der naechsten
   Edition: Normal -> Poliert x1,5 -> Meisterwerk x2 -> Glutkern x3.
   Rechnerisch verliert man dabei Wirkung (zwei Meisterwerke = x4, ein
   Glutkern = x3), gewinnt aber einen Platz. Das ist die Entscheidung,
   die ein volles Brett im Endlos wieder interessant macht: Dichte
   gegen Platz. Bezahlt wird erst, wenn das Paar feststeht. */
const PIN_ED_FAKTOR = [1, 1.5, 2, 3];   // normal · Poliert · Meisterwerk · Glutkern
const PIN_ED_MAX = 3;
const PIN_ED_NAME = ['', 'ed.pin1', 'ed.pin2', 'ed.pin3'];
const VERSCHMELZ_KOSTEN = [40, 80, 160]; // je Ausgangsedition, vor preisFaktor()
function pinFaktor(p){ return PIN_ED_FAKTOR[p.ed||0]||1; }
function verschmelzKosten(ed){ return priceOf(VERSCHMELZ_KOSTEN[ed||0]); }
function passtZum(a,b){
  return !!(a&&b&&a!==b&&a.type===b.type&&(a.ed||0)===(b.ed||0)&&(a.ed||0)<PIN_ED_MAX);
}
function hatPartner(p){ return pegs.some(q=>passtZum(p,q)); }
/* Guenstigstes moegliches Paar auf dem Brett, null wenn es keins gibt. */
function verschmelzAb(){
  let k=null;
  for(const p of pegs) if(hatPartner(p)){ const c=verschmelzKosten(p.ed); if(k===null||c<k) k=c; }
  return k;
}
function pinsVerschmelzen(a,b){
  if(!passtZum(a,b)) return false;
  a.ed=(a.ed||0)+1; a.flash=1;
  pegs.splice(pegs.indexOf(b),1);
  burst(b.x,b.y,pegColor(b.type),10);
  burst(a.x,a.y,a.ed>=PIN_ED_MAX?'#ff7a2e':'#ffe14d',18,true);
  if(a.ed>=PIN_ED_MAX){ meta.stats.glutkerne=(meta.stats.glutkerne||0)+1; checkAch(); }
  return true;
}
function pinUnter(x,y){
  let best=null,bd=26;
  for(const p of pegs){ const d=Math.hypot(p.x-x,p.y-y); if(d<bd){bd=d;best=p;} }
  return best;
}

const ED_FAKTOR = [1, 1.5, 2, 1];   // normal · Poliert · Meisterwerk · Negativ

/* Editionsfaktor eines besessenen Artefakts. Negativ (3) wirkt normal
   stark, belegt dafuer keinen Platz. */
function artK(id){ return ED_FAKTOR[S.artEd[id]||0]*(legiertMit(id)?LEGIER_K:1); }

/* ---------- Legierung (nur Endlos) ----------
   Volle Artefaktplaetze waren im Endlos die zweite Wand: Neues ging nur
   gegen Altes. Zwei Artefakte werden zu einer Legierung — beide wirken
   mit x0,75, belegen zusammen EINEN Platz. Zwei Drittel Wirkung je Platz
   mehr, aber jedes Artefakt schwaecher: wieder eine Entscheidung statt
   eines Automatismus. Relikte und Negativ belegen ohnehin keinen Platz
   und bleiben draussen. Gezaehlt werden nur Paare, deren beide Teile
   noch da sind — so kann kein Weg, der Artefakte entfernt, eine
   verwaiste Legierung hinterlassen. */
const LEGIER_K = 0.75;
const LEGIER_KOSTEN = 120;   // vor preisFaktor()
function legiertePaare(){ return (S.legiert||[]).filter(p=>has(p[0])&&has(p[1])); }
function legiertMit(id){
  const p=legiertePaare().find(p=>p[0]===id||p[1]===id);
  return p ? (p[0]===id?p[1]:p[0]) : null;
}
function legierbar(id){
  return !!S.endless&&has(id)&&!istRelikt(id)&&S.artEd[id]!==3&&!legiertMit(id);
}
function legierKosten(){ return priceOf(LEGIER_KOSTEN); }
function legieren(a,b){
  if(a===b||!legierbar(a)||!legierbar(b)) return false;
  const k=legierKosten();
  if(S.gold<k) return false;
  S.gold-=k;
  S.legiert=legiertePaare().concat([[a,b]]);
  return true;
}
let legierWahl=null, legierModus=false;

/* Wie viele Plaetze belegt sind. Negativ zaehlt nicht mit — das ist der
   einzige Ausweg aus der Platzgrenze, so wie bei Balatro. */
function istRelikt(id){ const a=ARTIFACTS.find(x=>x.id===id); return !!a&&a.rar===4; }
/* Endlos-Relikte belegen keinen Platz: Sie kommen als Belohnung, und
   ein voller Lauf soll sie trotzdem nehmen koennen. */
function usedSlots(){ return S.relics.filter(id=>S.artEd[id]!==3&&!istRelikt(id)).length-legiertePaare().length; }
function slotsFree(){ return usedSlots()<S.relicSlots; }

/* Wie viele der eigenen Artefakte diese Marke tragen. Grundlage aller
   Synergie-Artefakte: sie lesen Marken statt fester Kennungen, damit je
   Archetyp mehrere Wege statt eines Rezepts entstehen. */
function tagCount(tag){
  let n=0;
  for(const id of S.relics){
    const a=ARTIFACTS.find(x=>x.id===id);
    if(a&&a.tags&&a.tags.includes(tag)) n++;
  }
  return n;
}

/* Wie viele VERSCHIEDENE Archetypen man haelt. Belohnt Breite statt
   Tiefe — das Gegenstueck zu tagCount(). */
function archetypeCount(){
  const gesehen={};
  for(const id of S.relics){
    const a=ARTIFACTS.find(x=>x.id===id);
    if(a&&a.tags) for(const tg of a.tags) gesehen[tg]=1;
  }
  return Object.keys(gesehen).length;
}

/* Artefakte, die Kugelzahl oder Artefaktplaetze dauerhaft veraendern,
   tun das einmalig beim Kauf und nehmen es beim Verkauf zurueck.
   Vorher stand das als Sonderfall fuer "tiny" im Kaufcode. */
function applyArtDeltas(id,vz){
  const a=ARTIFACTS.find(x=>x.id===id); if(!a) return;
  if(a.capDelta){
    S.capacity=Math.max(1,Math.min(MAX_BALLS,S.capacity+a.capDelta*vz));
    if(vz>0) S.ballsLeft=Math.max(0,Math.min(S.capacity,S.ballsLeft+a.capDelta));
  }
  if(a.slotDelta) S.relicSlots=Math.max(1,S.relicSlots+a.slotDelta*vz);
}

/* Zaehler eines mitwachsenden Artefakts. */
function artVal(id,start){ const v=S.artState[id]; return v===undefined?(start||0):v; }
/* Zaehler erhoehen, mit Deckel.
   Ohne Deckel wachsen mitwachsende Artefakte linear je Welle weiter,
   und mehrere davon vervielfachen sich gegenseitig. In einem echten Run
   ergab das bei Welle 46 das 260-fache dessen, was der Boss aushaelt —
   dagegen kann keine HP-Kurve gewinnen. Das ist ein Weglaufen, kein
   Balance-Problem, und wird an der Quelle begrenzt. */
/* Im Endlos-Modus wachsen die Deckel der mitwachsenden Artefakte mit.
   Gemessen an einem echten Bauweg aus Welle 23: mit festen Deckeln ist
   die Schlagkraft FLACH — 1,89 Mio auf Welle 16 wie auf Welle 34, weil
   alle Zaehler laengst anstehen. Eine flache Obergrenze heisst aber,
   dass sich "der Sieg soll hart sein" und "Endlos traegt bis Welle 35"
   gegenseitig ausschliessen: je haerter die Siegwelle, desto frueher
   die Wand.
   Deshalb hebt der Endlos-Modus die Deckel an, und zwar so, dass die
   Schlagkraft ungefaehr der HP-Rampe folgt. Das ist bewusst KEINE
   Rueckkehr zum frueheren Weglaufen: dort war die Rampe flach und die
   Zaehler unbegrenzt, hier waechst beides zusammen. */
function endlosWellen(){
  return S.endless ? Math.max(0, S.wave - CONFIG.winWave) : 0;
}
/* Multiplikativ, nicht additiv. Mit einem additiven Zuwachs waechst der
   Schaden LINEAR (gemessen: +6 % je Welle), die Boss-HP dagegen
   exponentiell — das holt linear nie ein, die Wand kam nach vier
   Wellen. Nur ein multiplikativer Deckel kann einer exponentiellen
   Kurve folgen. */
/* ... aber nur mit einem ZEHNTEL der Rate.
   Gemessen mit tools/endlos.mjs (ausgereizter Spieler, mitwachsender
   Bauweg mit magma, smelter, crescendo, forgemaster), Schaden / Boss-HP:

     Welle            16    25    30    35    40    50   100
     volle Rate      34x   25x   34x   36x   38x   33x  2,8x   keine Wand
     1/4, neue HP    34x  6,2x  4,4x  2,6x  1,6x  0,6x         Wand ~45
     1/10, neue HP   34x  5,4x  3,5x  1,8x  1,0x               Wand ~40

   Gemeldet als "sehr einfach auf 75". Die Deckel wuchsen je Artefakt um
   8-10 %, und weil sich die Zaehler gegenseitig vervielfachen, wuchsen
   vier davon zusammen um rund 46 % je Welle — schneller als der Boss.
   Mit einem Zehntel wachsen mitwachsende Bauwege weiter mit (sie sollen
   sich lohnen), aber klar langsamer als der Boss. Ein fester Glut-
   Bauweg trifft die Wand bei Welle 32. Pruefung "Endlos hat eine Wand"
   in tools/smoke.mjs. */
const ENDLOS_DECKEL_ANTEIL = 0.10;
function artMax(basis, rate){
  return basis * Math.pow(1+rate*ENDLOS_DECKEL_ANTEIL, endlosWellen());
}
function artAdd(id,d,start,max){
  const v=artVal(id,start)+d;
  S.artState[id]=(max!==undefined)?Math.min(max,v):v;
  return S.artState[id];
}

/* Haken werden beim ersten Gebrauch eingesammelt und sortiert.
   Nicht beim Laden: ARTIFACTS steht weiter unten in der Datei. */
let HOOKS=null;
function hooksOf(name){
  if(!HOOKS){
    HOOKS={};
    for(const a of ARTIFACTS){
      for(const n in (a.hooks||{})){
        const [ord,fn]=a.hooks[n];
        (HOOKS[n]=HOOKS[n]||[]).push({id:a.id,ord,fn});
      }
    }
    for(const n in HOOKS) HOOKS[n].sort((x,y)=>x.ord-y.ord);
  }
  return HOOKS[name]||[];
}

/* Alle Haken eines Namens der Reihe nach ueber einen Wert laufen lassen. */
function runHook(name,wert,ctx){
  for(const h of hooksOf(name)) if(has(h.id)) wert=h.fn(wert,ctx,artK(h.id));
  return wert;
}
/* Ereignis-Haken ohne Wert (Treffer, Wellenende). */
function fireHook(name,ctx){
  for(const h of hooksOf(name)) if(has(h.id)) h.fn(ctx,artK(h.id));
}
/* ---------- Premium: Huellen, Kisten, Pass ---------- */
/* KUGEL-HUELLEN. Fuenfzig Stueck.
   Name: skin.<id>.n. Einen geschriebenen Wirkungstext gibt es NICHT mehr —
   skinFx() setzt ihn aus Schweif, Partikel und Einschlag zusammen.

   DIE ERSTEN ACHTZEHN SIND GEMUSTERTE KUGELN, DER REST SIND DINGE.
   Das ist der Kern des Umbaus: Eine Huelle mit einem anderen Schweif
   bleibt "die blaue". Ein Totenkopf ist "der Totenkopf" — man kann ihn
   benennen, und das ist es, was man kauft. Die achtzehn Muster bleiben
   trotzdem: Ihre Kennungen liegen in Spielstaenden, sie zu entfernen
   zerrisse bestehende Sammlungen.

   NACH SELTENHEIT SORTIERT, innerhalb einer Stufe Muster vor Objekten.
   Die Reihenfolge ist die Anzeigereihenfolge; eine gewoehnliche Huelle
   hinter den legendaeren sah nach Versehen aus. Der Rauchtest prueft es.

   JEDE HUELLE HAT EINE EIGENE WIRKUNG. Vierzehn Schweife, achtzehn
   Partikel und acht Einschlaege ergeben genug Kombinationen fuer
   fuenfzig verschiedene; der Rauchtest erzwingt, dass keine zwei
   dieselbe haben — sonst stuende auch derselbe erzeugte Text darunter. */
const SKINS=[
  // ---- gewoehnlich (12) ----
  {id:'plasma',  rar:0, glow:'#54e0ff', trail:'line',    note:523, particle:'funke',      einschlag:'funken'},
  {id:'smaragd', rar:0, glow:'#4dffa1', trail:'band',    note:587, particle:'blase',      einschlag:'funken'},
  {id:'apfel',       rar:0, glow:'#e23036', trail:'drip',     note:349,  particle:'blase',       einschlag:'funken'},
  {id:'tropfen',     rar:0, glow:'#6ebeff', trail:'line',     note:440,  particle:'blase',       einschlag:'rauchstoss'},
  {id:'blatt',       rar:0, glow:'#6ec85a', trail:'band',     note:392,  particle:'blase',       einschlag:'rauchstoss'},
  {id:'stern',       rar:0, glow:'#ffe25c', trail:'star',     note:784,  particle:'star',        einschlag:'sternschlag'},
  {id:'wuerfel6',    rar:0, glow:'#f7f5f0', trail:'wuerfel',  note:466,  particle:'pixel',       einschlag:'splitter'},
  {id:'acht',        rar:0, glow:'#8a8aa0', trail:'line',     note:262,  particle:'staub',       einschlag:'funken'},
  {id:'mond',        rar:0, glow:'#ffec96', trail:'geist',    note:523,  particle:'funkel',      einschlag:'ringwelle'},
  {id:'glocke',      rar:0, glow:'#e2b03a', trail:'note',     note:659,  particle:'zahn',        einschlag:'ringwelle'},
  {id:'donut',       rar:0, glow:'#ff8abe', trail:'ring',     note:587,  particle:'ruby',        einschlag:'funken'},
  {id:'kleeblatt',   rar:0, glow:'#56c860', trail:'band',     note:494,  particle:'blase',       einschlag:'sternschlag'},
  // ---- selten (20) ----
  {id:'lava',    rar:1, glow:'#ff8a3a', trail:'drip',    note:392, particle:'ember',      einschlag:'splitter'},
  {id:'frost',   rar:1, glow:'#9de0ff', trail:'crystal', note:659, particle:'ice',        einschlag:'frostkreuz'},
  {id:'toxic',   rar:1, glow:'#c4ff4d', trail:'bubble',  note:494, particle:'tox',        einschlag:'rauchstoss'},
  {id:'magma',   rar:1, glow:'#ff6a3a', trail:'flamme',  note:440, particle:'asche',      einschlag:'funken'},
  {id:'neon',    rar:1, glow:'#ff4ac8', trail:'star',    note:554, particle:'star',       einschlag:'ringwelle'},
  {id:'void',    rar:1, glow:'#a06bff', trail:'ring',    note:698, particle:'staub',      einschlag:'ringwelle'},
  {id:'totenkopf',   rar:1, glow:'#eeece2', trail:'smoke',    note:294,  particle:'asche',       einschlag:'rauchstoss'},
  {id:'geist',       rar:1, glow:'#e2e8ff', trail:'geist',    note:622,  particle:'smoke',       einschlag:'rauchstoss'},
  {id:'bombe',       rar:1, glow:'#ffb04a', trail:'flamme',   note:311,  particle:'ember',       einschlag:'splitter'},
  {id:'krone',       rar:1, glow:'#ffd257', trail:'line',     note:880,  particle:'coin',        einschlag:'sternschlag'},
  {id:'pilz',        rar:1, glow:'#e23a3e', trail:'bubble',   note:415,  particle:'blase',       einschlag:'rauchstoss'},
  {id:'kuerbis',     rar:1, glow:'#ff8c28', trail:'flamme',   note:370,  particle:'ember',       einschlag:'funken'},
  {id:'schneemann',  rar:1, glow:'#f0f6ff', trail:'crystal',  note:698,  particle:'ice',         einschlag:'rauchstoss'},
  {id:'zylinder',    rar:1, glow:'#6a6d90', trail:'smoke',    note:247,  particle:'staub',       einschlag:'sternschlag'},
  {id:'anker',       rar:1, glow:'#b0bed6', trail:'band',     note:330,  particle:'funke',       einschlag:'splitter'},
  {id:'schluessel',  rar:1, glow:'#ffd678', trail:'line',     note:740,  particle:'zahn',        einschlag:'muenzen'},
  {id:'schloss',     rar:1, glow:'#c4cee2', trail:'wuerfel',  note:277,  particle:'span',        einschlag:'zackenblitz'},
  {id:'katze',       rar:1, glow:'#9682be', trail:'geist',    note:554,  particle:'staub',       einschlag:'funken'},
  {id:'frosch',      rar:1, glow:'#7cc84a', trail:'bubble',   note:233,  particle:'tox',         einschlag:'splitter'},
  {id:'sonne',       rar:1, glow:'#ffe25c', trail:'flamme',   note:831,  particle:'star',        einschlag:'ringwelle'},
  // ---- legendaer (18) ----
  {id:'shadow',  rar:2, glow:'#9a7bbf', trail:'smoke',   note:330, particle:'smoke',      einschlag:'rauchstoss'},
  {id:'ruby',    rar:2, glow:'#ff4d80', trail:'heart',   note:784, particle:'ruby',       einschlag:'splitter'},
  {id:'bronze',  rar:2, glow:'#ffcf5c', trail:'wuerfel', note:466, particle:'span',       einschlag:'splitter'},
  {id:'gold',    rar:2, glow:'#ffd257', trail:'line',    note:880, particle:'coin',       einschlag:'muenzen'},
  {id:'nebel',   rar:2, glow:'#7a60ff', trail:'geist',   note:370, particle:'funkel',     einschlag:'sternschlag'},
  {id:'uhrwerk', rar:2, glow:'#d6a854', trail:'note',    note:415, particle:'zahn',       einschlag:'muenzen'},
  {id:'sturm',   rar:2, glow:'#fff08c', trail:'blitz',   note:932, particle:'blitzfunke', einschlag:'zackenblitz'},
  {id:'glitch',  rar:2, glow:'#50ffdc', trail:'wuerfel', note:1245,particle:'pixel',      einschlag:'zackenblitz'},
  {id:'auge',    rar:2, glow:'#5abeff', trail:'ring',    note:294, particle:'iris',       einschlag:'sternschlag'},
  {id:'prisma',  rar:2, rainbow:true, glow:'#ffffff', trail:'band', note:988, particle:'rainbow', einschlag:'sternschlag'},
  {id:'ufo',         rar:2, glow:'#7cffd6', trail:'ring',     note:988,  particle:'iris',        einschlag:'zackenblitz'},
  {id:'roboter',     rar:2, glow:'#5ae2ff', trail:'blitz',    note:1047, particle:'pixel',       einschlag:'zackenblitz'},
  {id:'saturn',      rar:2, glow:'#c496ff', trail:'ring',     note:932,  particle:'funkel',      einschlag:'ringwelle'},
  {id:'zauberhut',   rar:2, glow:'#9a7cff', trail:'star',     note:1109, particle:'funkel',      einschlag:'sternschlag'},
  {id:'vampir',      rar:2, glow:'#c41e2e', trail:'smoke',    note:208,  particle:'ruby',        einschlag:'splitter'},
  {id:'ninja',       rar:2, glow:'#8a90b8', trail:'geist',    note:185,  particle:'asche',       einschlag:'zackenblitz'},
  {id:'drachenei',   rar:2, glow:'#56c88c', trail:'crystal',  note:1175, particle:'tox',         einschlag:'frostkreuz'},
  {id:'diamant',     rar:2, glow:'#6ee2ff', trail:'crystal',  note:1319, particle:'ice',         einschlag:'sternschlag'},
];
function skinName(id){ return t('skin.'+id+'.n'); }
/* Der Wirkungstext wird ZUSAMMENGESETZT, nicht je Huelle geschrieben.
   Mit fuenfzig Huellen waeren das fuenfzig Prosasaetze in vier Sprachen —
   vierhundert Texte, und jeder einzelne wird still falsch, sobald sich
   die Zeile in SKINS aendert. So gibt es 14 + 18 + 8 Bausteine, einmal
   uebersetzt, und der Satz kann nicht mehr etwas anderes behaupten als
   der Zeichner tut. */
function skinFx(id){
  const sk=SKINS.find(s=>s.id===id); if(!sk) return '';
  return [t('fx.trail.'+sk.trail), t('fx.part.'+sk.particle), t('fx.hit.'+sk.einschlag)]
    .filter(Boolean).join(' · ');
}

/* Zufaellige noch nicht besessene Huelle vergeben (Altar-Upgrade "skins").
   Gibt false zurueck, wenn bereits alles freigeschaltet ist — dann wird
   auch keine Seelenglut abgebucht. */
function skinOf(){ return SKINS.find(s=>s.id===S.skin)||SKINS[0]; }
function goldFactor(){ return S.pass?1.25:1; }
/* Preise wachsen ab Welle 7 mit.
   Gemessen ueber zwoelf vollstaendige Laeufe war das Konto beim
   Wellenstart:

     Welle   1    2    3    4    5    6    7    8    9   10   12   13
     Gold  125   17   10    7   15   17   75  205  399  596  663  847

   Bis Welle 6 ist der Spieler blank und jede Entscheidung zaehlt; ab
   Welle 7 laeuft das Konto voll und hoert nicht mehr auf. Der Grund:
   Der Wellenlohn waechst linear (30 + 15 je Welle), die Preise standen
   fest — und sobald die Artefaktplaetze voll sind, faellt der groesste
   Abfluss ganz weg. Gemeldet als "ab Welle 12 bis 16 hat man so viel
   Geld, dass man keine Probleme mehr hat".
   Die fruehen sechs Wellen bleiben ausdruecklich unberuehrt, dort ist
   das Spiel ohnehin am schwersten. */
const PREIS_AB = 6;
const PREIS_STEIG = 1.13;
/* Gedeckelt, damit im Endlos nicht gar nichts mehr kaufbar ist. Ohne
   Deckel kostete ein Pin auf Welle 30 das Dreifache des Wellenlohns,
   und die Kaufentscheidungen waeren wieder weg — nur andersherum. */
const PREIS_MAX = 6;
function preisFaktor(){
  return Math.min(PREIS_MAX, Math.pow(PREIS_STEIG, Math.max(0, S.wave - PREIS_AB)));
}
function priceOf(p){ return Math.round(p*preisFaktor()*(1-.05*(meta.altar.disc||0))*(has('gierschlund')?1.5:1)); }
function ballCost(){ return Math.round((30+15*(S.wave-1))*Math.pow(1.35,S.ballBuys)); }
/* ---------- Premium ------------------------------------------------
   Nur aktiv, wenn CONFIG.monetization.iap true ist. Im ausgelieferten
   Build ist der ganze Bereich ausgeblendet und Huellen laufen ueber den
   Altar. Die Funktionen bleiben als Einstiegspunkt fuer eine spaetere
   echte Kaufabwicklung stehen — siehe store/MONETIZATION.md. */
function premConfirm(kind){
  if(!CONFIG.monetization.iap){ toast(t('prem.unavailable')); return; }
  const info={
    starter:{key:'starter', ic:'ico_bag',        once:S.starterBought, params:{}},
    gacha:  {key:'gacha',   ic:'capsule_closed', once:false,           params:{n:10-meta.pity}},
    pass:   {key:'pass',    ic:'ico_ticket',     once:S.pass,          params:{}},
  }[kind];
  const title=t('prem.'+info.key+'.t');
  if(info.once){ toast(t('prem.owned',{name:title})); return; }
  const c=document.getElementById('premContent');
  c.innerHTML='<div style="margin-bottom:10px">'+ico(info.ic,44)+'</div>'+
    '<h2 class="ovh">'+title+'</h2>'+
    '<p class="desc">'+td('prem.'+info.key+'.d',info.params)+'</p>'+
    '<button class="btn" id="pBuy">'+t('prem.buy')+'</button>'+
    '<button class="btn ghost" id="pCancel">'+t('common.cancel')+'</button>';
  show('ovPrem');
  document.getElementById('pCancel').onclick=()=>hide('ovPrem');
  document.getElementById('pBuy').onclick=()=>applyPrem(kind);
}
function applyPrem(kind){
  if(!CONFIG.monetization.iap) return;
  if(kind==='starter'){
    S.starterBought=true; S.gold+=500; S.relicSlots=Math.min(9,S.relicSlots+2);
    sfx.win(); buzz([20,40,60]); hide('ovPrem');
    renderRelics(); updateHUD(); buildShopDOM(); saveMeta();
    toast(t('prem.starter.t')+' ✓');
  }
  if(kind==='pass'){
    S.pass=true; sfx.win(); hide('ovPrem');
    document.getElementById('passBadge').style.display='';
    updateHUD(); buildShopDOM(); saveMeta();
    toast(t('prem.pass.t')+' ✓');
  }
  if(kind==='gacha') kisteOeffnen();
}
/* Kiste oeffnen.
   Der frueher hier stehende Zug war ein Bild und nach 1300 ms das
   Ergebnis. Jetzt in Stufen, weil die Spannung zwischen Ziehung und
   Anzeige entsteht, nicht in der Anzeige:
     1. Kiste wackelt, Ton steigt
     2. kurzes Aufblitzen in der Farbe der Seltenheit — man ahnt es
     3. Kiste springt auf, Huelle erscheint
   Legendaer bekommt eine Stufe mehr Vorlauf und einen Bildschirmblitz.
   Gezogen wird VOR der Animation: Ein Ergebnis, das erst waehrend der
   Anzeige entsteht, laesst sich durch Wegdruecken beeinflussen. */
function kisteZiehen(){
  let rar;
  if(meta.pity>=KISTE_PITY-1) rar=2;
  else{
    const r=Math.random(); let acc=0; rar=0;
    for(let i=0;i<KISTE_CHANCEN.length;i++){ acc+=KISTE_CHANCEN[i]; if(r<acc){ rar=i; break; } }
  }
  /* Nur Huellen, die noch fehlen — sonst faellt der zehnte Zug auf eine
     Dublette und der Pity-Zaehler hat nichts bewirkt. Gibt es in der
     Stufe nichts mehr, eine Stufe tiefer suchen. */
  let opts=SKINS.filter(s=>s.rar===rar&&!meta.skins.includes(s.id));
  for(let d=1;!opts.length&&d<=2;d++)
    opts=SKINS.filter(s=>!meta.skins.includes(s.id)&&(s.rar===rar-d||s.rar===rar+d));
  if(!opts.length) opts=SKINS.filter(s=>!meta.skins.includes(s.id));
  if(!opts.length) return null;
  const skin=opts[Math.floor(Math.random()*opts.length)];
  return {skin, rar:skin.rar};
}
function kisteOeffnen(){
  const zug=kisteZiehen();
  if(!zug){ toast(t('shop2.alleHuellen')); return; }
  const c=document.getElementById('premContent');
  const rc=['#9aa5b8','#54e0ff','#ffd257'][zug.rar];
  show('ovPrem');
  /* Stufe 1: wackeln */
  c.innerHTML='<img class="caps" style="width:96px;image-rendering:pixelated" src="data:image/png;base64,'+
    SPRITE_B64.capsule_closed+'" alt=""><p class="desc">'+t('prem.rolling')+'</p>';
  sfx.drop();
  const takte=zug.rar===2?[260,240,220,200,180,170]:[300,280,260,240];
  let i=0;
  const ticken=()=>{
    if(i<takte.length){ tone(420+i*70,.07,'square',.16); buzz(6); setTimeout(ticken,takte[i++]); return; }
    /* Stufe 2: Vorahnung in der Farbe der Seltenheit */
    /* Der Schein sass frueher als Geschwister ueber dem GANZEN Kasten und
       war auf 50%/45% davon zentriert — also deutlich unter der Kapsel,
       weil darunter noch die Textzeile steht. Jetzt liegt er in einem
       eigenen Behaelter um die Kapsel und ist damit zwangslaeufig hinter
       ihr. */
    c.innerHTML='<div class="kistenhof"><div class="kisteBlitz" style="--rc:'+rc+'"></div>'+
      '<img class="caps" style="width:96px;image-rendering:pixelated" src="data:image/png;base64,'+
      SPRITE_B64.capsule_closed+'" alt=""></div><p class="desc">'+t('prem.rolling')+'</p>';
    sfx.riser();
    setTimeout(()=>kisteErgebnis(zug,rc),zug.rar===2?900:520);
  };
  setTimeout(ticken,240);
}
function kisteErgebnis(zug,rc){
  const c=document.getElementById('premContent');
  const skin=zug.skin;
  /* UEBER S, NICHT UEBER meta: saveMeta() schreibt `meta.skin=S.skin`
     als erste Zeile. Ein `meta.skin=…` davor ist damit wirkungslos —
     der Fund wurde freigeschaltet, aber nicht angelegt, obwohl die
     Meldung darunter "angelegt" sagte. */
  S.skins.push(skin.id); S.skin=skin.id;
  meta.pity=(zug.rar===2)?0:meta.pity+1;
  saveMeta(); updateTitleTiles();
  sfx.win(); buzz(zug.rar===2?[30,50,30,90]:[20,40]);
  if(zug.rar===2){ S.flash=.7; shout(t('fx.legendary'),3); }
  const offen=SKINS.filter(s=>!meta.skins.includes(s.id)).length;
  c.innerHTML='<img style="width:84px;image-rendering:pixelated" src="data:image/png;base64,'+
    SPRITE_B64.capsule_open+'" alt="">'+
    '<div class="kisteFund" style="--rc:'+rc+'">'+ico('ball_'+skin.id,44)+'</div>'+
    '<h2 class="ovh" style="color:'+rc+'">'+skinName(skin.id)+'</h2>'+
    '<p class="desc" style="color:'+rc+';margin-top:6px">'+t('rar.'+zug.rar)+' · '+t('prem.equipped')+'</p>'+
    '<button class="btn" id="pOk">'+t('prem.nice')+'</button>'+
    /* Mit Waehrungssymbol: "NOCHMAL · 150" liess offen, WOMIT bezahlt
       wird — und bezahlt werden kann mit beidem. */
    (offen&&(meta.shard||0)>=KISTE_PREIS
      ? '<button class="btn ghost" id="pAgain">'+t('shop2.nochmal',{n:I18N.n(KISTE_PREIS)})
        +' '+ico('ico_shard',11)+'</button>'
      : (offen&&meta.soul>=KISTE_PREIS*SOUL_JE_SPLITTER
        ? '<button class="btn ghost" id="pAgainSoul">'+t('shop2.nochmal',{n:I18N.n(KISTE_PREIS*SOUL_JE_SPLITTER)})
          +' '+ico('ico_gem',11)+'</button>' : ''));
  document.getElementById('pOk').onclick=()=>{ hide('ovPrem'); renderAltar(); };
  const again=document.getElementById('pAgain');
  if(again) again.onclick=()=>{ meta.shard-=KISTE_PREIS; saveMeta(); kisteOeffnen(); };
  const againS=document.getElementById('pAgainSoul');
  if(againS) againS.onclick=()=>{ meta.soul-=KISTE_PREIS*SOUL_JE_SPLITTER; saveMeta(); kisteOeffnen(); };
}
/* Ziehen ohne Zuruecklegen. Ein Eintrag mit "gewicht" kommt seltener
   (oder haeufiger) dran; ohne Feld zaehlt er 1. */
function pick(arr,n,excl){
  const pool=arr.filter(o=>!excl.includes(o.id)), out=[];
  while(out.length<n&&pool.length){
    const summe=pool.reduce((a,o)=>a+(o.gewicht??1),0);
    let r=rng()*summe, i=0;
    while(i<pool.length-1&&(r-=(pool[i].gewicht??1))>=0) i++;
    out.push({item:pool.splice(i,1)[0],sold:false});
  }
  return out;
}
/* Chance je Artefakt-Angebot im Endlos, dass ein Relikt drinliegt.
   Mit 20 % hielt ein Spieler um Welle 35 meist drei Relikte, und drei
   starke zusammen trugen ihn ueber Welle 45. Die sichere Quelle ist die
   Wahl nach dem Elite-Boss; der Laden ist das Glueck obendrauf. */
const RELIKT_LADEN = 0.08;
function rollShopOffers(){
  const myth=ARTIFACTS.filter(a=>a.rar===3&&!S.relics.includes(a.id));
  const norm=ARTIFACTS.filter(a=>a.rar<3);
  S.shopArt=[]; const excl=S.relics.slice();
  /* Endlos-Relikte nur im Endlos — die Bedingung steht VOR dem Wuerfel,
     damit der Zufall im Lauf bis 16 gleich bleibt. */
  const relikte=S.endless?ARTIFACTS.filter(a=>a.rar===4&&!S.relics.includes(a.id)):[];
  for(let k=0;k<2;k++){
    if(relikte.length&&rng()<RELIKT_LADEN){
      const off=pick(relikte,1,excl)[0];
      if(off){ off.ed=0; S.shopArt.push(off); excl.push(off.item.id);
        relikte.splice(relikte.findIndex(a=>a.id===off.item.id),1); continue; }
    }
    const fromMyth=myth.length&&rng()<.06;
    const off=pick(fromMyth?myth:norm,1,excl)[0];
    if(off){
      /* Edition wie bei den Pins auswuerfeln. Negativ ist der seltenste
         Fall und zugleich der einzige Weg an der Platzgrenze vorbei —
         deshalb bewusst knapp gehalten. */
      const r=rng();
      off.ed = r<.015 ? 3 : r<.05 ? 2 : r<.16 ? 1 : 0;
      S.shopArt.push(off); excl.push(off.item.id);
      if(fromMyth) myth.splice(myth.findIndex(a=>a.id===off.item.id),1); }
  }
  /* Ein Verbrauchsgegenstand je Welle. Nur solche anbieten, die
     gerade ueberhaupt etwas bewirken koennen — ein Veredeln ohne
     Artefakt waere ein Fehlkauf, den der Shop selbst verschuldet. */
  const nutzbar=CONSUMABLES.filter(c=>c.kann()||c.id==='neuwurf');
  S.shopUse = nutzbar.length ? pick(nutzbar,1,[]).map(o=>(o.ed=0,o)) : [];
  /* Was nichts mehr bewirken kann, wird auch nicht angeboten — sonst
     steht im Shop eine Karte, die nur eine Absage auslöst. */
  const raus=[];
  if(S.relicSlots>=MAX_SLOTS) raus.push('slotup');
  if(S.capacity>=MAX_BALLS) raus.push('ballup');
  /* Pins bleiben auch bei vollem Brett im Angebot — sie werden dann zum
     Umbau. Sie herauszufiltern hat die Wirtschaft ab dem Limit
     stillgelegt. */
  S.shopPins=pick(PIN_SHOP,3,raus);
  for(const o of S.shopPins){
    if(o.item.peg){ const r=rng(); o.ed=r<.02?2:r<.10?1:0; }
  }
}
/* Artefakte veredeln — der Geldabfluss, der nie versiegt.
 *
 * Gemessen ueber zwoelf vollstaendige Laeufe stand das Konto beim
 * Wellenstart ab Welle 7 nur noch aufwaerts (75, 205, 399, 596, ...),
 * gemeldet als "ab Welle 12 bis 16 hat man so viel Geld, dass man keine
 * Probleme mehr hat". Steigende Preise haben den Ueberschuss um ein
 * Drittel gedrueckt, aber nicht beseitigt: Sobald die Artefaktplaetze
 * voll sind, gibt es schlicht nichts mehr zu kaufen. Preise erhoehen
 * macht das Uebriggebliebene nur teurer, es schafft keinen Abfluss.
 *
 * Diese Zeile schafft einen: Jedes eigene Artefakt laesst sich fuer Gold
 * eine Stufe hochstufen, normal -> Poliert -> Meisterwerk, was seine
 * Wirkung ueber ED_FAKTOR auf das Anderthalb- bzw. Doppelte hebt.
 * Damit hat Gold IMMER ein Ziel, und die Schlagkraft waechst stetig
 * statt an der vollen Platzzahl stehenzubleiben.
 *
 * Bewusst teuer: Der zweite Schritt kostet mehr als das Doppelte des
 * ersten, und beide wachsen mit dem Wellenfaktor. Es soll den
 * Ueberschuss aufsaugen, kein Schnaeppchen sein.
 * Negativ (Edition 3) bleibt aussen vor — die Edition kauft einen
 * Platz frei und ist keine Stufe auf derselben Leiter. */
const FORGE_KOSTEN=[90,220];      // von normal, von Poliert
function forgeCost(id){
  /* Nur eigene Artefakte. Ohne diese Pruefung nahm die Funktion Gold
     fuer ein Artefakt, das man gar nicht besitzt, und legte ihm eine
     Edition an, die niemand je zu sehen bekommt — gefunden bei einer
     Durchsicht, nicht im Spiel: ueber die Oberflaeche ist es nicht
     erreichbar, weil die Zeile nur Eigenes anbietet. Erreichbar ist es
     aber fuer jeden anderen Aufrufer, etwa die KI in tools/balance.mjs.
     Edition 3 (Negativ) faellt schon unter ed>=2 und braucht keine
     eigene Bedingung. */
  if(!has(id)||istRelikt(id)) return null;
  const ed=S.artEd[id]||0;
  if(ed>=2) return null;
  return Math.round(FORGE_KOSTEN[ed]*preisFaktor()*(1-.05*(meta.altar.disc||0)));
}
function forgeArtifact(id){
  const preis=forgeCost(id);
  if(preis===null||S.gold<preis) return;
  S.gold-=preis;
  S.artEd[id]=(S.artEd[id]||0)+1;
  /* Fuer den Erfolg "fuenf Meisterwerke". Beim Erreichen von Stufe 2
     gezaehlt, nicht bei jeder Veredelung — sonst zaehlte der Weg
     dorthin doppelt. */
  if(S.artEd[id]===2) meta.stats.masterworks=(meta.stats.masterworks||0)+1;
  sfx.coin3(); buzz([10,20,10]);
  toast(t('shop.forgeOk',{name:artName(id),ed:t('ed.'+S.artEd[id])}));
  updateHUD(); renderRelics(); buildShopDOM(); saveRun();
}

/* Editionsaufschlag. Negativ kostet am meisten: es kauft einen Platz
   frei, und Plaetze sind die knappste Ware im Spiel. */
const ED_AUFSCHLAG=[0,15,35,70];
/* Der Editionsaufschlag waechst mit, sonst waeren Poliert und
   Meisterwerk im spaeten Spiel praktisch geschenkt. */
function offerCost(o){
  return priceOf(o.item.price)+Math.round(ED_AUFSCHLAG[o.ed||0]*preisFaktor());
}
/* Wert eines besessenen Artefakts inklusive seiner Edition — sonst
   bekaeme man fuer ein teuer gekauftes Meisterwerk nur den Grundpreis
   zurueck. */
function sellValue(id){
  const a=ARTIFACTS.find(x=>x.id===id);
  return a ? a.price+ED_AUFSCHLAG[S.artEd[id]||0] : 0;
}
let armSell=null, armSellT=null;
function sellArtifact(id){
  if(armSell!==id){
    armSell=id; clearTimeout(armSellT);
    armSellT=setTimeout(()=>{ armSell=null; if(S.mode==='shop') buildShopDOM(); },2600);
    /* Am PC steht die Beschreibung im Tooltip und verkauft wird ueber
       einen eigenen Knopf; dessen erster Klick fragt nur "Sicher?". */
    if(CONFIG.pc){ buildShopDOM(); return; }
    /* Der erste Tipp erklaert, der zweite verkauft. Sonst waere ein Tipp
       auf ein Artefakt ausschliesslich der Weg, es loszuwerden — und die
       einzige Stelle, an der die volle Beschreibung steht, waere das
       Kompendium. */
    const a=ARTIFACTS.find(x=>x.id===id);
    if(a) toast(ico(ikeyOf(a),13)+' <b>'+artName(a.id)+'</b> — '+artDesc(a.id));
    buildShopDOM(); return;
  }
  armSell=null; clearTimeout(armSellT);
  const a=ARTIFACTS.find(x=>x.id===id);
  const p=Math.floor(sellValue(id)*(has('alchemist')?.75:.5));
  S.relics=S.relics.filter(r=>r!==id);
  S.legiert=legiertePaare();
  /* Edition und Zaehler mit entfernen. Sonst erbte ein spaeter neu
     gekauftes Artefakt gleicher Kennung die alte Edition und einen
     Zaehler, den es sich nie erspielt hat. */
  applyArtDeltas(id,-1);
  delete S.artEd[id]; delete S.artState[id];
  S.gold+=p; sfx.gold(); buzz(10);
  toast(td('shop.sold',{name:artName(id),price:p}));
  renderRelics(); updateHUD(); buildShopDOM();
}
function buildShopDOM(){
  // Eigene Artefakte (Verkauf)
  const own=document.getElementById('shopOwned');
  own.innerHTML='';
  /* Nur die Ueberschrift, kein Bedienhinweis mehr. Hier standen zwei
     Saetze ("1x lesen, 2x verkaufen (50%)" und "veredelt dauerhaft"), die
     die Karte selbst schon zeigt: Der erste Tipp blendet die volle
     Beschreibung ein und macht aus der Karte ein "SICHER? +585", und der
     Veredeln-Knopf traegt Preisschild und Preis. Ein Spiel darf das
     nicht doppelt erklaeren. */
  document.getElementById('ownLbl').textContent=t('shop.owned');
  document.getElementById('ownLbl').style.display=S.relics.length?'':'none';
  own.style.display=S.relics.length?'':'none';
  /* Im Endlos: Knopf, der den Legier-Modus ein- und ausschaltet. Nur
     wenn es mindestens zwei legierbare Artefakte gibt. */
  if(S.endless&&S.relics.filter(legierbar).length>=2||legierModus){
    const lm=document.createElement('button');
    lm.id='btnLegierModus'; lm.className='btn ghost pinrm legiermodus';
    lm.innerHTML=legierModus?t('shop.legierEnde'):td('shop.legierStart',{n:legierKosten()});
    lm.setAttribute('data-tip','<b>'+I18N.esc(t('shop.legierTip.t'))+'</b><div>'+I18N.esc(td('shop.legierTip.d',{n:legierKosten()}))+'</div>');
    lm.onclick=()=>{ legierModus=!legierModus; legierWahl=null;
      if(legierModus) toast(t('shop.legierHint')); buildShopDOM(); };
    own.appendChild(lm);
  }
  for(const id of S.relics){
    const a=ARTIFACTS.find(x=>x.id===id);
    const el=document.createElement('button');
    const armed=(armSell===id);
    const ced=S.artEd[id]||0;
    el.className='ownchip r'+a.rar+(ced?' ed'+ced:'')+(armed?' arm':'');
    const back=Math.floor(sellValue(id)*(has('alchemist')?.75:.5));
    /* Der Chip nennt jetzt auch, WAS das Artefakt tut. Vorher standen
       dort nur Symbol, Name und Verkaufspreis — man musste sich merken,
       was man gekauft hatte, oder ins Kompendium wechseln. Die Edition
       steht daneben, weil sie die Zahlen veraendert. */
    const partner=legiertMit(id);
    const kurz=artStats(a.id).join(' · ')+(ced?' · '+t('ed.'+ced):'')
      +(partner?' · '+t('shop.legiert',{name:artName(partner)}):'');
    /* Legieren ist ein eigener MODUS. Ein Knopf je Karte neben Veredeln
       und Verkaufen quetschte den Namen auf Buchstabenbreite (am PC
       "H-o-c-h-o-f-e-n" senkrecht). Im Modus traegt jede Karte nur noch
       EIN Bedienelement: waehlen, abbrechen oder "hiermit". */
    if(legierModus&&S.endless){
      const lk=legierKosten();
      const wahl=legierWahl&&legierbar(legierWahl)?legierWahl:null;
      const kann=legierbar(id);
      const lc=document.createElement(CONFIG.pc?'div':'button');
      lc.className='ownchip r'+a.rar+(CONFIG.pc?' pcown':'')+(ced?' ed'+ced:'')+(kann?'':' aus')+(wahl===id?' arm':'');
      lc.innerHTML=ico(ikeyOf(a),16)
        +'<span class="ocbody"><span class="ocname">'+artName(a.id)+'</span>'
        +'<span class="ocstat">'+kurz+'</span></span>';
      if(kann){
        const b=document.createElement(CONFIG.pc?'button':'span');
        b.className=CONFIG.pc?'pcsell pclegier':'ocup oclegier';
        b.setAttribute('data-legier',id);
        let tu;
        if(wahl===id){ b.innerHTML=t('shop.legierAus'); tu=()=>{ legierWahl=null; buildShopDOM(); }; }
        else if(wahl){
          b.innerHTML=td('shop.legierMit',{n:lk});
          if(S.gold<lk){ b.classList.add('zu'); if(CONFIG.pc) b.disabled=true; }
          tu=()=>{
            if(legieren(wahl,id)){ sfx.clang(); buzz(15);
              toast(t('shop.legierOk',{a:artName(wahl),b:artName(id)})); legierModus=false; }
            else toast(td('fuse.tooPoor',{n:lk}));
            legierWahl=null; updateHUD(); renderRelics(); buildShopDOM(); };
        } else { b.innerHTML=t('shop.legierWahl'); tu=()=>{ legierWahl=id; buildShopDOM(); }; }
        b.onclick=(e)=>{ e.stopPropagation(); tu(); };
        if(!CONFIG.pc) lc.onclick=tu;
        lc.appendChild(b);
      }
      own.appendChild(lc);
      continue;
    }
    /* PC: Der Chip ist Anzeige mit Tooltip, daneben Veredeln- und
       Verkaufsknopf. "1x lesen, 2x verkaufen" braucht es dort nicht. */
    if(CONFIG.pc){
      const ch=document.createElement('div');
      ch.className='ownchip pcown r'+a.rar+(ced?' ed'+ced:'');
      ch.setAttribute('data-tip',artTipp(id));
      ch.innerHTML=ico(ikeyOf(a),16)
        +'<span class="ocbody"><span class="ocname">'+artName(a.id)+'</span>'
        +'<span class="ocstat">'+kurz+'</span></span>';
      const fp=forgeCost(id);
      if(fp!==null){
        const vb=document.createElement('button');
        vb.className='pcsell pcforge';
        vb.disabled=S.gold<fp;
        vb.setAttribute('data-tip','<b>'+I18N.esc(t('shop.forge')+': '+t('ed.'+(ced+1)))+'</b><div>'
          +I18N.esc(t('shop.forgeGain',{f:I18N.d(ED_FAKTOR[ced+1],1)}))+'</div>');
        vb.innerHTML='<span class="lbl">'+t('shop.forge')+'</span> <b>'+fp+ico('ico_gold',11)+'</b>';
        vb.onclick=()=>forgeArtifact(id);
        ch.appendChild(vb);
      }
      const vk=document.createElement('button');
      vk.className='pcsell'+(armed?' arm':'');
      vk.innerHTML='<span class="lbl">'+(armed?t('shop.sellSure'):t('shop.sell'))+'</span> <b>+'+back+ico('ico_gold',11)+'</b>';
      vk.setAttribute('data-tip','<b>'+I18N.esc(armed?t('shop.sellSure'):t('shop.sell'))+'</b>');
      vk.onclick=()=>sellArtifact(id);
      ch.appendChild(vk);
      own.appendChild(ch);
      continue;
    }
    el.innerHTML=armed
      ? ico('ico_warn',12)+' '+t('shop.sellSure')+' <b>+'+back+ico('ico_gold',11)+'</b>'
      : ico(ikeyOf(a),16)
        +'<span class="ocbody"><span class="ocname">'+artName(a.id)+'</span>'
        +'<span class="ocstat">'+kurz+'</span></span>'
        +'<b>+'+back+ico('ico_gold',11)+'</b>';
    el.onclick=()=>sellArtifact(id);
    /* Veredeln gehoert auf DIESELBE Karte. Vorher stand darunter eine
       zweite Liste mit denselben Artefakten — gemessen 405 px, also
       21 % der Shophoehe, nur fuer eine Doppelung.
       Der Knopf liegt INNERHALB der Karte, deren Klick verkauft. Ohne
       stopPropagation wuerde ein Tipp auf "Veredeln" zugleich den
       Verkauf schaerfen, und der naechste Tipp verkaufte das gerade
       veredelte Artefakt. */
    const preis=forgeCost(id);
    if(preis!==null&&!armed){
      const up=document.createElement('span');
      up.className='ocup'+(S.gold<preis?' zu':'');
      up.innerHTML=ico('ico_tag',10)+' '+preis;
      up.title=t('shop.forgeGain',{f:I18N.d(ED_FAKTOR[ced+1],1)});
      up.onclick=(e)=>{ e.stopPropagation(); forgeArtifact(id); };
      el.appendChild(up);
    }
    own.appendChild(el);
  }
  /* Reiter. Der Zustand steckt in S.shopTab und NICHT in einer lokalen
     Variablen: buildShopDOM() wird an sechzehn Stellen gerufen, unter
     anderem von forgeArtifact() und sellArtifact(). Ohne gemerkten
     Reiter spraenge die Ansicht nach jedem Veredeln zurueck aufs
     Kaufen. */
  const kaufen = (S.shopTab||'kaufen')==='kaufen';
  document.getElementById('shopKaufen').style.display = kaufen?'contents':'none';
  document.getElementById('shopBesitz').style.display = kaufen?'none':'contents';
  const tB=document.getElementById('tabBuy'), tO=document.getElementById('tabOwn');
  tB.className='ownchip'+(kaufen?' on':'');
  tO.className='ownchip'+(kaufen?'':' on');
  tB.textContent=t('shop.tabBuy');
  /* Punkt am Reiter, sobald etwas BEZAHLBAR veredelbar ist. Veredeln
     ist der einzige Geldabfluss, der bei vollen Artefaktplaetzen noch
     greift — hinter einem Reiter versteckt wuerde er uebersehen, und
     das Konto liefe wieder voll. */
  const lohnt=S.relics.some(id=>{ const p=forgeCost(id); return p!==null&&S.gold>=p; });
  tO.innerHTML=t('shop.tabOwn')+(lohnt?'<span class="tabdot"></span>':'');
  tB.onclick=()=>{ S.shopTab='kaufen'; buildShopDOM(); };
  tO.onclick=()=>{ S.shopTab='besitz'; buildShopDOM(); };

  document.getElementById('slotInfo').textContent=t('shop.slotInfo',{n:usedSlots(),max:S.relicSlots});
  /* Die Pinzahl gehoert genauso sichtbar an die Reihe wie die Plaetze an
     die Artefakte. Auf einem hohen Telefon passen rund 170 Pins aufs
     Brett, erlaubt sind 85 — das Brett sieht bei erreichter Grenze also
     halb leer aus. Ohne diese Zeile wirkt der Umbau-Zwang wie ein
     Fehler; genau so ist er gemeldet worden. */
  /* Kein Pin-Zaehler mehr. Die Zahl stand dauerhaft in der Ueberschrift
     und half nur in dem einen Moment, in dem die Grenze greift — und
     dann meldet sie sich ohnehin selbst. */
  document.getElementById('pinInfo').textContent='';
  /* Der Kontostand gehoert in den Shop und muss nach JEDEM Kauf stimmen.
     Die Einkommenszeile darueber ist eine Momentaufnahme vom Oeffnen und
     bleibt es auch — sie sagt, was diese Welle eingebracht hat. Seit die
     Overlays das HUD verdecken, waere der Stand hier sonst nirgends
     abzulesen. */
  document.getElementById('shopWallet').innerHTML=
    ico('ico_gold',15)+' <b>'+I18N.kurz(S.gold)+'</b>';
  const mkCard=(o,isArt)=>{
    const it=o.item;
    const el=document.createElement('button');
    el.className='card'+(isArt?' r'+it.rar:'')+(o.sold?' sold':'')+(!o.sold&&S.gold<offerCost(o)?' cant':'');
    const ikey=isArt?ikeyOf(it)
      :(it.peg?('peg_'+it.id):(it.id==='ballup'?'ball_plasma':'ico_key'));
    const icon='<span class="aicon">'+(ico(ikey,isArt?24:28)||it.icon||'')+'</span>';
    let rt='';
    if(isArt) rt=' <span class="rtag rt'+it.rar+'">'+t('rar.'+it.rar)+'</span>';
    else if(o.ed) rt=' <span class="rtag ed'+o.ed+'">'+t('ed.'+o.ed)+'</span>';
    /* Chips nur noch, wenn sie etwas sagen, das die Beschreibung NICHT
       sagt — also bei veredelten Pins, deren Zahlen sich durch die
       Edition aendern. Sonst stand unter "Verdoppelt die Kugel (bis x8)"
       nochmal [KUGEL x2] [CAP x8]: dieselbe Aussage in Kurzform, 17 px
       je Karte. Bei sechs Angebotskarten war das der Rest, der den
       Kaufen-Reiter ueber den Bildschirmrand schob.
       artStats() beruecksichtigt die Edition ohnehin nicht, deshalb
       fallen die Chips bei Artefakten ganz weg. */
    const stats=(!isArt&&o.ed)?pinStats(it,o.ed):[];
    const chips=stats.length?'<span class="statrow">'+stats.map(s=>'<span class="stat-chip edc">'+s+'</span>').join('')+'</span>':'';
    /* Kein <br> mehr zwischen Name und Beschreibung: Der Zeilenumbruch
       kostete gemessen 18 px je Karte, bei sechs Angebotskarten also
       108 px reinen Leerraum — genau die Hoehe, die den Kaufen-Reiter
       ueber den Bildschirmrand schob. Der Umbruch entsteht jetzt aus
       dem Blockfluss von .cdesc, der Abstand aus dessen margin-top. */
    el.innerHTML=icon+'<span style="flex:1;min-width:0"><span class="cname">'+(isArt?artName(it.id):pinName(it.id))+'</span>'+rt+
      '<span class="cdesc">'+(isArt?artDesc(it.id):pinDesc(it.id))+'</span>'+chips+'</span>'+
      '<span class="price">'+(o.sold?'✓':offerCost(o)+ico('ico_gold',11))+'</span>';
    el.onclick=()=>buyItem(o,isArt);
    return el;
  };
  /* Hand: was man traegt, ist hier einloesbar. */
  const hand=document.getElementById('itemRow'); hand.innerHTML='';
  document.getElementById('itemLbl').innerHTML=
    t('shop.hand')+' <span style="color:#5a6478">'+S.items.length+' / '+ITEM_SLOTS+'</span>';
  S.items.forEach((id,i)=>{
    const c=CONSUMABLES.find(x=>x.id===id); if(!c) return;
    const el=document.createElement('button');
    const geht=c.kann();
    el.className='ownchip use'+(geht?'':' aus');
    el.innerHTML=(ico(c.ico,14)||c.icon)+' '+useName(id);
    el.onclick=()=>useItem(i);
    hand.appendChild(el);
  });

  const artRow=document.getElementById('shopArt'); artRow.innerHTML='';
  S.shopArt.forEach(o=>artRow.appendChild(mkCard(o,true)));
  const pinRow=document.getElementById('shopPins'); pinRow.innerHTML='';
  S.shopPins.forEach(o=>pinRow.appendChild(mkCard(o,false)));
  const useRow=document.getElementById('shopUse'); useRow.innerHTML='';
  S.shopUse.forEach(o=>{
    const it=o.item;
    const el=document.createElement('button');
    el.className='card use'+(o.sold?' sold':'')+(!o.sold&&S.gold<priceOf(it.price)?' cant':'');
    el.innerHTML='<span class="aicon">'+(ico(it.ico,24)||it.icon)+'</span>'+
      '<span style="flex:1;min-width:0"><span class="cname">'+useName(it.id)+'</span>'+
      '<span class="cdesc">'+useDesc(it.id)+'</span></span>'+
      '<span class="price">'+(o.sold?'✓':priceOf(it.price)+ico('ico_gold',11))+'</span>';
    el.onclick=()=>buyConsumable(o);
    useRow.appendChild(el);
  });
  const rr=document.getElementById('btnShopReroll');
  /* Wuerfel statt "↻": Das Schriftzeichen war das einzige Symbol in der
     Reihe, das nicht aus dem Sprite-Satz kam. */
  rr.innerHTML=ico('ico_reroll',14)+' '+S.rerollCost+ico('ico_gold',11);
  rr.disabled=S.gold<S.rerollCost;
  const bo=document.getElementById('btnShopBonus');
  /* Filmklappe statt Amboss, und groesser: Der Bonus war frueher
     "Werbung schauen" — ein Amboss sagte darueber nichts. */
  /* Mit echter Werbung zeigt das Glut-Play-Symbol, dass ein Video kommt
     (AdMob verlangt die Kennzeichnung; Wort raus auf Wunsch des Inhabers). */
  bo.innerHTML=WERBUNG.aktiv()
    ? ico('ico_play',20)+' '+td('ads.bonus',{n:Math.round(30*goldFactor())})
    : ico('ico_video',18)+' '+t('shop.bonus');
  bo.disabled=S.shopBonusUsed||bonusLaeuft;
  const rp=document.getElementById('btnRemovePin');
  rp.innerHTML=td('shop.removePin',{n:PIN_WEG_KOSTEN}); rp.disabled=S.gold<PIN_WEG_KOSTEN;
  const fp=document.getElementById('btnFusePin');
  fp.style.display=S.endless?'':'none';
  if(S.endless){
    const ab=verschmelzAb();
    fp.innerHTML=ab===null?t('shop.fusePinNone'):td('shop.fusePin',{n:ab});
    fp.disabled=ab===null||S.gold<ab;
    fp.setAttribute('data-tip','<b>'+I18N.esc(t('shop.fuseTip.t'))+'</b><div>'+I18N.esc(t('shop.fuseTip.d'))+'</div>');
  }
  /* Der Neuaufbau hat gerade jede Markierung der Anleitung mitgeloescht.
     buildShopDOM() laeuft an sechzehn Stellen — ohne diese Zeile zeigt
     die Anleitung nach dem ersten Neuaufbau auf nichts mehr. Und das Loch
     in der Maske sitzt danach an der alten Stelle. */
  if(obAktiv()){ obMarkieren(); obLochSetzen(false); }
}
/* Die Beschriftung kommt aus td() und enthaelt das Muenz-Sprite als
   <img>, muss also als HTML gesetzt werden. */
function showCancel(label){
  const b=document.getElementById('btnCancelPlace');
  b.innerHTML=label; b.style.display='';
}
function hideCancel(){ document.getElementById('btnCancelPlace').style.display='none'; }
/* Sprite-Schluessel eines Artefakts. "titan" heisst im Sprite-Satz
   ico_fist, alle anderen folgen dem Muster ico_<id>. */
function ikeyOf(it){ return it.ico||('ico_'+(it.id==='titan'?'fist':it.id)); }
/* Kauf eines Verbrauchsgegenstands. Er wandert auf die Hand, nicht
   sofort in die Wirkung — das WANN ist der eigentliche Reiz. */
function buyConsumable(o){
  const it=o.item, cost=priceOf(it.price);
  if(o.sold||S.gold<cost) return;
  if(S.items.length>=ITEM_SLOTS){ toast(t('use.handFull',{n:ITEM_SLOTS})); return; }
  S.gold-=cost; S.items.push(it.id); o.sold=true;
  sfx.clang(); buzz(12);
  toast((ico(it.ico,13)||'')+' '+t('use.bought',{name:useName(it.id)}));
  updateHUD(); renderItems(); buildShopDOM();
}
function buyItem(o,isArt){
  const it=o.item, cost=offerCost(o);
  if(o.sold||S.gold<cost) return;
  if(isArt){
    /* Negativ belegt keinen Platz — nur dafuer darf ueber die Grenze
       hinaus gekauft werden. Artefakte, die selbst einen Platz kosten,
       brauchen den zusaetzlich frei, sonst stuende man sofort ueber der
       eigenen Grenze. */
    const braucht=(o.ed!==3&&it.rar!==4?1:0)-Math.min(0,it.slotDelta||0);
    if(usedSlots()+braucht>S.relicSlots){ toast(t('shop.slotsFull',{n:S.relicSlots})); return; }
    S.gold-=cost; S.relics.push(it.id); S.artEd[it.id]=o.ed||0; o.sold=true;
    applyArtDeltas(it.id,1);
    if(!meta.stats.artSeen.includes(it.id)) meta.stats.artSeen.push(it.id);
    if(it.rar===3) meta.stats.mythFound++;
    checkAch();
    sfx.clang(); buzz(15); toast(ico(ikeyOf(it),13)+' '+t('shop.forged',{name:artName(it.id)}));
    renderRelics(); updateHUD(); buildShopDOM();
  }else{
    /* ERST pruefen, DANN bezahlen. Jede dieser Grenzen lag vorher hinter
       dem Abbuchen: bei vollem Brett verlor man das Gold, das Angebot
       galt als verkauft, und gesetzt wurde nichts. Bei voller Kugelzahl
       oder vollen Plaetzen zahlte man fuer nichts. */
    if(it.id==='ballup'&&S.capacity>=MAX_BALLS){
      toast(t('shop.ballMax',{n:MAX_BALLS})); return; }
    if(it.id==='slotup'&&S.relicSlots>=MAX_SLOTS){
      toast(t('shop.slotMax',{n:MAX_SLOTS})); return; }
    S.gold-=cost; o.sold=true; updateHUD();
    /* Volles Brett heisst nicht "nichts mehr kaufbar", sondern
       UMBAUEN: erst einen alten Pin abtragen, dann den neuen setzen.
       Der Filter davor hatte die Pin-Reihe ab dem Limit ganz geleert —
       ab da hatte das Gold nichts mehr zu kaufen und die Wirtschaft
       stand still. */
    if(it.peg&&!freieStelle()){
      hide('ovShop');
      S.placing=it.id; S.placeGhost=null; S.mode='remove'; S.returnToShop=true;
      S.placingCost=cost; S.placingOffer=o; S.placingEd=o.ed||0;
      showCancel(td('shop.cancelBtn',{n:cost}));
      toast(t('shop.noRoomHint'));
      return;
    }
    if(it.id==='ballup'){
      S.capacity++; sfx.gold(); toast(t('shop.ballUp')); buildShopDOM(); return; }
    if(it.id==='slotup'){ S.relicSlots++; sfx.gold();
      toast(t('shop.slotUp',{n:S.relicSlots}));
      renderRelics(); buildShopDOM(); return; }
    hide('ovShop');
    S.placing=it.id; S.placeGhost=null; S.mode='place'; S.returnToShop=true;
    S.placingCost=cost; S.placingOffer=o; S.placingEd=o.ed||0;
    showCancel(td('shop.cancelBtn',{n:cost}));
    toast(t('shop.placeHint',{name:pinName(it.id)}));
    obMelde('kauf');
  }
}
/* Artefaktleiste.
 *
 * Sie zeigt ALLE besessenen Artefakte, danach die noch freien Plaetze.
 * Frueher lief die Schleife nur bis S.relicSlots — mit der
 * Negativ-Edition kann man aber mehr Artefakte halten als Plaetze
 * haben, und genau die waeren dann unsichtbar gewesen.
 *
 * Die Edition steckt im Rahmen, der Zaehler eines mitwachsenden
 * Artefakts als kleine Zahl in der Ecke. Ohne das bliebe beides
 * verborgen: man saehe nicht, dass ein Artefakt staerker ist als
 * dasselbe beim letzten Run, und nicht, wie weit es gewachsen ist. */
function renderRelics(){
  const bar=document.getElementById('relicBar'); bar.innerHTML='';
  for(const id of S.relics){
    const a=ARTIFACTS.find(x=>x.id===id); if(!a) continue;
    const ed=S.artEd[id]||0;
    const el=document.createElement('button');
    el.className='relic r'+a.rar+(ed?' ed'+ed:'');
    const zahl=S.artState[id];
    el.innerHTML=(ico(ikeyOf(a),18)||a.icon)
      +(zahl?'<span class="rcount">'+I18N.kurz(zahl)+'</span>':'');
    el.title=artName(a.id);
    el.onclick=()=>toast(ico(ikeyOf(a),13)+' '+artName(a.id)
      +(ed?' ['+t('ed.'+ed)+']':'')
      +' ['+artStats(a.id).join(' · ')+'] '+artDesc(a.id));
    bar.appendChild(el);
  }
  for(let i=usedSlots(); i<S.relicSlots; i++){
    const el=document.createElement('button');
    el.className='relic empty'; el.textContent='+'; el.disabled=true;
    bar.appendChild(el);
  }
}
/* Garderobe als Symbolraster.
 *
 * Frueher zwoelf Textchips: fuenf Zeilen hoch und mit 28 Punkten das
 * kleinste Tippziel im Spiel. Als 48er Kacheln brauchen dieselben zwoelf
 * Huellen ZWEI Zeilen und erfuellen zugleich die Store-Vorgabe — kleiner
 * und trotzdem groesser zu treffen.
 *
 * Der Name der getragenen Huelle steht ueber dem Raster, damit man ihn
 * ohne Antippen sieht; die uebrigen nennt der Hinweis beim Antippen. */
/* Eine Huellen-Kachel. Von Garderobe UND Huellen-Reiter benutzt: Beide
   zeigen dieselben fuenfzig Stueck, und zwei Bauarten waeren zwei
   Stellen, an denen dasselbe schiefgehen kann. */
function skinKachel(s){
  const owned=S.skins.includes(s.id);
  const el=document.createElement('button');
  el.className='skinchip'+(s.rar?' r'+s.rar:'')+(S.skin===s.id?' an':'')+(owned?'':' zu');
  /* Das Sprite IMMER zeigen, das Schloss nur obendrauf. Vorher stand
     statt der Kugel ein Schloss — man sah also gerade das nicht, was man
     kaufen sollte. Fuenfzig gesperrte Huellen sahen alle gleich aus. */
  el.innerHTML=ico('ball_'+s.id,24)+(owned?'':'<span class="chiplock">'+ico('ico_lock',11)+'</span>');
  /* Gesperrte Kacheln sagen es auch vorlesend — das Schloss-Sprite
     allein traegt die Information nicht. */
  const bez=skinName(s.id)+(owned?'':' — '+t('skin.locked'));
  el.setAttribute('aria-label',bez);
  el.title=bez;
  /* Der Tipp oeffnet die Vorschau, statt sofort anzulegen oder zu
     kaufen. Man sieht damit vorher, was man waehlt, und eine gesperrte
     Kachel meldet nicht mehr bloss "noch nicht freigeschaltet", sondern
     zeigt, was sie waere — genau das soll sie verkaufen. */
  el.onclick=()=>skinVorschau(s.id);
  return el;
}

/* Alle Huellen als Raster, nach Seltenheit gruppiert.
   Mit achtzehn ging eine durchlaufende Reihe noch; mit fuenfzig sucht
   man ohne Zwischenueberschriften. Der Zaehler "besessen / gesamt" je
   Stufe ist das, was eine Sammlung ueberhaupt zur Sammlung macht.

   `mitPreis` nur im Shop: Dort MUSS der Preis vor dem Antippen sichtbar
   sein — ein Laden, in dem nichts ausgezeichnet ist, laesst einen raten.
   Er steht an der Gruppe, nicht an der Kachel, weil er ohnehin allein
   von der Seltenheit abhaengt. In der Garderobe geht es ums Anlegen,
   nicht ums Kaufen; dort waere er nur Werbung. */
function skinRaster(ziel,mitPreis){
  ziel.innerHTML='';
  for(const rar of [2,1,0]){
    const gruppe=SKINS.filter(s=>s.rar===rar);
    if(!gruppe.length) continue;
    const hat=gruppe.filter(s=>S.skins.includes(s.id)).length;
    const lbl=document.createElement('p');
    lbl.className='shoplbl skinlbl';
    lbl.innerHTML='<span class="rtag r'+rar+'">'+t('rar.'+rar)+'</span> '+hat+' / '+gruppe.length
      +(mitPreis&&hat<gruppe.length
        ? '<span class="skinpreis">'+I18N.n(HUELLE_PREIS[rar])+' '+ico('ico_shard',10)+'</span>' : '');
    ziel.appendChild(lbl);
    const reihe=document.createElement('div');
    reihe.className='skinrow';
    for(const s of gruppe) reihe.appendChild(skinKachel(s));
    ziel.appendChild(reihe);
  }
}

function renderWardrobe(){
  const jetzt=document.getElementById('wardrobeNow');
  if(jetzt) jetzt.innerHTML=ico('ball_'+S.skin,13)+' '+skinName(S.skin);
  skinRaster(document.getElementById('wardrobe'));
}
/* ---------- Huellen-Vorschau ----------
   Gekauft wurde bisher nach einem 26 px grossen Standbild. Schweif,
   Partikel, Aura und Einschlag — also alles, wofuer man zahlt — sah man
   erst NACH dem Kauf. Hier faellt eine Kugel in Schleife durch fuenf
   Pins, gezeichnet von kugelZeichnen(), gefuellt von flugPartikel() und
   einschlagWerfen(): denselben Funktionen, die im Spiel laufen.

   Die Physik ist bewusst EIGEN und winzig. step() haengt an balls,
   pegs, S und den Artefakt-Haken; die Vorschau dort hineinzuziehen
   hiesse, den Spielzustand fuer eine Schaufensterauslage anzufassen.
   Gezeigt werden soll die Optik, und die kommt vollstaendig aus dem
   gemeinsamen Zeichner. */
/* Sieben Pins in drei Reihen. Mehr als im ersten Entwurf, weil der
   Einschlag der Huelle AM PIN entsteht — je weniger Treffer, desto
   weniger sieht man von dem, was gekauft werden soll. */
const VORSCHAU_PINS=[
  {x:62,y:72},{x:138,y:72},
  {x:38,y:122},{x:100,y:122},{x:162,y:122},
  {x:62,y:172},{x:138,y:172},
];
/* Startpunkte, KEIN Zufall: Wer zwei Huellen vergleicht, soll denselben
   Fall sehen.
   Sie liegen sechs Punkte NEBEN einem Pin der obersten Reihe, nicht
   irgendwo. Frei gewaehlte Startpunkte liessen die Kugel durch die
   Luecken fallen, ohne einen Pin zu beruehren — und der Einschlag, das
   Auffaelligste an einer Huelle, kam in der Vorschau gar nicht vor.
   Genau mittig ginge auch nicht: ein Stoss ohne Seitenanteil laesst sie
   senkrecht durchfallen. */
const VORSCHAU_START=[56,68,132,144];
let skinZeigt=null;      // Kennung der gezeigten Huelle, null = zu
let skinRaf=0;           // laufende Bildanforderung, 0 = keine
let skinTicks=0;         // Bildzaehler; der Rauchtest prueft daran den Stillstand
let skinUhr=0, skinLetzt=0, skinBall=null, skinParts=[];

function skinVorschau(id){
  const sk=SKINS.find(s=>s.id===id); if(!sk) return;
  skinZeigt=id;
  const hat=S.skins.includes(id), preis=HUELLE_PREIS[sk.rar];
  document.getElementById('skinName').textContent=skinName(id);
  const rc=['#9aa5b8','#54e0ff','#ffd257'][sk.rar];
  const rt=document.getElementById('skinRar');
  rt.textContent=t('rar.'+sk.rar); rt.style.color=rc;
  document.getElementById('skinFx').textContent=skinFx(id);
  const knopf=document.getElementById('btnSkinDo');
  if(hat){
    /* EIN Knopf mit EINER Beschriftung fuer beide Faelle, und er SCHLIESST.
       Vorher stand auf der getragenen Huelle "GETRAGEN" und der Knopf war
       tot: Nach dem Kauf blieb man in einer Ansicht stehen, aus der nur
       noch "ZURUECK" herausfuehrte. Ein Knopf sagt, was er tut — und nach
       dem Ausruesten ist man hier fertig. */
    knopf.innerHTML=t('shop2.besitzt');
    knopf.disabled=false;
    knopf.onclick=()=>{
      if(S.skin!==id){
        S.skin=id; saveMeta(); sfx.gold(); updateHUD();
        renderWardrobe(); if(altarTab==='huellen') renderAltar();
        toast(ico('ball_'+id,13)+' '+t('shop2.angelegt',{name:skinName(id)}));
      }
      skinVorschauZu();
    };
  }else{
    knopf.innerHTML=t('shop2.kaufen')+' · '+I18N.n(preis)+' '+ico('ico_shard',11);
    knopf.disabled=false;
    knopf.onclick=()=>{
      if((meta.shard||0)<preis){ toast(t('shop2.zuwenigShard')); return; }
      /* Erst fragen. Splitter kosten echtes Geld; ein Fehltipp auf einem
         Telefon ist schnell passiert und nicht rueckgaengig zu machen. */
      kaufFrage(skinName(id),preis,ico('ball_'+id,36),()=>{
        meta.shard-=preis; S.skins.push(id); S.skin=id; saveMeta();
        sfx.win(); buzz([20,40]); updateTitleTiles(); updateHUD();
        skinVorschau(id); renderWardrobe(); if(altarTab==='huellen') renderAltar();
        toast(t('shop2.gekauft',{name:skinName(id)}));
      });
    };
  }
  show('ovSkin');
  skinStarten();
}

let skinWurf=0, skinTreffer=0;
function skinBallNeu(){
  skinBall={id:1,x:VORSCHAU_START[skinWurf++%VORSCHAU_START.length],
    y:-10,vx:0,vy:60,r:BALL_R,mult:1,trail:[]};
}
function skinStarten(){
  if(skinRaf) return;
  skinUhr=0; skinLetzt=0; skinParts=[]; skinWurf=0; skinBallNeu();
  skinRaf=requestAnimationFrame(skinBild);
}
/* EIN Ausstieg. Eine Schleife, die hinter einem geschlossenen Overlay
   weiterlaeuft, zieht auf dem Telefon dauerhaft Strom — und man sieht
   es nicht. Alle Wege (Knopf, Zahnrad, Zurücktaste, toTitle) muessen
   hier durch. */
function skinVorschauZu(){
  if(skinRaf){ cancelAnimationFrame(skinRaf); skinRaf=0; }
  skinZeigt=null; skinBall=null; skinParts=[];
  hide('ovSkin');
}
function skinBild(now){
  const cv2=document.getElementById('skinCanvas');
  /* Overlay zu, aber Schleife noch da? Dann hier aussteigen — z. B.
     wenn ein anderer Weg das Overlay versteckt hat. */
  if(!skinZeigt||!cv2||document.getElementById('ovSkin').classList.contains('hidden')){
    skinRaf=0; return;
  }
  skinRaf=requestAnimationFrame(skinBild);
  skinTicks++;
  const dt=Math.min(.033,skinLetzt?(now-skinLetzt)/1000:.016); skinLetzt=now;
  skinUhr+=dt;

  const sk=SKINS.find(s=>s.id===skinZeigt)||SKINS[0];
  const b=skinBall;
  /* Langsamer als im Spiel (700 statt 1600): Hier soll man HINSEHEN
     koennen. Im Brett zaehlt Tempo, in der Auslage die Sichtbarkeit. */
  b.vy+=700*dt; b.x+=b.vx*dt; b.y+=b.vy*dt;
  for(const p of VORSCHAU_PINS){
    const dx=b.x-p.x, dy=b.y-p.y, d=Math.hypot(dx,dy), min=b.r+PEG_R;
    if(d<min&&d>0){
      const nx=dx/d, ny=dy/d;
      b.x=p.x+nx*min; b.y=p.y+ny*min;
      const dot=b.vx*nx+b.vy*ny;
      b.vx=(b.vx-2*dot*nx)*.72; b.vy=(b.vy-2*dot*ny)*.72;
      einschlagWerfen(sk,p.x,p.y,skinUhr,skinParts);
      skinTreffer++;   // der Rauchtest prueft daran, dass die Kugel Pins trifft
    }
  }
  if(b.x<b.r){ b.x=b.r; b.vx=Math.abs(b.vx)*.7; }
  if(b.x>200-b.r){ b.x=200-b.r; b.vx=-Math.abs(b.vx)*.7; }
  b.trail.push({x:b.x,y:b.y}); if(b.trail.length>9) b.trail.shift();
  if(Math.random()<.3) flugPartikel(sk,b,skinUhr,skinParts);
  if(b.y>280) skinBallNeu();
  partikelSchritt(skinParts,dt,120);

  // Zeichnen
  const g=cv2.getContext('2d');
  g.setTransform(1,0,0,1,0,0);
  g.clearRect(0,0,200,260);
  g.imageSmoothingEnabled=false;
  for(const p of VORSCHAU_PINS){
    if(PIX.peg_std) g.drawImage(PIX.peg_std,p.x-PEG_R-2,p.y-PEG_R-2,(PEG_R+2)*2,(PEG_R+2)*2);
    else{ g.fillStyle='#8d97ad'; g.beginPath(); g.arc(p.x,p.y,PEG_R,0,7); g.fill(); }
  }
  kugelZeichnen(g,b,sk,skinUhr);
  g.globalCompositeOperation='source-over';
  partikelZeichnen(g,skinParts);
}

function openShop(reward,zins){
  S.mode='shop'; legierWahl=null; legierModus=false;
  /* Jeder Besuch beginnt beim Kaufen — das ist die Hauptaufgabe im
     Shop. Der Reiter bleibt nur INNERHALB eines Besuchs stehen. */
  S.shopTab='kaufen';
  if(reward!=null){
    /* Auch der Neuwurf waechst mit — sonst wuerfelt ein volles Konto
       im spaeten Spiel beliebig oft fuer 15 Gold durch, bis das beste
       Angebot dasteht. */
    S.rerollCost=Math.round(15*preisFaktor()); S.shopBonusUsed=false;
    rollShopOffers();
    document.getElementById('shopIncome').innerHTML=
      td('shop.income',{reward:reward,interest:zins});
  }
  /* Sicherheitsnetz: ein leeres Angebot darf nie stehenbleiben.
     Neu gewuerfelt wird sonst nur bei der Wellenabrechnung. Wird der
     Shop auf einem anderen Weg geoeffnet — nach dem Setzen eines Pins,
     nach einem fortgesetzten Run (shopArt/shopPins liegen nicht im
     Spielstand) —, stuenden dort leere Reihen und das Gold haette
     nichts zu kaufen. */
  if(!S.shopPins.length&&!S.shopArt.length) rollShopOffers();
  buildShopDOM(); show('ovShop');
  /* ERST hier melden, nicht am Anfang: Der Anleitungsschritt hebt eine
     Pin-Karte hervor, und die entsteht erst in buildShopDOM(). */
  obMelde('shop');
}
function validSpot(x,y){
  if(x<24||x>W-24||y<100||y>playBottom()-10) return false;
  const md=minPegDist();
  for(const p of pegs) if(Math.hypot(p.x-x,p.y-y)<md) return false;
  return true;
}

/* ---------- Setzhilfe -------------------------------------------
   Gemessen sind auf einem frischen Brett rund 29% der Flaeche frei —
   aber fast alles davon liegt am Rand. Die fuenfzehn Luecken MITTEN im
   Brett haben im Median 1,6 Punkte Radius, eine Fingerkuppe misst 22.
   Sie zu treffen war Gluecksache.

   Der Grund ist Geometrie: Pins stehen 68 Punkte auseinander, der
   Mindestabstand betraegt 36. Genau mittig zwischen zwei Nachbarn sind
   es 34 — zwei Punkte zu wenig.

   Zwei Hilfen, in dieser Gewichtung:
   - Die freien Zonen leuchten waehrend des Setzens auf. Das traegt die
     Arbeit: aus Suchen wird Zielen.
   - Der Magnet verzeiht nur die letzten Punkte.
*/
const SNAP_R = 8;      // mehr nicht, siehe unten
/* Die Kandidaten des Magneten, einmal berechnet und nach Abstand sortiert.
   Maschenweite 0,5 Punkte: feiner als jede Nische, die auf einem Brett
   entstehen kann, und mit 796 Eintraegen klein genug, um sie im Speicher
   zu halten. Gemessen 166 Mikrosekunden je Suche und 0 nicht gerettete
   Faelle von 53.846 — vorher bis zu 0,13 % je nach Bauart. Sortiert, damit die Suche beim NAECHSTGELEGENEN freien Platz
   abbricht — sonst spraenge die Vorschau weiter als noetig. */
const SNAP_RASTER=(()=>{
  const raus=[];
  for(let dx=-SNAP_R;dx<=SNAP_R;dx+=.5)
    for(let dy=-SNAP_R;dy<=SNAP_R;dy+=.5){
      const d=Math.hypot(dx,dy);
      if(d>0&&d<=SNAP_R) raus.push({dx,dy,d});
    }
  raus.sort((a,b)=>a.d-b.d);
  return raus;
})();

/* Naechster freier Platz im Umkreis von SNAP_R, sonst null.

   Der Radius ist bewusst klein. Tippt man mitten auf einen Pin, liegt
   der naechste freie Platz rund 12 Punkte entfernt — mit einem weiten
   Radius spraenge die Vorschau dorthin, und der Pin landete woanders,
   als man gezielt hat. Bei 8 Punkten bleibt ein Tipp auf Rot rot.
   Angeheftet wird nur, wer eine gruene Flaeche knapp verfehlt. */
function nearestValidSpot(x,y){
  if(validSpot(x,y)) return {x,y};
  /* Raster statt Ringe. Vorher wurde auf Ringen abgetastet, und zwischen
     zwei Ringen blieb immer eine Luecke — eine winzige freie Insel fiel
     dort durch, egal wie fein die Winkel waren. Auf dem alten Gitter fiel
     das nie auf (0 von 15.123 knappen Faellen). Die Bauarten mit
     veraenderlichem Spaltenabstand erzeugen aber engere, unregelmaessige
     Nischen: gemessen bis zu 0,13 % nicht gerettet, und mit halbierten
     Ringabstaenden immer noch 0,07 %.
     Ein Raster deckt die Flaeche dagegen luckenlos bis auf seine
     Maschenweite ab. Die Kandidaten stehen nach Abstand sortiert, die
     Suche bricht also beim naechstgelegenen freien Platz ab und ist damit
     im Regelfall billiger als die Ringe vorher. */
  for(const o of SNAP_RASTER){
    const cx=x+o.dx, cy=y+o.dy;
    if(validSpot(cx,cy)) return {x:cx,y:cy};
  }
  return null;
}

/* Wohin die Vorschau gehoert: geklemmt, dann angeheftet. Bleibt der
   Platz ungueltig, steht die Vorschau trotzdem dort — sie zeigt dann
   Rot, und das Setzen scheitert wie bisher. */
function ghostSpot(x,y){
  const gx=Math.max(24,Math.min(W-24,x));
  const gy=Math.max(100,Math.min(playBottom()-10,y));
  return nearestValidSpot(gx,gy) || {x:gx,y:gy};
}

/* Gibt es ueberhaupt noch einen freien Platz?
   Gemessen passen bei einem Mindestabstand von 36 nur rund 76 bis 79
   Pins aufs Brett — die Pin-Grenze liegt darunter und greift deshalb in
   aller Regel zuerst. Dem Brett kann aber auch der PLATZ ausgehen, und
   welches von beidem zuerst kommt, haengt am Geraet. Ohne diese
   Pruefung koennte man einen Pin kaufen und ihn dann nirgends
   unterbringen. Das Raster ist grob und bricht beim ersten Treffer ab,
   kostet also fast nichts. */
function freieStelle(){
  for(let y=104;y<playBottom()-10;y+=6)
    for(let x=26;x<W-26;x+=6)
      if(validSpot(x,y)) return true;
  return false;
}

/* Ebene mit den erlaubten Flaechen.
   Nicht jeden Bildpunkt gegen jeden Pin pruefen — das waeren rund fuenf
   Millionen Rechnungen. Stattdessen die VERBOTENE Flaeche ausstanzen:
   erlaubtes Rechteck fuellen, dann je Pin einen Kreis mit
   destination-out abziehen. Rund 70 Fuellungen. */
const spotCache = { key:'', ebene:null };
function spotKey(){
  let h=pegs.length;
  for(const p of pegs) h=(h*31+(p.x|0)*7+(p.y|0))|0;
  return h+'|'+cv.width+'|'+cv.height+'|'+minPegDist();
}
function spotBacken(){
  const e=bgEbene();
  const g=e.g;
  g.fillStyle='#7dffa5';
  g.fillRect(24,100,W-48,Math.max(0,playBottom()-10-100));
  g.globalCompositeOperation='destination-out';
  const md=minPegDist();
  for(const p of pegs){ g.beginPath(); g.arc(p.x,p.y,md,0,7); g.fill(); }
  g.globalCompositeOperation='source-over';
  spotCache.ebene=e; spotCache.key=spotKey();
}

/* ---------- Ablaufsteuerung ---------- */
function beginWave(){
  hide('ovWave'); hide('ovShop'); hide('ovPause');
  S.mode='play'; S.dropCd=0; S.aiming=false;
  /* Erst jetzt: Das Brett ist sichtbar und bedienbar. */
  obLosgehen();
}
function showWaveIntro(){
  document.getElementById('wvNum').textContent=t('wave.num',{n:S.wave})+(S.endless?' ∞':'');
  document.getElementById('wvBoss').textContent=(boss.elite?t('boss.elite')+' ':'')+t(boss.nameKey);
  document.getElementById('wvHp').textContent=t('wave.hp',{hp:I18N.n(boss.max)});
  const ab=S.wave>=4?ABIL[boss.ab]:null;
  document.getElementById('wvAbil').innerHTML=ab
    ?((ico(ab.id==='schlag'?'ico_fist':'abil_'+ab.id,13)||ab.ic)+' '+abilName(ab.id)+': '+abilDesc(ab.id)):'';
  document.getElementById('wvMod').innerHTML=[S.mod,S.mod2].filter(Boolean)
    .map(m=>ico('ico_warn',13)+' '+modName(m)+': '+modDesc(m)).join('<br>');
  /* Dieselbe Zeile traegt zwei Meldungen, weil sie sich nie begegnen: Der
     Brettname steht nur vor Welle 1, ein Themenwechsel fruehestens vor
     Welle 4. Eine zweite Zeile haette jedes Wellen-Overlay hoeher gemacht,
     und das ist auf 360x640 die knappste Ansicht ueberhaupt. */
  const nt=(S.wave>1&&(S.wave-1)%3===0);
  const ar=aktRegel();
  document.getElementById('wvTheme').textContent=
    S.wave===1 ? t('wave.brett',{name:t('brett.'+(S.brett||'gitter'))})
    : ar ? t('wave.akt',{n:roemisch(S.akt),name:aktName(ar)})+' · '+aktDesc(ar)
      +(ar==='wind'?' '+(S.windDir>0?'→':'←'):'')
    : nt ? t('wave.theme',{name:t(themeOf().key)}) : '';
  show('ovWave');
  sfx.thud(); buzz(15);
}
function startWave(w){
  S.wave=w; S.ballsLeft=S.capacity; S.combo=0; S.comboTimer=0; S.pool=0; S.poolPop=0;
  S.phoenixUsed=false; S.firstSlamDone=false;
  S.quench=0; music.step=0; S.dropCd=0; S.aiming=false;
  balls=[]; S.mode='waveintro';
  const neuerAkt=aktPruefen(w);
  if(aktRegel()==='wind') S.windDir=rng()<.5?-1:1;
  spawnBoss(); updateHUD();
  showWaveIntro();
  if(neuerAkt) toast(t('akt.start',{n:roemisch(S.akt)}));
  saveRun(); saveMeta();
}
let pendTimers=[];
function schedule(fn,ms){ const id=setTimeout(fn,ms); pendTimers.push(id); return id; }
function clearPend(){ pendTimers.forEach(clearTimeout); pendTimers=[]; }
function waveClear(){
  if(S.mode!=='play') return;
  S.mode='shopwait';
  pinsZurueck();
  /* Wellenlohn angehoben (25+10w -> 30+15w).
     Gemessen ueber zwanzig vollstaendige Laeufe stand der Spieler von
     Welle 1 bis 9 durchgehend bei VIER Kugeln und kam bis Welle 13 auf
     sechs Artefakte — bei acht Plaetzen. Zwischen Welle 6 und 8 wuchs
     seine Schlagkraft dadurch gar nicht, waehrend die Boss-HP sich
     vervierfachten. Genau dort sind die meisten Laeufe gestorben.
     Mehr Lohn heisst nicht leichter: die HP-Kurve zieht unten nach.
     Es heisst, dass ein Bauweg ueberhaupt zustande kommt. */
  /* PC: Der Schmiede-Bonus (+30 Gold je Besuch) ist dort ausgeblendet,
     weil er wie Werbung aussieht. Eingemessen wurde die Wirtschaft aber
     MIT ihm (balance.mjs klickt ihn jede Welle) — ohne Ausgleich fehlten
     ueber einen Lauf rund 450 Gold, und das in Wellen 1-6, wo jedes Gold
     zaehlt. Daher geht der Betrag am PC gleich in den Lohn. */
  const reward=Math.round((30+15*S.wave)*goldFactor()*(hatMod('wut')?1.5:1)*(has('glutvertrag')?.5:1))
    +(CONFIG.pc?Math.round(30*goldFactor()):0);
  const cap=runHook('zinsCap',15,{})+5*(meta.altar.zins||0);
  const zins=hatMod('dieb')?0:Math.round(Math.min(cap,Math.floor(S.gold/10))*goldFactor());
  S.gold+=reward+zins;
  /* Nach der gewonnenen Welle: hier wachsen die Zaehler-Artefakte. */
  fireHook('waveEnd',{welle:S.wave});
  balls.forEach(b=>burst(b.x,b.y,'#ffd257',10)); balls=[];
  sfx.win(); buzz([20,40,20,80]); updateHUD();
  if(S.wave===CONFIG.winWave&&!S.endless){
    S.pendShop={reward,zins};
    schedule(showWin,650);
  } else if(istElite(S.wave)) schedule(()=>reliktWahl(()=>openShop(reward,zins)),550);
  else schedule(()=>openShop(reward,zins),550);
}
/* Elite besiegt: Wahl aus drei Endlos-Relikten. ids nur fuer Werkzeuge
   (layout.mjs zeigt die laengsten Texte). */
function reliktWahl(weiter,ids){
  const frei=ARTIFACTS.filter(a=>a.rar===4&&!has(a.id));
  const wahl=ids ? ids.map(id=>ARTIFACTS.find(a=>a.id===id))
    : frei.map(a=>({a,r:rng()})).sort((x,y)=>x.r-y.r).slice(0,3).map(x=>x.a);
  if(!wahl.length){ weiter&&weiter(); return; }
  S.mode='reliktwahl';
  const box=document.getElementById('reliktWahl'); box.innerHTML='';
  for(const a of wahl){
    const el=document.createElement('button');
    el.className='card r4 relikt';
    el.innerHTML='<span class="aicon">'+(ico(ikeyOf(a),24)||a.icon)+'</span>'
      +'<span style="flex:1;min-width:0"><span class="cname">'+artName(a.id)+'</span>'
      +' <span class="rtag rt4">'+t('rar.4')+'</span>'
      +'<span class="cdesc">'+artDesc(a.id)+'</span></span>';
    el.onclick=()=>{
      if(S.mode!=='reliktwahl') return;
      S.relics.push(a.id); S.artEd[a.id]=0; applyArtDeltas(a.id,1);
      if(!meta.stats.artSeen.includes(a.id)) meta.stats.artSeen.push(a.id);
      checkAch(); renderRelics(); updateHUD();
      hide('ovRelikt'); sfx.clang(); buzz(20);
      toast(ico(ikeyOf(a),13)+' '+t('shop.forged',{name:artName(a.id)}));
      weiter&&weiter();
    };
    box.appendChild(el);
  }
  show('ovRelikt'); sfx.win();
}
function showWin(){
  S.mode='win';
  document.getElementById('winSub').textContent=t('win.sub',{n:CONFIG.winWave});
  document.getElementById('winSoul').innerHTML='+'+soulEarn(true)+' '+ico('ico_gem',12);
  S.flash=1; shout(t('fx.victory'),4);
  show('ovWin');
}
function runWon(){
  const earn=soulEarn(true);
  meta.soul+=earn; meta.best=Math.max(meta.best,S.wave);
  meta.stats.wins++;
  meta.stats.maxCombo=Math.max(meta.stats.maxCombo,S.maxCombo);
  checkAch();
  if(S.daily) meta.daily={date:todayStr(),wave:S.wave,dmg:Math.round(S.totalDmg)};
  saveMeta(); clearRun(); updateTitleTiles();
  hide('ovWin');
  updateTitleButtons();
  S.mode='title'; show('ovTitle');
  toast(ico('ico_medal',13)+' '+t('win.toast',{n:earn})+' '+ico('ico_gem',12));
}
/* ---------- Seelenglut ----------

   Der Ertrag war so knapp bemessen, dass der Altar praktisch unerreichbar
   war: ein Tod in Welle 7 brachte 3 Seelenglut, während allein die erste
   Kugel-Stufe 120 kostete. Nachgerechnet ergab der volle Ausbau rund
   2.845 Seelenglut bei 3 bis 5 je Lauf — also über 500 Runs. Da das Spiel
   den Altar zum Gewinnen praktisch voraussetzt, war das eine Sackgasse.

   Jetzt zählt die erreichte Welle voll statt halb, Schaden zahlt früher
   ein, und ein Sieg lohnt sich deutlich. Zusammen mit den auf ein Fünftel
   gesenkten Altarpreisen ist der erste Ausbau nach dem ersten Lauf drin
   und der volle Altar in rund 60 Läufen — statt in 500. */
const SOUL_JE_WELLE   = 1.6;    // Seelenglut je erreichter Welle
const SOUL_JE_SCHADEN = 4000;   // je so viel Gesamtschaden ein Punkt extra
const SOUL_SCHADEN_MAX = 12;    // Obergrenze für den Schadensanteil
const SOUL_SIEG       = 20;     // Zuschlag für einen gewonnenen Run

function soulEarn(win){
  const base = Math.round(S.wave*SOUL_JE_WELLE)
             + Math.min(SOUL_SCHADEN_MAX, Math.floor(S.totalDmg/SOUL_JE_SCHADEN))
             + (win?SOUL_SIEG:0);
  return Math.round(Math.max(1,base)*(1+.25*(meta.altar.soul2||0)));
}
function runOver(){
  S.mode='dead'; sfx.lose();
  document.getElementById('stWave').textContent=S.wave;
  document.getElementById('stDmg').textContent=I18N.n(S.totalDmg);
  document.getElementById('stCombo').textContent=S.maxCombo;
  if(S.daily){ meta.daily={date:todayStr(),wave:S.wave,dmg:Math.round(S.totalDmg)}; updateTitleTiles(); }
  const br=document.getElementById('btnRescue');
  br.innerHTML=WERBUNG.aktiv() ? ico('ico_play_dunkel',22)+' '+t('ads.rescue') : ico('ico_anvil',13)+' '+t('dead.rescue');
  /* PC: keine Rettung. Sie ist am Handy der Platz fuer Werbung (Countdown
     "Die Esse wird neu entfacht"), auf Steam gibt es keine — wie beim
     Schmiede-Bonus. */
  br.style.display=(S.rescueUsed||S.daily||CONFIG.pc)?'none':'';
  const earn=soulEarn(false);
  meta.soul+=earn; meta.best=Math.max(meta.best,S.wave);
  saveMeta(); clearRun();
  document.getElementById('stSoul').textContent='+'+earn;
  meta.stats.maxCombo=Math.max(meta.stats.maxCombo,S.maxCombo);
  checkAch();
  updateTitleButtons();
  show('ovDead');
}
function restartBase(){
  Object.assign(S,{wave:1,gold:25*meta.altar.gold,capacity:4+meta.altar.ball,ballsLeft:4,dropCd:0,pool:0,poolPop:0,slow:0,
    relics:[],relicSlots:5+(S.starterBought?2:0)+meta.altar.slot,rerollCost:15,shopBonusUsed:false,returnToShop:false,shopTab:'kaufen',shopArt:[],shopPins:[],
    artEd:{},artState:{},items:[],shopUse:[],
    forgeHits:0,flash:0,ballBuys:0,phoenixUsed:false,firstSlamDone:false,
    bossImpactMult:1,heavyStacks:0,
    combo:0,comboTimer:0,maxCombo:0,totalDmg:0,rescueUsed:false,shake:0,
    placing:null,placeGhost:null,mod:null,daily:false,quench:0,endless:false,sogT:0,brett:'gitter',ob:-1,
    akt:0,aktRegel:null,windDir:1,legiert:[]});
  clearPend&&clearPend();
  obAufraeumen();
  balls=[];parts=[];floats=[];anims=[];
  hide('ovDead'); hide('ovShop'); hide('ovWave'); hideCancel();
}
function restart(){
  rng=Math.random;
  meta.stats.runs++;
  restartBase(); renderRelics(); renderItems(); generateBoard(); startWave(1);
}
/* Lauf MIT Fuehrung. Das Brett wird festgesetzt, weil das Skript auf einen
   garantiert freien Platz zeigt ("setz den Pin hier") — mit einem der fuenf
   zufaelligen Startbretter waere das mal moeglich und mal nicht. Nach der
   Anleitung laeuft alles wieder normal, das naechste Brett wird wieder
   gezogen. */
function restartGefuehrt(){
  rng=mulberry32(OB_SEED);
  meta.stats.runs++;
  restartBase(); renderRelics(); renderItems();
  generateBoard(); S.brett='gitter';
  rng=Math.random;
  startWave(1);
  obStart();
}

/* ---------- UI-Helfer ---------- */
/* Sichtbarkeit der Overlays. Beim Titelbildschirm wird zusätzlich die
   Klasse title-only auf #app geschaltet: sie blendet Wellenanzeige,
   Boss-Leiste, Hitze-Balken und Artefakt-Slots aus, die im Hauptmenü
   nichts aussagen. Das steht bewusst hier und nicht bei den einzelnen
   Aufrufern — sonst wird es beim nächsten neuen Weg zum Titel vergessen. */
/* Titel-Hauptknopf. Gibt es einen gespeicherten Run, ist "Fortsetzen"
   die wahrscheinlichste Handlung und bekommt die kräftige Optik;
   "Neu starten" rückt dann als Nebenknopf darunter. Ohne Run bleibt nur
   der Startknopf stehen. */
function updateTitleButtons(){
  const hatRun=!!store.get('run');
  const cont=document.getElementById('btnContinue');
  const start=document.getElementById('btnStart');
  cont.style.display=hatRun?'':'none';
  cont.className='btn';
  start.className=hatRun?'btn ghost':'btn';
  start.style.marginTop=hatRun?'10px':'';
}

/* title-only aendert die Bretthoehe um rund 14 %, weil das ganze HUD
   erscheint oder verschwindet. resize() muss deshalb SOFORT laufen, nicht
   erst wenn der Beobachter im naechsten Rahmen dran ist: btnStart ruft
   hide('ovTitle') und direkt danach restart(), und restart() baut das
   Brett. Ohne den Aufruf hier legt generateBoard() elf Reihen fuer die
   Titelbildhoehe an, die anschliessend im kleineren Spielfeld unter dem
   Boden landen. */
function show(id){
  document.getElementById(id).classList.remove('hidden');
  if(id==='ovTitle'){ document.getElementById('app').classList.add('title-only'); resize(); return; }
  hudHoehe();   // erst NACH der Klassenaenderung: title-only blendet das HUD aus
}
function hide(id){
  document.getElementById(id).classList.add('hidden');
  if(id==='ovTitle'){ document.getElementById('app').classList.remove('title-only'); resize(); return; }
  hudHoehe();
}
let toastT=null;
/* Zeitpunkt der letzten Meldung. Nur dafuer da, den ausloesenden Tipp
   nicht als Wegtippen zu zaehlen. */
let toastAb=0;
function toast(msg){
  const t=document.getElementById('toast');
  t.innerHTML=msg; t.classList.add('show');
  clearTimeout(toastT);
  /* Nach dem SICHTBAREN Text messen, nicht nach der Zeichenkette: Die
     Meldungen enthalten Symbole als <img>-Marken, und ein einziges
     Sprite blaehte die Laenge um rund 90 Zeichen auf — eine kurze
     Meldung stand dadurch viermal so lange wie noetig. */
  const zeichen=String(msg).replace(/<[^>]*>/g,'').length;
  toastAb=performance.now();
  toastT=setTimeout(()=>t.classList.remove('show'),Math.max(1300,zeichen*30));
}
/* Ein Tipp irgendwohin blendet die Meldung sofort aus. Vorher blieb sie
   stur stehen (pointer-events:none) und man konnte nur warten.
   In der Erfassungsphase, damit es auch dann greift, wenn das getippte
   Element seinerseits etwas anzeigt. Der ausloesende Tipp selbst zaehlt
   nicht: Er liegt VOR der Meldung, aber ein schneller zweiter Tipp
   koennte sie sonst schliessen, bevor sie gelesen ist. */
addEventListener('pointerdown',()=>{
  if(performance.now()-toastAb<250) return;
  const t=document.getElementById('toast');
  if(t&&t.classList.contains('show')){ t.classList.remove('show'); clearTimeout(toastT); }
},true);
/* Kugelanzeige: entweder ein Punkt je Kugel, oder — wenn der Platz
   nicht reicht — ein Symbol mit "3/5". */
function renderBallDots(kompakt){
  const dots=document.getElementById('ballDots');
  const sk=skinOf(), bkey=(sk&&!sk.rainbow)?'ball_'+sk.id:'ball_plasma';
  const bimg=SPRITE_B64[bkey]||SPRITE_B64.ball_plasma;
  dots.innerHTML='';
  if(!kompakt&&S.capacity<=5){
    for(let i=0;i<S.capacity;i++){
      const im=document.createElement('img');
      im.src='data:image/png;base64,'+bimg;
      im.style.cssText='width:12px;height:12px;image-rendering:pixelated;vertical-align:middle;margin-right:3px;opacity:'+(i<S.ballsLeft?'1':'.28');
      dots.appendChild(im);
    }
  }else{
    const im=document.createElement('img');
    im.src='data:image/png;base64,'+bimg;
    im.style.cssText='width:12px;height:12px;image-rendering:pixelated;vertical-align:middle;margin-right:4px';
    dots.appendChild(im);
    const t=document.createElement('span'); t.textContent=S.ballsLeft+'/'+S.capacity;
    dots.appendChild(t);
  }
}

/* Die HUD-Reihe muss in eine Zeile passen.
 *
 * Sie hat overflow-x:auto, lief also nicht sichtbar über, sondern
 * schob die Schaltfläche zum Kugelkauf aus dem Bild — erreichbar nur
 * durch seitliches Wischen, worauf nichts hinweist. Auf 360 Pixel
 * breiten Telefonen (die häufigste Android-Auflösung) passierte das
 * ausnahmslos, schon in Welle 1.
 *
 * Wie breit die Reihe wird, hängt an der Sprache (spanisch "OLEADA"
 * ist am längsten), an der Kugelzahl und an der Stellenzahl von Gold
 * und Preis. Eine feste Größe oder eine Medienabfrage trifft das
 * nicht, deshalb wird gemessen und in drei Stufen eingedampft — die
 * verlustärmste zuerst.
 */
function hudEinpassen(){
  const reihe=document.getElementById('hudChips');
  const wort=document.getElementById('waveWord');
  const passt=()=>reihe.scrollWidth<=reihe.clientWidth+1;

  reihe.classList.remove('eng'); reihe.classList.remove('enger');
  wort.style.display='';
  renderBallDots(false);
  if(passt()) return;

  reihe.classList.add('eng');              // Stufe 1: engere Abstände
  if(passt()) return;

  renderBallDots(true);                    // Stufe 2: Kugeln als "3/5"
  if(passt()) return;

  wort.style.display='none';               // Stufe 3: nur noch die Zahl
  if(passt()) return;

  reihe.classList.add('enger');            // Stufe 4: kleinere Schrift
}

function updateHUD(){
  /* Auch die Gegenstandsleiste: ob ein Gegenstand gerade wirkt, haengt
     am Spielzustand (Zeitlupe braucht fliegende Kugeln, Schroepfen einen
     lebenden Boss). Ohne das bliebe die Ausgrauung stehen. */
  if(typeof renderItems==='function') renderItems();
  document.getElementById('waveNum').textContent=S.wave+(S.endless?'∞':'');
  document.getElementById('goldNum').textContent=S.gold;
  const bb=document.getElementById('btnBuyBall');
  bb.innerHTML='+'+ico('ball_plasma',11)+' '+ballCost()+ico('ico_gold',11);
  bb.disabled=!(S.mode==='play'&&S.gold>=ballCost());
  hudEinpassen();
}
function updateHeat(){
  const pct=Math.min(100,S.combo/40*100);
  document.getElementById('heatFill').style.width=pct+'%';
  document.getElementById('heatMult').textContent='×'+comboMult().toFixed(1);
}

/* ---------- Eingabe ---------- */
function evtX(e){ const r=cv.getBoundingClientRect(); return (e.clientX-r.left)/r.width*W; }
function evtY(e){ const r=cv.getBoundingClientRect(); return (e.clientY-r.top)/r.height*H; }
/* Waehrend der Anleitung nimmt die Leinwand nur die Handlung an, die der
   Schritt vorsieht. Ueber der Leinwand liegt bewusst KEINE Maske — mit
   einer waere Zielen unmoeglich —, deshalb sperrt sie sich hier selbst. */
cv.addEventListener('pointerdown',e=>{
  initAudio(); if(AC&&AC.state==='suspended')AC.resume();
  if(S.mode==='play'&&obDarf('zielen')){ S.aiming=true; S.aimX=Math.max(20,Math.min(W-20,evtX(e))); }
  if(S.mode==='place'&&obDarf('setzen')){ S.placeGhost=ghostSpot(evtX(e),evtY(e)); }
});
cv.addEventListener('pointermove',e=>{
  if(S.mode==='play'&&S.aiming) S.aimX=Math.max(20,Math.min(W-20,evtX(e)));
  if(S.mode==='place'&&obDarf('setzen')) S.placeGhost=ghostSpot(evtX(e),evtY(e));
});
cv.addEventListener('pointerup',e=>{
  if(S.mode==='play'&&S.aiming){
    S.aiming=false;
    if(S.ballsLeft>0&&balls.length<6&&S.dropCd<=0){ dropBall(S.aimX); S.dropCd=.3; obMelde('drop'); }
  }
  if(S.mode==='place'&&obDarf('setzen')){
    /* Die Vorschau, nicht der rohe Fingerpunkt. Sonst landete der Pin
       an der ungerasteten Stelle und der Kauf scheiterte mit "zu nah",
       obwohl die Vorschau gruen war. */
    const gp=S.placeGhost||ghostSpot(evtX(e),evtY(e));
    const x=gp.x, y=gp.y;
    if(validSpot(x,y)){
      pegs.push(makePeg(x,y,S.placing,S.placingEd||0));
      meta.stats.pegsPlaced++;
      burst(x,y,pegColor(S.placing),12);
      tone(700,.12,'triangle',.3); buzz(15);
      S.placing=null; S.placeGhost=null; S.placingOffer=null; hideCancel();
      obMelde('gesetzt');
      klickSchlucken();
      if(S.returnToShop){ S.returnToShop=false; openShop(); }
      else startWave(S.wave+1);
    } else toast(t('shop.tooClose'));
  }
  if(S.mode==='fuse'){
    const p=pinUnter(evtX(e),evtY(e));
    if(!p){ toast(t('shop.noPeg')); return; }
    const A=S.fuseA;
    if(!A||p===A){
      if(p===A){ S.fuseA=null; toast(t('fuse.pickA')); return; }
      if(!hatPartner(p)){ toast(t('fuse.noPartner')); return; }
      S.fuseA=p; tone(880,.08,'triangle',.2); buzz(10);
      toast(td('fuse.pickB',{n:verschmelzKosten(p.ed)}));
      return;
    }
    if(!passtZum(A,p)){ toast(t('fuse.mismatch')); return; }
    const k=verschmelzKosten(A.ed);
    if(S.gold<k){ toast(td('fuse.tooPoor',{n:k})); return; }
    S.gold-=k; pinsVerschmelzen(A,p); S.fuseA=null;
    sfx.clang(); buzz(20); updateHUD();
    toast(t('fuse.ok',{name:pinName(A.type),ed:t(PIN_ED_NAME[A.ed])}));
    hideCancel(); klickSchlucken();
    S.returnToShop=false; openShop();
    return;
  }
  if(S.mode==='remove'){
    const x=evtX(e),y=evtY(e);
    let bi=-1,bd=26;
    pegs.forEach((p,i)=>{ const d=Math.hypot(p.x-x,p.y-y); if(d<bd){bd=d;bi=i;} });
    if(bi>=0){
      const p=pegs[bi];
      burst(p.x,p.y,pegColor(p.type),14);
      pegs.splice(bi,1);
      sfx.clang(); buzz(15);
      if(S.placing){
        /* Umbau: der gekaufte Pin wartet schon. */
        S.mode='place'; S.placeGhost=null;
        toast(t('shop.placeHint',{name:pinName(S.placing)}));
        return;
      }
      hideCancel();
      klickSchlucken();
      S.returnToShop=false; openShop();
    } else toast(t('shop.noPeg'));
  }
});

/* Ein Tipp auf der Leinwand, der ein Overlay oeffnet, schickt sein
   click-Ereignis HINTERHER — und das landet dann auf dem Element, das
   gerade erst erschienen ist. Nach dem Setzen oder Entfernen eines Pins
   oeffnet sich der Shop, und der Finger stand genau ueber einer Karte:
   Es wurde sofort ein Pin gekauft, ohne dass jemand darauf getippt
   haette.
   Ein Zeitversatz reicht dagegen nicht — click und pointerup liegen im
   selben Durchlauf, und ob ein Timer davor oder danach dran ist, haengt
   vom Geraet ab. Deshalb wird genau EIN nachfolgender Klick verschluckt,
   in der Erfassungsphase, bevor ihn irgendein Element sieht. */
function klickSchlucken(){
  const weg=()=>{ removeEventListener('click',fang,true); clearTimeout(uhr); };
  const fang=(e)=>{ e.stopPropagation(); e.preventDefault(); weg(); };
  addEventListener('click',fang,true);
  const uhr=setTimeout(weg,400);
}

/* ---------- Buttons ---------- */
document.getElementById('btnStart').onclick=()=>{
  initAudio(); if(AC&&AC.state==='suspended')AC.resume();
  hide('ovTitle');
  if(!meta.tut) restartGefuehrt(); else restart();
};
document.getElementById('btnContinue').onclick=()=>{
  initAudio(); if(AC&&AC.state==='suspended')AC.resume();
  hide('ovTitle');
  if(!resumeRun()) restart();
};
document.getElementById('btnAltar').onclick=()=>{ renderAltar(); show('ovAltar'); };
/* Ein Tipp auf einen Waehrungsstand fuehrt dorthin, wo man ihn ausgibt.
   Das ist heute derselbe Bildschirm — die Hartwaehrung bekommt ihren
   eigenen Bereich, sobald Kaeufe ueberhaupt baubar sind. */
/* Das laufende Angebot beim Erreichen des Titelbilds zeigen — HOECHSTENS
   EINMAL AM TAG.
   Vorher haing das an einem blossen Sitzungs-Flag: Wer die App fuenfmal am
   Tag oeffnete, bekam fuenfmal dasselbe Popup ins Gesicht. Der Kalendertag
   liegt jetzt im Spielstand, das Flag daneben faengt nur noch den Fall,
   dass startPopup() innerhalb einer Sitzung mehrfach anlaeuft.
   Kein Erstangebot davor — zwei Popups hintereinander sind eine Zumutung;
   erstAngebotZeigen() stempelt den Tag selbst mit. */
let angebotGezeigt=false;
function startPopup(){
  /* Das Popup bewirbt ein Echtgeld-Paket. Ohne Zahlungsweg waere es
     Werbung fuer etwas, das niemand kaufen kann — und stuende dem
     Freigabetext "keine In-App-Kaeufe" entgegen. */
  if(!COMMERCE.verfuegbar()&&!COMMERCE.testet()) return;
  if(angebotGezeigt||!meta.tut||angebotHeuteGezeigt()) return;
  angebotGezeigt=true;
  if(erstAngebotZeigen()) return;
  angebotZiehen();
  const ang=angebotAktuell(); if(!ang) return;
  const p=COMMERCE.produkt(ang.produkt); if(!p) return;
  angebotHeuteStempeln();
  const c=document.getElementById('premContent');
  c.innerHTML='<div class="angebotBadge">+'+ang.bonus+'%</div>'+
    '<div style="margin-bottom:10px">'+ico('ico_shard',44)+'</div>'+
    '<h2 class="ovh" style="color:var(--cyan)">'+t('shop2.angebot')+'</h2>'+
    '<p class="desc">'+td('shop2.paket.d',{n:I18N.n(angebotMenge(p,ang))})+'<br>'+
      t('shop2.laeuftAb',{zeit:angebotRest()})+'</p>'+
    '<button class="btn" id="pBuy">'+t('shop2.holen',{preis:COMMERCE.preisText(p.id)})+'</button>'+
    '<button class="btn ghost" id="pCancel">'+t('common.close')+'</button>';
  show('ovPrem');
  document.getElementById('pCancel').onclick=()=>hide('ovPrem');
  document.getElementById('pBuy').onclick=()=>{ hide('ovPrem'); echtgeldKauf(p.id); };
}
document.getElementById('twSoul').onclick=()=>{ renderAltar(); show('ovAltar'); };
document.getElementById('twShard').onclick=()=>{ renderAltar(); show('ovAltar'); };
document.getElementById('btnAltarBack').onclick=()=>{ hide('ovAltar'); };
document.getElementById('btnEndless').onclick=()=>{
  S.endless=true; hide('ovWin');
  toast(t('win.endlessOn'));
  openShop(S.pendShop.reward,S.pendShop.zins);
};
document.getElementById('btnWinFinish').onclick=runWon;
document.getElementById('btnDaily').onclick=()=>{
  initAudio(); if(AC&&AC.state==='suspended')AC.resume();
  startDaily();
};

/* Neustart nach Game over: hier, und nur hier, kann eine
   Zwischenwerbung kommen (js/ads.js entscheidet, ob). */
let neustartLaeuft=false;
document.getElementById('btnRestart').onclick=()=>{
  if(!WERBUNG.aktiv()){ restart(); return; }
  if(neustartLaeuft) return;
  neustartLaeuft=true;
  WERBUNG.zwischen().finally(()=>{ neustartLaeuft=false; restart(); });
};
function rettungGeben(){
  S.rescueUsed=true; S.ballsLeft=3; S.mode='play'; updateHUD();
  toast(t('rescue.done'));
}
let rettungLaeuft=false;
document.getElementById('btnRescue').onclick=()=>{
  if(CONFIG.pc||rettungLaeuft||S.rescueUsed) return;   // am PC ausgeblendet, siehe runOver()
  if(WERBUNG.aktiv()){
    rettungLaeuft=true;
    WERBUNG.belohnt('rettung').then(r=>{
      rettungLaeuft=false;
      if(r==='abbruch'){ toast(t('ads.abbruch')); return; }
      hide('ovDead'); rettungGeben();
    });
    return;
  }
  hide('ovDead');
  document.getElementById('adTitle').textContent=t('rescue.title');
  show('ovAd'); S.mode='ad'; S.rescueUsed=true;
  let n=3; const el=document.getElementById('adCount'); el.textContent=n;
  const iv=setInterval(()=>{
    n--; el.textContent=Math.max(0,n);
    if(n<=0){ clearInterval(iv); hide('ovAd');
      S.ballsLeft=3; S.mode='play'; updateHUD();
      toast(t('rescue.done'));
    }
  },1000);
};
document.getElementById('btnCancelPlace').onclick=()=>{
  if(S.mode==='fuse'){
    /* Bezahlt wird erst beim zweiten Klick — nichts zu erstatten. */
    S.fuseA=null; hideCancel(); S.returnToShop=false; openShop();
    return;
  }
  if(S.mode==='place'){
    S.gold+=S.placingCost||0;
    if(S.placingOffer) S.placingOffer.sold=false;
    S.placing=null; S.placeGhost=null; S.placingOffer=null;
  } else if(S.mode==='remove'){
    /* Beim Umbau haengt der gekaufte Pin dran und muss mit erstattet
       werden — sonst zahlt man fuer einen Pin, den man nie gesetzt hat. */
    if(S.placing){
      S.gold+=S.placingCost||0;
      if(S.placingOffer) S.placingOffer.sold=false;
      S.placing=null; S.placeGhost=null; S.placingOffer=null;
    } else S.gold+=PIN_WEG_KOSTEN;
  } else return;
  sfx.gold(); updateHUD(); hideCancel();
  S.returnToShop=false; openShop();
  toast(t('shop.cancelled'));
};
document.getElementById('btnFusePin').onclick=()=>{
  const ab=verschmelzAb();
  if(!S.endless||ab===null||S.gold<ab) return;
  hide('ovShop'); S.mode='fuse'; S.fuseA=null; S.returnToShop=true;
  showCancel(t('fuse.cancelBtn'));
  toast(t('fuse.pickA'));
};
document.getElementById('btnRemovePin').onclick=()=>{
  if(S.gold<PIN_WEG_KOSTEN) return;
  S.gold-=PIN_WEG_KOSTEN; updateHUD();
  hide('ovShop'); S.mode='remove'; S.returnToShop=true;
  showCancel(td('shop.cancelBtn',{n:PIN_WEG_KOSTEN}));
  toast(t('shop.removeHint'));
};
document.getElementById('btnShopNext').onclick=()=>{
  obMelde('welle');
  hide('ovShop'); startWave(S.wave+1);
};
document.getElementById('btnShopReroll').onclick=()=>{
  if(S.gold<S.rerollCost) return;
  S.gold-=S.rerollCost; S.rerollCost+=10;   // eskalierende Kosten wie in Balatro
  rollShopOffers(); updateHUD(); buildShopDOM();
  tone(500,.1,'sine',.2);
};
/* Frueher "Werbung schauen". Ohne Werbe-SDK ist das ein kostenloser
   Bonus, einmal pro Shop-Besuch — die kurze Wartezeit bleibt, damit die
   Wirtschaft im Spiel unveraendert bleibt. */
let bonusLaeuft=false;
function bonusGeben(){
  const g=Math.round(30*goldFactor());
  S.gold+=g; sfx.gold(); updateHUD(); buildShopDOM();
  toast(td('shop.bonusGot',{n:g}));
}
document.getElementById('btnShopBonus').onclick=e=>{
  if(S.shopBonusUsed||CONFIG.pc||bonusLaeuft) return;   // am PC ausgeblendet, siehe styles.css
  /* Handy-App mit Werbung: Gold erst nach dem Belohnungs-Ereignis. Bei
     Abbruch bleibt der Bonus offen; ohne verfuegbare Anzeige gibt es
     ihn ohne Video (js/ads.js). */
  if(WERBUNG.aktiv()){
    bonusLaeuft=true; buildShopDOM();
    WERBUNG.belohnt('bonus').then(r=>{
      bonusLaeuft=false;
      if(r==='abbruch'){ toast(t('ads.abbruch')); buildShopDOM(); return; }
      S.shopBonusUsed=true; bonusGeben();
    });
    return;
  }
  S.shopBonusUsed=true;
  const btn=e.currentTarget; let n=3;
  const label=()=>ico('ico_video',18)+' '+n+'…';
  btn.innerHTML=label();
  const iv=setInterval(()=>{
    n--;
    if(n<=0){ clearInterval(iv);
      const g=Math.round(30*goldFactor());
      S.gold+=g; sfx.gold(); updateHUD(); buildShopDOM();
      btn.innerHTML=ico('ico_video',18)+' ✓';
      toast(td('shop.bonusGot',{n:g}));
    } else btn.innerHTML=label();
  },1000);
};
document.querySelectorAll('.prem').forEach(b=>{
  b.onclick=()=>premConfirm(b.dataset.k);
});
if(CONFIG.monetization.iap) document.getElementById('premSection').style.display='';
document.getElementById('btnBuyBall').onclick=()=>{
  const cost=ballCost();
  if(S.mode==='play'&&S.gold>=cost){
    S.gold-=cost; S.ballBuys++; S.ballsLeft++; sfx.gold(); updateHUD();
    toast(td('shop.buyBall',{n:ballCost()}));
  }
};
document.getElementById('btnMute').onclick=e=>{
  S.muted=!S.muted; e.currentTarget.innerHTML=ico(S.muted?'ico_sound_off':'ico_sound_on',16);
};
/* Die drei Schalter im Pausenmenü sind Chips: der Zustand steckt in der
   Klasse "on", nicht mehr im Text. Eine Funktion für alle drei, damit
   Beschriftung und Einfärbung nicht auseinanderlaufen. */
function renderToggles(){
  const set=(id,icon,labelKey,an)=>{
    const el=document.getElementById(id);
    el.innerHTML=icon+' '+t(labelKey);
    el.classList.toggle('on',!!an);
  };
  set('btnMusic',    ico('ico_note',12), 'sw.music',    music.on);
  set('btnVib',      ico('ico_vib',12),  'sw.vib',      meta.vib!==false);
}

/* Einstellungen sind ein eigener Bildschirm; das Pausenmenue oeffnet
   ihn nur noch. Alles, was er zeigt, wird beim Oeffnen frisch gefuellt. */
/* EIN Menue mit drei Reitern statt Pausenmenue UND Einstellungen.
   Der Reiter SPIEL faellt weg, solange kein Run laeuft — vom Titelbild
   aus gibt es nichts fortzusetzen, und ein toter "WEITER"-Knopf ist
   schlimmer als kein Knopf. Deshalb landet man von dort direkt bei den
   Einstellungen. */
let menuTab='spiel';
function openMenu(tab){
  const imRun=S.mode!=='title';
  if(!imRun&&tab==='spiel') tab='ein';
  menuTab=tab||menuTab;
  if(!imRun&&menuTab==='spiel') menuTab='ein';

  document.getElementById('volSlider').value=meta.vol??75;
  document.getElementById('volVal').textContent=meta.vol??75;
  document.getElementById('shakeSlider').value=meta.shakeAmt??100;
  document.getElementById('shakeVal').textContent=meta.shakeAmt??100;
  document.getElementById('flashSlider').value=meta.flashAmt??100;
  document.getElementById('flashVal').textContent=meta.flashAmt??100;
  renderToggles(); renderWardrobe();
  /* Werbe-Einwilligung aendern: Pflicht, sobald Googles UMP es fuer
     diesen Nutzer verlangt (EWR). Sonst unsichtbar. */
  document.getElementById('btnAdPrivacy').style.display=WERBUNG.datenschutzNoetig()?'':'none';
  document.getElementById('langRowVal').textContent=
    ((CONFIG.languages.find(l=>l.code===I18N.lang)||{}).name||'')+' ›';
  document.getElementById('pWave').textContent=S.wave;
  document.getElementById('pGold').textContent=I18N.n(S.gold);

  const reiter={spiel:'tabSpiel',ein:'tabEin',garde:'tabGarde'};
  for(const [k,id] of Object.entries(reiter)){
    const b=document.getElementById(id);
    b.textContent=t('pause.tab.'+k);
    b.hidden=(k==='spiel'&&!imRun);
    b.classList.toggle('on',menuTab===k);
    b.onclick=()=>openMenu(k);
  }
  for(const [k,id] of Object.entries({spiel:'menuSpiel',ein:'menuEin',garde:'menuGarde'})){
    document.getElementById(id).hidden=(menuTab!==k);
  }
  show('ovPause');
}
/* Bestehender Name, damit jedes Zahnrad im Spiel weiter funktioniert. */
function openSettings(){ openMenu('ein'); }
function menuSchliessen(){
  hide('ovPause');
  if(S.mode==='pause') S.mode=S.prevMode||'play';
}
document.querySelectorAll('.settingsClose').forEach(b=>b.onclick=menuSchliessen);
document.getElementById('btnSettingsT').onclick=()=>openSettings();
/* Die Einstellungen hingen ausschliesslich am Pausenmenue, und das ist nur
   aus dem laufenden Spiel erreichbar: Vom Titelbild, aus dem Shop, vor
   einer Welle, nach Sieg und nach Tod kam man gar nicht hin — auf dem
   Titelbild, dem ersten Bildschirm ueberhaupt, also auch nicht.
   Das Zahnrad steht jetzt auf jedem dieser Bildschirme an derselben
   Stelle. Es blendet nichts aus: das Menue liegt im Dokument NACH allen
   fuenf, deckt sie also zu und gibt sie beim Schliessen wieder frei. */
document.querySelectorAll('.ovgear').forEach(b=>{
  /* Das Zahnrad IN der Huellen-Vorschau schliesst sie zuerst. Sonst
     liefe die Vorschau-Schleife hinter den Einstellungen weiter — sie
     stirbt zwar beim Verstecken, aber die Einstellungen verstecken
     nichts, sie legen sich darueber. */
  b.onclick=()=>{ if(b.closest('#ovSkin')) skinVorschauZu(); openSettings(); };
});
document.getElementById('btnSkinBack').onclick=skinVorschauZu;

document.getElementById('btnObSkip').onclick=()=>{ obEnde(); };

/* Rueckfrage im Stil des Spiels, ueber das vorhandene Dialog-Overlay.
   Nicht blockierend: `ja` laeuft erst, wenn wirklich bestaetigt wurde. */
/* Rueckfrage vor etwas Unwiderruflichem.
   `jaText` ist der Knopf; ohne Angabe die Neustart-Warnung, fuer die es
   diese Frage urspruenglich gab. `symbol` erlaubt statt des Warnzeichens
   das, worum es geht — bei einem Kauf sieht man dann, was man bekommt.

   EIGENES Overlay, nicht ovPrem: Von der Huellen-Vorschau aus (z-index
   13) waere eine Frage auf ovPrem (12) unsichtbar dahinter gelandet. */
function frage(text,ja,jaText,symbol){
  const c=document.getElementById('frageInhalt');
  c.innerHTML='<div style="margin-bottom:10px">'+(symbol||ico('ico_warn',36))+'</div>'+
    '<p class="desc">'+text+'</p>'+
    '<button class="btn" id="fJa">'+(jaText||t('common.yes'))+'</button>'+
    '<button class="btn ghost" id="fNein">'+t('common.cancel')+'</button>';
  show('ovFrage');
  document.getElementById('fNein').onclick=()=>hide('ovFrage');
  document.getElementById('fJa').onclick=()=>{ hide('ovFrage'); ja(); };
}

/* Kaufabfrage fuer Kosmetik. Eine Stelle, damit Preis im Text und
   abgebuchter Preis nicht auseinanderlaufen koennen. */
function kaufFrage(name,preis,symbol,ja){
  frage(td('shop2.wirklich',{name:name,n:I18N.n(preis)}), ja,
        t('shop2.kaufen')+' · '+I18N.n(preis)+' '+ico('ico_shard',11), symbol);
}

/* Der Torwaechter der Anleitung. In der ERFASSUNGSPHASE am Fenster, also
   bevor irgendein Element seinen eigenen Zuhoerer sieht — nur so laesst
   sich ein Tipp zuverlaessig abfangen.
   Nicht ueber die Maske geloest: Overlays bilden eigene Stapelkontexte,
   ein Element darin kaeme per z-index nie ueber sie. */
function obTor(e){
  if(!obAktiv()) return;
  const s=obSchritt();
  const sperren=()=>{ e.stopPropagation(); e.preventDefault(); };
  /* Das Ueberspringen geht immer, in jedem Schritt. */
  if(e.target.closest&&e.target.closest('#btnObSkip')) return;
  if(s.erlaubt==='weiter'){
    sperren();
    if(e.type==='pointerdown') obNaechster();
    return;
  }
  if(s.erlaubt==='zielen'||s.erlaubt==='setzen'){
    if(e.target===cv) return;          // die Leinwand darf, der Rest nicht
    sperren(); return;
  }
  if(s.erlaubt==='dom'){
    if(s.dom&&e.target.closest&&e.target.closest(s.dom)) return;
    sperren(); return;
  }
  sperren();                            // 'nichts': nur zusehen
}
for(const typ of ['pointerdown','pointerup','click'])
  addEventListener(typ,obTor,true);

document.getElementById('btnMenu').onclick=()=>{
  if(S.mode==='title'||S.mode==='ad'||S.mode==='pause'||S.mode==='win') return;
  S.prevMode=S.mode; S.mode='pause';
  openMenu('spiel');
};
/* Der Blitz-Regler. 0 heisst: gar keine Aufhellung mehr. */
document.getElementById('flashSlider').oninput=e=>{
  meta.flashAmt=+e.target.value;
  document.getElementById('flashVal').textContent=meta.flashAmt;
  saveMeta();
};
document.getElementById('volSlider').oninput=e=>{
  meta.vol=+e.target.value;
  document.getElementById('volVal').textContent=meta.vol;
  audioPegel();
  saveMeta();
};
document.getElementById('shakeSlider').oninput=e=>{
  meta.shakeAmt=+e.target.value;
  document.getElementById('shakeVal').textContent=meta.shakeAmt;
  saveMeta();
};
document.getElementById('btnVib').onclick=()=>{
  meta.vib=meta.vib===false?true:false;
  if(meta.vib) NATIVE.vibrate(20);   // sofort spürbare Rückmeldung
  saveMeta(); renderToggles();
};
function renderCodex(){
  const row=(ic,tt,p,v)=>'<div class="cx"><span class="ci">'+ic+'</span><span><b>'+tt+'</b>'+
    (v?'<p class="cv">'+v+'</p>':'')+'<p>'+p+'</p></span></div>';
  let h='<h2 class="ovh" style="text-align:center">'+ico('ico_book',15)+' '+t('codex.title')+'</h2>';

  h+='<p class="shoplbl">'+t('codex.basics')+'</p>';
  h+=row(ico('ico_eternal',15), t('codex.ember.t'), td('codex.ember.p'));
  h+=row(ico('ico_keeper',15),  t('codex.heat.t'),  td('codex.heat.p'),  t('codex.heat.v'));
  h+=row(ico('fx_slam',15),     t('codex.slam.t'),  td('codex.slam.p'));
  h+=row(ico('ico_xheat',15),   t('codex.fever.t'), td('codex.fever.p'), t('codex.fever.v'));
  h+=row(ico('ball_plasma',15), t('codex.multi.t'), td('codex.multi.p'));

  h+='<p class="shoplbl">'+t('codex.pins')+'</p>';
  for(const it of PIN_SHOP){
    const dot=it.peg?ico('peg_'+it.id,16):(it.id==='ballup'?ico('ball_plasma',15):ico('ico_key',15));
    h+=row(dot, pinName(it.id).toUpperCase(), pinLong(it.id),
           pinStats(it,0).join(' · ')+(it.peg?' · '+it.price+ico('ico_gold',10):''));
  }
  /* Editionen und Veredeln als EIGENER Abschnitt. Sie hingen frueher
     unten an den Pins, obwohl sie fuer Artefakte genauso gelten — und
     das Veredeln, also der einzige Weg, ein Artefakt mit Gold zu
     verbessern, kam gar nicht vor. */
  h+='<p class="shoplbl">'+t('codex.edSection')+'</p>';
  h+=row(ico('fx_slam',15), t('codex.editions.t'), td('codex.editions.p'));
  h+=row(ico('ico_anvil',15), t('codex.forge.t'), td('codex.forge.p'),
         td('codex.forge.v',{a:FORGE_KOSTEN[0],b:FORGE_KOSTEN[1]}));

  /* Nach Archetyp gruppiert, innerhalb dessen nach Seltenheit. Bei 37
     Artefakten reichte die reine Seltenheitsliste; bei 70 findet man
     darin nichts mehr wieder — und die Gruppen sind zugleich die
     Bauwege, um die es beim Zusammenstellen geht. */
  h+='<p class="shoplbl">'+t('codex.artifacts',{n:ARTIFACTS.length})+'</p>';
  for(const tg of TAGS){
    const liste=ARTIFACTS.filter(a=>a.tags&&a.tags[0]===tg)
      .sort((a,b)=>a.rar-b.rar);
    if(!liste.length) continue;
    h+='<p class="shoplbl tagsep">'+t('tag.'+tg)+' · '+liste.length+'</p>';
    for(const a of liste){
      const zweit=(a.tags[1]?' <span class="tagchip">'+t('tag.'+a.tags[1])+'</span>':'');
      h+=row(ico(ikeyOf(a),16)||a.icon,
             artName(a.id).toUpperCase()+' <span class="rtag rt'+a.rar+'">'+t('rar.'+a.rar)+'</span>'+zweit,
             artDesc(a.id),
             artStats(a.id).join(' · ')+' · '+a.price+ico('ico_gold',10));
    }
  }

  h+='<p class="shoplbl">'+t('codex.abil')+'</p>';
  for(const a of ABIL)
    h+=row(ico(a.id==='schlag'?'ico_fist':'abil_'+a.id,16)||a.ic, abilName(a.id), abilDesc(a.id));

  h+='<p class="shoplbl">'+t('codex.mods')+'</p>';
  for(const m of MODS) h+=row(ico('ico_warn',15), modName(m.id), modDesc(m.id));

  h+='<p class="shoplbl">'+t('codex.akte')+'</p>';
  h+=row(ico('ico_medal',15), t('codex.akte.t'), t('codex.akte.p'));
  for(const r of AKT_REGELN) h+=row(ico('ico_warn',15), aktName(r), aktDesc(r));

  h+='<p class="shoplbl">'+t('codex.economy')+'</p>';
  h+=row(ico('ico_coins',15), t('codex.gold.t'),      td('codex.gold.p'), td('codex.gold.v'));
  h+=row(ico('ball_plasma',15),t('codex.ballprice.t'),td('codex.ballprice.p',{balls:MAX_BALLS}));
  h+=row(ico('ico_gem',15),   t('codex.soul.t'),      td('codex.soul.p'));
  h+=row(ico('ico_medal',15), t('codex.win.t'),       td('codex.win.p'));

  document.getElementById('codexBody').innerHTML=h;
  I18N.icons(document.getElementById('codexBody'));
}
function renderStats(){
  const s=meta.stats, fmt=n=>I18N.n(n||0);
  const sx=(lbl,v)=>'<div class="sx"><span>'+lbl+'</span><b>'+v+'</b></div>';
  let h='<h2 class="ovh" style="text-align:center">'+ico('ico_chart',15)+' '+t('stats.title')+'</h2>';
  h+='<p class="shoplbl">'+t('stats.numbers')+'</p>';
  h+=sx(t('stats.runs'),     fmt(s.runs));
  h+=sx(t('stats.wins'),     fmt(s.wins));
  h+=sx(t('stats.best'),     fmt(meta.best));
  h+=sx(t('stats.bestSlam'), fmt(s.bestSlam));
  h+=sx(t('stats.slams'),    fmt(s.slams));
  h+=sx(t('stats.balls'),    fmt(s.ballsDropped));
  h+=sx(t('stats.pegs'),     fmt(s.pegsPlaced));
  h+=sx(t('stats.combo'),    fmt(s.maxCombo));
  h+=sx(t('stats.dailies'),  fmt(s.dailies));
  h+=sx(t('stats.artSeen'),  (s.artSeen||[]).length+' / '+ARTIFACTS.length);
  h+=sx(t('stats.skins'),    S.skins.length+' / '+SKINS.length);
  h+='<p class="shoplbl">'+t('stats.ach')+' · '+meta.achUnlocked.length+'/'+ACH.length+'</p>';
  for(const a of ACH){
    const u=meta.achUnlocked.includes(a.id);
    h+='<div class="cx"><span class="ci">'+ico(u?'ico_medal':'ico_lock',16)+'</span>'+
       '<span'+(u?'':' style="opacity:.45"')+'><b>'+t('ach.'+a.id+'.n').toUpperCase()+'</b>'+
       '<p>'+t('ach.'+a.id+'.d')+'</p></span></div>';
  }
  /* Version und Plattform ganz unten. Kostet nichts und erspart bei
     Rückmeldungen von Spielern die Rückfrage, welcher Stand läuft. */
  h+='<p class="stat" style="text-align:center;margin-top:18px;opacity:.5">'+
     CONFIG.appName+' '+CONFIG.version+' · '+CONFIG.platform+'</p>';
  document.getElementById('statsBody').innerHTML=h;
  I18N.icons(document.getElementById('statsBody'));
}
function openStats(){ renderStats(); show('ovStats'); }
/* Ein FRISCHER Lauf mit Fuehrung. Mitten im laufenden Spiel auf Schritt 1
   umzuschalten waere ein Zustandssalat: Das Skript erwartet Welle 1, ein
   festes Brett und ein bezahlbares Angebot. */
document.getElementById('btnReplayTut').onclick=()=>{
  /* restartGefuehrt() beginnt einen NEUEN Lauf — der laufende ist damit
     weg. Ohne Rueckfrage verliert man ihn mit einem Tipp.
     Kein window.confirm: Das Systemfenster passt nicht ins Spiel UND es
     blockiert den Ablauf, was den Rauchtest zum Stehen brachte. */
  if(S.mode==='title'){ hide('ovPause'); restartGefuehrt(); return; }
  frage(t('pause.tutWarn'),()=>{ hide('ovPause'); restartGefuehrt(); });
};
document.getElementById('btnStats').onclick=openStats;
document.getElementById('btnStatsP').onclick=openStats;
document.querySelectorAll('.statsClose').forEach(b=>b.onclick=()=>hide('ovStats'));
document.getElementById('btnWaveStart').onclick=beginWave;
document.getElementById('btnCodex').onclick=()=>{ renderCodex(); show('ovCodex'); };
document.querySelectorAll('.codexClose').forEach(b=>b.onclick=()=>hide('ovCodex'));
document.getElementById('btnMusic').onclick=()=>{
  music.on=!music.on; meta.music=music.on; saveMeta(); renderToggles();
};
document.getElementById('btnResume').onclick=()=>{
  hide('ovPause'); S.mode=S.prevMode||'play';
};
document.getElementById('btnNewRun').onclick=()=>{
  hide('ovPause'); hide('ovShop'); hide('ovDead'); restart();
};

/* ---------- Zurück ins Hauptmenü ----------
   Bis hierher führte nur ein Sieg zum Titelbildschirm zurück. Nach einer
   Niederlage ging es über "Neu schmieden" sofort in den nächsten Run —
   das Hauptmenü sah man ohne Neustart der App nie wieder. Weil der
   Schmiede-Altar ausschließlich dort liegt, ließ sich die beim Tod
   verdiente Seelenglut überhaupt nicht ausgeben.

   Der laufende Run wird hier bewusst NICHT neu gesichert: gespeichert
   ist der Stand vom Beginn der aktuellen Welle, und dabei bleibt es.
   Würde man beim Verlassen sichern, ließe sich eine Welle mit den im
   Shop gekauften Verbesserungen beliebig wiederholen. */
function toTitle(){
  clearPend();
  skinVorschauZu();   // beendet auch die Vorschau-Schleife, nicht nur ihr Overlay
  /* ovFrage MUSS mit: Eine offen gebliebene Rueckfrage liegt auf z-index
     16 und deckt danach jeden Bildschirm zu. */
  ['ovPause','ovShop','ovDead','ovWave','ovWin','ovAltar','ovCodex',
   'ovStats','ovLang','ovPrem','ovAd','ovFrage','ovPrivacy'].forEach(hide);
  obAufraeumen();   // zurueck ins Hauptmenue heisst auch: keine Fuehrung mehr
  hideCancel();
  balls=[]; parts=[]; floats=[]; anims=[];
  S.mode='title'; S.placing=null; S.placeGhost=null;
  updateTitleButtons();
  updateTitleTiles(); updateHUD();
  show('ovTitle');
}
document.getElementById('btnPauseTitle').onclick=toTitle;
document.getElementById('btnDeadTitle').onclick=toTitle;

/* ---------- Sprachmenü ---------- */
function renderLangList(){
  const l=document.getElementById('langList'); l.innerHTML='';
  for(const lang of CONFIG.languages){
    const el=document.createElement('button');
    const active=(I18N.lang===lang.code);
    el.className='card'+(active?'':' cant');
    el.innerHTML='<span class="aicon">'+(ico('flag_'+lang.code,24)||lang.code.toUpperCase())+'</span>'+
      '<span style="flex:1"><span class="cname">'+lang.name+'</span></span>'+
      (active?'<span class="price">✓</span>':'');
    el.onclick=()=>{
      if(active){ hide('ovLang'); return; }
      I18N.set(lang.code);
      hide('ovLang');
      toast(t('lang.changed'));
    };
    l.appendChild(el);
  }
}
function openLang(){ renderLangList(); show('ovLang'); }
document.getElementById('btnLang').onclick=openLang;
document.getElementById('btnLangP').onclick=()=>{ hide('ovPause'); openLang(); };
document.getElementById('btnLangBack').onclick=()=>{
  hide('ovLang');
  if(S.mode==='pause') show('ovPause');
};
/* Datenschutz. Zweisprachig (Deutsch, darunter Englisch ab #en); src
   wird erst beim Oeffnen gesetzt. */
document.getElementById('btnAdPrivacy').onclick=()=>{ WERBUNG.datenschutzZeigen(); };
/* Einwilligung frueh einholen, nicht erst mitten im Schmiede-Besuch. */
if(WERBUNG.aktiv()) WERBUNG.start();
document.getElementById('btnPrivacy').onclick=()=>{
  document.getElementById('privacyFrame').src='privacy.html'+(I18N.lang==='de'?'':'#en');
  hide('ovPause'); show('ovPrivacy');
};
document.getElementById('btnPrivacyBack').onclick=()=>{ hide('ovPrivacy'); show('ovPause'); };
/* Steam-Fassung: Vollbild und Beenden — ein Desktop-Fenster ohne
   Beenden-Knopf ist auf dem Steam Deck nur ueber das Steam-Menue zu
   verlassen. Kein Vibrationsmotor am PC. */
if(CONFIG.platform==='desktop'){
  document.getElementById('btnQuit').style.display='';
  document.getElementById('btnFullscreen').style.display='';
  document.getElementById('btnVib').style.display='none';
  document.getElementById('btnQuit').onclick=()=>window.PLINKO_DESKTOP.quit();
  document.getElementById('btnFullscreen').onclick=()=>window.PLINKO_DESKTOP.toggleFullscreen();
}

/* Wird von I18N.set() nach jedem Sprachwechsel gerufen. Alles, was nicht
   über data-i18n im HTML steht, sondern zur Laufzeit gebaut wird, muss
   hier neu gezeichnet werden — sonst bliebe die alte Sprache stehen. */
function onLanguageChanged(){
  updateTitleTiles();
  updateHUD();
  renderToggles();
  renderRelics();
  renderBossName();
  if(!document.getElementById('ovShop').classList.contains('hidden')) buildShopDOM();
  if(!document.getElementById('ovAltar').classList.contains('hidden')) renderAltar();
  if(!document.getElementById('ovPause').classList.contains('hidden')) renderWardrobe();
  if(!document.getElementById('ovCodex').classList.contains('hidden')) renderCodex();
  if(!document.getElementById('ovStats').classList.contains('hidden')) renderStats();
  if(!document.getElementById('ovWave').classList.contains('hidden')) showWaveIntro();
  if(obAktiv()) obZeichnen();   // Sprachwechsel: Anweisung neu setzen
  if(!document.getElementById('ovLang').classList.contains('hidden')) renderLangList();
  document.getElementById('btnRescue').innerHTML=ico('ico_anvil',13)+' '+t('dead.rescue');
}

/* ---------- Native Anbindung (nur unter Capacitor aktiv) ----------
   Im Browser sind diese Aufrufe wirkungslos, das Spiel läuft dort
   unverändert weiter. */
function initNative(){
  if(!CONFIG.isNative) return;
  const P=window.Capacitor.Plugins||{};
  /* Statusleiste dunkel halten, damit sie nicht über den HUD-Chips
     aufblitzt. */
  if(P.StatusBar){
    P.StatusBar.setStyle({style:'DARK'}).catch(()=>{});
    P.StatusBar.setBackgroundColor({color:'#0c1017'}).catch(()=>{});
  }
  if(P.SplashScreen) P.SplashScreen.hide().catch(()=>{});
  /* Android-Zurücktaste: schließt Overlays statt die App zu beenden.
     Nur auf dem Titelbildschirm darf sie die App wirklich verlassen —
     alles andere überrascht Spieler mitten im Run. */
  if(P.App){
    P.App.addListener('backButton',()=>{
      /* Die Vorschau zuerst und ueber ihren eigenen Ausstieg: Ein
         blosses hide() liesse skinZeigt stehen. */
      if(skinZeigt){ skinVorschauZu(); return; }
      const overlays=['ovFrage','ovPrivacy','ovLang','ovCodex','ovStats','ovPrem','ovAltar'];
      for(const id of overlays){
        const el=document.getElementById(id);
        if(el&&!el.classList.contains('hidden')){ hide(id); return; }
      }
      /* Die Anleitung zuerst: Sonst schoebe die Zuruecktaste ein Overlay
         weg und liesse die Maske stehen — das Spiel waere unbedienbar. */
      if(obAktiv()){ obEnde(); return; }
      if(!document.getElementById('ovPause').classList.contains('hidden')){
        hide('ovPause'); S.mode=S.prevMode||'play'; return;
      }
      if(S.mode==='title'){ P.App.exitApp(); return; }
      document.getElementById('btnMenu').click();
    });
    /* In den Hintergrund gewechselt: Lauf sichern und Ton anhalten. */
    P.App.addListener('appStateChange',st=>{
      if(!st.isActive){
        if(S.mode==='play'||S.mode==='shop') saveRun();
        saveMeta();
        if(AC&&AC.state==='running') AC.suspend().catch(()=>{});
      }else if(AC&&AC.state==='suspended'&&!S.muted){
        AC.resume().catch(()=>{});
      }
    });
  }
}

/* ---------- Loop ---------- */
let last=performance.now();
let loopFehler=0;
function loop(now){
  requestAnimationFrame(loop);
  try{
    const dt=Math.min(.033,(now-last)/1000); last=now;
    const ts=(S.slow>0&&!reduceMotion)?.25:1;   // Slow-Mo beim Slam
    if(S.mode==='play'||S.mode==='place'||S.mode==='shop'||S.mode==='shopwait'||S.mode==='remove'||S.mode==='fuse'){
      step(dt*ts/2); step(dt*ts/2);
    } else { S.time+=dt; }
    if(S.slow>0) S.slow-=dt;
    render(); updateHeat();
  }catch(e){
    last=now;
    if(loopFehler++%300===0) console.error('Spielschleife:', e);
  }
}
/* ---------- Start ----------
   Reihenfolge ist wichtig: I18N zuerst, sonst würde alles, was beim
   Aufbau Texte zieht (HUD, Bossleiste, Daily-Knopf), mit rohen
   Schlüsseln gezeichnet. */
I18N.init();
onLanguageChanged();
applyMeta();
resize();
generateBoard();
spawnBoss();          // Kulisse hinter dem Titel
renderRelics();
updateHUD();
updateTitleTiles();
updateTitleButtons();
initNative();
/* Startpopup erst, wenn das Titelbild wirklich steht. Sofort beim Laden
   waere es ueber einem halb aufgebauten Bildschirm. */
/* Zahlungsweg herstellen. Gutmuetig: Ohne Flag, ohne Plugin oder bei
   jedem Fehler bleibt COMMERCE.verfuegbar() false, und die Oberflaeche
   zeigt weiterhin keine Preise. Die Gutschrift laeuft ueber den
   Rueckruf — auch fuer Vorgaenge, die ohne laufenden Kauf hereinkommen
   (Nachzuegler aus einem Absturz, Wiederhergestelltes).
   Nach dem Anschluss den Shop neu zeichnen: Erst dann stehen die
   echten, in Landeswaehrung formatierten Preise fest. */
COMMERCE.start(p=>shardsGutschreiben(p,false)).then(ok=>{
  if(ok&&!document.getElementById('ovAltar').classList.contains('hidden')) renderAltar();
});
setTimeout(startPopup,700);
requestAnimationFrame(loop);