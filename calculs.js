/* Les calculs du copilote. Fonctions pures, testables, sans DOM ni GPS.
 *
 * Tout ce qui décide d'une pénalité est ici, et nulle part ailleurs. Une
 * régularité se joue à la seconde : un arrondi placé au mauvais endroit
 * coûte des points qu'aucune conduite ne rattrape.
 *
 * Conventions, une fois pour toutes :
 *   - les distances sont en KILOMÈTRES, décimaux
 *   - les durées sont en SECONDES
 *   - les heures sont des millisecondes epoch (Date.now)
 *   - un écart POSITIF est une AVANCE (on a mis moins de temps que la théorie)
 */
(function (racine) {
  "use strict";

  /* ------------------------------------------------------- temps et heures */

  /** « 1:05 » ou « 0:07 » (h:mm) vers des secondes. Le format du roadbook. */
  function impartiVersSecondes(texte) {
    var m = String(texte || "").trim().match(/^(\d+):(\d{1,2})$/);
    if (!m) return 0;
    return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60;
  }

  /** « 11:30 » ou « 11:30:00 » vers des secondes depuis minuit. */
  function heureVersSecondes(texte) {
    var m = String(texte || "").trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    var h = parseInt(m[1], 10), mn = parseInt(m[2], 10),
        s = m[3] ? parseInt(m[3], 10) : 0;
    if (h > 23 || mn > 59 || s > 59) return null;
    return h * 3600 + mn * 60 + s;
  }

  function secondesVersHeure(secondes, avecSecondes) {
    var s = ((Math.round(secondes) % 86400) + 86400) % 86400;
    var h = Math.floor(s / 3600), mn = Math.floor((s % 3600) / 60), r = s % 60;
    var sortie = (h < 10 ? "0" : "") + h + ":" + (mn < 10 ? "0" : "") + mn;
    return avecSecondes ? sortie + ":" + (r < 10 ? "0" : "") + r : sortie;
  }

  /** mm:ss signé, pour un compte à rebours. Au-delà d'une heure : h:mm:ss. */
  function duree(secondes) {
    var signe = secondes < 0 ? "-" : "";
    var s = Math.abs(Math.round(secondes));
    var h = Math.floor(s / 3600), mn = Math.floor((s % 3600) / 60), r = s % 60;
    var deux = function (n) { return (n < 10 ? "0" : "") + n; };
    return signe + (h ? h + ":" + deux(mn) : mn) + ":" + deux(r);
  }

  /* ------------------------------------------------- horaires des contrôles
   *
   * L'heure idéale d'un CH est l'heure de pointage RÉELLE du précédent, plus
   * le temps imparti. Pas l'heure idéale du précédent : c'est toute la
   * différence, et c'est ce qui fait que trois minutes perdues au CH2 ne se
   * traînent pas jusqu'à l'arrivée. Tant qu'un CH n'est pas pointé, on
   * cascade sur son heure idéale — faute de mieux, et c'est dit à l'écran.
   */

  /**
   * @param {Array} chs      [{id, imparti (s), depart (bool)}] dans l'ordre
   * @param {Object} pointes {id: secondes depuis minuit}
   * @param {Object} departs {id: secondes depuis minuit} pour les CH de départ
   * @return {Array} [{id, ideale, pointe, estime}]
   *
   * `estime` dit si l'heure idéale repose sur une prévision plutôt que sur un
   * pointage. Elle porte sur le CH PRÉCÉDENT, pas sur celui-ci : dès que le
   * précédent est pointé, l'heure de celui-ci est ferme, quoi qu'il se soit
   * passé plus haut dans la chaîne.
   */
  function horaires(chs, pointes, departs) {
    pointes = pointes || {};
    departs = departs || {};
    var sortie = [], precedente = null, precedenteEstimee = false;

    for (var i = 0; i < chs.length; i++) {
      var ch = chs[i], ideale, estime;
      if (ch.depart) {
        // Un CH de départ ne se déduit de rien : son heure est donnée par
        // l'organisation, et saisie par l'équipage.
        ideale = departs[ch.id];
        ideale = (ideale === undefined || ideale === null) ? null : ideale;
        estime = false;
      } else if (precedente === null) {
        ideale = null;
        estime = true;
      } else {
        ideale = precedente + (ch.imparti || 0);
        estime = precedenteEstimee;
      }
      var pointe = (pointes[ch.id] === undefined) ? null : pointes[ch.id];
      sortie.push({id: ch.id, ideale: ideale, pointe: pointe, estime: estime});
      // Le pointage réel l'emporte toujours sur la prévision.
      precedente = (pointe !== null) ? pointe : ideale;
      precedenteEstimee = (pointe === null);
    }
    return sortie;
  }

  /**
   * Le prochain contrôle à pointer : le premier qui ne l'est pas.
   *
   * La première version sautait les CH de départ dès que leur heure était
   * saisie — CH0 et CH6B devenaient impossibles à pointer avec le bouton
   * principal, alors que ce sont de vrais contrôles où l'on présente son
   * carnet. On ne saute donc que ce qui est déjà pointé.
   *
   * @param {Array} chs      la liste, dans l'ordre
   * @param {Array} lignes   le résultat de `horaires()`
   * @return {Object|null} {index, ch, ligne, departManquant}
   */
  function prochainControle(chs, lignes) {
    for (var i = 0; i < chs.length; i++) {
      if (lignes[i].pointe !== null) continue;
      return {
        index: i, ch: chs[i], ligne: lignes[i],
        // Un CH de départ sans heure saisie ne se pointe pas : on ne saurait
        // pas à quoi comparer, ni d'où repartirait la cascade.
        departManquant: !!(chs[i].depart && lignes[i].ideale === null)
      };
    }
    return null;
  }

  /* --------------------------------------------------------- régularité
   *
   * Une moyenne imposée peut changer en cours d'ES. Les segments sont donc
   * une liste de couples (km de début, moyenne), et le temps théorique
   * s'intègre segment par segment. Prendre la moyenne globale sur une ES à
   * deux moyennes donne un résultat faux dès le premier changement.
   */

  /** Remet les segments en ordre et garantit qu'un segment part de 0. */
  function normaliserSegments(segments, moyenneDefaut) {
    var propres = (segments || [])
      .filter(function (s) { return s && s.moyenne > 0; })
      .map(function (s) { return {km: Math.max(0, +s.km || 0), moyenne: +s.moyenne}; })
      .sort(function (a, b) { return a.km - b.km; });
    if (!propres.length || propres[0].km > 0) {
      propres.unshift({km: 0, moyenne: +moyenneDefaut || 50});
    }
    // Deux segments au même km : le dernier saisi gagne.
    var fusionnes = [];
    for (var i = 0; i < propres.length; i++) {
      if (fusionnes.length && fusionnes[fusionnes.length - 1].km === propres[i].km) {
        fusionnes[fusionnes.length - 1] = propres[i];
      } else {
        fusionnes.push(propres[i]);
      }
    }
    return fusionnes;
  }

  /** Temps théorique, en secondes, pour parcourir `distance` km. */
  function tempsTheorique(distance, segments, moyenneDefaut) {
    var seg = normaliserSegments(segments, moyenneDefaut);
    var d = Math.max(0, +distance || 0), total = 0;
    for (var i = 0; i < seg.length; i++) {
      var debut = seg[i].km;
      if (debut >= d) break;
      var finSegment = (i + 1 < seg.length) ? seg[i + 1].km : Infinity;
      var fin = Math.min(finSegment, d);
      total += (fin - debut) / seg[i].moyenne * 3600;
    }
    return total;
  }

  /** Distance théorique, en km, après `temps` secondes. L'inverse exact. */
  function distanceTheorique(temps, segments, moyenneDefaut) {
    var seg = normaliserSegments(segments, moyenneDefaut);
    var restant = Math.max(0, +temps || 0);
    for (var i = 0; i < seg.length; i++) {
      var debut = seg[i].km;
      var fin = (i + 1 < seg.length) ? seg[i + 1].km : Infinity;
      var dureeSegment = (fin - debut) / seg[i].moyenne * 3600;
      if (restant <= dureeSegment) {
        return debut + restant * seg[i].moyenne / 3600;
      }
      restant -= dureeSegment;
    }
    return seg[seg.length - 1].km;
  }

  /**
   * L'écart, en secondes. Positif = avance, négatif = retard.
   *
   * On compare le temps que la théorie accorde pour la distance DÉJÀ
   * parcourue au temps réellement écoulé. C'est la seule comparaison juste :
   * comparer des distances donnerait des mètres, que personne ne pénalise.
   */
  function ecart(distance, tempsEcoule, segments, moyenneDefaut) {
    return tempsTheorique(distance, segments, moyenneDefaut) - tempsEcoule;
  }

  /**
   * La vitesse à tenir sur le prochain kilomètre pour effacer l'écart.
   *
   * Bornée entre 5 et 200 km/h : au-delà, le conseil n'est plus un conseil.
   * Avec une avance de 3 s, il faut METTRE 3 s de plus sur l'horizon — donc
   * ralentir. C'est contre-intuitif une fois sur deux, d'où le signe explicite.
   */
  function vitesseConseillee(distance, tempsEcoule, segments, moyenneDefaut, horizon) {
    var h = horizon || 1;
    var e = ecart(distance, tempsEcoule, segments, moyenneDefaut);
    var tTheorique = tempsTheorique(distance + h, segments, moyenneDefaut)
                   - tempsTheorique(distance, segments, moyenneDefaut);
    var cible = tTheorique + e;
    if (cible <= 0) return 200;
    return Math.max(5, Math.min(200, h / (cible / 3600)));
  }

  /** La moyenne en vigueur à ce kilomètre. */
  function moyenneAu(distance, segments, moyenneDefaut) {
    var seg = normaliserSegments(segments, moyenneDefaut);
    var courante = seg[0].moyenne;
    for (var i = 0; i < seg.length; i++) {
      if (seg[i].km <= distance) courante = seg[i].moyenne; else break;
    }
    return courante;
  }

  /* ------------------------------------------------------------- GPS
   *
   * Un relevé GPS ment de trois façons, et chacune fausse le tripmaster :
   * il dérive à l'arrêt, il saute, et il se dégrade sous les arbres. Les
   * trois sont filtrées ici plutôt que dans la boucle d'affichage.
   */

  var TERRE_M = 6371008.8;

  /** Distance entre deux points, en mètres. Haversine. */
  function haversine(lat1, lon1, lat2, lon2) {
    var r = Math.PI / 180;
    var dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
          + Math.cos(lat1 * r) * Math.cos(lat2 * r)
          * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * TERRE_M * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  var FILTRE = {
    accuracyMax: 25,        // m — au-delà, le point n'apprend rien
    vitesseArret: 2,        // km/h — en deçà, on ne cumule pas : dérive
    vitesseAberrante: 250,  // km/h — au-delà, c'est un saut, pas un trajet
    dtMin: 0.3              // s — deux points trop proches : bruit
  };

  /**
   * Décide ce qu'un nouveau point ajoute au compteur.
   * @return {{metres:number, retenu:boolean, raison:string}}
   */
  function pasGps(precedent, courant, filtre) {
    var f = filtre || FILTRE;
    if (!precedent) return {metres: 0, retenu: true, raison: "premier point"};
    if (courant.accuracy > f.accuracyMax) {
      return {metres: 0, retenu: false, raison: "précision " + Math.round(courant.accuracy) + " m"};
    }
    var dt = (courant.t - precedent.t) / 1000;
    if (dt < f.dtMin) return {metres: 0, retenu: false, raison: "trop rapproché"};

    var m = haversine(precedent.lat, precedent.lon, courant.lat, courant.lon);
    var vitesseCalculee = m / dt * 3.6;
    if (vitesseCalculee > f.vitesseAberrante) {
      return {metres: 0, retenu: false, raison: "saut GPS"};
    }
    // La vitesse du récepteur, quand il la donne, est plus fiable que celle
    // qu'on déduit de deux positions bruitées.
    var vitesse = (courant.vitesse === null || courant.vitesse === undefined)
      ? vitesseCalculee : courant.vitesse * 3.6;
    if (vitesse < f.vitesseArret) {
      return {metres: 0, retenu: true, raison: "à l'arrêt"};
    }
    return {metres: m, retenu: true, raison: ""};
  }

  /* ------------------------------------------------------- navigation
   *
   * Pas de fond de carte : il faudrait des tuiles, donc du réseau ou des
   * dizaines de mégaoctets, et sur une liaison le roadbook papier reste la
   * référence. Ce que l'application apporte, c'est ce que le papier ne dit
   * pas : où vous êtes par rapport au point suivant, et si vous êtes encore
   * sur la trace relevée en reconnaissance.
   */

  /** Cap vers un point, en degrés depuis le nord. */
  function cap(lat1, lon1, lat2, lon2) {
    var r = Math.PI / 180;
    var dLon = (lon2 - lon1) * r;
    var y = Math.sin(dLon) * Math.cos(lat2 * r);
    var x = Math.cos(lat1 * r) * Math.sin(lat2 * r)
          - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos(dLon);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  var ROSE_16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
                 "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];

  function nomDuCap(degres) {
    return ROSE_16[Math.round(((degres % 360) + 360) % 360 / 22.5) % 16];
  }

  /**
   * Repère plan local, en mètres, autour d'une origine.
   *
   * Sur quelques kilomètres, traiter la Terre comme un plan coûte moins
   * d'un mètre d'erreur, et évite une trigonométrie sphérique à chaque
   * point d'une trace de dix mille positions.
   */
  function versPlan(lat, lon, latOrigine, lonOrigine) {
    var r = Math.PI / 180;
    return {
      x: (lon - lonOrigine) * 111320 * Math.cos(latOrigine * r),
      y: (lat - latOrigine) * 110540
    };
  }

  /**
   * La distance d'un point à une trace, en mètres, et l'indice du segment
   * le plus proche.
   *
   * Sert à répondre à la seule question qui compte sur une liaison :
   * « sommes-nous encore sur la route repérée ? ». On projette sur chaque
   * segment plutôt que de comparer aux sommets : entre deux points espacés
   * de cent mètres, comparer aux sommets seuls donnerait cinquante mètres
   * d'erreur au milieu.
   */
  /** Distances cumulées le long d'une trace, en mètres. */
  function cumulsTrace(trace) {
    var cumuls = [0];
    for (var i = 1; i < (trace || []).length; i++) {
      cumuls.push(cumuls[i - 1] + haversine(trace[i - 1].lat, trace[i - 1].lon,
                                            trace[i].lat, trace[i].lon));
    }
    return cumuls;
  }

  function ecartALaTrace(lat, lon, trace, cumuls) {
    if (!trace || trace.length === 0) return null;
    if (trace.length === 1) {
      return {metres: haversine(lat, lon, trace[0].lat, trace[0].lon),
              segment: 0, avancement: 0};
    }
    var o = trace[0];
    var p = versPlan(lat, lon, o.lat, o.lon);
    var meilleur = Infinity, indice = 0, part = 0;
    for (var i = 0; i < trace.length - 1; i++) {
      var a = versPlan(trace[i].lat, trace[i].lon, o.lat, o.lon);
      var b = versPlan(trace[i + 1].lat, trace[i + 1].lon, o.lat, o.lon);
      var vx = b.x - a.x, vy = b.y - a.y;
      var longueur2 = vx * vx + vy * vy;
      var t = longueur2 === 0 ? 0
        : ((p.x - a.x) * vx + (p.y - a.y) * vy) / longueur2;
      t = Math.max(0, Math.min(1, t));
      var dx = p.x - (a.x + t * vx), dy = p.y - (a.y + t * vy);
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < meilleur) { meilleur = d; indice = i; part = t; }
    }
    // L'avancement : combien de mètres de trace sont derrière nous. C'est
    // lui qui dit quelle consigne vient ensuite, et à quelle distance.
    var c = cumuls || cumulsTrace(trace);
    var avancement = c[indice]
      + part * (c[Math.min(indice + 1, c.length - 1)] - c[indice]);
    return {metres: meilleur, segment: indice, avancement: avancement,
            total: c[c.length - 1]};
  }

  /**
   * Quelle consigne donner, étant donné l'avancement sur la liaison.
   *
   * La consigne affichée est la première qui n'est pas franchement
   * derrière nous. Les vingt-cinq mètres de tolérance la maintiennent
   * affichée *pendant* le virage : sans eux, elle disparaît à l'instant
   * où l'on arrive au carrefour, c'est-à-dire au moment précis où le
   * copilote la relit. Vingt-cinq mètres, c'est une seconde à 90 km/h.
   *
   * La dernière consigne ne s'efface jamais : passé le dernier carrefour,
   * il reste l'arrivée à annoncer.
   */
  function consigneCourante(etapes, avancement, tolerance) {
    var t = tolerance === undefined ? 25 : tolerance;
    for (var i = 0; i < (etapes || []).length; i++) {
      if (etapes[i].avancement > avancement - t) return i;
    }
    return Math.max(0, (etapes || []).length - 1);
  }

  /**
   * De quoi dessiner une trace sur une toile : l'échelle et le décalage.
   *
   * Les longitudes sont resserrées par le cosinus de la latitude, faute de
   * quoi une trace nord-sud paraîtrait deux fois trop large à La Réunion.
   */
  function cadrer(points, largeur, hauteur, marge) {
    marge = marge === undefined ? 24 : marge;
    var valides = (points || []).filter(function (p) {
      return p && isFinite(p.lat) && isFinite(p.lon);
    });
    if (!valides.length) return null;

    var latMin = Infinity, latMax = -Infinity, lonMin = Infinity, lonMax = -Infinity;
    valides.forEach(function (p) {
      latMin = Math.min(latMin, p.lat); latMax = Math.max(latMax, p.lat);
      lonMin = Math.min(lonMin, p.lon); lonMax = Math.max(lonMax, p.lon);
    });
    var latCentre = (latMin + latMax) / 2;
    var k = Math.cos(latCentre * Math.PI / 180);
    var largeurGeo = Math.max((lonMax - lonMin) * k, 1e-6);
    var hauteurGeo = Math.max(latMax - latMin, 1e-6);
    var echelle = Math.min((largeur - 2 * marge) / largeurGeo,
                           (hauteur - 2 * marge) / hauteurGeo);

    return {
      versToile: function (lat, lon) {
        return {
          x: largeur / 2 + ((lon - (lonMin + lonMax) / 2) * k) * echelle,
          // L'axe des y d'une toile descend ; les latitudes montent.
          y: hauteur / 2 - (lat - latCentre) * echelle
        };
      },
      echelle: echelle, latCentre: latCentre,
      // Mètres représentés par un pixel, pour dessiner une échelle honnête.
      metresParPixel: 110540 / echelle
    };
  }

  /* ---------------------------------------------------------- parcours */

  /**
   * Le rallye remis bout à bout : liaison, spéciale, arrêt, contrôle.
   *
   * Le roadbook se lit par contrôles horaires, parce que ce sont eux qui
   * donnent les pénalités. Mais ce n'est pas ainsi qu'on roule : entre deux
   * contrôles il y a une route, parfois une spéciale, parfois une demi-heure
   * d'assistance. Cette fonction rétablit l'ordre réel des choses.
   *
   * La règle tient en une phrase : avant chaque contrôle viennent, dans cet
   * ordre, la spéciale partie du contrôle précédent (s'il en lançait une),
   * puis la liaison qui mène à celui-ci. Faute de l'une et de l'autre, le
   * temps imparti est du temps passé sur place — assistance, regroupement.
   */
  function parcours(chs, esDeCh, liaisonVersCh) {
    var lignes = [];
    (chs || []).forEach(function (ch, i) {
      var precedent = i > 0 ? chs[i - 1] : null;
      var es = precedent && esDeCh ? esDeCh[precedent.id] : null;
      var liaison = liaisonVersCh ? liaisonVersCh[ch.id] : null;
      if (es) lignes.push({type: "es", es: es, depuis: precedent.id, vers: ch.id});
      if (liaison) {
        lignes.push({type: "liaison", cle: liaison, vers: ch.id,
                     depuis: precedent ? precedent.id : null});
      }
      // Ni route ni spéciale, et pourtant du temps imparti : on attend.
      if (!es && !liaison && precedent && ch.imparti > 0
          && precedent.etape === ch.etape) {
        lignes.push({type: "arret", secondes: ch.imparti,
                     depuis: precedent.id, vers: ch.id});
      }
      lignes.push({type: "ch", id: ch.id, etape: ch.etape});
    });
    return lignes;
  }

  /* ------------------------------------------------------------ repères */

  /**
   * Le repère à annoncer, s'il y en a un dans les `avance` mètres qui suivent.
   * On ne ré-annonce jamais un repère déjà passé : un bip qui se répète
   * devient un bruit qu'on n'écoute plus.
   */
  function repereAVenir(distance, reperes, dejaAnnonces, avanceM) {
    var marge = (avanceM === undefined ? 150 : avanceM) / 1000;
    var candidat = null;
    for (var i = 0; i < (reperes || []).length; i++) {
      var r = reperes[i];
      if (dejaAnnonces && dejaAnnonces[r.id]) continue;
      var reste = r.km - distance;
      if (reste >= -0.02 && reste <= marge) {
        if (!candidat || r.km < candidat.km) candidat = r;
      }
    }
    return candidat;
  }

  var api = {
    impartiVersSecondes: impartiVersSecondes,
    heureVersSecondes: heureVersSecondes,
    secondesVersHeure: secondesVersHeure,
    duree: duree,
    horaires: horaires,
    prochainControle: prochainControle,
    normaliserSegments: normaliserSegments,
    tempsTheorique: tempsTheorique,
    distanceTheorique: distanceTheorique,
    ecart: ecart,
    vitesseConseillee: vitesseConseillee,
    moyenneAu: moyenneAu,
    haversine: haversine,
    cap: cap, nomDuCap: nomDuCap, versPlan: versPlan,
    ecartALaTrace: ecartALaTrace, cumulsTrace: cumulsTrace,
    consigneCourante: consigneCourante, cadrer: cadrer,
    pasGps: pasGps,
    repereAVenir: repereAVenir,
    parcours: parcours,
    FILTRE: FILTRE
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  racine.Calculs = api;
})(typeof self !== "undefined" ? self : this);
