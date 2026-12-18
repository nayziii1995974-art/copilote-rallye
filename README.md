# Copilote — Rallye Lé Bel

Application pour le siège droit en catégorie **VMRS (régularité)**.
Rallye National BMW-ADA « Rallye Lé Bel », La Réunion, **5 et 6 décembre 2026**.

Horaires des contrôles, régularité, tripmaster et repères. Hors-ligne,
sans compte, sans aucune requête réseau sortante.

---

## Ce que l'application fait

**Horaire.** Vous saisissez l'heure de départ de *votre* équipage. Chaque CH
affiche son heure idéale et un compte à rebours, avec un signal à cinq
minutes et à une minute. Les heures cascadent sur les **pointages réels**, pas
sur les heures idéales : trois minutes perdues au CH0A décalent le CH0B de
trois minutes, et pas davantage. Chaque heure dit si elle est **ferme** (le CH
précédent est pointé) ou **prévisionnelle**. Tous les temps impartis sont
modifiables, l'organisation publiant des correctifs jusqu'au dernier moment.

**Parcours.** La journée dans l'ordre où on la roule, et non dans l'ordre
du roadbook : contrôle, liaison, spéciale, assistance, contrôle. Chaque
étape se lit d'un trait, avec son heure à droite, ce qui est déjà fait en
grisé et l'endroit où l'on se trouve en vert. Les liaisons se déplient sur
leur feuille de route complète, les spéciales sur leurs repères. En tête :
le total des spéciales, le total des liaisons et l'amplitude horaire de la
journée.

**Régularité.** Top départ, puis un seul chiffre domine l'écran : l'écart en
secondes, vert sous une seconde, ambre sous trois, rouge au-delà. En dessous :
distance réelle et théorique, temps écoulé, vitesse, et la vitesse à tenir sur
le prochain kilomètre pour effacer l'écart. La moyenne peut changer en cours
d'ES ; le temps théorique s'intègre alors segment par segment.

**Carte.** Le tracé des trois spéciales, relevé sur la carte My Maps de
l'organisation, avec votre position dessus et votre écart à la route. Pas de
fond de rue : il faudrait des tuiles, donc du réseau ou des dizaines de
mégaoctets, et le roadbook papier reste de toute façon la référence sur une
liaison. Ce que l'application apporte, c'est ce que le papier ne dit pas —
êtes-vous encore sur la route repérée, et à quelle distance est le point
suivant.

**Tripmaster.** Total et partiel au dixième de 10 m, avec étalonnage sur une
distance connue du roadbook.

**Repères.** Les plots des Tamarins et les chicanes de Notre-Dame sont
pré-remplis. Bandeau rouge, bip et vibration 150 m avant. Un repère annoncé ne
se répète pas. Un bouton pose un repère au kilomètre courant pendant les
reconnaissances.

## Ce que la carte de l'organisation apporte — et ce qu'elle ne dit pas

La carte My Maps donne les **trois tracés complets** (1 800 points), les
départs et arrivées de spéciale, les parcs d'assistance, de regroupement et
fermé, et les **deux chicanes en coordonnées exactes**.

Le recoupement avec le roadbook est bon, à une exception près :

| | Carte | Roadbook | Écart |
|---|---|---|---|
| Montée Panon | 9,44 km | 9,35 km | +92 m |
| Tamarins | 13,40 km | 13,40 km | +5 m |
| Notre-Dame | 14,65 km | 14,70 km | −46 m |
| 1ʳᵉ chicane | 2,69 km | 2,70 km | +10 m |
| **2ᵉ chicane** | **11,68 km** | **11,45 km** | **+230 m** |

Les 230 mètres de la seconde chicane ne sont pas tranchés : l'annonce se
déclenche sur la **position**, pas sur le compteur. Une coordonnée ne dérive
pas, un odomètre si.

**Les liaisons, elles, ont été calculées.** La carte porte les points, pas
les routes entre eux : les neuf itinéraires distincts ont donc été calculés
par OSRM sur OpenStreetMap, entre ces points, puis figés dans
`liaisons.js` — l'application ne demande rien au réseau.

Chacun vient avec sa feuille de route en français : « À droite sur Rue
Emilien Adam de Villiers, dans 60 m », puis la consigne suivante. Les
carrefours apparaissent en orange sur la carte.

**Le recoupement qui les valide.** La durée calculée de chaque liaison tient
dans le temps imparti par le roadbook — sur les neuf, avec quatre à
vingt-sept minutes de marge. Un itinéraire vers un mauvais parc d'assistance
ne tomberait pas juste neuf fois de suite.

