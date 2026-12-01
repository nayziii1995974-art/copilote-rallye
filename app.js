/* Copilote de rallye — VMRS régularité.
 *
 * Trois principes tiennent tout le fichier.
 *
 * **Rien ne sort du téléphone.** Aucune requête réseau, aucune clé, aucun
 * compte. Sur une ES il n'y a pas de réseau, et un outil qui en attend un
 * est un outil qui tombe au pire moment.
 *
 * **Tout survit à un crash.** Safari tue volontiers un onglet quand la
 * mémoire manque. L'état est donc écrit dans localStorage, et le chrono
 * d'une ES en cours est reconstruit depuis son horodatage de départ — pas
 * depuis un compteur en mémoire, qui serait perdu.
 *
 * **Un écran, une information.** Le copilote lit en diagonale, secoué. Le
 * chiffre qui décide est énorme et coloré ; le reste est secondaire.
 */
(function () {
  "use strict";

  var C = Calculs, D = Donnees;
  var CLE = "copilote-lebel-v1";

  /* ==================================================== persistance */

  function etatNeuf() {
    return {
      version: 1,
      departs: {},          // id CH -> secondes depuis minuit
      pointes: {},          // id CH -> secondes depuis minuit
      impartis: {},         // id CH -> secondes (surcharge du roadbook)
      avanceAutorisee: {},  // id CH -> true
      es: {},               // id ES -> {distance, moyenne, segments:[]}
      moyenneDefaut: 50,
      coefficient: 1,
      reperesPerso: [],     // {id, es, km, texte}
      reperesMasques: {},   // id -> true
      historique: [],       // {es, nom, le, distance, temps, ecart}
      compteurM: 0,         // mètres cumulés depuis l'installation
      tripTotalOrigine: 0,
      tripPartielOrigine: 0,
      course: null,         // {es, debutMs, origineM, recalageM, annonces}
      volume: 0.7,
      esChoisie: "ES1",
      esReperes: "ES2"
    };
  }

  var etat = charger();

  function charger() {
    try {
      var brut = localStorage.getItem(CLE);
      if (!brut) return etatNeuf();
      var lu = JSON.parse(brut);
      // Fusion avec le neuf : une version plus ancienne n'a pas tous les
      // champs, et un `undefined` qui se propage casse un affichage bien
      // plus loin, là où on ne le cherchera pas.
      var base = etatNeuf();
      for (var k in lu) if (Object.prototype.hasOwnProperty.call(base, k)) base[k] = lu[k];
      return base;
    } catch (e) {
      return etatNeuf();
    }
  }

  var sauvegardeEnAttente = null, derniereEcriture = 0;
  var INTERVALLE_MAX = 3000;

  function ecrireEtat() {
    sauvegardeEnAttente = null;
    derniereEcriture = Date.now();
    try { localStorage.setItem(CLE, JSON.stringify(etat)); }
    catch (e) { voyant("v-gps", "grave", "Stockage plein"); }
  }

  /**
   * Enregistre l'état. Au plus une écriture toutes les trois secondes, mais
   * JAMAIS plus de trois secondes sans écriture tant qu'il y a du nouveau.
   *
   * La première version repoussait l'écriture à chaque appel. Le GPS
   * appelant une fois par seconde, le délai se réarmait sans cesse et rien
   * n'était jamais écrit tant que la voiture roulait : au premier plantage,
   * toute l'ES était perdue. C'est l'inverse de ce qu'on cherchait.
   *
   * Un geste de l'utilisateur — top départ, pointage, arrivée — s'écrit
   * immédiatement : c'est précisément ce qu'on ne veut pas perdre.
   */
  function sauver(immediat) {
    if (immediat) {
      if (sauvegardeEnAttente) clearTimeout(sauvegardeEnAttente);
      ecrireEtat();
      return;
    }
    if (sauvegardeEnAttente) return;          // une écriture est déjà promise
    var depuis = Date.now() - derniereEcriture;
    if (depuis >= INTERVALLE_MAX) ecrireEtat();
    else sauvegardeEnAttente = setTimeout(ecrireEtat, INTERVALLE_MAX - depuis);
  }
  window.addEventListener("pagehide", function () { sauver(true); });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") sauver(true);
  });

  /* ========================================================= outils */

  function $(id) { return document.getElementById(id); }
  function vider(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function nb(valeur, decimales) {
    return (+valeur || 0).toFixed(decimales === undefined ? 2 : decimales)
      .replace(".", ",");
  }
  function secondesDuJour(d) {
    d = d || new Date();
    return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  }
  function voyant(id, classe, texte) {
    var e = $(id); if (!e) return;
    e.className = "voyant" + (classe ? " " + classe : "");
    if (texte !== undefined) e.textContent = texte;
  }

  function chDe(id) {
    for (var i = 0; i < D.CH.length; i++) if (D.CH[i].id === id) return D.CH[i];
    return null;
  }
  function esDe(id) {
    for (var i = 0; i < D.ES.length; i++) if (D.ES[i].id === id) return D.ES[i];
    return null;
  }
  function reglagesEs(id) {
    if (!etat.es[id]) {
      var ref = esDe(id);
      etat.es[id] = {distance: ref ? ref.distance : 0, moyenne: null, segments: []};
    }
    return etat.es[id];
  }
  function segmentsEs(id) {
    var r = reglagesEs(id);
    var base = r.moyenne || etat.moyenneDefaut;
    return {segments: r.segments || [], moyenne: base};
  }
  function impartiDe(ch) {
    return etat.impartis[ch.id] !== undefined ? etat.impartis[ch.id] : ch.imparti;
  }

  /* ============================================================ son
   *
   * iOS n'autorise le son qu'après un geste de l'utilisateur. On débloque au
   * premier contact, une fois, sinon le premier danger annoncé serait
   * silencieux — c'est-à-dire exactement celui qui compte.
   */

  var audio = null, audioPret = false;
  function debloquerAudio() {
    if (audioPret) return;
    try {
      // Sur iPhone, le bouton silence latéral coupe le son des pages web.
      // Pour une application dont les alertes SONT le service, c'est une
      // panne silencieuse. Déclarer la session en « playback » demande à
      // iOS de la traiter comme de la lecture média, qui passe outre le
      // bouton silence (Safari 16.4 et au-delà).
      try {
        if (navigator.audioSession) navigator.audioSession.type = "playback";
      } catch (e) { /* navigateur plus ancien : l'avertissement reste */ }
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audio = audio || new Ctx();
      if (audio.state === "suspended") audio.resume();
      var o = audio.createOscillator(), g = audio.createGain();
      g.gain.value = 0.0001; o.connect(g); g.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + 0.01);
      audioPret = true;
    } catch (e) { /* pas de son : l'app reste utilisable */ }
  }
  document.addEventListener("touchstart", debloquerAudio, {once: false});
  document.addEventListener("click", debloquerAudio, {once: false});

  function bip(frequence, duree, force) {
    if (!audio || !etat.volume) return;
    try {
      if (audio.state === "suspended") audio.resume();
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = "square"; o.frequency.value = frequence || 880;
      var v = etat.volume * (force || 1);
      var t = audio.currentTime;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v, t + 0.012);
      g.gain.setValueAtTime(v, t + (duree || 0.12) - 0.03);
      g.gain.linearRampToValueAtTime(0, t + (duree || 0.12));
      o.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + (duree || 0.12) + 0.02);
    } catch (e) { /* idem */ }
  }
  function sequence(liste) {
    liste.forEach(function (b, i) {
      setTimeout(function () { bip(b[0], b[1]); }, i * (b[2] || 150));
    });
  }
  function vibrer(motif) {
    try { if (navigator.vibrate) navigator.vibrate(motif); } catch (e) {}
  }

  /* ===================================================== veille écran */

  var verrou = null;
  function demanderVeille() {
    if (!("wakeLock" in navigator)) {
      voyant("v-veille", "alerte", "Veille ✕");
      return;
    }
    navigator.wakeLock.request("screen").then(function (v) {
      verrou = v;
      voyant("v-veille", "actif", "Veille");
      v.addEventListener("release", function () {
        verrou = null; voyant("v-veille", "", "Veille");
      });
    }).catch(function () { voyant("v-veille", "alerte", "Veille ✕"); });
  }
  document.addEventListener("visibilitychange", function () {
    // iOS relâche le verrou dès que l'app passe en arrière-plan. Sans cette
    // reprise, l'écran s'éteint au premier coup d'œil au roadbook.
    if (document.visibilityState === "visible" && !verrou) demanderVeille();
  });

  /* ============================================================= GPS */

  var dernierPoint = null, vitesseKmh = 0, precisionM = null, gpsActif = false;
  var positionCourante = null, capCourant = null;
  var dernierRejet = "";

  function demarrerGps() {
    if (!navigator.geolocation) {
      voyant("v-gps", "grave", "Pas de GPS");
      $("gps-detail").textContent = "Ce navigateur ne donne pas la position.";
      return;
    }
    navigator.geolocation.watchPosition(surPosition, surErreurGps, {
      enableHighAccuracy: true, maximumAge: 0, timeout: 20000
    });
  }

  function surPosition(pos) {
    var c = pos.coords;
    var point = {
      lat: c.latitude, lon: c.longitude, t: pos.timestamp,
      accuracy: c.accuracy === null ? 999 : c.accuracy,
      vitesse: (c.speed === null || isNaN(c.speed)) ? null : c.speed
    };
    precisionM = point.accuracy;
    gpsActif = true;
    if (dernierPoint && point.lat !== dernierPoint.lat) {
      capCourant = C.cap(dernierPoint.lat, dernierPoint.lon, point.lat, point.lon);
    }
    positionCourante = {lat: point.lat, lon: point.lon};

    var pas = C.pasGps(dernierPoint, point);

    // La vitesse se calcule AVANT de remplacer le point précédent. Après,
    // l'intervalle vaut zéro et la vitesse déduite part à l'infini — un
    // défaut invisible sur iPhone, qui donne sa vitesse, mais bien réel sur
    // un appareil qui ne la donne pas.
    if (point.vitesse !== null) {
      vitesseKmh = Math.max(0, point.vitesse * 3.6);
    } else if (pas.metres > 0 && dernierPoint) {
      var dt = (point.t - dernierPoint.t) / 1000;
      if (dt > 0) vitesseKmh = pas.metres / dt * 3.6;
    }
    if (pas.raison === "à l'arrêt") vitesseKmh = 0;

    if (pas.retenu) {
      if (pas.metres > 0) {
        etat.compteurM += pas.metres * (etat.coefficient || 1);
        sauver();
      }
      dernierPoint = point;
      dernierRejet = pas.raison === "à l'arrêt" ? "à l'arrêt" : "";
    } else {
      dernierRejet = pas.raison;
      // Un point rejeté pour imprécision ne devient pas la référence : il
      // ferait sauter la distance au point suivant.
      if (pas.raison === "saut GPS") dernierPoint = point;
    }
  }

  function surErreurGps(err) {
    gpsActif = false;
    var messages = {
      1: "Position refusée. Réglages → Safari → Position → Autoriser, puis rechargez.",
      2: "Position indisponible. Vérifiez que la localisation est active.",
      3: "Le GPS ne répond pas."
    };
    voyant("v-gps", "grave", "GPS ✕");
    $("gps-detail").textContent = messages[err.code] || "Erreur de position.";
  }

  function distanceEs() {
    if (!etat.course) return 0;
    return Math.max(0,
      (etat.compteurM - etat.course.origineM + etat.course.recalageM) / 1000);
  }
  function tempsEs() {
    if (!etat.course) return 0;
    return Math.max(0, (Date.now() - etat.course.debutMs) / 1000);
  }

  /* ============================================ saisie en roulant
   *
   * Une boîte de dialogue native fige toute la page et place son bouton de
   * validation là où le pouce n'arrive pas. En pleine spéciale, c'est
   * inutilisable. Ce pavé la remplace partout où la saisie se fait en
   * roulant ; les écrans de réglage, eux, se remplissent à l'arrêt et
   * gardent les champs ordinaires.
   */

  var paveRetour = null, paveTampon = "", paveChoisi = null;

  function ouvrirPave(options) {
    paveRetour = options.surValider;
    paveTampon = options.valeur === undefined ? "" : String(options.valeur);
    paveChoisi = options.choixDefaut || null;
    $("pave-titre").textContent = options.titre;
    $("pave-unite").textContent = options.unite || "";
    $("pave-aide").textContent = options.aide || "";
    $("pave-aide").hidden = !options.aide;

    var touches = $("pave-touches");
    touches.hidden = !options.numerique;
    var choix = $("pave-choix");
    choix.hidden = !options.choix;
    vider(choix);
    if (options.choix) {
      options.choix.forEach(function (texte) {
        var b = document.createElement("button");
        b.textContent = texte;
        b.className = (texte === paveChoisi) ? "sel" : "";
        b.addEventListener("click", function () {
          paveChoisi = texte;
          Array.prototype.forEach.call(choix.children, function (x) {
            x.className = (x.textContent === texte) ? "sel" : "";
          });
          bip(880, 0.05);
        });
        choix.appendChild(b);
      });
    }
    majPave();
    $("pave").hidden = false;
  }

  function majPave() {
    $("pave-valeur").textContent = paveTampon === "" ? "0" : paveTampon;
  }

  (function construireTouches() {
    var touches = $("pave-touches");
    // Une pièce d'interface manquante ne doit pas emporter le chrono avec
    // elle. C'est arrivé : un service worker a servi un vieux index.html
    // sans ce bloc, et toute l'application s'est arrêtée au démarrage.
    if (!touches) return;
    ["1","2","3","4","5","6","7","8","9",",","0","←"].forEach(function (t) {
      var b = document.createElement("button");
      b.textContent = t;
      b.addEventListener("click", function () {
        if (t === "←") paveTampon = paveTampon.slice(0, -1);
        else if (t === ",") { if (paveTampon.indexOf(",") < 0)
          paveTampon = (paveTampon || "0") + ","; }
        else if (paveTampon.replace(/\D/g, "").length < 6) paveTampon += t;
        bip(660, 0.04); majPave();
      });
      touches.appendChild(b);
    });
  })();

  function fermerPave() { $("pave").hidden = true; paveRetour = null; }
  $("pave-annuler").addEventListener("click", fermerPave);
  $("pave-valider").addEventListener("click", function () {
    var rappel = paveRetour;
    fermerPave();
    if (rappel) rappel(paveTampon, paveChoisi);
  });

  /* ======================================================== onglets */

  var pageCourante = "horaire";
  var titres = {horaire: "Horaire", parcours: "Parcours", es: "Régularité",
                carte: "Carte", trip: "Tripmaster", reperes: "Repères",
                reglages: "Réglages"};

  function allerA(page) {
    pageCourante = page;
    ["horaire", "parcours", "es", "carte", "trip", "reperes",
     "reglages"].forEach(function (p) {
      $("page-" + p).classList.toggle("visible", p === page);
    });
    Array.prototype.forEach.call(document.querySelectorAll(".onglets button"),
      function (b) { b.classList.toggle("actif", b.dataset.page === page); });
    $("titre-page").textContent = titres[page];
    if (page === "carte") remplirChoixTrace();
    if (page === "reperes") dessinerReperes();
    if (page === "horaire") dessinerHoraire();
    if (page === "parcours") dessinerParcours();
    rendre();
  }
  Array.prototype.forEach.call(document.querySelectorAll(".onglets button"),
    function (b) { b.addEventListener("click", function () { allerA(b.dataset.page); }); });

  /* ================================================ onglet 1 : horaire */

  function chsDeLEtape(n) {
    return D.CH.filter(function (c) { return c.etape === n; })
      .map(function (c) { return {id: c.id, imparti: impartiDe(c), depart: c.depart}; });
  }
  function tousLesChs() {
    return D.CH.map(function (c) {
      return {id: c.id, imparti: impartiDe(c), depart: c.depart};
    });
  }
  function horairesCalcules() {
    return C.horaires(tousLesChs(), etat.pointes, etat.departs);
  }

  /** Le prochain CH non pointé. C'est lui qui commande tout l'écran. */
  function prochainCh() {
    return C.prochainControle(D.CH, horairesCalcules());
  }

  function dessinerHoraire() {
    var h = horairesCalcules(), parId = {};
    h.forEach(function (l) { parId[l.id] = l; });

    [1, 2].forEach(function (etape) {
      var corps = $("table-ch-" + etape);
      vider(corps);
      D.CH.filter(function (c) { return c.etape === etape; }).forEach(function (ch) {
        var l = parId[ch.id];
        var tr = document.createElement("tr");
        if (l.pointe !== null) tr.className = "fait";
        var prochain = prochainCh();
        if (prochain && prochain.ch.id === ch.id) tr.className = "suivant";

        var c1 = document.createElement("td");
        c1.innerHTML = "<strong>" + ch.id + "</strong><span class='min'>"
          + ch.nom + "</span>";
        var c2 = document.createElement("td");
        c2.className = "n";
        if (ch.depart) {
          c2.innerHTML = l.ideale === null
            ? "<span style='color:var(--ambre)'>à saisir</span>"
            : "<strong>" + C.secondesVersHeure(l.ideale) + "</strong>"
              + "<span class='min'>départ</span>";
        } else {
          c2.innerHTML = (l.ideale === null ? "—"
            : "<strong>" + C.secondesVersHeure(l.ideale) + "</strong>")
            + "<span class='min'>" + (l.estime ? "prévisionnel" : "ferme")
            + " · +" + C.duree(impartiDe(ch)) + "</span>";
        }
        var c3 = document.createElement("td");
        c3.className = "n";
        if (l.pointe !== null) {
          var dec = l.ideale === null ? null : l.pointe - l.ideale;
          var couleur = dec === null ? "var(--doux)"
            : (dec < 0 && !etat.avanceAutorisee[ch.id] ? "var(--rouge)"
               : (Math.abs(dec) <= 59 ? "var(--vert)" : "var(--ambre)"));
          c3.innerHTML = "<strong style='color:" + couleur + "'>"
            + C.secondesVersHeure(l.pointe) + "</strong>"
            + (dec === null ? "" : "<span class='min'>"
               + (dec > 0 ? "+" : "") + C.duree(dec) + "</span>");
        } else {
          c3.innerHTML = "<span style='color:var(--faible)'>—</span>";
        }
        tr.appendChild(c1); tr.appendChild(c2); tr.appendChild(c3);
        tr.addEventListener("click", function () { modifierCh(ch); });
        corps.appendChild(tr);
      });
    });

    $("horaire-aucun-depart").hidden = etat.departs.CH0 !== undefined
      && etat.departs.CH0 !== null;
    $("avis-conflit").innerHTML = "<b>" + D.departConflit.ch
      + " — heure à confirmer</b>" + D.departConflit.message;
  }

  function modifierCh(ch) {
    var l = null, h = horairesCalcules();
    h.forEach(function (x) { if (x.id === ch.id) l = x; });
    var choix = prompt(
      ch.id + " — " + ch.nom + "\n\n"
      + "1 : pointer / corriger l'heure de pointage\n"
      + "2 : modifier le temps imparti (actuellement "
      + C.duree(impartiDe(ch)) + ")\n"
      + "3 : " + (etat.avanceAutorisee[ch.id] ? "repasser l'avance en pénalisée"
                                              : "autoriser l'avance")
      + "\n4 : effacer le pointage\n\nNuméro :", "1");
    if (!choix) return;
    if (choix.trim() === "1") {
      var defaut = l && l.pointe !== null ? C.secondesVersHeure(l.pointe, true)
                                          : C.secondesVersHeure(secondesDuJour(), true);
      var saisi = prompt("Heure de pointage (hh:mm ou hh:mm:ss) :", defaut);
      if (saisi === null) return;
      var s = C.heureVersSecondes(saisi);
      if (s === null) { alert("Heure illisible : " + saisi); return; }
      etat.pointes[ch.id] = s;
    } else if (choix.trim() === "2") {
      var t = prompt("Temps imparti depuis le CH précédent (h:mm) :",
                     C.duree(impartiDe(ch)).replace(/^(\d+):(\d\d):\d\d$/, "$1:$2"));
      if (t === null) return;
      var sec = C.impartiVersSecondes(t);
      if (!sec && t.trim() !== "0:00") { alert("Format attendu : h:mm, par exemple 0:27."); return; }
      etat.impartis[ch.id] = sec;
    } else if (choix.trim() === "3") {
      if (etat.avanceAutorisee[ch.id]) delete etat.avanceAutorisee[ch.id];
      else etat.avanceAutorisee[ch.id] = true;
    } else if (choix.trim() === "4") {
      delete etat.pointes[ch.id];
    } else return;
    sauver(true); dessinerHoraire(); rendre();
  }

  $("b-pointer").addEventListener("click", function () {
    var p = prochainCh();
    if (!p) { alert("Tous les contrôles sont pointés."); return; }
    if (p.departManquant) { alert("Saisissez d'abord l'heure de départ de l'étape."); return; }
    etat.pointes[p.ch.id] = secondesDuJour();
    sauver(true); bip(1320, 0.1); vibrer(40);
    dessinerHoraire(); rendre();
  });
  $("b-pointer-autre").addEventListener("click", function () {
    var p = prochainCh();
    if (!p || p.departManquant) return;
    modifierCh(p.ch);
  });
  $("b-annuler-pointage").addEventListener("click", function () {
    var h = horairesCalcules(), dernier = null;
    h.forEach(function (l) { if (l.pointe !== null) dernier = l.id; });
    if (!dernier) { alert("Aucun pointage à annuler."); return; }
    if (!confirm("Annuler le pointage de " + dernier + " ?")) return;
    delete etat.pointes[dernier];
    sauver(true); dessinerHoraire(); rendre();
  });

  ["CH0", "CH6B"].forEach(function (id) {
    var champ = $("depart-" + id);
    if (etat.departs[id] !== undefined && etat.departs[id] !== null) {
      champ.value = C.secondesVersHeure(etat.departs[id]);
    }
    champ.addEventListener("change", function () {
      var s = C.heureVersSecondes(champ.value);
      if (s === null) delete etat.departs[id]; else etat.departs[id] = s;
      sauver(true); dessinerHoraire(); rendre();
    });
  });

  function rendreProchain() {
    var p = prochainCh();
    if (!p) {
      $("prochain-nom").textContent = "Tous les contrôles sont pointés";
      $("prochain-ideale").textContent = "";
      $("prochain-compte").textContent = "—";
      $("prochain-etat").textContent = "";
      $("b-pointer").disabled = true;
      return;
    }
    $("b-pointer").disabled = !!p.departManquant;
    $("prochain-nom").textContent = p.ch.id + " · " + p.ch.nom;

    if (p.departManquant) {
      $("prochain-ideale").textContent = "Heure de départ à saisir ci-dessous";
      $("prochain-compte").textContent = "--:--";
      $("prochain-etat").textContent = "";
      return;
    }
    var ideale = p.ligne.ideale;
    $("prochain-ideale").textContent = "Heure idéale " + C.secondesVersHeure(ideale)
      + (p.ligne.estime ? " · prévisionnelle" : " · ferme");

    var reste = ideale - secondesDuJour();
    var el = $("prochain-compte");
    el.textContent = C.duree(reste);
    el.style.color = reste < 0 ? "var(--rouge)"
      : (reste <= 60 ? "var(--ambre)" : "var(--encre)");

    var avance = !etat.avanceAutorisee[p.ch.id];
    $("prochain-etat").textContent = reste > 0
      ? (avance ? "Pointer en avance est pénalisé" : "Avance autorisée sur ce CH")
      : (reste > -60 ? "Dans la minute idéale" : "En retard");

    // Les deux annonces que le règlement rend utiles : cinq minutes pour
    // préparer, une minute pour se présenter.
    gererAnnonceCh(p.ch.id, reste);
  }

  var annoncesCh = {};
  function gererAnnonceCh(id, reste) {
    annoncesCh[id] = annoncesCh[id] || {};
    [[300, 2], [60, 3]].forEach(function (seuil) {
      var s = seuil[0];
      if (reste <= s && reste > s - 2 && !annoncesCh[id][s]) {
        annoncesCh[id][s] = true;
        var liste = [];
        for (var i = 0; i < seuil[1]; i++) liste.push([1046, 0.11, 190]);
        sequence(liste); vibrer([60, 80, 60]);
      }
    });
  }

  /* ============================================== onglet : parcours
   *
   * La journée remise dans l'ordre où on la roule : liaison, spéciale,
   * assistance, contrôle. L'onglet Horaire donne les contrôles, parce que
   * ce sont eux qui donnent les pénalités ; celui-ci donne la route entre
   * eux, parce que c'est elle qu'on conduit.
   *
   * Chaque liaison se déplie sur sa feuille de route complète, chaque
   * spéciale sur ses repères. Rien n'est calculé ici : tout vient des
   * mêmes données que le reste de l'application.
   */

  var LIEUX_LIAISON = {
    cine: "Ciné Grand Sud", assistance: "Parc assistance",
    regroupement: "Parc regroupement",
    panon_d: "Départ Montée Panon", panon_a: "Arrivée Montée Panon",
    tamarins_d: "Départ Tamarins", tamarins_a: "Arrivée Tamarins",
    ndp_d: "Départ Notre-Dame", ndp_a: "Arrivée Notre-Dame"
  };
  var parcoursEtape = null;   // null : celle du prochain contrôle
  var parcoursOuvert = null;  // la ligne dépliée, s'il y en a une

  function nomDeLieu(code) { return LIEUX_LIAISON[code] || code || "?"; }

  function esCourue(id) {
    return (etat.historique || []).some(function (h) { return h.es === id; });
  }

  function etapeParcours() {
    if (parcoursEtape) return parcoursEtape;
    var p = prochainCh();
    return p ? p.ch.etape : 1;
  }

  function lignesDuParcours() {
    return C.parcours(D.CH.map(function (c) {
      return {id: c.id, etape: c.etape, imparti: impartiDe(c)};
    }), D.ES_DE_CH, D.LIAISON_VERS_CH);
  }

  function pas(classe, titre, droite, note, etiquette) {
    var enveloppe = document.createElement("div");
    var d = document.createElement("div");
    d.className = "pas " + classe;
    // Une étiquette d'un mot : de loin, on doit voir d'un coup d'œil si la
    // ligne est une route, une spéciale ou une attente.
    if (etiquette) {
      var e = document.createElement("span");
      e.className = "pas-tag";
      e.textContent = etiquette;
      d.appendChild(e);
    }
    var t = document.createElement("div");
    t.className = "pas-titre";
    if (droite) {
      var h = document.createElement("span");
      h.className = "pas-heure";
      h.innerHTML = droite;
      t.appendChild(h);
    }
    t.appendChild(document.createTextNode(titre));
    d.appendChild(t);
    if (note) {
      var n = document.createElement("p");
      n.className = "note";
      n.innerHTML = note;
      d.appendChild(n);
    }
    enveloppe.appendChild(d);
    return {bloc: enveloppe, corps: d};
  }

  function dessinerParcours() {
    var etape = etapeParcours();
    [1, 2].forEach(function (n) {
      $("b-parcours-" + n).classList.toggle("creux", n !== etape);
    });

    var h = horairesCalcules(), parId = {}, chParId = {};
    h.forEach(function (l) { parId[l.id] = l; });
    D.CH.forEach(function (c) { chParId[c.id] = c; });
    var prochain = prochainCh();
    var idProchain = prochain ? prochain.ch.id : null;

    var zone = $("parcours-liste");
    vider(zone);
    var fil = document.createElement("div");
    fil.className = "carte fil";
    var kmEs = 0, kmLiaison = 0, premiere = null, derniere = null;

    lignesDuParcours().forEach(function (ligne) {
      var chCible = chParId[ligne.vers || ligne.id];
      if (!chCible || chCible.etape !== etape) return;
      var pointe = parId[chCible.id] && parId[chCible.id].pointe !== null;
      // La clé porte le contrôle visé : la même liaison revient trois fois
      // dans l'étape, et déplier l'une ne doit pas déplier les deux autres.
      var cle = ligne.type + ":" + (ligne.es || ligne.cle || ligne.id)
                + ":" + chCible.id;
      var element = null;

      if (ligne.type === "ch") {
        var l = parId[ligne.id];
        var heure = l.pointe !== null
          ? "<span style='color:var(--vert)'>" + C.secondesVersHeure(l.pointe) + "</span>"
          : (l.ideale === null ? "—" : C.secondesVersHeure(l.ideale));
        if (premiere === null && l.ideale !== null) premiere = l.ideale;
        if (l.ideale !== null) derniere = l.ideale;
        element = pas("pas-ch" + (ligne.id === idProchain ? " pas-ici" : "")
                      + (l.pointe !== null ? " pas-passe" : ""),
                      chCible.id + " · " + chCible.nom, heure,
                      l.pointe !== null ? "pointé"
                        : (l.ideale === null ? "heure à saisir"
                           : (l.estime ? "prévisionnel" : "heure ferme")));

      } else if (ligne.type === "es") {
        var es = esDe(ligne.es);
        var r = segmentsEs(ligne.es);
        kmEs += es ? es.distance : 0;
        var enCours = etat.course && etat.course.es === ligne.es;
        var faite = pointe || esCourue(ligne.es);
        element = pas("pas-es" + (enCours ? " pas-ici" : "")
                      + (faite && !enCours ? " pas-passe" : ""),
                      ligne.es + " · " + (es ? es.nom : ""),
                      nb(es ? es.distance : 0) + " km",
                      (r.segments.length
                        ? r.segments.length + " moyenne" + (r.segments.length > 1 ? "s" : "")
                        : "moyenne " + nb(r.moyenne, 0) + " km/h")
                      + " · " + (reperesDe(ligne.es).length
                                 ? reperesDe(ligne.es).length + " repères"
                                 : "aucun repère")
                      + (enCours ? " · <strong>en cours</strong>" : ""),
                      "Spéciale");

      } else if (ligne.type === "liaison") {
        var brute = LI.liaisons[ligne.cle];
        if (!brute) return;
        kmLiaison += brute.km;
        var avecEs = !!D.ES_DE_CH[ligne.depuis || ""];
        var ici = !pointe && chCible.id === idProchain && !etat.course;
        element = pas("pas-liaison" + (ici ? " pas-ici" : "")
                      + (pointe ? " pas-passe" : ""),
                      nomDeLieu(brute.de) + " → " + nomDeLieu(brute.vers),
                      nb(brute.km) + " km",
                      brute.minutes + " min de route · le roadbook accorde "
                      + brute.imparti + " min"
                      + (avecEs ? " pour la spéciale et la liaison" : "")
                      + " · " + brute.etapes.length + " consignes",
                      "Liaison");

      } else if (ligne.type === "arret") {
        var ou = /assistance/i.test(chCible.nom) ? "Assistance"
               : (/regroupement/i.test(chCible.nom) ? "Regroupement" : "Arrêt");
        element = pas("" + (pointe ? " pas-passe" : ""),
                      ou + " sur place", Math.round(ligne.secondes / 60) + " min",
                      "temps imparti entre l'entrée et la sortie", "Arrêt");
      }
      if (!element) return;

      // Spéciales et liaisons se déplient : le détail est long, et une
      // liste de quatre-vingts lignes dépliées ne se parcourt plus.
      if (ligne.type === "es" || ligne.type === "liaison") {
        element.corps.style.cursor = "pointer";
        var tag = element.corps.querySelector(".pas-tag");
        if (tag) tag.textContent += parcoursOuvert === cle ? "  ▴" : "  ▾";
        element.corps.addEventListener("click", function () {
          parcoursOuvert = parcoursOuvert === cle ? null : cle;
          dessinerParcours();
        });
        if (parcoursOuvert === cle) {
          element.bloc.appendChild(
            ligne.type === "es" ? detailEs(ligne.es) : detailLiaison(ligne.cle));
        }
      }
      fil.appendChild(element.bloc);
    });

    zone.appendChild(fil);
    $("parcours-bilan").innerHTML =
      nb(kmEs) + " km de spéciales · " + nb(kmLiaison) + " km de liaisons"
      + (premiere !== null && derniere !== null
         ? " · " + C.secondesVersHeure(premiere) + " → "
           + C.secondesVersHeure(derniere) : "")
      + "<br>Touchez une spéciale ou une liaison pour la déplier.";
  }

  function detailLiaison(cle) {
    var brute = LI.liaisons[cle];
    var zone = document.createElement("div");
    zone.className = "pas-detail";
    var table = document.createElement("table");
    var cumul = 0;
    brute.etapes.forEach(function (e) {
      var tr = document.createElement("tr");
      tr.innerHTML = "<td class='n' style='width:74px;color:var(--faible)'>"
        + (cumul >= 1000 ? nb(cumul / 1000) + " km" : Math.round(cumul) + " m")
        + "</td><td>" + e.t + "</td>";
      cumul += e.d;
      table.appendChild(tr);
    });
    zone.appendChild(table);
    var n = document.createElement("p");
    n.className = "note";
    n.textContent = "Itinéraire calculé sur OpenStreetMap, pas relevé dans "
      + "le roadbook. En cas de désaccord, le roadbook l'emporte.";
    zone.appendChild(n);
    return zone;
  }

  function detailEs(esId) {
    var zone = document.createElement("div");
    zone.className = "pas-detail";
    var liste = reperesDe(esId);
    if (!liste.length) {
      var vide = document.createElement("p");
      vide.className = "note";
      vide.textContent = "Aucun repère pour cette spéciale.";
      zone.appendChild(vide);
      return zone;
    }
    var table = document.createElement("table");
    liste.forEach(function (r) {
      var tr = document.createElement("tr");
      tr.innerHTML = "<td class='n' style='width:74px;color:var(--faible)'>"
        + nb(r.km) + " km</td><td>" + r.texte
        + (r.lat ? " <span class='min'>position relevée sur la carte</span>" : "")
        + "</td>";
      table.appendChild(tr);
    });
    zone.appendChild(table);
    return zone;
  }

  [1, 2].forEach(function (n) {
    $("b-parcours-" + n).addEventListener("click", function () {
      parcoursEtape = n;
      parcoursOuvert = null;
      dessinerParcours();
    });
  });

  /* ============================================ onglet 2 : régularité */

  function remplirChoixEs() {
    [["choix-es", "esChoisie"], ["choix-es-reperes", "esReperes"]].forEach(function (p) {
      var sel = $(p[0]); vider(sel);
      D.ES.forEach(function (es) {
        var o = document.createElement("option");
        o.value = es.id;
        o.textContent = es.id + " · " + es.nom + " — " + nb(reglagesEs(es.id).distance) + " km";
        if (etat[p[1]] === es.id) o.selected = true;
        sel.appendChild(o);
      });
      sel.addEventListener("change", function () {
        etat[p[1]] = sel.value; sauver(true);
        if (p[1] === "esReperes") dessinerReperes(); else chargerMoyennes();
        rendre();
      });
    });
  }

  $("b-top").addEventListener("click", function () {
    var es = etat.esChoisie;
    // Pas de confirmation : ce bouton est masqué dès qu'une ES tourne, et
    // une boîte native figerait la page au pire moment si elle s'ouvrait.
    debloquerAudio();
    etat.course = {es: es, debutMs: Date.now(), origineM: etat.compteurM,
                   recalageM: 0, annonces: {}};
    sauver(true);
    sequence([[660, 0.1, 140], [660, 0.1, 140], [1320, 0.3, 0]]);
    vibrer([80, 60, 80, 60, 180]);
    demanderVeille();
    majBoutonsEs(); rendre();
  });

  $("b-arrivee").addEventListener("click", function () {
    if (!etat.course) return;
    var es = esDe(etat.course.es), r = segmentsEs(etat.course.es);
    var d = distanceEs(), t = tempsEs();
    etat.historique.unshift({
      es: etat.course.es, nom: es ? es.nom : "",
      le: new Date().toISOString(),
      distance: d, temps: t,
      ecart: C.ecart(d, t, r.segments, r.moyenne)
    });
    etat.historique = etat.historique.slice(0, 40);
    etat.course = null;
    sauver(true);
    sequence([[880, 0.12, 150], [660, 0.25, 0]]);
    majBoutonsEs(); dessinerHistorique(); rendre();
  });

  function majBoutonsEs() {
    var enCours = !!etat.course;
    $("b-top").hidden = enCours;
    $("b-arrivee").hidden = !enCours;
    ["b-moins10", "b-plus10", "b-recaler"].forEach(function (id) {
      $(id).disabled = !enCours;
    });
  }

  $("b-plus10").addEventListener("click", function () { recaler(10); });
  $("b-moins10").addEventListener("click", function () { recaler(-10); });
  function recaler(metres) {
    if (!etat.course) return;
    etat.course.recalageM += metres;
    sauver(true); bip(760, 0.07); rendre();
  }
  $("b-recaler").addEventListener("click", function () {
    if (!etat.course) return;
    ouvrirPave({
      titre: "Recaler — kilomètre réel du roadbook",
      unite: "km", numerique: true, valeur: nb(distanceEs()),
      aide: "Le compteur affiche " + nb(distanceEs()) + " km. Saisissez le "
          + "kilométrage du repère que vous passez à l'instant.",
      surValider: function (texte) {
        var km = parseFloat(String(texte).replace(",", "."));
        if (isNaN(km) || km < 0) return;
        var brut = etat.compteurM - etat.course.origineM;
        etat.course.recalageM = km * 1000 - brut;
        sauver(true); bip(1046, 0.12); vibrer(50); rendre();
      }
    });
  });

  /* --- moyennes et segments --- */

  $("b-moyennes").addEventListener("click", function () {
    var bloc = $("bloc-moyennes");
    bloc.hidden = !bloc.hidden;
    if (!bloc.hidden) chargerMoyennes();
  });
  $("b-fermer-moyennes").addEventListener("click", function () {
    $("bloc-moyennes").hidden = true;
  });

  function chargerMoyennes() {
    var r = reglagesEs(etat.esChoisie);
    $("es-moyenne-saisie").value = r.moyenne || etat.moyenneDefaut;
    dessinerSegments();
  }
  $("es-moyenne-saisie").addEventListener("change", function () {
    var v = parseFloat(String(this.value).replace(",", "."));
    reglagesEs(etat.esChoisie).moyenne = (isNaN(v) || v <= 0) ? null : v;
    sauver(true); rendre();
  });

  function dessinerSegments() {
    var hote = $("liste-segments"), r = reglagesEs(etat.esChoisie);
    vider(hote);
    (r.segments || []).forEach(function (seg, i) {
      var ligne = document.createElement("div");
      ligne.className = "pile";
      ligne.style.marginBottom = "8px";
      ligne.innerHTML =
        "<span style='flex:0 0 48px;color:var(--doux);font-size:13px'>au km</span>";
      var km = document.createElement("input");
      km.type = "number"; km.step = "0.01"; km.inputMode = "decimal";
      km.value = seg.km; km.style.flex = "1";
      var moy = document.createElement("input");
      moy.type = "number"; moy.step = "0.1"; moy.inputMode = "decimal";
      moy.value = seg.moyenne; moy.style.flex = "1";
      var sup = document.createElement("button");
      sup.className = "bouton creux petit"; sup.textContent = "✕";
      sup.style.width = "52px"; sup.style.margin = "0"; sup.style.flex = "0 0 52px";
      km.addEventListener("change", function () {
        seg.km = parseFloat(String(km.value).replace(",", ".")) || 0;
        sauver(true); rendre();
      });
      moy.addEventListener("change", function () {
        seg.moyenne = parseFloat(String(moy.value).replace(",", ".")) || 1;
        sauver(true); rendre();
      });
      sup.addEventListener("click", function () {
        r.segments.splice(i, 1); sauver(true); dessinerSegments(); rendre();
      });
      ligne.appendChild(km);
      var sep = document.createElement("span");
      sep.style.cssText = "color:var(--doux);font-size:13px;flex:0 0 42px;text-align:center";
      sep.textContent = "km/h";
      ligne.appendChild(moy); ligne.appendChild(sep); ligne.appendChild(sup);
      hote.appendChild(ligne);
    });
    if (!(r.segments || []).length) {
      var vide = document.createElement("p");
      vide.className = "note"; vide.style.margin = "0";
      vide.textContent = "Aucun changement : la moyenne du départ vaut pour toute l'ES.";
      hote.appendChild(vide);
    }
  }
  $("b-ajout-segment").addEventListener("click", function () {
    var r = reglagesEs(etat.esChoisie);
    r.segments = r.segments || [];
    r.segments.push({km: 0, moyenne: r.moyenne || etat.moyenneDefaut});
    sauver(true); dessinerSegments();
  });

  function dessinerHistorique() {
    var corps = $("table-historique");
    vider(corps);
    if (!etat.historique.length) {
      var tr = document.createElement("tr");
      tr.innerHTML = "<td style='color:var(--faible)'>Aucune ES terminée.</td>";
      corps.appendChild(tr); return;
    }
    etat.historique.forEach(function (r, i) {
      var tr = document.createElement("tr");
      var e = Math.round(r.ecart);
      var couleur = Math.abs(e) <= 1 ? "var(--vert)"
        : (Math.abs(e) <= 3 ? "var(--ambre)" : "var(--rouge)");
      tr.innerHTML =
        "<td><strong>" + r.es + "</strong><span class='min'>"
        + new Date(r.le).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"})
        + " · " + nb(r.distance) + " km · " + C.duree(r.temps) + "</span></td>"
        + "<td class='n'><strong style='color:" + couleur + "'>"
        + (e > 0 ? "+" : "") + e + " s</strong></td>";
      tr.addEventListener("click", function () {
        if (confirm("Supprimer ce résultat ?")) {
          etat.historique.splice(i, 1); sauver(true); dessinerHistorique();
        }
      });
      corps.appendChild(tr);
    });
  }

  function rendreEs() {
    var r = segmentsEs(etat.course ? etat.course.es : etat.esChoisie);
    var geant = $("geant-ecart");
    $("es-moyenne").innerHTML = nb(C.moyenneAu(etat.course ? distanceEs() : 0,
      r.segments, r.moyenne), 1) + "<small> km/h</small>";

    if (!etat.course) {
      geant.className = "geant neutre";
      $("ecart-valeur").textContent = "—";
      $("ecart-mot").textContent = "en attente du top";
      $("es-reel").innerHTML = "0,00<small> km</small>";
      $("es-theorique").innerHTML = "0,00<small> km</small>";
      $("es-temps").textContent = "0:00";
      $("es-vitesse").innerHTML = Math.round(vitesseKmh) + "<small> km/h</small>";
      $("es-conseil").textContent = "—";
      return;
    }

    var d = distanceEs(), t = tempsEs();
    var ecart = C.ecart(d, t, r.segments, r.moyenne);
    var arrondi = Math.round(ecart);
    var abs = Math.abs(arrondi);

    geant.className = "geant " + (abs <= 1 ? "vert" : (abs <= 3 ? "ambre" : "rouge"));
    $("ecart-valeur").textContent = (arrondi > 0 ? "+" : (arrondi < 0 ? "−" : ""))
      + abs + " s";
    $("ecart-mot").textContent = arrondi === 0 ? "dans le temps"
      : (arrondi > 0 ? "avance" : "retard");

    $("es-reel").innerHTML = nb(d) + "<small> km</small>";
    $("es-theorique").innerHTML =
      nb(C.distanceTheorique(t, r.segments, r.moyenne)) + "<small> km</small>";
    $("es-temps").textContent = C.duree(t);
    $("es-vitesse").innerHTML = Math.round(vitesseKmh) + "<small> km/h</small>";
    $("es-conseil").innerHTML =
      nb(C.vitesseConseillee(d, t, r.segments, r.moyenne), 0) + "<small> km/h</small>";

    surveillerReperes(d);
  }

  /* ================================================== onglet : carte
   *
   * Pas de fond de rue. Une carte routière hors-ligne demanderait des
   * tuiles — du réseau, ou des dizaines de mégaoctets — et sur une liaison
   * le roadbook papier reste de toute façon la référence : c'est lui qui
   * donne les intersections, les priorités et les pièges.
   *
   * Ce que l'application apporte, c'est ce que le papier ne dit pas : où
   * vous êtes sur le tracé relevé par l'organisation, et de combien vous
   * vous en écartez. Sur une spéciale reconnue, c'est la seule question
   * qui reste.
   */

  var P = (typeof Parcours !== "undefined") ? Parcours : {traces: {}, lieux: {}};

  function traceDe(esId) {
    var k = D.TRACE_DE_ES[esId];
    var brut = k && P.traces ? P.traces[k] : null;
    if (!brut) return null;
    return brut.map(function (c) { return {lat: c[0], lon: c[1]}; });
  }

  function lieuDeCh(chId) {
    var m = D.LIEU_DE_CH[chId];
    if (!m) return null;
    var l = P.lieux ? P.lieux[m[0]] : null;
    if (!l) return null;
    return {lat: l.lat, lon: l.lon, certitude: m[1], cle: m[0]};
  }

  function remplirChoixTrace() {
    var sel = $("choix-trace");
    if (sel.options.length) return;
    [["auto", "Suivre : ES en cours, sinon prochain CH"]]
      .concat(D.ES.map(function (e) { return [e.id, e.id + " · " + e.nom]; }))
      .forEach(function (o) {
        var opt = document.createElement("option");
        opt.value = o[0]; opt.textContent = o[1];
        sel.appendChild(opt);
      });
    sel.addEventListener("change", rendre);
  }

  function esAffichee() {
    var choix = $("choix-trace").value || "auto";
    if (choix !== "auto") return choix;
    if (etat.course) return etat.course.es;
    var p = prochainCh();
    // Sur une liaison, on montre la spéciale vers laquelle on roule.
    if (p) {
      var cible = /^CH(\d)/.exec(p.ch.id);
      var versES = {CH1: "ES1", CH2: "ES2", CH3: "ES3", CH4: "ES4",
                    CH5: "ES5", CH6: "ES6", CH7: "ES7", CH8: "ES8"};
      if (versES[p.ch.id]) return versES[p.ch.id];
    }
    return etat.esChoisie || "ES1";
  }

  function dessinerCarte() {
    var toile = $("toile-carte"), ctx = toile.getContext("2d");
    var L = toile.width, H = toile.height;
    ctx.clearRect(0, 0, L, H);
    ctx.fillStyle = "#0d1217"; ctx.fillRect(0, 0, L, H);

    var esId = esAffichee();
    var liaison = (!etat.course && $("choix-trace").value === "auto")
      ? liaisonCourante() : null;
    // Sur une liaison, c'est la route qui intéresse, pas la spéciale qu'on
    // n'a pas encore atteinte.
    var trace = liaison ? liaison.l.trace : traceDe(esId);
    // On ne cadre sur la position que si elle est près du tracé. Sinon —
    // au parc d'assistance, à dix kilomètres — le tracé se réduirait à un
    // gribouillis dans un coin, et la carte ne servirait plus à rien.
    var aCadrer = (trace || []).slice();
    var loin = null;
    if (positionCourante) {
      var e = trace ? C.ecartALaTrace(positionCourante.lat, positionCourante.lon,
                                      trace) : null;
      if (!e || e.metres < 3000) aCadrer.push(positionCourante);
      else loin = e.metres;
    }
    var cadre = C.cadrer(aCadrer, L, H, 46);
    if (!cadre) {
      ctx.fillStyle = "#5d6675";
      ctx.font = "26px -apple-system, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Aucun tracé pour cette ES", L / 2, H / 2);
      $("carte-echelle").textContent = "";
      return;
    }

    // Le tracé.
    if (trace && trace.length > 1) {
      ctx.strokeStyle = "#4aa8ff"; ctx.lineWidth = 7;
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      ctx.beginPath();
      trace.forEach(function (p, i) {
        var q = cadre.versToile(p.lat, p.lon);
        if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
      });
      ctx.stroke();

      marque(ctx, cadre, trace[0], "#28d17c", liaison ? "•" : "D");
      marque(ctx, cadre, trace[trace.length - 1], "#ff5545",
             liaison ? "✦" : "A");
      // Les carrefours de la liaison, pour voir d'avance où ça tourne.
      if (liaison) {
        var montre = (consigneMontree && consigneMontree.cle === liaison.l.cle)
          ? consigneMontree.avancement : null;
        liaison.l.etapes.forEach(function (e, i) {
          var ici = montre !== null && Math.abs(e.avancement - montre) < 1;
          if (!ici && (i === 0 || i === liaison.l.etapes.length - 1)) return;
          var p = cheminVers(liaison.l, e.avancement);
          if (!p) return;
          var q = cadre.versToile(p.lat, p.lon);
          // La consigne affichée porte un anneau : en feuilletant la liste,
          // on voit où se trouve le carrefour qu'on est en train de lire.
          if (ici) {
            ctx.strokeStyle = "#28d17c"; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(q.x, q.y, 13, 0, Math.PI * 2); ctx.stroke();
          }
          ctx.fillStyle = ici ? "#28d17c" : "#f0a32a";
          ctx.beginPath(); ctx.arc(q.x, q.y, ici ? 7 : 5, 0, Math.PI * 2); ctx.fill();
        });
      }
    }

    // Les repères de cette ES qui portent une position.
    (liaison ? [] : reperesDe(esId)).forEach(function (r) {
      if (r.lat === null || r.lat === undefined) return;
      marque(ctx, cadre, r, "#f0a32a", "!");
    });

    // Nous — seulement si nous sommes dans le cadre.
    if (positionCourante && !loin) {
      var q = cadre.versToile(positionCourante.lat, positionCourante.lon);
      ctx.save();
      ctx.translate(q.x, q.y);
      if (capCourant !== null) ctx.rotate(capCourant * Math.PI / 180);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(0, -20); ctx.lineTo(13, 16); ctx.lineTo(0, 9);
      ctx.lineTo(-13, 16); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(q.x, q.y, 26, 0, Math.PI * 2); ctx.stroke();
    }

    // Une échelle, sinon le dessin ne dit pas de quelle taille est la chose.
    var cible = 500;
    var pixels = cible / cadre.metresParPixel;
    while (pixels > L * 0.42) { cible /= 2; pixels = cible / cadre.metresParPixel; }
    while (pixels < L * 0.12) { cible *= 2; pixels = cible / cadre.metresParPixel; }
    ctx.strokeStyle = "#8d97a5"; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(22, H - 24); ctx.lineTo(22 + pixels, H - 24);
    ctx.moveTo(22, H - 32); ctx.lineTo(22, H - 16);
    ctx.moveTo(22 + pixels, H - 32); ctx.lineTo(22 + pixels, H - 16);
    ctx.stroke();
    $("carte-echelle").textContent = (cible >= 1000
      ? nb(cible / 1000, 1) + " km" : Math.round(cible) + " m")
      + (loin ? " · vous êtes à " + nb(loin / 1000) + " km du tracé"
              : " · tracé relevé par l'organisation, sans fond de carte");

    return {cadre: cadre, trace: trace, esId: esId, loin: loin};
  }

  /** Le point de la trace situé à `metres` du départ. */
  function cheminVers(l, metres) {
    for (var i = 1; i < l.cumuls.length; i++) {
      if (l.cumuls[i] >= metres) return l.trace[i];
    }
    return l.trace[l.trace.length - 1];
  }

  function marque(ctx, cadre, point, couleur, lettre) {
    var q = cadre.versToile(point.lat, point.lon);
    ctx.fillStyle = couleur;
    ctx.beginPath(); ctx.arc(q.x, q.y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#0a0c0f";
    ctx.font = "700 16px -apple-system, system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(lettre, q.x, q.y + 1);
  }

  var LI = (typeof Liaisons !== "undefined") ? Liaisons : {liaisons: {}};
  var cacheLiaison = {};

  /** La liaison en cours : celle qui mène au prochain contrôle. */
  function liaisonCourante() {
    if (etat.course) return null;            // on est dans une spéciale
    var p = prochainCh();
    if (!p) return null;
    var cle = D.LIAISON_VERS_CH[p.ch.id];
    var brute = cle ? LI.liaisons[cle] : null;
    if (!brute) return null;
    if (!cacheLiaison[cle]) {
      var trace = brute.trace.map(function (c) { return {lat: c[0], lon: c[1]}; });
      var cumuls = C.cumulsTrace(trace);
      // Chaque consigne est rapportée à son avancement sur la trace : c'est
      // ainsi qu'on sait laquelle vient, et dans combien de mètres.
      var etapes = brute.etapes.map(function (e) {
        var sur = C.ecartALaTrace(e.lat, e.lon, trace, cumuls);
        return {texte: e.t, metres: e.d, avancement: sur ? sur.avancement : 0};
      }).sort(function (a, b) { return a.avancement - b.avancement; });
      cacheLiaison[cle] = {cle: cle, brute: brute, trace: trace,
                           cumuls: cumuls, etapes: etapes};
    }
    return {l: cacheLiaison[cle], ch: p.ch};
  }

  /* Feuilleter la feuille de route à la main.
   *
   * Le suivi automatique affiche la consigne qui vient, et c'est ce qu'on
   * veut neuf fois sur dix. Mais un carrefour manqué, un doute sur la
   * consigne d'avant, un copilote qui veut lire deux virages en avance :
   * il faut pouvoir se déplacer dans la liste sans perdre le fil.
   *
   * La lecture à la main est donc un *détour*, jamais un mode : elle ne
   * touche pas au suivi, elle ne survit pas au changement de liaison, et
   * un bouton bien visible y met fin. Elle n'est pas enregistrée non plus —
   * au prochain démarrage, c'est le suivi qui reprend, lui qui a raison. */
  var lectureLiaison = null;   // {cle, index} ou null quand le suivi mène
  var consigneMontree = null;  // ce que la carte doit mettre en avant

  /** L'index de la consigne affichée, suivi ou lecture à la main confondus. */
  function indexConsigne(l, avancement) {
    var auto = C.consigneCourante(l.etapes, avancement);
    if (!lectureLiaison || lectureLiaison.cle !== l.cle) return auto;
    return Math.max(0, Math.min(l.etapes.length - 1, lectureLiaison.index));
  }

  function feuilleter(delta) {
    var courante = liaisonCourante();
    if (!courante || !positionCourante) return;
    var l = courante.l;
    var sur = C.ecartALaTrace(positionCourante.lat, positionCourante.lon,
                              l.trace, l.cumuls);
    var index = indexConsigne(l, sur ? sur.avancement : 0) + delta;
    if (index < 0 || index > l.etapes.length - 1) return;
    lectureLiaison = {cle: l.cle, index: index};
    rendreLiaison();
    dessinerCarte();
    if (!$("feuille-route").hidden) remplirFeuilleRoute();
  }

  function reprendreLeSuivi() {
    lectureLiaison = null;
    rendreLiaison();
    dessinerCarte();
    if (!$("feuille-route").hidden) remplirFeuilleRoute();
  }

  function rendreLiaison() {
    var bloc = $("bloc-liaison");
    var courante = liaisonCourante();
    if (!courante || !positionCourante) {
      bloc.hidden = true;
      consigneMontree = null;
      return courante ? courante.l : null;
    }
    bloc.hidden = false;
    var l = courante.l;
    var sur = C.ecartALaTrace(positionCourante.lat, positionCourante.lon,
                              l.trace, l.cumuls);

    var index = indexConsigne(l, sur.avancement);
    var aLaMain = !!(lectureLiaison && lectureLiaison.cle === l.cle);
    var montree = l.etapes[index];
    var apres = l.etapes[index + 1] || null;

    var ecart = montree.avancement - sur.avancement;
    $("consigne").textContent = montree.texte;
    // Une consigne déjà passée doit le dire. « dans 0 m » sur un carrefour
    // laissé derrière soi est le genre de phrase qui fait faire demi-tour.
    $("consigne-distance").textContent =
      ecart < -25 ? "passée · " + distanceCourte(-ecart) + " en arrière"
      // Dans les trente derniers mètres, un nombre ne sert plus à rien :
      // le carrefour est là, sous le capot.
      : ecart < 30 ? "maintenant"
      : "dans " + distanceCourte(ecart);
    $("consigne-suivante").textContent = apres ? "puis : " + apres.texte : "";
    $("consigne-rang").textContent =
      "consigne " + (index + 1) + " / " + l.etapes.length;
    $("liaison-etiq").textContent = aLaMain
      ? "Liaison · lecture à la main" : "Liaison · prochaine consigne";
    bloc.style.borderColor = aLaMain ? "#4a4326" : "#2d4a2f";
    $("b-consigne-avant").disabled = index === 0;
    $("b-consigne-apres").disabled = index === l.etapes.length - 1;
    $("b-consigne-suivi").hidden = !aLaMain;

    var restant = Math.max(0, sur.total - sur.avancement);
    $("liaison-resume").textContent =
      courante.ch.id + " · " + nb(restant / 1000) + " km restants sur "
      + nb(l.brute.km) + " · " + l.brute.minutes + " min au calcul, "
      + l.brute.imparti + " min au roadbook"
      + (sur.metres > 120 ? " · VOUS ÊTES À " + Math.round(sur.metres)
                            + " M DE L'ITINÉRAIRE" : "");
    consigneMontree = {cle: l.cle, avancement: montree.avancement};
    return l;
  }

  /** Une distance courte, lisible d'un coup d'œil : 320 m, puis 1,4 km. */
  function distanceCourte(metres) {
    return metres >= 1000 ? nb(metres / 1000) + " km"
                          : Math.round(metres / 10) * 10 + " m";
  }

  function remplirFeuilleRoute() {
    var zone = $("feuille-route");
    var courante = liaisonCourante();
    vider(zone);
    if (!courante) return;
    var l = courante.l;
    var sur = positionCourante
      ? C.ecartALaTrace(positionCourante.lat, positionCourante.lon,
                        l.trace, l.cumuls) : null;
    var index = sur ? indexConsigne(l, sur.avancement) : -1;

    var table = document.createElement("table");
    l.etapes.forEach(function (e, i) {
      var tr = document.createElement("tr");
      tr.className = "touchable" + (i === index ? " consigne-ici" : "")
        + (sur && e.avancement < sur.avancement - 25 ? " fait" : "");
      tr.innerHTML = "<td class='n' style='width:78px;color:var(--faible)'>"
        + distanceCourte(e.avancement)
        + "</td><td>" + e.texte + "</td>";
      // Toucher une ligne, c'est y revenir : le geste le plus direct pour
      // relire une consigne passée sans compter les appuis sur une flèche.
      tr.addEventListener("click", function () {
        lectureLiaison = {cle: l.cle, index: i};
        rendreLiaison();
        dessinerCarte();
        remplirFeuilleRoute();
      });
      table.appendChild(tr);
    });
    zone.appendChild(table);
    var note = document.createElement("p");
    note.className = "note";
    note.textContent = "Touchez une ligne pour y revenir. Itinéraire calculé "
      + "sur OpenStreetMap entre les points de la carte de l'organisation, "
      + "pas relevé dans le roadbook. En cas de désaccord, le roadbook "
      + "l'emporte : il porte les fermetures et les consignes du jour.";
    zone.appendChild(note);
  }

  $("b-feuille-route").addEventListener("click", function () {
    var zone = $("feuille-route");
    zone.hidden = !zone.hidden;
    $("b-feuille-route").textContent = zone.hidden
      ? "Voir toute la feuille de route" : "Masquer la feuille de route";
    if (!zone.hidden) remplirFeuilleRoute();
  });

  $("b-consigne-avant").addEventListener("click", function () { feuilleter(-1); });
  $("b-consigne-apres").addEventListener("click", function () { feuilleter(1); });
  $("b-consigne-suivi").addEventListener("click", reprendreLeSuivi);

  function rendreCarte() {
    // La liaison d'abord : c'est elle qui fixe la consigne affichée, et la
    // carte la met en avant.
    rendreLiaison();
    var vue = dessinerCarte();
    var esId = vue ? vue.esId : esAffichee();

    // --- cap vers le prochain point
    var p = prochainCh();
    var cible = null, nom = "—", reserve = "";
    if (etat.course) {
      var tr = traceDe(etat.course.es);
      if (tr) { cible = tr[tr.length - 1]; nom = "Arrivée " + etat.course.es; }
    } else if (p) {
      var l = lieuDeCh(p.ch.id);
      nom = p.ch.id + " · " + p.ch.nom;
      if (l) {
        cible = l;
        reserve = l.certitude === "sur"
          ? "Position donnée par la carte de l'organisation."
          : "Position déduite : la carte ne porte qu'un parc d'assistance et "
            + "un parc de regroupement, et le roadbook accorde 0:00 entre les "
            + "deux. À vérifier sur place.";
      } else {
        reserve = "La carte de l'organisation ne donne pas ce point. "
                + "Fiez-vous au roadbook — c'est lui qui porte l'itinéraire.";
      }
    }
    $("cap-nom").textContent = nom;
    if (cible && positionCourante) {
      var d = C.haversine(positionCourante.lat, positionCourante.lon,
                          cible.lat, cible.lon);
      var azimut = C.cap(positionCourante.lat, positionCourante.lon,
                         cible.lat, cible.lon);
      $("cap-detail").textContent =
        (d >= 1000 ? nb(d / 1000) + " km" : Math.round(d) + " m")
        + " à vol d'oiseau · cap " + C.nomDuCap(azimut)
        + " (" + Math.round(azimut) + "°)";
      // La flèche pointe dans le repère de la voiture quand on connaît son
      // cap : sans cela elle indiquerait le nord de la carte, ce qui oblige
      // à une conversion mentale dont personne n'a le temps.
      var relatif = capCourant === null ? azimut : azimut - capCourant;
      $("fleche-cap").style.transform = "rotate(" + relatif + "deg)";
      $("fleche-cap").style.color = "var(--bleu)";
    } else {
      $("cap-detail").textContent = positionCourante
        ? "Point inconnu de la carte" : "En attente de la position…";
      $("fleche-cap").style.color = "var(--faible)";
    }
    $("cap-reserve").textContent = reserve;

    // --- écart à la trace et avancement
    var trace = vue ? vue.trace : null;
    if (trace && positionCourante) {
      var e = C.ecartALaTrace(positionCourante.lat, positionCourante.lon, trace);
      var m = Math.round(e.metres);
      var couleur = m <= 30 ? "var(--vert)" : (m <= 150 ? "var(--ambre)" : "var(--rouge)");
      $("carte-ecart").innerHTML = "<span style='color:" + couleur + "'>"
        + (m >= 1000 ? nb(m / 1000) + "<small> km</small>"
                     : m + "<small> m</small>") + "</span>";
      $("carte-avance").innerHTML =
        Math.round(e.segment / Math.max(1, trace.length - 1) * 100)
        + "<small> %</small>";
    } else {
      $("carte-ecart").textContent = "—";
      $("carte-avance").textContent = "—";
    }

    var l = P.longueurs ? P.longueurs[D.TRACE_DE_ES[esId]] : null;
    $("carte-source").innerHTML = "<b>D'où vient ce tracé</b>"
      + "Carte My Maps de l'organisation, relevée le 1ᵉʳ décembre 2026"
      + (l ? ". Longueur mesurée : " + nb(l, 2) + " km." : ".")
      + " Les routes de liaison n'y figurent pas : seul le roadbook donne "
      + "l'itinéraire entre deux contrôles.";
  }

  /* ============================================== onglet 3 : tripmaster */

  $("b-raz-partiel").addEventListener("click", function () {
    etat.tripPartielOrigine = etat.compteurM;
    sauver(true); bip(1046, 0.1); vibrer(40); rendre();
  });
  $("b-raz-total").addEventListener("click", function () {
    if (!confirm("Remettre le total à zéro ?")) return;
    etat.tripTotalOrigine = etat.compteurM;
    etat.tripPartielOrigine = etat.compteurM;
    sauver(true); rendre();
  });
  $("b-etalonner").addEventListener("click", function () {
    var officielle = parseFloat(String($("etal-officielle").value).replace(",", "."));
    var mesure = (etat.compteurM - etat.tripPartielOrigine) / 1000;
    if (isNaN(officielle) || officielle <= 0) {
      $("etal-retour").textContent = "Saisissez la distance officielle du tronçon.";
      return;
    }
    if (mesure < 0.2) {
      $("etal-retour").textContent =
        "Le partiel ne fait que " + nb(mesure) + " km. Étalonner sur moins de "
        + "200 m amplifierait la moindre erreur : roulez au moins un kilomètre.";
      return;
    }
    var facteur = officielle / mesure;
    if (facteur < 0.8 || facteur > 1.25) {
      if (!confirm("Le coefficient obtenu serait " + facteur.toFixed(4)
          + ", ce qui est inhabituel. Le partiel correspond-il bien au tronçon "
          + "mesuré ? Appliquer quand même ?")) return;
    }
    etat.coefficient = +(etat.coefficient * facteur).toFixed(5);
    sauver(true);
    $("etal-retour").textContent = "Coefficient " + nb(etat.coefficient, 4)
      + " appliqué. Les distances déjà parcourues ne changent pas.";
    $("r-coef").value = etat.coefficient;
    rendre();
  });

  function rendreTrip() {
    var total = (etat.compteurM - etat.tripTotalOrigine) / 1000;
    var partiel = (etat.compteurM - etat.tripPartielOrigine) / 1000;
    $("trip-partiel").textContent = nb(partiel);
    $("trip-total").innerHTML = nb(total) + "<small> km</small>";
    $("trip-vitesse").innerHTML = Math.round(vitesseKmh) + "<small> km/h</small>";
    $("etal-mesure").innerHTML = nb(partiel) + "<small> km</small>";
    $("etal-coef").textContent = nb(etat.coefficient, 4);
    $("gps-detail").textContent = gpsActif
      ? ("Précision " + (precisionM === null ? "?" : Math.round(precisionM)) + " m"
         + (dernierRejet ? " · " + dernierRejet : " · points retenus")
         + " · coefficient " + nb(etat.coefficient, 4))
      : "En attente du premier point…";
  }

  /* ================================================ onglet 4 : repères */

  function reperesDe(esId) {
    var liste = D.REPERES.filter(function (r) {
      return r.es === esId && !etat.reperesMasques[r.id];
    });
    return liste.concat(etat.reperesPerso.filter(function (r) { return r.es === esId; }))
      .sort(function (a, b) { return a.km - b.km; });
  }

  function dessinerReperes() {
    var corps = $("table-reperes"), liste = reperesDe(etat.esReperes);
    vider(corps);
    if (!liste.length) {
      var tr = document.createElement("tr");
      tr.innerHTML = "<td style='color:var(--faible)'>Aucun repère sur cette ES.</td>";
      corps.appendChild(tr);
    }
    liste.forEach(function (r) {
      var tr = document.createElement("tr");
      var perso = r.id.indexOf("perso-") === 0;
      tr.innerHTML = "<td class='n' style='width:92px'><strong>" + nb(r.km) + "</strong>"
        + "<span class='min'>km</span></td><td>" + r.texte
        + (perso ? "<span class='min'>ajouté par vous</span>" : "") + "</td>";
      tr.addEventListener("click", function () {
        if (!confirm("Retirer ce repère ?\n" + nb(r.km) + " km — " + r.texte)) return;
        if (perso) {
          etat.reperesPerso = etat.reperesPerso.filter(function (x) { return x.id !== r.id; });
        } else {
          etat.reperesMasques[r.id] = true;
        }
        sauver(true); dessinerReperes();
      });
      corps.appendChild(tr);
    });
  }

  $("b-repere-ici").addEventListener("click", function () {
    // Posé pendant une reconnaissance, donc en roulant : le kilomètre est
    // figé à l'instant du geste, et non à celui de la validation — sinon on
    // enregistre le point où l'on a fini de taper, deux cents mètres plus loin.
    var km = etat.course ? distanceEs() : 0;
    var es = etat.course ? etat.course.es : etat.esReperes;
    ouvrirPave({
      titre: "Repère au km " + nb(km) + " · " + es,
      choix: ["Chicane", "Plots — ne pas couper", "Gué", "Trou",
              "Gravier", "Attention", "Saut", "Épingle"],
      choixDefaut: "Attention",
      aide: "Le kilomètre est celui de maintenant, pas celui de la validation.",
      surValider: function (_, choisi) {
        if (!choisi) return;
        etat.reperesPerso.push({
          id: "perso-" + Date.now(), es: es,
          km: +km.toFixed(3), texte: choisi
        });
        sauver(true); bip(1046, 0.1); vibrer(50); dessinerReperes();
      }
    });
  });

  var minuterieDanger = null;
  function surveillerReperes(d) {
    if (!etat.course) return;
    var liste = reperesDe(etat.course.es);
    var r = C.repereAVenir(d, liste, etat.course.annonces, 150);
    var bandeau = $("danger");
    if (r) {
      etat.course.annonces[r.id] = true;
      sauver(true);
      bandeau.innerHTML = r.texte + "<small>dans "
        + Math.max(0, Math.round((r.km - d) * 1000)) + " m — km " + nb(r.km) + "</small>";
      bandeau.hidden = false;
      sequence([[1568, 0.14, 180], [1568, 0.14, 180], [1568, 0.22, 0]]);
      vibrer([120, 70, 120, 70, 220]);
      // Les plots des Tamarins sont à 2,4 puis 2,5 km : cent mètres, soit
      // sept secondes à 50 km/h. Sans annuler le minuteur précédent, le
      // bandeau du second disparaissait aussitôt affiché.
      if (minuterieDanger) clearTimeout(minuterieDanger);
      minuterieDanger = setTimeout(function () { bandeau.hidden = true; }, 7000);
    }
  }

  /* ================================================ onglet 5 : réglages */

  $("r-moyenne").value = etat.moyenneDefaut;
  $("r-coef").value = etat.coefficient;
  $("r-volume").value = Math.round(etat.volume * 100);
  $("r-volume-val").textContent = Math.round(etat.volume * 100);

  $("r-moyenne").addEventListener("change", function () {
    var v = parseFloat(String(this.value).replace(",", "."));
    if (!isNaN(v) && v > 0) { etat.moyenneDefaut = v; sauver(true); rendre(); }
  });
  $("r-coef").addEventListener("change", function () {
    var v = parseFloat(String(this.value).replace(",", "."));
    if (!isNaN(v) && v > 0.5 && v < 1.5) { etat.coefficient = v; sauver(true); rendre(); }
  });
  $("r-volume").addEventListener("input", function () {
    etat.volume = (+this.value) / 100;
    $("r-volume-val").textContent = this.value;
    sauver();
  });
  $("b-tester-bip").addEventListener("click", function () {
    debloquerAudio();
    sequence([[1568, 0.14, 180], [1568, 0.14, 180], [1568, 0.22, 0]]);
    vibrer([120, 70, 120]);
  });

  $("b-export").addEventListener("click", function () {
    try {
      var texte = JSON.stringify(etat, null, 1);
      var lien = document.createElement("a");
      lien.href = URL.createObjectURL(new Blob([texte], {type: "application/json"}));
      lien.download = "copilote-lebel-"
        + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "") + ".json";
      document.body.appendChild(lien); lien.click();
      setTimeout(function () {
        URL.revokeObjectURL(lien.href); lien.remove();
      }, 2000);
      $("sauvegarde-retour").textContent = "Fichier produit. Rangez-le hors du téléphone.";
    } catch (e) {
      $("sauvegarde-retour").textContent = "Export impossible : " + e.message;
    }
  });
  $("b-import").addEventListener("click", function () { $("fichier-import").click(); });
  $("fichier-import").addEventListener("change", function () {
    var f = this.files && this.files[0];
    if (!f) return;
    var lecteur = new FileReader();
    lecteur.onload = function () {
      try {
        var lu = JSON.parse(lecteur.result);
        if (!lu || typeof lu !== "object" || lu.version === undefined) {
          throw new Error("ce fichier n'est pas une sauvegarde du copilote");
        }
        if (!confirm("Remplacer toutes les données par ce fichier ?")) return;
        var base = etatNeuf();
        for (var k in lu) if (Object.prototype.hasOwnProperty.call(base, k)) base[k] = lu[k];
        etat = base; sauver(true);
        $("sauvegarde-retour").textContent = "Sauvegarde chargée.";
        setTimeout(function () { location.reload(); }, 700);
      } catch (e) {
        $("sauvegarde-retour").textContent = "Fichier refusé : " + e.message;
      }
    };
    lecteur.readAsText(f);
    this.value = "";
  });

  $("b-raz-course").addEventListener("click", function () {
    if (!confirm("Effacer pointages, résultats d'ES et compteurs ?")) return;
    etat.pointes = {}; etat.departs = {}; etat.historique = [];
    etat.course = null; etat.compteurM = 0;
    etat.tripTotalOrigine = 0; etat.tripPartielOrigine = 0;
    annoncesCh = {};
    sauver(true); location.reload();
  });
  $("b-raz-tout").addEventListener("click", function () {
    if (!confirm("Tout réinitialiser, réglages compris ?")) return;
    try { localStorage.removeItem(CLE); } catch (e) {}
    location.reload();
  });

  $("b-maj").addEventListener("click", function () {
    // Le service worker sert son cache tant que sa version ne change pas.
    // Ce bouton le vide et recharge : c'est l'issue quand une correction
    // publiée la veille n'arrive pas sur le téléphone.
    // `location.reload()` peut resservir le document depuis le cache HTTP du
    // navigateur, qui est EN DEHORS du service worker : on vide tout, on
    // recharge, et on retombe sur l'ancienne page. Une adresse neuve force
    // le réseau. Le service worker ignore la partie après « ? », donc les
    // ouvertures suivantes retrouvent le même cache.
    var fini = function () {
      location.replace(location.pathname + "?maj=" + Date.now());
    };
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistrations().then(function (rs) {
        return Promise.all(rs.map(function (r) { return r.unregister(); }));
      }).then(function () {
        return (window.caches ? caches.keys().then(function (n) {
          return Promise.all(n.map(function (x) { return caches.delete(x); }));
        }) : null);
      }).then(fini, fini);
    } else fini();
  });

  $("a-propos").innerHTML = "Version " + D.version + " · " + D.rallye + "<br>" + D.dates
    + "<br>Heure locale Indian/Reunion (UTC+4)."
    + "<br>Hors-ligne, sans compte, sans requête réseau.";

  /* ================================================== boucle d'affichage */

  function rendre() {
    voyant("v-heure", "", C.secondesVersHeure(secondesDuJour(), true));
    if (gpsActif) {
      var mauvais = precisionM !== null && precisionM > C.FILTRE.accuracyMax;
      voyant("v-gps", mauvais ? "alerte" : "actif",
             "GPS " + (precisionM === null ? "" : Math.round(precisionM) + " m"));
    }
    if (pageCourante === "horaire") rendreProchain();
    else if (pageCourante === "es") rendreEs();
    else if (pageCourante === "carte") rendreCarte();
    else if (pageCourante === "trip") rendreTrip();
    else if (pageCourante === "reperes") {
      $("repere-km-actuel").textContent = nb(etat.course ? distanceEs() : 0);
      // Même hors de l'onglet Régularité, les dangers doivent sonner.
      if (etat.course) surveillerReperes(distanceEs());
    }
    if (etat.course && pageCourante !== "es") surveillerReperes(distanceEs());
  }

  /* ================================================= panne visible
   *
   * Une erreur non rattrapée arrête la boucle d'affichage : le chrono se
   * fige sur sa dernière valeur, et rien ne le signale. Dans une voiture,
   * on croit l'écart stable alors qu'il n'est plus calculé. Mieux vaut un
   * bandeau rouge franc qu'un chiffre qui ment.
   */
  window.addEventListener("error", function (e) {
    var b = $("danger");
    if (!b) return;
    b.innerHTML = "Anomalie — recharger la page"
      + "<small>" + String(e.message || "").slice(0, 90) + "</small>";
    b.hidden = false;
  });

  /* ========================================================= démarrage */

  remplirChoixEs();
  remplirChoixTrace();
  chargerMoyennes();
  dessinerHoraire();
  dessinerHistorique();
  dessinerReperes();
  majBoutonsEs();
  demarrerGps();
  demanderVeille();
  rendre();
  setInterval(rendre, 250);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("service-worker.js").catch(function () {});
    });
  }
})();
