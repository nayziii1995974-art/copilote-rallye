/* Mode répétition : rouler une ES sans sortir la voiture.
 *
 * On ne découvre pas un outil de régularité le matin du rallye. Ce module
 * remplace le GPS par une voiture imaginaire dont on règle la vitesse à la
 * main : on peut donc répéter un top départ, voir l'écart se creuser,
 * entendre les plots des Tamarins arriver, et s'apercevoir d'un réglage
 * oublié la veille plutôt qu'au départ.
 *
 * Il ne se charge QUE si l'adresse contient « ?simulation ». Rien de ceci
 * n'existe pendant le rallye.
 */
(function () {
  "use strict";

  // Départ au Ciné Grand Sud, comme le vrai rallye : la répétition
  // commence donc par la première liaison, et non au milieu d'une spéciale.
  // « ?simulation=panon » part du pied de la Montée Panon.
  var DEPARTS = {
    cine: [-21.3058294, 55.4254916],
    panon: [-21.122277, 55.268291],
    tamarins: [-21.101493, 55.308004],
    ndp: [-21.235392, 55.580801]
  };
  var ou = (/simulation=(\w+)/.exec(location.search) || [])[1];
  var depart = DEPARTS[ou] || DEPARTS.cine;
  var lat = depart[0], lon = depart[1];
  var parcouruM = 0, vitesseKmh = 50, roule = false, t = Date.now();
  var rappel = null;

  // On remplace le GPS avant que l'application ne le demande.
  //
  // `navigator.geolocation = …` ne suffit pas : c'est un accesseur en
  // lecture seule du prototype, et l'affectation échoue — en silence hors
  // mode strict, par une exception ici. L'application utiliserait alors le
  // vrai GPS, demanderait la permission, et la répétition deviendrait un
  // relevé de position réelle dans le salon.
  var fauxGps = {
    watchPosition: function (succes) { rappel = succes; return 1; },
    clearWatch: function () { rappel = null; },
    getCurrentPosition: function (succes) { succes(position()); }
  };
  try {
    Object.defineProperty(navigator, "geolocation",
                          {value: fauxGps, configurable: true, writable: true});
  } catch (e) {
    try { navigator.geolocation = fauxGps; } catch (e2) {
      window.addEventListener("load", function () {
        var a = document.createElement("div");
        a.className = "avis grave";
        a.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:90;margin:0";
        a.textContent = "Mode répétition indisponible sur ce navigateur : le "
          + "GPS réel n'a pas pu être remplacé. Retirez « ?simulation ».";
        document.body.appendChild(a);
      });
      return;
    }
  }

  function position() {
    return {
      coords: {
        latitude: lat - parcouruM / 111195, longitude: lon,
        accuracy: 5, speed: roule ? vitesseKmh / 3.6 : 0,
        altitude: null, altitudeAccuracy: null, heading: null
      },
      timestamp: t
    };
  }

  setInterval(function () {
    t += 1000;
    if (roule) parcouruM += vitesseKmh / 3.6;
    if (rappel) rappel(position());
    var e = document.getElementById("sim-km");
    if (e) e.textContent = (parcouruM / 1000).toFixed(2).replace(".", ",");
  }, 1000);

  window.addEventListener("load", function () {
    var barre = document.createElement("div");
    barre.style.cssText =
      "position:fixed;left:0;right:0;bottom:calc(62px + env(safe-area-inset-bottom,0px));" +
      "z-index:55;background:#2a1a08;border-top:2px solid #f0a32a;padding:9px 12px;" +
      "display:flex;gap:10px;align-items:center;font-size:13px;color:#f3cb84";
    barre.innerHTML =
      '<b style="color:#f0a32a;letter-spacing:.05em">RÉPÉTITION</b>' +
      '<button id="sim-roule" style="min-height:38px;padding:6px 14px;border-radius:8px;' +
      'border:1px solid #f0a32a;background:#f0a32a;color:#1f1403;font:inherit;' +
      'font-weight:700">Rouler</button>' +
      '<input id="sim-vitesse" type="range" min="0" max="110" value="50" ' +
      'style="flex:1;min-height:38px;accent-color:#f0a32a">' +
      '<span style="min-width:112px;text-align:right;font-variant-numeric:tabular-nums">' +
      '<b id="sim-v">50</b> km/h · <b id="sim-km">0,00</b> km</span>';
    document.body.appendChild(barre);

    var bouton = document.getElementById("sim-roule");
    bouton.addEventListener("click", function () {
      roule = !roule;
      bouton.textContent = roule ? "Arrêter" : "Rouler";
      bouton.style.background = roule ? "#28d17c" : "#f0a32a";
    });
    var curseur = document.getElementById("sim-vitesse");
    curseur.addEventListener("input", function () {
      vitesseKmh = +curseur.value;
      document.getElementById("sim-v").textContent = vitesseKmh;
    });
    // De quoi ne pas masquer les onglets.
    document.querySelector("main").style.paddingBottom = "130px";
  });
})();