| Liaison | Calculé | Roadbook | Marge |
|---|---|---|---|
| Ciné Grand Sud → assistance | 2,0 km / 3 min | 7 min | 4 min |
| assistance → Montée Panon | 34,2 km / 30 min | 40 min | 10 min |
| Panon → Tamarins | 3,5 km / 5 min | 27 min | 22 min |
| Tamarins → regroupement | 37,4 km / 40 min | 65 min | 25 min |
| regroupement → assistance | 0,3 km | 0 min | même site |
| Tamarins → Ciné Grand Sud | 35,9 km / 38 min | 65 min | 27 min |
| assistance → Notre-Dame | 26,3 km / 34 min | 45 min | 11 min |
| Notre-Dame → regroupement | 21,7 km / 21 min | 45 min | 24 min |
| Notre-Dame → Ciné Grand Sud | 20,2 km / 19 min | 45 min | 26 min |

**Les consignes se feuillettent.** Le suivi affiche celle qui vient, mais
deux flèches permettent de parcourir la liste entière, en avant comme en
arrière, et la feuille de route complète s'ouvre d'un bouton : toucher une
ligne y revient. Une consigne laissée derrière soi le dit — « passée,
130 m en arrière » —, la carte entoure de vert le carrefour qu'on est en
train de lire, et un bouton bien visible rend la main au suivi. La lecture
à la main est un détour, jamais un mode : elle ne survit ni au changement
de liaison ni au redémarrage.

**Ce n'est pas le roadbook.** C'est le chemin le plus court sur la carte
routière, pas l'itinéraire prescrit. Les deux coïncident souvent, pas
toujours. En cas de désaccord, **le roadbook l'emporte** : il porte les
fermetures, les sens interdits du jour et les consignes de l'organisateur,
qu'OpenStreetMap ignore.

**Ciné Grand Sud** ne figure pas sur la carte de l'organisation, mais
OpenStreetMap le place à 101 m du « Parc fermé » qu'elle porte : c'est le
même site. Les quatre contrôles qui s'y tiennent — CH0, CH6B, CH6A, CH8A —
ont donc leur position.

## Ce qu'elle ne fait pas, et pourquoi

Elle **ne remplace pas le roadbook** et ne connaît pas le tracé. Elle ne sait
pas si vous êtes sur la bonne route.

Elle **ne corrige pas une mauvaise moyenne**. Si la moyenne saisie n'est pas
celle imposée, l'écart affiché est faux avec aplomb.

Le GPS **n'est pas un tripmaster mécanique**. Sous un pont, dans une ravine ou
sous les filaos, il perd en précision. Les points à plus de 25 m d'incertitude
sont écartés, l'arrêt ne compte pas, les sauts sont rejetés — mais il reste
une dérive, d'où l'étalonnage et les boutons de recalage.

---

## Avant le rallye — la liste qui compte

À faire **cette semaine**, pas le 5 au matin.

1. **Installer sur l'écran d'accueil** (voir plus bas) et ouvrir une fois en
   mode avion, pour vérifier que tout s'affiche sans réseau.
2. **Autoriser la position** : Réglages → Safari → Position → Autoriser. Sans
   HTTPS et sans cette autorisation, rien ne fonctionne.
3. **Étalonner.** Roulez une distance connue — une borne à l'autre sur une
   route droite — et saisissez la distance officielle. Un écart de 1 % sur
   14 km fait 140 m, donc une dizaine de secondes de faux.
4. **Répéter.** Ouvrez l'adresse suivie de `?simulation` : une voiture
   imaginaire dont vous réglez la vitesse. Lancez un top départ, voyez
   l'écart se creuser, entendez les plots arriver.
5. **Saisir les deux départs** et vérifier les temps impartis contre le
   roadbook remis au briefing.
6. **Exporter** depuis Réglages, et ranger le fichier ailleurs.

### Le point à faire confirmer au briefing

Le départ de l'étape 2 est donné à **8:00 par le roadbook** et à **7:30 par le
règlement**. L'application affiche l'avertissement et ne tranche pas : trente
minutes d'erreur faussent l'étape entière. Faites confirmer, puis saisissez.

---

## Installer sur l'iPhone

1. Ouvrir l'adresse **dans Safari** (ni Chrome, ni un lien depuis une autre
   application : seul Safari sait installer sur l'écran d'accueil).
2. Bouton **Partager** → **Sur l'écran d'accueil** → **Ajouter**.
3. Lancer depuis l'icône : l'application s'ouvre en plein écran, sans barre
   d'adresse.
4. Au premier lancement, accepter la demande de position.
5. **Vérifier en mode avion** que tout s'affiche encore.

