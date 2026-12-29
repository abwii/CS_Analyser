# CS_Analyser

![CI](https://github.com/abwii/CS_Analyser/actions/workflows/ci.yml/badge.svg)
![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Go](https://img.shields.io/badge/Go-1.26-00ADD8?logo=go&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-000000?logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)

Plateforme distribuée d'analyse de démos Counter-Strike 2. Ce projet exploite une architecture microservices pour ingérer, traiter et restituer des données tactiques complexes issues de fichiers `.dem`.

## Architecture technique

* **Frontend :** React 18, React Router, Tailwind CSS
* **Backend API :** Go (`net/http`), REST, WebSockets (veto de cartes en temps réel)
* **Data Processing :** Rust (tokio), `demoparser2`
* **Infrastructure :** Docker Compose (environnement local, VersityGW/ElasticMQ en remplacement de S3/SQS) ; Terraform (`/infra/terraform`) pour un environnement AWS réel (S3, SQS, RDS, IAM) — code prêt, à appliquer manuellement (crée de vraies ressources facturées)
* **Bases de données :** PostgreSQL (métadonnées, statistiques, télémétrie spatiale)
* **Cache :** Redis

> Le backend expose une API **REST** (pas de GraphQL) et toutes les données persistantes transitent par **PostgreSQL** (pas de ClickHouse à ce jour). Ces deux technologies font partie de la [Roadmap](#roadmap) mais ne sont pas encore implémentées.

## Pipeline de données

```mermaid
flowchart LR
    Web["Frontend React"] -- "Upload démo (.dem)" --> API["API Go (REST)"]
    API -- "PutObject" --> S3[("S3 / VersityGW")]
    API -- "SendMessage" --> SQS[("SQS / ElasticMQ")]
    SQS -- "Poll" --> Worker["Worker Rust"]
    Worker -- "GetObject" --> S3
    Worker -- "Parse (demoparser2)\n+ calcul stats HLTV 2.0" --> PG[("PostgreSQL")]
    Worker -- "Invalidation cache\n+ Publish (demo-processed)" --> Redis[("Redis")]
    API -- "Query" --> PG
    API -- "Cache" --> Redis
    Redis -- "Subscribe" --> API
    API -- "SSE (demos/events)" --> Web
    Web -- "REST + WebSocket (veto)" --> API
```

## Fonctionnalités principales

* **Accueil guidé :** trois entrées (améliorer son jeu, faire progresser son équipe, préparer un adversaire) et les premiers pas à suivre jusqu'à la première analyse. Chaque statistique dit ce qu'elle mesure et ce qu'est une bonne valeur. Un administrateur peut montrer une équipe en exemple : toute personne connectée la consulte, avec ses démos et ses adversaires, sans rien pouvoir y changer.
* **Page d'un match :** score par mi-temps, déroulé des rounds avec les achats et la courbe d'équipement, moments où le match a basculé, et tableau des scores. Chaque round ouvre son replay.
* **Récent contre ancien :** les derniers matchs ou une période se choisissent en haut des pages d'équipe. Le scouting et le dossier signalent les matchs joués sans 2 joueurs actuels ou plus, et listent ce que l'équipe fait différemment depuis peu, seulement quand le hasard ne l'explique pas.
* **Compétitions et saisons :** chaque match se range dans une saison, à l'envoi de la démo ou en préparant le match. Un seul choix en haut des pages d'équipe limite tous les chiffres à cette saison, et son bilan réunit résultats, cartes jouées et progression.
* **Interface :** thème clair ou sombre, utilisable au clavier et sur téléphone. Chaque couleur a un seul sens (T, CT, gagné ou choisi, perdu ou banni, à surveiller), et un mot ou un signe la double toujours. Les pages d'une équipe partagent les mêmes onglets, et l'accueil montre le prochain match et les notes à revoir.
* **Ingestion asynchrone :** upload de démos via l'API, traitement en file de messages SQS par un worker Rust scalable, avec notification temps réel (SSE) du frontend à la fin du traitement. Plusieurs démos s'envoient à la fois, par morceaux compressés dans le navigateur : une coupure ne fait perdre que le morceau en cours, et la vitesse et le temps restant sont affichés. Un doublon est reconnu à l'empreinte de la démo, et la raison d'un échec est affichée. La date et le type du match (officiel, scrim ou matchmaking) sont modifiables et filtrent les stats d'équipe. Une démo déjà traitée peut être recalculée ou supprimée depuis la page des démos. Le fichier d'origine peut s'effacer après une durée réglable (`DEMO_RETENTION_DAYS`) : les statistiques et le replay restent, et renvoyer la démo permet de la recalculer. L'administration affiche la place occupée.
* **Moteur statistique :** calcul du rating HLTV 2.0 (KPR, DPR, KAST, Impact, ADR) côté Rust à partir des événements extraits de la démo. Seuls les rounds qui comptent dans le score sont retenus : échauffement, knife et rounds annulés par un restart sont ignorés.
* **Habitudes de jeu :** verdicts (bonnes et mauvaises habitudes) issus de règles métier à seuils explicites, par match et sur les 20 derniers, avec un rapport rédigé à partir de ces verdicts. Ils couvrent les duels, la survie, les positions, les flashs, les dégâts de grenades, les grenades perdues à la mort, les achats en décalage avec l'équipe et l'arrêt avant de tirer au fusil. Ce dernier n'est jugé qu'à partir de 150 rafales, et seulement sur les démos assez précises. Un clic sur un verdict ouvre les rounds concernés.
* **Armes :** duels gagnés et perdus, kills et tirs à la tête d'un joueur par arme et par distance, comparés à ses coéquipiers et à ses matchs précédents. Rien n'est conclu sous 20 duels, et les duels perdus se revoient en un clic.
* **Lecture d'attaque :** le replay s'arrête à 20 secondes, le joueur dit où finira l'attaque, puis regarde la suite. Une série de 10 rounds se fait en moins de 5 minutes, sur téléphone aussi, et le score se compare à celui de l'application.
* **Praccs :** date, adversaire, carte et objectif. Chacun dit s'il vient en un clic, le programme se remplit depuis la séance proposée et les strats à revoir, et la démo du scrim dit ensuite quelles strats ont été jouées et si l'objectif a bougé.
* **Envoi automatique :** un petit programme surveille un dossier de l'ordinateur et envoie chaque nouvelle démo à l'équipe choisie. Il se connecte avec un code qui ne permet que l'envoi, et que l'on révoque depuis la page des démos.
* **Données personnelles :** chaque joueur télécharge ses données ou les efface depuis son profil. Un numéro le remplace dans les matchs des autres, dont les statistiques ne changent pas, et dans les démos envoyées plus tard.
* **Messages sur Discord :** le capitaine colle l'adresse d'un webhook sur la page de l'équipe et choisit ce qui est envoyé : le résumé d'un match traité, le rappel la veille d'un match, les notes à revoir le lundi. L'adresse n'est jamais réaffichée, et une panne de Discord ne bloque rien.
* **Jeu collectif :** 5 contre 4 et 4 contre 5, trades (délai et distance entre coéquipiers), retakes, après-plant et clutchs par site, pistols et conversion, ecos, résultats par carte, côté et strat. La page de l'équipe en tire trois forces et trois faiblesses, comparées à ce que les équipes obtiennent d'habitude, avec leurs rounds.
* **Entraînement :** courbe de chaque statistique match après match, officiels et entraînements à part, en disant si l'écart est réel ou si la chance peut l'expliquer. Un objectif par joueur ou par équipe, avec une échéance, se mesure sur les matchs joués depuis. Une séance prête à imprimer part des faiblesses de l'équipe, d'une habitude à changer par joueur et des débuts de round du prochain adversaire.
* **Détail des rounds :** vainqueur, raison de fin, site et moment du plant, équipement et type d'achat de chaque équipe (pistol, eco, force ou full), consultables par l'API.
* **Utilitaire :** chaque smoke, flash, HE et molotov avec son lanceur, son point de lancer, sa zone d'impact, les dégâts infligés et les joueurs aveuglés, consultables par round dans l'API.
* **Français et anglais :** le site suit la langue du navigateur, et chacun peut en changer en bas de page. Le vocabulaire du jeu (smoke, retake, full buy) reste tel que les joueurs le disent. Les messages Discord, le fichier d'entraînement et les notes des équipes ne sont pas traduits.
* **Espaces d'équipe :** chaque équipe ne voit que ses démos et ses adversaires. Un capitaine invite ses joueurs par un lien et une connexion Steam ; capitaine et coach gèrent, un joueur consulte. Le profil d'un joueur est privé par défaut, et lui seul peut le rendre public. La recherche se fait par pseudo.
* **Équipes :** rattachement des démos aux équipes (détection par roster ou tag manuel) et tableau de bord coach : bilan, moyennes, résultats par carte et comparaison entre joueurs.
* **Scouting adverse :** page de pré-match par équipe : probabilité de pick estimée par carte, cartes évitées, comparaison avec sa propre équipe et joueurs à surveiller. Les démos ne contiennent pas les vetos : ces estimations viennent des cartes jouées et gagnées.
* **Dossier adverse :** une page imprimable par carte : sites attaqués et heures d'entrée et de plant par type d'achat, positions de départ, rotations, grenades répétées au même endroit et au même moment, rôle de chaque joueur. Chaque chiffre indique son échantillon et ouvre la liste de ses rounds, et rien n'est conclu sous 5 rounds.
* **Préparation de match :** un assistant suit chaque match étape par étape, du roster adverse au débrief, et dit ce qui manque et pourquoi. Il propose un plan de veto en croisant les résultats des deux équipes, garde au plus trois consignes par côté, puis compare ce que l'adversaire fait d'habitude à ce qu'il a joué.
* **Replay 2D :** chaque round se rejoue sur le radar (8 positions par seconde, regard, vie, arme, grenades avec leur trajectoire et leur durée, bombe), avec vitesse réglable, passage d'un round à l'autre et lien direct vers un instant. Les listes de rounds des autres pages y mènent. Les maps à deux étages (Nuke, Vertigo, Train) ont un radar par étage. Si une image de radar manque, la carte est dessinée à partir des endroits où les joueurs sont passés. Les démos traitées avant cette fonction doivent être relancées avec "Reprocess".
* **Rounds superposés :** toute liste de rounds (dossier, scouting, ouvertures, groupe de rounds, match) s'ouvre sur une carte unique où jusqu'à 40 rounds se jouent en même temps, avec les grenades de chacun. Une couleur et un numéro par joueur, ou la densité quand les points se couvrent. Un clic sur un point ouvre le replay de son round au même instant.
* **Review de démo :** des notes liées à un instant du replay, pour un joueur ou toute l'équipe, avec des flèches et des zones dessinées sur le radar. L'application propose les moments clés (clutch, avantage perdu, mort non tradée à côté d'un coéquipier, teamflash). La page "Review" donne à chaque joueur sa liste à revoir, avec un statut (à revoir, vu, corrigé), et chaque note ouvre le replay au bon instant. Seule l'équipe qui a écrit une note la voit.
* **Book de strats :** les strats de l'équipe par carte et par côté, avec le rôle, la zone, les grenades et les temps de chaque joueur. Un round du replay devient une strat en deux clics, positions et grenades remplies. Un book de départ apporte 5 plans classiques pour chacune des 7 maps actives, à modifier. Chaque joueur a sa fiche imprimable "ce que je dois faire". Chaque adversaire a son propre book, séparé et lisible par l'équipe seulement.
* **Reconnaissance des strats :** pendant le replay, l'application compare le début du round (zones occupées, grenades, duels) aux strats du book, après 10, 20, 30 et 60 secondes. Elle montre les 3 plus proches avec leur confiance et les raisons, et affiche "Unknown strat" plutôt que de deviner. Un clic confirme ou corrige : les rounds confirmés servent d'exemples aux suivants, et le taux d'erreur mesuré sur eux est affiché dans le book. Rien n'est stocké : un changement du book vaut aussitôt pour toutes les démos.
* **Explorateur d'ouvertures :** pour une équipe et une carte, ce qu'elle fait étape par étape (départ, espace pris, puis site ou rotation), avec la fréquence, le taux de victoire et les rounds à regarder. Filtres : côté, achat, adversaire, derniers matchs, score, round gagné ou perdu avant. Les débuts de round qui se ressemblent sont regroupés : on nomme un groupe et il entre dans le book adverse, où l'on note la réponse à y apporter.
* **Carte des duels :** les kills et les morts d'une équipe sur le radar, avec le trait vers l'adversaire. Filtres : joueur, côté, arme, premier duel du round. Une vue montre la part de duels gagnés à chaque endroit, une autre les postes tenus à l'AWP et d'où elle tue. Un clic sur un duel ouvre le replay 5 secondes avant.
* **Bibliothèque de grenades :** pour chaque carte, les endroits où tombent les grenades d'une équipe, ou de toutes les démos visibles, avec d'où elles sont lancées, par qui, combien de fois et comment (debout, en courant, en sautant, clic gauche, droit ou les deux). Les lancers qui font la même grenade sont regroupés. Une commande de console à copier place le joueur au bon endroit avec le bon angle sur un serveur local. Une grenade s'ajoute au carnet de l'équipe, puis à un rôle d'une strat.
* **Répéter une strat :** un fichier de configuration par strat, à poser dans le dossier `cfg` du jeu. Il règle le serveur local pour l'entraînement, et chacun tape la commande de son rôle : une touche le place au départ, une autre par grenade le met au bon endroit, avec le bon angle et la grenade en main. La fiche de la strat donne le mode d'emploi et les touches.
* **Profilage spatial :** analyse de la télémétrie 3D (X, Y, Z) échantillonnée toutes les 2 secondes, de la fin du freeze time à la fin du round et tant que le joueur est en vie, avec le nom de zone donné par le jeu, pour déterminer les zones occupées par chaque joueur et repérer les positions trop répétitives. Restitution sur le radar réel de la carte (celui du jeu, ou une image uploadée et calibrée par un admin), en points individuels ou en heatmap de densité, avec un filtre par carte, par côté (T ou CT) et par moment du round.
* **Images des cartes :** l'API récupère elle-même les radars du jeu, leur calibration, l'étage inférieur et une photo de chaque carte, pour les cartes de compétition, celles ajoutées par un admin et celles des démos. Elle vérifie une fois par jour s'ils ont changé. Un radar uploadé ou calibré par un admin reste prioritaire. Source : [cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons). Ces images appartiennent à Valve et ne sont pas dans ce dépôt.
* **Veto en direct :** système de sélection/bannissement de cartes en temps réel via WebSocket, pour les formats BO1 (un ban chacun, 1-2-2-1 ou 2-3-1 selon la compétition) et BO3, créé par un simple lien à partager, sans compte. Un halo rouge ou vert dit s'il faut bannir ou choisir, toutes les étapes restent visibles, et chaque choix se confirme.
* **Intégrations externes :** connexion Steam (OpenID), agrégation des statistiques FACEIT par carte, et import direct de la démo d'un match FACEIT récent dans le pipeline de traitement quand FACEIT expose son URL (rare en matchmaking standard).
* **Administration :** gestion des utilisateurs, des cartes compétitives, de toutes les équipes, du partage des démos entre elles, et supervision de la file de traitement.

## Roadmap

Fonctionnalités et choix techniques envisagés pour la suite :

* **GraphQL** : couche de requêtage pour les vues imbriquées une fois leur modèle de données stabilisé.
* **ClickHouse** : stockage des séries temporelles si le volume de télémétrie spatiale le justifie.

Le détail du découpage en tickets est suivi dans les [Issues](https://github.com/abwii/CS_Analyser/issues) du dépôt.

## Structure du monorepo

* `/apps/web` : Application client (React)
* `/apps/api` : Serveur d'interface et de gestion de sessions (Go)
* `/apps/parser` : Service de déconstruction des binaires de jeu (Rust)
* `/infra/terraform` : Infrastructure as Code pour un environnement AWS réel (S3, SQS, RDS, IAM)

## Prérequis

* Docker et Docker Compose
* Go 1.26+
* Rust (cargo)
* [protoc 23.4](https://github.com/protocolbuffers/protobuf/releases/tag/v23.4), comme dans la CI : le parser ne compile pas avec une version trop ancienne (celle de Debian 12) ou trop récente (35.1). Si une autre version est installée, donner le chemin de la 23.4 dans la variable d'environnement `PROTOC`
* Node.js 20+

## Installation locale

1. Cloner le dépôt.
2. Copier les fichiers d'environnement : `cp apps/api/.env.example apps/api/.env`, `cp apps/parser/.env.example apps/parser/.env`, `cp apps/web/.env.example apps/web/.env`
3. Démarrer les services d'infrastructure (PostgreSQL, SQS local, Redis, stockage S3 local) via Docker : `docker compose up -d`
4. Renseigner `ADMIN_EMAIL` et `ADMIN_PASSWORD` (12 caractères minimum) dans `apps/api/.env` : l'API crée ce premier compte administrateur au démarrage, tant que la base n'en contient aucun.
5. Lancer l'API Go : `cd apps/api && go run main.go`
6. Lancer le worker Rust : `cd apps/parser && cargo run --release`
7. Lancer le frontend : `cd apps/web && npm install && npm run dev`

## Tests

* **Parser :** `cargo test` dans `apps/parser`.
* **API :** `go test ./...` dans `apps/api`. Les tests qui demandent une base ne tournent que si `TEST_DATABASE_URL` est définie.
* **Site :** `npm run test --workspace web`.
* **Dans un vrai navigateur :** `npm run test:browser --workspace web`, avec Go, Chrome et les conteneurs de `docker compose up -d`. Les tests créent leur propre base (`cs_analyser_e2e`), des équipes et des matchs inventés, puis mesurent chaque page sur un écran de téléphone et sur un ordinateur. Une page ajoutée au site doit être ajoutée à la liste de `e2e/routes.ts`.

## Textes du site

Le code contient les textes en anglais, passés à `tr()` (ou `trCount()` quand un nombre décide du pluriel). Leur traduction se trouve dans `apps/web/src/locales/fr.ts` : un texte sans traduction empêche la compilation. Les messages qui viennent de l'API sont traduits dans `frServer.ts`, et les plans classiques du livre de strats dans `apps/api/internal/strats/starter.fr.json`. Un test ouvre chaque page dans un navigateur et échoue si un texte n'est pas passé par le dictionnaire.

## Déploiement en production

`docker-compose.prod.yml` fait tourner toute la plateforme sur une seule machine : site et API derrière Caddy (HTTPS automatique), worker, PostgreSQL, Redis, file de messages et stockage des démos. Seuls les ports 80 et 443 sont exposés.

1. Faire pointer le DNS du domaine vers la machine et ouvrir les ports 80 et 443.
2. Copier la configuration, puis renseigner toutes les valeurs, dont celles affichées sur la page légale (`/legal`) : `cp .env.production.example .env.production`
3. Construire et démarrer : `docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build`
4. Vérifier : `curl https://<domaine>/api/health`

À sauvegarder régulièrement : les volumes `postgres_data` et `s3_data`. Exemple pour la base :

```
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres pg_dump -U cs_analyser cs_analyser | gzip > sauvegarde.sql.gz
```

### Surveillance

La page d'administration montre si le worker tourne, les démos en attente, le temps de traitement, les derniers échecs avec leur raison et les requêtes les plus lentes. Avec `ALERT_WEBHOOK_URL`, un salon Discord est prévenu en moins de 10 minutes quand le worker s'arrête, quand les démos n'avancent plus ou quand beaucoup échouent, puis quand tout est rentré dans l'ordre.

C'est l'API qui surveille : si elle s'arrête elle aussi, personne n'est prévenu. Un service extérieur peut appeler `/api/health` pour couvrir ce cas.

## Envoi automatique des démos

`folder-sender` surveille un dossier et envoie les démos qui y arrivent (`.dem`, `.dem.zst`, `.dem.gz`, `.dem.7z`, ou un `.zip` qui ne contient qu'une démo). Les autres fichiers du dossier ne sont jamais envoyés.

1. Télécharger le programme depuis les [releases](https://github.com/abwii/CS_Analyser/releases), ou le construire : `cd apps/api && go build ./cmd/folder-sender`
2. Créer un code de connexion sur la page des démos, dans « Send a folder automatically ».
3. Lancer le programme, coller le code et donner le dossier. `folder-sender -setup` change ces réponses.

Une coupure ou un redémarrage reprend l'envoi là où il s'était arrêté. Les programmes sont ajoutés à chaque release publiée par `.github/workflows/release.yml`.

## Documentation de l'API

Le contrat complet de l'API Go (toutes les routes, leurs schémas de requête/réponse et les scopes d'authentification requis) est décrit dans [`apps/api/openapi.yaml`](apps/api/openapi.yaml) (OpenAPI 3.0). Il peut être visualisé avec n'importe quel outil compatible, par exemple :

```
npx @redocly/cli build-docs apps/api/openapi.yaml -o apps/api/openapi.html
```

## Licence

Distribué sous licence [MIT](LICENSE).

## Auteurs

Wassim Bacha
