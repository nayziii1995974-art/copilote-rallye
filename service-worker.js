/* Le cache qui rend l'application utilisable sans réseau.
 *
 * Sur une spéciale il n'y a pas de réseau, et dans les Hauts il n'y en a
 * souvent pas non plus. Tout est donc mis en cache au premier chargement,
 * et servi depuis le cache ensuite — le réseau n'est qu'un moyen de se
 * mettre à jour, jamais une condition pour démarrer.
 *
 * Changer VERSION à chaque modification : sans cela, un iPhone qui a déjà
 * ouvert l'application garderait l'ancienne, et la correction publiée la
 * veille du rallye ne lui parviendrait jamais.
 */
var VERSION = "copilote-v4";
var FICHIERS = [
  "./", "./index.html", "./style.css",
  "./calculs.js", "./donnees.js", "./app.js", "./simulation.js",
  "./manifest.json", "./icone-192.png", "./icone-512.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(VERSION)
      .then(function (c) { return c.addAll(FICHIERS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (noms) {
      return Promise.all(noms.filter(function (n) { return n !== VERSION; })
        .map(function (n) { return caches.delete(n); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  e.respondWith(
    caches.match(e.request, {ignoreSearch: true}).then(function (reponse) {
      if (reponse) {
        // Servi depuis le cache, puis rafraîchi en arrière-plan si le réseau
        // est là. L'utilisateur n'attend jamais le réseau.
        fetch(e.request).then(function (frais) {
          if (frais && frais.ok) {
            caches.open(VERSION).then(function (c) { c.put(e.request, frais); });
          }
        }).catch(function () {});
        return reponse;
      }
      return fetch(e.request).catch(function () {
        return caches.match("./index.html");
      });
    })
  );
});