L'écran reste allumé pendant une ES (Wake Lock, Safari 16.4 et au-delà). Le
voyant « Veille » en haut à droite le confirme. S'il reste gris, réglez
l'extinction automatique sur « Jamais » le temps du rallye.

---

## Mettre en ligne gratuitement, en HTTPS

La géolocalisation **exige HTTPS**. Trois voies, de la plus simple à la plus
durable.

### GitHub Pages — recommandé

Gratuit, HTTPS, et surtout **sans mot de passe** : c'est ce qui compte pour
une application installée sur l'écran d'accueil.

```bash
# Dépôt public, puis depuis ce dossier :
git remote add github https://github.com/VOTRECOMPTE/copilote-rallye.git
git push github main
```

Puis sur GitHub : **Settings → Pages → Source : Deploy from a branch →
`main` / `(root)` → Save**. L'adresse est
`https://VOTRECOMPTE.github.io/copilote-rallye/` au bout d'une minute.

### Netlify — par glisser-déposer

Sur [app.netlify.com/drop](https://app.netlify.com/drop), déposez le dossier.
Adresse HTTPS immédiate, sans compte pour un essai.

### Le serveur Axorun

```bash
rsync -az --exclude .git ./ vps:~/projets/copilote-rallye/
ssh vps 'PUBLIE=1 bash ~/projets/copilote-rallye/deploy/servir.sh'
```

L'application est alors sur l'adresse publique du serveur — celle du
fichier `~/.ssh/config`, qui n'a pas sa place dans un dépôt public.

**Le mot de passe du proxy, et comment il a été neutralisé.**

Le proxy demande un mot de passe HTTP, et l'application le redemandait à
chaque ouverture — insupportable sur un outil posé sur l'écran d'accueil.

La cause n'était pas le proxy mais le service worker : il servait la page
depuis le cache *puis rafraîchissait en arrière-plan*. Cette requête de fond
recevait un 401, et iOS affichait la demande d'identification. Le service
worker ne touche plus au réseau du tout : une fois installé, l'application
démarre sans une seule requête, donc sans mot de passe.

En contrepartie, une mise à jour demande un geste : le bouton **« Forcer la
mise à jour »** dans Réglages, qui vide le cache et recharge — là, le mot de
passe est demandé une fois. Pour un outil qui doit démarrer en trois
secondes au pied d'une spéciale, c'est le bon échange.

Le port 18000 est le **seul port publié** de la machine. L'occuper retire de
l'adresse publique ce qui s'y trouvait — ici l'espace comptable, replié sur
le tunnel 18002.

Pour rendre l'adresse publique à l'espace comptable après le rallye :

```bash
ssh vps 'tmux kill-session -t copilote-rallye'
ssh vps 'PUBLIE=1 bash ~/projets/espace-comptable/deploy/installer-sandbox.sh'
```

---

## Mettre à jour

Un service worker sert son cache tant que sa version ne change pas : un
iPhone qui a déjà ouvert l'application **garderait l'ancienne**, et une
correction publiée la veille ne lui parviendrait jamais.

À chaque modification, incrémenter **les deux** :

- `VERSION` dans `service-worker.js`
- `version` dans `donnees.js` (affichée dans Réglages)

Le numéro visible dans Réglages permet de vérifier ce qui tourne vraiment.
En cas de doute, le bouton **« Forcer la mise à jour »** vide le cache et
recharge.

---

## Tests

Ouvrir `tests.html`. **72 tests** sur les fonctions qui décident d'une
pénalité : lecture du roadbook, cascade des horaires, temps théorique sur
plusieurs moyennes, signe de l'écart, filtrage GPS, annonce des repères,
rythme de sauvegarde, et un roulage simulé de bout en bout.

Un test mérite d'être lu : avec **3 km à 60 puis 2 km à 40**, une moyenne
unique de 50 km/h donne le bon résultat *à l'arrivée* — et **36 secondes
d'avance imaginaire au km 3**, là où se placent les contrôles secrets. C'est
pour cela que le temps théorique s'intègre segment par segment.

---

## Fichiers

```
index.html         les cinq écrans
style.css          thème sombre, gros chiffres, onglets sous le pouce
calculs.js         les fonctions pures — tout ce qui décide d'une pénalité
donnees.js         le rallye : CH, ES, repères. Point de départ, modifiable
app.js             GPS, veille, son, persistance, affichage
simulation.js      mode répétition, chargé seulement avec « ?simulation »
service-worker.js  le cache qui rend l'application utilisable sans réseau
tests.html         les 72 tests
```

Aucune bibliothèque, aucun outil de construction, aucune requête sortante.
Les données vivent dans le `localStorage` du téléphone et nulle part ailleurs.
