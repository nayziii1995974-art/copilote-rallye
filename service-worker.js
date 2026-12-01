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
var VERSION = "copilote-v13";
var FICHIERS = [
  "./", "./index.html", "./style.css",
  "./calculs.js", "./parcours.js", "./liaisons.js", "./donnees.js", "./app.js", "./simulation.js",
  "./manifest.json", "./icone-192.png", "./icone-512.png"
];

/* L'installation force le réseau, fichier par fichier.
 *
 * `cache.addAll()` passe par le cache HTTP du navigateur. Celui-ci peut
 * détenir une copie d'il y a quelques minutes et la servir : la nouvelle
 * version du service worker s'installe alors avec les ANCIENS fichiers,
 * sans que rien ne le signale. C'est arrivé pendant la mise au point, et
 * ce serait bien pire la veille du rallye — une correction publiée, un
 * numéro de version qui change, et le téléphone qui garde l'ancien code.
 *
 * `cache: "reload"` impose un aller au réseau pour chaque fichier.
 */
self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      return Promise.all(FICHIERS.map(function (chemin) {
        return fetch(new Request(chemin, {cache: "reload"}))
          .then(function (reponse) {
            if (!reponse || !reponse.ok) {
              throw new Error("téléchargement refusé : " + chemin);
            }
            return c.put(chemin, reponse);
          });
      }));
    }).then(function () { return self.skipWaiting(); })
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

/* Cache SEUL. Aucune requête réseau tant que tout est en cache.
 *
 * La première version servait depuis le cache puis rafraîchissait en
 * arrière-plan. C'était élégant et c'était faux ici : derrière un proxy
 * protégé par mot de passe, cette requête de fond recevait un 401, et iOS
 * affichait la demande d'identification à CHAQUE ouverture — y compris sur
 * une application installée sur l'écran d'accueil, où elle est insupportable.
 *
 * Le rafraîchissement passe donc par un geste explicite : le bouton
 * « Forcer la mise à jour » dans Réglages, ou un changement de VERSION
 * ci-dessus suivi d'un rechargement avec réseau. Pour un outil qui doit
 * démarrer en trois secondes au pied d'une spéciale, c'est le bon échange.
 */
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url;
  try { url = new URL(e.request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    caches.match(e.request, {ignoreSearch: true}).then(function (reponse) {
      if (reponse) return reponse;
      // Adresse inconnue du cache — « ?simulation », un lien direct : on
      // rend la page d'accueil plutôt que d'aller sur le réseau.
      return caches.match("./index.html").then(function (repli) {
        return repli || fetch(e.request);
      });
    })
  );
});
