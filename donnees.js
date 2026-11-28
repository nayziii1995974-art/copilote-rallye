/* Le rallye, tel que le roadbook le donne.
 *
 * Tout est modifiable depuis l'application : l'organisation publie des
 * correctifs jusqu'au dernier moment, et un temps imparti figé dans le code
 * serait un piège. Ce fichier n'est que le point de départ.
 */
(function (racine) {
  "use strict";

  var CH_ETAPE1 = [
    ["CH0",  "Départ Ciné Grand Sud",          null,   true],
    ["CH0A", "Entrée assistance A",            "0:07"],
    ["CH0B", "Sortie assistance A",            "0:30"],
    ["CH1",  "Départ ES1 Montée Panon 1",      "0:40"],
    ["CH2",  "Départ ES2 Tamarins 1",          "0:27"],
    ["CH2A", "Entrée regroupement 1",          "1:05"],
    ["CH2B", "Sortie regroupement 1",          "0:20"],
    ["CH2C", "Entrée assistance B",            "0:00"],
    ["CH2D", "Sortie assistance B",            "0:30"],
    ["CH3",  "Départ ES3 Montée Panon 2",      "0:42"],
    ["CH4",  "Départ ES4 Tamarins 2",          "0:27"],
    ["CH4A", "Entrée regroupement 2",          "1:05"],
    ["CH4B", "Sortie regroupement 2",          "0:20"],
    ["CH4C", "Entrée assistance C",            "0:00"],
    ["CH4D", "Sortie assistance C",            "0:30"],
    ["CH5",  "Départ ES5 Montée Panon 3",      "0:42"],
    ["CH6",  "Départ ES6 Tamarins 3",          "0:27"],
    ["CH6A", "Arrivée étape 1",                "1:05"]
  ];

  var CH_ETAPE2 = [
    ["CH6B", "Départ Ciné Grand Sud",          null,   true],
    ["CH6C", "Entrée assistance D",            "0:07"],
    ["CH6D", "Sortie assistance D",            "0:30"],
    ["CH7",  "Départ ES7 Notre-Dame de la Paix 1", "0:45"],
    ["CH7A", "Entrée regroupement 3",          "0:45"],
    ["CH7B", "Sortie regroupement 3",          "0:20"],
    ["CH7C", "Entrée assistance E",            "0:00"],
    ["CH7D", "Sortie assistance E",            "0:30"],
    ["CH8",  "Départ ES8 Notre-Dame de la Paix 2", "0:47"],
    ["CH8A", "Arrivée étape 2",                "0:45"]
  ];

  function versCh(ligne, etape) {
    return {
      id: ligne[0], nom: ligne[1], etape: etape,
      imparti: ligne[2] ? Calculs.impartiVersSecondes(ligne[2]) : 0,
      impartiTexte: ligne[2] || "",
      depart: !!ligne[3]
    };
  }

  var CH = CH_ETAPE1.map(function (l) { return versCh(l, 1); })
    .concat(CH_ETAPE2.map(function (l) { return versCh(l, 2); }));

  var ES = [
    {id: "ES1", nom: "Montée Panon 1",          distance: 9.35,  etape: 1},
    {id: "ES2", nom: "Tamarins 1",              distance: 13.40, etape: 1},
    {id: "ES3", nom: "Montée Panon 2",          distance: 9.35,  etape: 1},
    {id: "ES4", nom: "Tamarins 2",              distance: 13.40, etape: 1},
    {id: "ES5", nom: "Montée Panon 3",          distance: 9.35,  etape: 1},
    {id: "ES6", nom: "Tamarins 3",              distance: 13.40, etape: 1},
    {id: "ES7", nom: "Notre-Dame de la Paix 1", distance: 14.70, etape: 2},
    {id: "ES8", nom: "Notre-Dame de la Paix 2", distance: 14.70, etape: 2}
  ];

  // Repères du roadbook. Les plots des Tamarins reviennent sur les trois
  // passages, la chicane de Notre-Dame sur les deux.
  var PLOTS_TAMARINS = [0.3, 1.5, 1.7, 2.1, 2.4, 2.5, 3.2, 3.6, 4.9, 5.8, 7.4];
  var CHICANES_NDP = [2.70, 11.45];

  var REPERES = [];
  ["ES2", "ES4", "ES6"].forEach(function (es) {
    PLOTS_TAMARINS.forEach(function (km, i) {
      REPERES.push({id: es + "-plot" + i, es: es, km: km,
                    texte: "Plots K5C — ne pas couper"});
    });
  });
  ["ES7", "ES8"].forEach(function (es) {
    CHICANES_NDP.forEach(function (km, i) {
      REPERES.push({id: es + "-chicane" + i, es: es, km: km, texte: "Chicane"});
    });
  });

  racine.Donnees = {
    // Affichée dans Réglages. Sans numéro visible, impossible de savoir si
    // le téléphone tourne sur la version corrigée ou sur celle d'avant :
    // un service worker sert son cache sans rien dire.
    version: "6",
    rallye: "Rallye National BMW-ADA — Rallye Lé Bel",
    dates: "5 et 6 décembre 2026 · La Réunion",
    CH: CH, ES: ES, REPERES: REPERES,
    // Le roadbook annonce 8:00, le règlement 7:30. L'écart est signalé dans
    // l'application plutôt que tranché ici : trente minutes d'erreur au
    // départ, c'est l'étape entière qui est fausse.
    departConflit: {
      ch: "CH6B",
      message: "Roadbook : 8:00. Règlement : 7:30. Faire confirmer au " +
               "briefing avant de saisir — trente minutes d'écart faussent " +
               "toute l'étape."
    }
  };
})(typeof self !== "undefined" ? self : this);
