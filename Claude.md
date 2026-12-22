# HomeTools — PWA (front-end)

Application personnelle de gestion financière et d'archives documentaires.
Développeur unique : Michel. Utilisée depuis un Mac (MacBook Air M1, `airmike`) et des iPads.

Repos liés : backend AppleScript dans `../Backend`, proxy Flask dans `../hometools-proxy`. Chacun a son propre CLAUDE.md.

## Stack

- Vue 3 + TypeScript + Vite. Alias `@/` → `src/`, routeur en mode hash, base `/HomeTools/` en production.
- « PWA » = manifest + balises meta uniquement : **il n'y a pas de service worker**, donc aucun cache applicatif.
- Déployée sur GitHub Pages : `https://mikel-kel.github.io/HomeTools/`
- **Le repo est public** (GitHub Pages ne fonctionne plus en privé) → aucun secret dans le code ni dans le build.
  - Pas de `.env` versionné ; `.env.local` est ignoré (URL du proxy, `VITE_PROXY_URL`). La clé du proxy n'est jamais dans le build.
  - Toute variable `VITE_*` finit en clair dans le bundle public.
- Commandes : `npm run dev` (http://localhost:5173), `npm run build` (`vue-tsc -b && vite build`). Pas de tests ni de lint.
  Le type-check utilise `tsconfig.json` (avec `noUnusedLocals` / `noUnusedParameters` : tout code inutilisé fait échouer le build).
- Après chaque modification du code : vérifier que le build passe (type-check inclus) avant de rendre la main.
  Le build réécrit `dist/` (ignoré) et `tsconfig.tsbuildinfo` (versionné).

## Commit et déploiement

Michel commite et déploie avec l'app myTooling (repo `../myTooling`, détails dans son CLAUDE.md). Ne pas commiter
depuis une session : préparer les modifications, puis indiquer à Michel quelle action lancer dans myTooling (projet HomeTools).

Ce que font les actions de myTooling pour ce repo :

- **Commit + Tag** : depuis `main` uniquement, `git fetch` et contrôles, **`npm run build` de vérification** (un échec bloque
  la release), `npm version`, `git add -A`, commit `Release vX.Y.Z – …`, tag annoté, push du commit et du seul nouveau tag.
  `git add -A` publie tout fichier non ignoré présent dans le dossier. Option « Deliver afterwards » pour enchaîner la livraison.
- **Deliver** : seulement si HEAD est exactement le dernier tag, commité et poussé ; `npm run build`, `npm run deploy`
  (`gh-pages -d dist`), puis écrit la version dans `settings/AppParameters.json` de la base HomeTools.
- **Clean** : aperçu puis mise à la corbeille de `dist`, des caches Vite et TypeScript et des `.js` générés dans `src/` ;
  option « Deep clean » (`node_modules` puis `npm ci`).
- **Restore** : `git reset --hard <tag>` + `git clean -fd`, après sauvegarde de HEAD dans une branche `backup/restore-<date>`
  et des modifications locales dans un stash.

Version : le tag git fait foi ; `package.json` est injecté dans l'app (`__APP_VERSION__`) ; l'app se déclare incompatible
si elle est plus ancienne que la version de `AppParameters.json` (`src/services/version/`), contrôlé sur tous les backends
après chaque navigation, au retour au premier plan et toutes les 30 min (au plus toutes les 5 min). Le dialogue propose
« Reload », qui recharge avec `?v=<version>` pour contourner le cache de `index.html` (GitHub Pages, 10 min).

## Architecture

- Deux backends de stockage, choisis dans `AuthenticationView.vue` et mémorisés en localStorage
  (défaut : Local Drive sur l'appareil serveur de l'environnement, `isServer`, seul à pouvoir le choisir ; Object Storage ailleurs). Tout accès aux données passe par `src/services/driveAdapter.ts`,
  qui aiguille selon le backend actif. Le mode Google Drive a été retiré : une valeur `GOOGLE_DRIVE` encore
  mémorisée est effacée et l'appareil reprend son défaut.
  - **Local Drive** : File System Access API du navigateur (Chrome/Edge sur Mac uniquement, pas Safari), handle du dossier
    persisté en IndexedDB (un dossier par environnement). Ne passe pas par le proxy pour les données. Ne résout qu'un niveau de dossier à la fois : pas de `/` dans un nom de fichier.
  - **Object Storage** : Hetzner S3, bucket `hometools-prod`, toujours via le proxy.
- Proxy Flask local, exposé via Tailscale : `https://airmike.tail73b300.ts.net`, authentification par header `X-Proxy-Key`.
  Hetzner refuse les requêtes SigV4 signées par le navigateur (CORS) : ne jamais réintroduire d'accès S3 direct.
  - `/api/s3/read`, `write`, `head`, `list`, `delete` : utilisés par `src/services/s3/s3StorageAdapter.ts`.
  - PDF d'archives (`DocumentsArchiveView.vue`, ouverture par `src/services/archive/archiveDocumentOpen.ts`, quel que soit
    le backend actif ; page jamais masquée) : sur Mac, dans la fenêtre flottante de HomeTools
    (`ArchiveDocumentWindow.vue`, montée dans `App.vue`, choix de Michel du 2026-12-22 : ni Aperçu ni autre fenêtre,
    donc pas de changement d'espace en plein écran ; déplaçable, redimensionnable, Échap ferme ; bouton « Preview »
    vers Aperçu sur le Mac serveur) ; iPad, dans la fenêtre de l'app. Lecture : si `localArchive`
    et `isServer` (le Mac serveur), `/api/local/read` (disque), Aperçu par `/api/local/open` à la demande,
    puis, si la copie locale répond 404 (en retard ou fichier non téléchargé par iCloud), sur `/api/s3/read` (contrat 1.5.0, §10) ;
    ailleurs, iPad compris, `/api/s3/read` avec `store=archives` (octets bruts, contrat 1.3.0). Clé = chemin relatif
    du document, NFC/NFD tolérés par le proxy.
- Tout appel au proxy passe par `proxyFetch` (`src/services/proxy/proxyClient.ts`), seul module qui lit `VITE_PROXY_URL`
  et envoie `X-Proxy-Key`. La clé est saisie une fois par appareil (écran `AppUnavailable.vue`, aussi quand le proxy la
  refuse) et rangée chiffrée par `src/services/proxy/proxyKeyVault.ts` : base IndexedDB `hometools-vault`, clé AES-GCM
  générée par le navigateur et non exportable, un enregistrement `ht:<envId>:proxy-key` par environnement. Pas de phrase
  secrète (choix de Michel : appareils protégés par leur mot de passe). Pas d'authentification applicative.
- États des pages (filtres, onglets, présentations) gardés en session (`sessionStorage`, préfixé par l'environnement) :
  `usePersistentRef`, et les filtres de `useMovementFilters` (Spending, Ledger) et `useTransactionFilters` (Portfolio).
  Chaque matin (journée à partir de 4 h, choix de Michel), `src/services/filters/dailyFilterReset.ts` efface tout ce
  stockage et remet les pages montées à leur état initial (inscription par `onDailyFilterReset`) ; contrôle au démarrage,
  avant chaque navigation, au retour au premier plan et toutes les 5 min. Un nouvel état mémorisé passe par ces outils.
- Thème : tokens `--positive`, `--negative`, `--warning` dans `src/assets/theme.css`, variantes clair/sombre (`[data-theme="dark"]`).
- Navigation : liste des pages dans `src/config/navigation.ts`, partagée par le menu de l'accueil et la barre
  d'icônes `AppNavRail.vue` (toutes les pages sauf l'accueil, montée dans `App.vue`). Une nouvelle page s'y ajoute.
  Page réservée à une capacité : champ `capability` de l'entrée (lue par `navigationItems()`) et `meta.capability`
  de la route (garde du routeur, retour à l'accueil sans la capacité).
  Flèche retour de l'en-tête (`NavigationButtons`) sur toutes les pages sauf l'accueil (choix de Michel) : niveau 1,
  retour à l'accueil (par l'historique si l'on en vient) ; niveau 2, page précédente ; prop `back` d'une vue prioritaire.
  Appareils cibles : Mac et iPad (pas d'iPhone).
- Composants d'interface communs dans `src/components/ui/` : `PillButton`, `SegmentedControl`, `StatusPill`, `ScrollRow`
  (rangée défilante « ‹ › », aussi utilisée par `ChipSelector`), `FiltersPanel` (présentation standard des filtres
  d'une page, choix de Michel : en-tête « Filters » repliable, Reset à sa droite ; utilisé par Reconciliation, Follow-up,
  Documents, `MovementFilters` (Spending, Ledger) et `TransactionFilters` (Portfolio) ; toute nouvelle page à filtres
  s'en sert). Les utiliser plutôt que de redéfinir des styles locaux.
- Fichiers JSON publiés par le Mac : les lire avec `useRemoteJson` (`src/composables/useRemoteJson.ts`), qui attend le stockage,
  charge, surveille et recharge sans clignotement, et les convertir avec la fonction de lecture de leur contrat
  (`src/contracts/<domaine>.ts`, helpers dans `src/contracts/read.ts`). Les types et noms de fichiers du contrat vivent dans ce dossier.
  Toutes les vues sont converties. Exceptions voulues : les Archives chargent par `loadJSONFromFolder` les fichiers que désigne
  leur index (tous lus par le contrat `archive.ts`), le Ledger charge par `useLedgerMovements` les fichiers par compte et
  par année que désigne son index, et les drafts d'allocation et statuts d'événements, lus fichier par fichier,
  restent hors de `useRemoteJson`.

## Multi-environnements

- Référence : contracts/MULTI_ENV_CONTRACT.md (copie ; la canonique est dans ../hometools-proxy/contracts/). Ne jamais la modifier ici sans la modifier d'abord là-bas.
- Le client découvre son environnement via GET /api/whoami au démarrage et n'en envoie jamais, sauf la visite d'un opérateur (ci-dessous). Toute requête S3 transmet store=data ou store=archives, jamais un bucket.
- Stockage navigateur uniquement via le module préfixé ht:<envId>: ; fonctionnalités conditionnées par capabilities.
- Repo public : aucune IP, aucun identifiant ni secret.
- Mise en œuvre : contrat côté PWA dans `src/contracts/environment.ts` (`CONTRACT_VERSION`), état et démarrage dans
  `src/services/environment/` (`environmentState`, `environmentGuard`, `browserStorage`). Tant que l'environnement n'est pas
  établi, seul `/api/whoami` part (`proxyFetch`), les pages ne sont pas montées et la navigation attend. Refus du proxy
  (`ENV_*`, `AUTH_INVALID`, `CONFIG_INVALID`), MAJOR différent ou environnement changé : écran bloquant `AppUnavailable.vue`.
  Libellé de l'environnement : accueil, et bandeau en visite (ci-dessous) ; la barre d'icônes montre la version de
  l'app à la place (choix de Michel du 2026-12-20).
- Visite d'un autre environnement (1.11.0, §3.5, choix de Michel du 2026-12-20) : droit donné par propriétaire dans
  `operators` d'`environments.json`, contrôlé par le proxy seul. `environmentSwitch.ts` : choix gardé sur l'appareil
  (`ht:target-env`, seule clé non préfixée), lu une fois par chargement et envoyé par `proxyFetch` dans
  `X-HomeTools-Target-Env` avec toutes les requêtes ; changer demande confirmation et recharge l'app sur l'accueil.
  Sélecteur dans la page du cadenas seulement (`AuthenticationView.vue`, choix de Michel), si whoami publie plusieurs
  `environments`.
  En visite (`isVisitingEnvironment`) : bandeau `--warning` avec le nom de l'environnement en haut de toutes les pages
  (`App.vue`) ; sa hauteur, `--env-banner-height` (0 hors visite), est à déduire de toute hauteur `100vh` et de tout
  élément collé en haut de la fenêtre. Object
  Storage seulement et PDF lus dans le magasin `archives`, Mac compris (`hasLocalFiles`, à utiliser au lieu
  d'`isServerDevice` pour tout accès aux dossiers locaux). Visite refusée : écran bloquant, « Back to my environment ».
- Contrat implémenté : 1.12.0. Capacités de domaine (§3.4, absentes = `false`, aucun refus côté proxy) : `wineCellar`
  (page Wine cellar, section de Master data), `portfolio` (page Portfolio, marchés de l'accueil et « Market data » d'Indicators, section Portfolio de Master
  data ; la page Indicators elle-même est ouverte à tous), `documents` (page Documents, section Documents de Master data) ; `mobileExpense` : section iPhone de Master data
  et liaison dans Allocation. `receiptRead` est lu mais ne sert qu'à l'iPhone. Les réglages d'archives restent chargés au
  démarrage quelle que soit `documents`.

## Contrat d'échange avec le backend Mac (Housekeeping)

Ces fichiers sont produits ou consommés par les scripts AppleScript du repo Backend. Ne pas changer leur format sans modifier les deux côtés.

- `settings/AppParameters.json` : champ `version`, écrit au déploiement, lu au démarrage de l'app.
- `settings/appStatus.json` : maintenance (`{ version, maintenance, message, since }`), écrit par la section « HomeTools › Maintenance »
  de myTooling ; contrat `../Backend/docs/app-status-contract.md`. Maintenance active, ou proxy
  injoignable : écran plein `AppUnavailable.vue` (`src/services/appStatus/`). Local Drive jamais bloqué par une maintenance,
  mais bloqué comme le reste si `/api/whoami` échoue (revérifié à chaque navigation).
  État, journal et Restart / Stop / Start du proxy : myTooling, section « HomeTools › Proxy ».
- `diagnostics/homeMessages.json` : `{ "messages": [{ id, level, text }] }`, `level` = `ok` | `warning` | `error`, du plus récent
  au plus ancien. Pastilles de `HomeView.vue`. Réinitialisé et alimenté chaque nuit par `housekeeping.applescript`.
- `diagnostics/housekeepingLogIndex.json` et `diagnostics/housekeepingLog-{date}.json` : journaux affichés par l'onglet
  Logs de Housekeeping (`HousekeepingLogs.vue`). Contrat `../Backend/docs/housekeeping-log-contract.md` en version 2
  (2026-12-17) : chaque ligne porte son contexte, posé par le Mac (`run` et `step`, ou `event`). Présentation en trois
  niveaux (choix de Michel), découpage par `src/components/housekeeping/logTree.ts` : la journée (une ligne par
  exécution, puis « Day activity »), le contenu d'un bloc (étapes par groupe du catalogue `housekeepingSteps.json`,
  étapes non exécutées en note ; événements par type, services par job), puis les lignes (identiques successives
  regroupées « ×N »). Fil d'Ariane, niveau gardé en session, ◀ ▶ sur les problèmes de la journée ; journal sans
  contexte (antérieur) affiché à plat.
  Le dossier `diagnostics/` doit rester plat (contrainte Local Drive ci-dessus).
- `events/` : événements émis par la PWA dans le backend actif, traités côté Mac (`pullObjectStorageEvents`, `processEvents`,
  `processEvent_*`). Nom `PWA-<TRI>_<AAAAMMJJHHMMSS>[_<suffixe>].json`, toujours préfixé, Local Drive compris (le Mac
  n'écrit un statut que pour ces noms ; anciens noms sans préfixe encore reconnus). Écriture par `emitEvent`
  (`src/services/events/eventFiles.ts`), suivi d'une demande par `useEventRequest` (`src/composables/useEventRequest.ts`).
  Sous-dossiers : `control`, `processing`, `processed`, `rejected`, `status`.
- Demande de ré-allocation (`REALLOCATION_REQUEST`, depuis `FollowUpDetails.vue`) : `events/PWA-REA_<AAAAMMJJHHMMSS>_<FITID>.json`
  (FITID complet dans le nom). Le Mac écrit un draft ordinaire (`mode: "INSERT"`, allocations actuelles reprises), puis
  supprime les allocations du mouvement : il quitte le Follow-up et revient dans Spending à allouer ; release ordinaire.
  Badge « Pending » déduit du stockage, jamais de l'appareil : REA encore présent à la racine de `events/` (plus de
  filtre « Pending » : la pastille a cédé la place à « To be reimbursed », choix de Michel). Le Mac
  republie `FollowUpDetails` (sans les lignes du mouvement) avant de retirer le REA ; la PWA le relit alors pour que la
  ligne disparaisse d'un coup. Pas d'annulation (`REALLOCATION_CANCELLED` refusé par le Mac) ; un draft vidé est
  supprimé comme les autres (le mouvement reste à allouer). Commentaire d'allocation : 50 caractères au plus
  (`COMMENT_MAX_LENGTH`, sinon la release échoue à l'import).
- `events/control/` : en Object Storage, toute écriture sous `events/`, `allocations/drafts/` ou `allocations/released/` émet
  un événement `STORAGE_PULL_REQUESTED` pour que le Mac rapatrie les fichiers (`src/services/s3/storagePullRequest.ts`).
  Le champ `paths` y est un alias de compatibilité de `downloadPaths`.
- `events/status/<nom de l'événement>` : `{ status: "success" | "error", message, finishedAt }`, conservés 24 h. Lus par
  `useEventRequest` : Card24 (`PWA-BAT_…_Card24Download.json`, persistance localStorage, timeout de 5 minutes) et
  housekeeping manuel. Classements d'archives (`PWA-TOC_…_<TOCID>.json`) : pas de suivi de statut.
- `settings/housekeepingSteps.json` : `{ generatedAt, steps: [{ key, label, group, manual, nightly, forces? }] }`, catalogue des étapes du
  housekeeping. Exécution manuelle : événement `PWA-HKP_<AAAAMMJJHHMMSS>.json`, `eventType` `HOUSEKEEPING_REQUESTED`,
  `payload: { steps: [clés], source }`. Seules les étapes `manual: true` sont acceptées ; les étapes listées dans `forces`
  (ex. `archiveReconcile` → `exportArchiveToc`) s'exécutent avec elles. Une réconciliation manuelle est toujours appliquée.
  Le Mac refuse une demande pendant un housekeeping (refus écrit en ERR) : `HousekeepingRun.vue` bloque le lancement, d'après
  le stockage, tant qu'un HKP attend dans `events/` ou `events/processing/`, ou que le dernier statut HKP `success` est plus
  récent que `housekeepingLogIndex.json` (réécrit en fin de run ; limite 1 h). Le housekeeping de nuit n'est pas détecté.
- Nom d'un document archivé (`buildPhysicalName`, `src/services/archive/archiveNaming.ts`) :
  `AAAA/<Folder>/P<PartyID sur 5 chiffres>/<AAAA-MM-JJ>[-DTA<AAAAMMJJ>][-IF1<Info1>][-IF2<Info2>][-TAG<id>[_<id>…]][-AMT<centimes>].pdf`.
  Le backend reconstruit `archivetoc` et les tags à partir de ces noms (`scripts/python/archive_reconcile.py`) :
  ne pas changer cette grammaire sans adapter le script. Tags séparés par `_`.
- Page Documents (`DocumentsArchiveView.vue`) : chargement `useArchiveDocuments` (attend la configuration des dossiers,
  sinon les groupes garderaient leur libellé ; ne relit que les fichiers dont l'`updatedAt` publié dans l'index
  a changé, contrat `../Backend/docs/documents-contract.md` 2.1, § 7, repli sur `foldersUpdated`), filtres `useArchiveFilters` (dates de paiement `useArchivePayDates`, ignorées pendant une recherche, rangée grisée),
  classement et suppression `useArchiveClassification` (`PWA-TOC_…`, document mis à jour tout de suite sous son nouveau
  nom), tableau `ArchiveTable.vue`, info-bulle des tags partagée `useTagTooltip` / `TagTooltip.vue`.
  Sous-dossiers Various / Tourism (`settings/variousFolders.json`, `tourismFolders.json`, lecteur
  `src/contracts/archiveSubFolders.ts`, tri par `seqNb`) : surveillés par la vue avec `useRemoteJson`, qui met à jour
  les stores `useVariousFolders` / `useTourismFolders` (fiche de classement comprise) sans recharger l'app.
  - Fiche de classement (`DocumentArchivingSheet.vue`) : suggestions de Description puis d'Additional info
    (`useArchiveSuggestions`, historique déjà chargé par dossier et partie, périodes en jetons relatifs à la date du
    document par `src/services/archive/archiveTemplates.ts`, propres à la PWA, ni stockés ni échangés), pastilles
    `ArchiveSuggestions.vue`.
    Aperçu du PDF à gauche de la fiche (choix de Michel du 2026-12-16), dans le lecteur du navigateur : lu par
    `loadArchiveDocumentUrl` (`archiveDocumentOpen.ts`, même lecture que l'ouverture), jamais Aperçu ni nouvel
    onglet, donc sans changement de fenêtre ; panneau masqué à chaque ouverture de la fiche (choix de Michel),
    affiché par le bouton 📄 ou la barre d'espace (hors saisie), PDF lu seulement alors.
    Sur iPad, Safari peut n'afficher que la première page dans le cadre.
  - Documents de « A Classer » seulement, pré-remplissage (jamais d'une saisie de Michel) : relation tirée de
    l'IBAN du créancier de la QR-facture (alias `IBAN <iban>` d'une seule partie), puis de son nom, puis du nom de
    fichier libre (`archivePartyMatch.ts`, libellés et alias), dossier Bills
    s'il y a une QR-facture, sinon dossier habituel de la relation (hors Tourism / Various), date de la QR-facture si
    le nom n'en donne pas, Description et Additional info, montant de la QR-facture dans Bills (devise affichée hors
    CHF, indice « from QR-bill »).
  - QR-facture : champ facultatif `qrBill` des documents de `archive/toFile.json`, lu par le Mac au dépôt (contrat
    `../Backend/docs/archive-qrbill-contract.md`, lecteur `src/contracts/archive.ts`) ; le Mac n'écrit jamais le montant,
    Michel le valide en classant. Alias `IBAN <iban>` des parties créés par le lot 2 du contrat (2026-11-19).

- Budget (`BudgetView.vue`, route `/budget`, niveau 2, flèche retour) : hors de `navigation.ts`, ouverte par l'icône de l'en-tête de Spending et
  de Follow-up (rattachée à Follow-up par `related` ; depuis Follow-up filtré sur une catégorie, `?category=`
  la reprend). Contrat d'échange dans `../Backend/docs/budget-contract.md`
  (section `years` de `budget.json`, événements `PWA-BUD_…`, journal `budgetLog-<année>.json`).
  Saisie en brouillon par année (`src/composables/useBudgetDraft.ts`, localStorage préfixé) : « Save all » envoie un seul
  `BUDGET_BATCH_UPDATED` (`PWA-BUD_…_BATCH.json`) ; `BUDGET_UPDATED` n'est plus émis. Suppression d'une ligne et création
  d'année restent immédiates.

- Master data (catégories, parties, tags) : contrats dans `../Backend/docs/categories-contract.md`, `parties-contract.md`
  et `tags-contract.md` (table `Tags`, tags `Acc` numérotés à partir de 1, `0` = sans tag, seul tag hors budget = tag réservé 1 ;
  événements `PWA-CAT_…`, `PWA-PTY_…`, `PWA-TAG_…`). Tags de documents
  (§ 6, `TagType = 'Doc'`, identifiants inchangés car écrits dans les noms des PDF, suffixe d'événement `D<id>`).

- Règles d'allocation (lot 3) : contrat `../Backend/docs/allocation-rules-contract.md` (§ 12 candidats de
  `spending.json`, § 17 export `settings/allocationRules.json`, § 18 événements `PWA-RUL_…`). Candidats dans
  `AllocationView.vue` (« Other suggestions », la partie du draft suit le candidat choisi) ; liste des règles dans
  Master data, « Spending › Rules » (`RulesSection.vue`, lecteur `src/contracts/allocationRules.ts`), saisie par
  `RuleSheet.vue` (`RULE_SAVED` / `RULE_DELETED`, suffixe `R<id>`, aucun à la création) ; jetons des modèles de
  commentaire (§ 3) contrôlés et rendus par `checkCommentTemplate` / `renderCommentTemplate`, alignés sur
  `allocation_suggest.py` (le Mac reste juge). « Remember » dans `AllocationView.vue` (allocation sur une seule
  ligne) : `RULE_SAVED` avec `fromAllocation` par `useRememberRequest` (persistKey), statut repris et affiché par
  `SpendingView.vue` ; règle par texte quand le mouvement n'a pas de partie ou une partie générique.
  « Same as last » (`LastAllocationOption.vue`, `useLastAllocation`) : les deux dernières lignes distinctes (mêmes
  caractéristiques reprises = doublon) des drafts de `allocations/drafts/` (`savedAt`), hors mouvement ouvert ; reprend catégorie, sous-catégorie, tag et commentaire,
  jamais montant, partie ni date ; rien à proposer après une release.
  Lot 4 : alias suggérés (`suggestedParty`) dans Master data › Parties › To identify ; règles à revoir (`review`,
  filtre « To review », « Apply » de l'allocation de l'historique) et suppression groupée (`RULES_DELETED`,
  `…_BATCH.json`) dans Rules. `allocRule` des types d'opération n'est plus lu ni envoyé (§ 27).

- Présentation de l'accueil (`HomeView.vue`, choix de Michel du 2026-12-15) : trois colonnes, menu (libellés
  complets ; menu réduit aux icônes essayé puis écarté), liste « Attention », puis onglets Markets
  (par défaut, `HomeMarkets.vue`), Finance (soldes, suivi) et Home (véhicules, cave), onglet gardé en session ; sans la
  capacité `portfolio`, pas d'onglet Markets et Finance par défaut (choix de Michel).
  `HomeIndicators` est monté par partie (prop `section` : `alerts`, `finance`, `home`). « Attention » ne montre que ce
  qui demande d'agir, le plus grave en tête (rouge, orange, bleu), avec l'info-bulle et le clic de la ligne détaillée :
  solde bas d'un compte (rouge si négatif), facture de carte bientôt due, « To allocate » (orange si ancien, rouge
  au-delà d'un montant), « To be reimbursed » (orange si ancien), hors-budget de l'année au-delà d'un montant, écarts Transfers et Off B/S, services et SAN dus ou
  en retard, vins à boire ; rien d'autre (« Nothing needs attention. »). Seuils dans la section `homeAlerts`
  d'`AppParameters.json` (lecteur `src/contracts/homeAlerts.ts`, défauts si absente ; créée par les conditions
  initiales du Backend).
- Indicateurs de l'accueil (`HomeIndicators.vue`, `src/components/home/`) : contrat
  `../Backend/docs/home-indicators-contract.md` en version 1.5, lecteur `src/contracts/homeIndicators.ts`, fichier
  `settings/homeIndicators.json` (facultatif) écrit par le Mac à chaque export du ledger. Soldes des comptes actifs
  hors cartes et total en CHF ; par carte de crédit (règle `creditCards` d'`AppParameters.json`, lue par le Mac
  seulement), facture due (classée, sinon estimée) et prochaine facture estimée, par devise, et total en CHF.
  Section « Bank balances » sur deux lignes (choix de Michel) : « Banking accounts » (total en CHF) et « Credit cards »
  (prochaines factures, `nextTotalChf`, et leur échéance ; la facture déjà émise n'est que dans le détail), détail
  par compte et par carte dans l'info-bulle, clic vers le Ledger. Aucun calcul dans la PWA ; estimations et soldes sans relevé en italique.
  Troisième ligne « To allocate » (choix de Michel) : tirée de `spending/spending.json` (même fichier que Spending,
  toujours à jour), nombre de mouvements et somme des montants en valeur absolue, sans compensation ; détail par
  compte dans l'info-bulle, clic vers Spending. Seule somme faite par la PWA dans ce bloc.
  Section « Follow-up » (contrat 1.2, `followUp.toBeReimbursed`) : allocations au tag réservé 2 « To be reimbursed »,
  toutes années, nombre, total et date de la plus ancienne, liste dans l'info-bulle ; recalculées par le Mac aussi
  après une release ou une ré-allocation (`exportLedger` en `MARK`). Clic : Follow-up avec `?filter=toBeReimbursed`.
  Puis lignes « Transfers » et « Off B/S » (contrat 1.3, `reconciliation`) : écart In − Out des allocations ouvertes
  (hors tags 4 et 39) sur 18 mois glissants, comme le filtre par défaut de la page (choix de Michel), nombre de lignes
  ouvertes de chaque côté, détail dans l'info-bulle ; recalculé par le Mac après chaque ATG, ré-allocation, release
  et la nuit. Clic : Reconciliation avec `?set=`.
  Puis ligne « Off budget » (contrat 1.4, `offBudget`) : dépenses au tag réservé 1 de l'année courante entière
  (mois de référence), nombre et total de l'année précédente entière (choix de Michel), détail par catégorie et
  sous-catégorie dans l'info-bulle. Clic : page Off budget (ci-dessous).
  Section « Vehicles » (points 8 et 9, choix de Michel) : lignes « Services » et « SAN », véhicule le plus pressé en
  tête, nombre de véhicules en retard ou bientôt dus, liste dans l'info-bulle, couleurs d'état de la page Indicators.
  Exception voulue à « aucun calcul » : échéances calculées par la PWA à la date du jour (`useVehicleDues`, lit
  `indicators/indicators.json` et `values-1.json`) avec les règles de `src/utils/vehicleService.ts`, communes avec
  Indicators (une seule source de règles, rien côté Mac). Clic : Indicators avec
  `?family=vehicles`.
  Section « Wine cellar » (point 10, capacité `wineCellar`) : lignes « To drink » (année « Drink before » en cours ou
  passée, en rouge s'il y a du retard) et « Next 12 months » (l'année prochaine, dates à l'année), en bouteilles,
  vins en stock seulement, liste dans l'info-bulle ; simple filtre de la PWA sur `wine/cellar.json`
  (`useWinesToDrink`), un vin sans année n'y figure jamais. Clic : Wine cellar avec `?view=toDrink` (en stock, sans
  filtre, tri « Drink before »).
  Puis ligne « Value » : valeur de marché des vins en stock (bouteilles × `priceChf`), prix d'achat et plus-value
  dans l'indication, détail par couleur dans l'info-bulle ; somme faite par la PWA (`useWinesToDrink`, choix de
  Michel), clic vers Wine cellar.
- Page Off budget (`OffBudgetView.vue`, route `/off-budget`, niveau 2, ouverte par l'accueil seulement, rattachée à
  Follow-up par `related`) : section `offBudget` de `homeIndicators.json`, aucun calcul ; année au choix parmi les
  trois dernières (`offBudget.years`, contrat 1.5, choix de Michel ; données d'avant 2026 incomplètes). Anneau
  `OffBudgetDonut.vue` (`src/components/followup/`) en deux niveaux (choix de Michel) : catégories, puis, au clic
  sur l'une, ses sous-catégories à la place ; plus grosse part à midi, sens horaire, montants au franc, total au
  centre, cinq couleurs de séries puis « Other » au-delà de six, légende complète et cliquable. Sous-catégorie
  choisie : liste de ses allocations de l'année au tag 1, sans détail par mois (`FollowUpDetails` avec `flat`),
  regroupée par thème du libellé (« Scotland - … », « Knaus : … »), puis par premier mot du détail dans les groupes
  d'au moins 10 lignes (`src/components/followup/labelGroups.ts`, aide à la lecture propre à la PWA), groupes
  repliés à l'ouverture (sauf un groupe unique).
  Fil d'Ariane (année › catégorie › sous-catégorie) et flèche retour remontent d'un niveau ; niveau gardé en session.
- Vue « To be reimbursed » de Follow-up (pastille à côté de la recherche, état `followUp.toBeReimbursed`) : recherche
  transversale sur le tag `TO_BE_REIMBURSED_TAG_ID` (`src/contracts/allocationTags.ts`), toutes catégories, sans
  limite de mois, off-budget compris, sur toutes les années du suivi (`extraYears` de `FollowUpDetails`, années
  relues à chaque changement du dossier) ; année, période, nature, off-budget, catégories et tags grisés.
- Factures à venir dans Follow-up (2026-12-19, choix de Michel) : contrat `../Backend/docs/upcoming-bills-contract.md`
  en version 0.5 (export `allocations/budget/upcomingBills.json` en version 1, lecteur `src/contracts/upcomingBills.ts`,
  fichier facultatif ; absent ou version inconnue = aucune facture). Factures de « Bills » à échéance à venir (DTA
  aujourd'hui ou plus tard, aucun paiement ; pas d'état « overdue », choix de Michel ; tags de documents exclus par
  `upcomingBills.excludedDocumentTags` d'`AppParameters.json`, lu par le Mac seulement), avec
  l'allocation prévue par le Mac (facture précédente de la même partie) ; la PWA ne recalcule rien et ne fait que
  filtrer par `allocationDate` : FULL, l'année choisie ; YTD (année en cours), jusqu'au mois en cours ; MTD, rien ;
  tag 1 écarté avec l'off-budget ; rien pendant une recherche d'allocations. Pastille « Upcoming » (à côté
  d'« Off-Budget », gardée en session, active par défaut et au Reset). Barres : écart budget − (réalisé + à venir),
  part due aux factures hachurée (`upcoming` de `FollowUpBar`) ; colonne du réalisé inchangée, sans
  montant à venir à côté et colorée d'après le réalisé seul (choix de Michel). Détail d'une sous-catégorie (`upcoming` de `FollowUpDetails`) : factures dans leur mois
  d'allocation, après les allocations, sur fond hachuré (DTA, partie, Info1 · Info2, source de la prédiction,
  part d'une facture ventilée) ; 📄 ouvre le document par `physicalName` (`openArchiveDocument`).

- Rapprochement (`ReconciliationView.vue`, route `/reconciliation`, niveau 2, icône de l'en-tête de Follow-up et de
  Spending, rattachée à Follow-up par `related`) : contrat `../Backend/docs/reconciliation-contract.md` en version 1.1 (constantes
  dans `src/contracts/reconciliation.ts`). Deux ensembles distincts, Transfers (catégories 16 In / 17 Out) et Off B/S
  (18 / 19), entrées et sorties côte à côte ; filtres période (18 mois par défaut, choix de Michel ; année ; tout),
  texte (commentaire, libellé bancaire, partie ; commentaires existants proposés) et pastilles des tags présents
  dans la période ; Reset (défaut) : Transfers, 18 mois, tous les tags, sans texte ; entrées et sorties sur fond pastel vert / rouge ; totaux et écart des lignes affichées ; sélection avec son écart In − Out et
  « Mark as Reconciled » ou « Mark as draft ». Statut changé par sélection seulement (plus de menu sur la ligne, choix de Michel) ; pastille du tag sur la ligne avec le filtre « All » seulement.
  Lignes lues dans tous les `FollowUpDetails-<année>.json` (`useReconciliation`, `src/composables/reconciliation/`,
  fichiers relus seulement si leur date change) ; événement `PWA-ATG_…` (`ALLOCATION_TAGS_SET`, 500 lignes au plus) ;
  « Pending » d'après les ATG de `events/` et `events/processing/`, message du statut du Mac pour les demandes d'ici.
  « Mark as draft » pour la sélection (seule action au tag 1) : une ré-allocation ordinaire par mouvement (`PWA-REA_…`, émise
  par `emitReallocationRequest`, `src/services/events/reallocationRequest.ts`, commun avec Follow-up), toutes les
  lignes du mouvement « Pending » jusqu'au traitement.
  `?set=TRANSFERS|OFF_BS` choisit l'ensemble (pour l'accueil). Lignes au tag réservé 39 « Paid elsewhere »
  (`PAID_ELSEWHERE_TAG_ID`, réglées par un compte hors HomeTools, ex. paiements de la carte Corner Banca, posé par la
  règle 82 ou choisi sur la ligne) exclues de la page.

- Indicateurs (nouvelle page, en cours) : contrat d'échange dans `../Backend/docs/indicators-contract.md`
  (exports `indicators/indicators.json` et `values-<famille>.json`, événements `PWA-IND_…`).

- Cave à vins (page « Wine cellar », capacité `wineCellar`) : contrat d'échange dans `../Backend/docs/wine-cellar-contract.md`
  (export `wine/cellar.json` en version 2 seulement, lecteur `src/contracts/wineCellar.ts`). Liste `WineCellarView.vue`, composants dans `src/components/wineCellar/` ; saisies par événements
  `PWA-WIN_…_<W|C|G|P|L|B><id ou NEW>.json` (`WINE_SAVED` en version 2), toutes émises par `useWineEvents` (`src/composables/wineCellar/`), « Pending »
  déduit des événements en attente dans `events/`. Données de base (pays, régions, producteurs, emplacements, tailles) :
  section « Wine cellar » de Master data (`WineSection.vue`). Photos des étiquettes
  (§ 5, champ `photo` = clé dans le magasin `data`) : lues par `loadFileFromPath` (`driveAdapter.ts`, binaire, deux
  backends), cache mémoire de session `useWinePhoto` ; vignettes de la liste chargées à l'approche de l'écran.
  Gestion depuis la PWA (W7) : image préparée par `prepareWineImage` (`src/services/wineCellar/`, JPEG redessiné dans
  le bon sens, 1600 px et 1 Mo au plus), envoyée en base64 dans `WINE_PHOTO_SAVED` / `WINE_PHOTO_DELETED` (fiche) ou
  dans `photo` de `WINE_SAVED` (création, héritage par `copyFrom`) ; nouvelle image = nouvelle clé.
  Prix (W8, 2026-12-14) : `priceChf` = valeur de marché (« Market value »), `purchasePriceChf` = prix d'achat TVA
  comprise, `purchasePriceEstimated` = estimé sans facture (en italique dans la fiche) ; les deux toujours envoyés
  dans `WINE_SAVED` (clé absente = inchangé côté Mac).
  Note des critiques (W9, 2026-12-16) : `ratingSource` et `rating`, textes, tous deux ou aucun (« 96 », « 94+ »,
  « 88-90 », « ★★ Coup de cœur »), toujours envoyés dans `WINE_SAVED` ; sources proposées `WINE_RATING_SOURCES`
  (Wine Advocate d'abord, puis les sources déjà employées), toute autre acceptée ; ligne « Rating » de la fiche,
  colonne « Rating » de la liste (source en initiales, nom complet en info-bulle). Une seule note par vin : la plus
  récente de Wine Advocate, sinon une autre source (choix de Michel).

- Saisie des dépenses depuis l'iPhone (app séparée `../iHomeTools`, capacité `mobileExpense`, contrat multi-environnements
  1.8.0, `owner` de l'appareil lu par `readWhoami`, même code que dans iHomeTools) :
  contrat `../Backend/docs/mobile-expense-contract.md` en version 0.4. HomeTools ne saisit rien ; il gère seulement,
  avec la capacité, la section « iPhone » de Master data (`IPhoneSection.vue`, sous-menus Cards et Sub-categories,
  lecteur `src/contracts/bankingCards.ts`, export `settings/bankingCards.json`, devises de `exchangeRates.json`).
  - Cards (`CardsSection.vue`, `CardSheet.vue`) : compte, devise, libellé, propriétaire et couleur, toujours
    envoyés dans `MOBILE_CARD_SAVED` (`PWA-MEX_…_C<cardId>.json`, `null` = aucun). Propriétaire choisi parmi
    `owners`, jamais déduit du porteur ; un propriétaire retiré reste affiché « (removed) » sur sa carte, jamais
    proposé ailleurs. Libellé unique par propriétaire (les cartes sans propriétaire entre elles). Couleur `#RRGGBB`.
    Case « TWINT » (contrat 0.15, `mobileTwint`, aussi toujours envoyé ; pastille « TWINT » dans la liste) : carte
    de débit avec compte, propriétaire et libellé iPhone (exigé par choix de Michel), une seule par compte et par
    propriétaire ; déjà cochée sur une carte devenue inéligible, elle bloque l'envoi jusqu'à ce qu'on la décoche.
    « Close card » (contrat 0.14, `closed: true`, avec confirmation) : clôture avec les valeurs enregistrées et le
    libellé iPhone retiré ; la carte disparaît de `bankingCards.json`, réouverture en SQL sur le Mac.
  - Sub-categories (`OwnerSubCategoriesSection.vue`, `OwnerSubCategoriesSheet.vue`) : `ownerSubCategories`, un bloc
    par propriétaire ; `MOBILE_OWNER_SAVED` (`PWA-MEX_…_O<owner>.json`) envoie la liste complète, qui remplace
    l'ancienne. Seules les actives s'ajoutent, une clôturée déjà attribuée reste (« Closed ») ; propriétaire retiré :
    « Clear » seulement (liste vide). La case `mobileEntry` des sous-catégories (0.3) est abandonnée.
  - Hors suivi (contrat 0.10, § 3.5) : `tracked` des catégories (`CATEGORY_SAVED`, contrat des catégories) et
    `mobileTracked` des cartes, réglés par un choix Tracked / Untracked (`src/components/masterData/tracking.ts`),
    pastilles « Untracked ». Carte hors suivi : compte facultatif (CHF sans compte ni devise), toujours affichée.
    Pas d'écran de suivi : le store `useCategories` ne garde que les catégories suivies (Allocation, Budget,
    Follow-up, Ledger) et les règles reçoivent `trackedCategories` ; Master data lit `categories.json` complet.
  - Liaison (lot M3, contrat 0.6, § 7) : candidat `source: "mobile"` en tête des suggestions de `spending.json`
    (`mobileExpenseId`, pastille « iPhone »). Allocation affiche alors le bandeau `MobileExpenseLink.vue` (détails de
    la saisie lus dans `mobile/mobile.json`, `src/contracts/mobileExpense.ts`) et « Not this expense » :
    `MOBILE_EXPENSE_UNLINKED` (`PWA-MEX_…_<id>_UNL.json`), puis relecture de `spending.json` (candidats gardés dans
    la vue, le mouvement du store n'est pas remplacé).
    Commerçant tapé sans partie correspondante (contrat 0.9, `mobilePartyName`) : ligne « Merchant » du bandeau et
    « Create party » (`PartySheet`, nom prérempli par `initialLabel`, aucun alias) ; la nouvelle partie (identifiant
    absent à l'ouverture de la fiche) devient celle de l'allocation (`setParty` de `useAllocation`, draft réenregistré).

- Portfolio (page « Portfolio », `PortfolioView.vue`, onglets Positions et Transactions ; titres dans
  Master data, section « Portfolio », `PortfolioSection.vue` et `SecuritySheet.vue`, avec leurs types, obligatoires,
  `SecurityTypesPanel.vue` et `SecurityTypeSheet.vue`, événements `…_Y<id|NEW>.json`) : contrat
  `../Backend/docs/portfolio-contract.md` en version 1.2 (lecteur `src/contracts/portfolio.ts`, exports
  `portfolio/portfolio.json` et `transactions.json`). Positions dans l'ordre des types, regroupées en option (« By type », valeur, poids
  et P&L latent du type pris dans `securityTypes[].totals` publié par le Mac ; repli, valeur et poids seulement, sur la
  somme des positions pour un fichier antérieur ou un groupe sans type publié) ; journal filtré (`useTransactionFilters`) et groupé par trimestre (liquidités
  nettes, solde de fin de trimestre). Le Mac rejoue le journal et publie tous les calculs : aucun calcul de position ni de P&L dans la
  PWA. Saisies par événements `PWA-PFL_…_<S|T><id ou NEW>.json` (`_DEL` pour une suppression), refus affichés tels quels.
  Composants dans `src/components/portfolio/` ; champs par type, contrôles et charge utile de `TRANSACTION_SAVED` dans
  `src/services/portfolio/transactionForm.ts` (le Mac reste juge). Nouvelle saisie : propositions par type tirées du
  journal et des positions publiées (`transactionProposals.ts`, jamais cours ni change), « Duplicate » depuis une
  transaction existante, pastilles des commentaires déjà saisis. Détail d'une position (`PositionDetail.vue`, retour à la liste par la
  flèche de l'en-tête, prop `back` de `PageHeader` ; ouvert depuis un titre des marchés de l'accueil par `?isin=`) : effet
  cours + effet change = P&L latent, courbe de `market-history.json` avec repères `markers` de `LineChart` (entrées et
  sorties à `adjustedPrice`).
- Tracker (`TrackerView.vue`, route `/tracker`, niveau 2, capacité `portfolio`, rattachée à Portfolio par `related`) :
  plans de placement sans ISIN reconstitués par le Mac (premier plan : Generali 223 « Multi Index 100 »). Contrat
  `../Backend/docs/tracker-contract.md` (export `tracker/tracker.json` en version 1, § 7 ; lecteur
  `src/contracts/tracker.ts`, version plus récente tolérée). Lecture seule, aucun événement ; ouverte par l'icône de
  l'en-tête de Portfolio, montrée seulement si le fichier contient un plan (choix de Michel). Par plan : valeur
  (base 100), dates, avertissements, courbe et période choisie (gardée en session ; périodes sans début absentes du
  choix), rendements par période, contribution des fonds (frais en dernier, total = rendement de la période),
  comparaison avec les fiches (écart signalé au-delà de ±1 point), rendements annuels, composition et historique.
  Seul calcul : les niveaux des fiches (base 100 au lancement) ramenés sur le modèle à la première fiche de la période.

- Ledger (vue comptable, `LedgerView.vue`, route `/ledger`, niveau 2) : accessible seulement par l'icône de l'en-tête de
  Spending, hors de `navigation.ts`. Contrat `../Backend/docs/ledger-contract.md` en version 2 seulement (lecteur
  `src/contracts/ledger.ts`) : index `ledger/ledger-index.json` et fichiers `ledger/ledger-<accountId>-<année>.json`,
  chargés par `useLedgerMovements` (`src/composables/ledger/`) pour les seules années choisies, relus quand leur
  `updatedAt` change dans l'index. Pièces partagées avec Spending : `AccountSection`, `MovementRow`, `MovementFilters`
  (`src/components/spending/`), `useMovementFilters` (filtre propre au Ledger : date d'import, en extension).
  - Ordre des comptes commun avec Spending : `account.SeqNb` (`seq`, absent en dernier), puis `AccountID`. Le Ledger
    trie lui-même (`seq` de l'index) ; Spending suit la liste `accounts` de `spending.json` et regroupe par `accountId`
    (libellé `account` pour un fichier ancien), dans `readSpending`.
  - Soldes calculés par le backend (`balanceSource` : `statement`, `carried`, `none`) ; italique sans relevé ou hors fin
    de journée. Les reports (type 998, `carried`) restent toujours affichés ; leur montant est un solde, pas un flux.
  - Filtre Owner, Currency, Import ou montant actif : l'en-tête montre le total des mouvements affichés (cadre pointillé)
    et la colonne Balance leur cumul depuis 0, reports exclus ; Period et dates ne changent pas les soldes.
  - Événements : `PWA-IMP_…_A<id>.json` (`IMPORT_DELETED`, effacement du dernier import, bouton visible quand le filtre
    Import désigne ce dernier import ; `useImportDeleteRequest`) et `PWA-LDG_…_A<id>.json` (`LEDGER_REFRESH_REQUESTED`,
    bouton Refresh de chaque compte, « Allocations changed — Refresh » quand l'index porte `allocationsChangedAt` ;
    `useLedgerRefreshRequest`). Le ledger n'est plus republié après les allocations : seul l'index les signale.
  - Mouvement à allouer : ouvre Allocation avec `?from=ledger` (retour au Ledger).

## Points ouverts connus

- Indicateurs de l'accueil, à côté du résumé des marchés (demande de Michel du 2026-12-10, dans l'ordre) :
  1. soldes des comptes bancaires (cartes de crédit comprises) — fait (contrat des indicateurs de l'accueil, v1) ;
  2. prochaines factures attendues des émetteurs de cartes de crédit — couvert par le point 1 ;
  3. somme des mouvements non alloués (comme Spending, en valeur absolue, sans compensation) — fait (« To allocate ») ;
  4. somme des allocations « To be reimbursed » (tag `Acc` 2, réservé ; une fois remboursée, la dépense passe au
     tag 3 « Reimbursed », comme le remboursement) : nettoyage du 2026-12-10 (tags 2 antérieurs à 2026 retirés, choix
     de Michel) — fait : ligne de l'accueil (section « Follow-up », calculée par le Mac sur toutes les années) et vue
     « To be reimbursed » de Follow-up ; idée pour plus tard : bouton « Reimbursed » (tag 2 → 3 par un événement,
     sans ré-allocation) ;
  5. écart éventuel entre transferts entrants et sortants ;
  6. idem pour les flux hors bilan (Off B/S) entrants et sortants — 5 et 6 ensemble : nettoyage par la page
     « Reconciliation » (liste de revue du 2026-12-10 dans `30 - Finances`), puis lignes de l'accueil — fait
     (section « Follow-up », 18 mois glissants) ;
  7. synthèse des dépenses hors budget — fait (ligne « Off budget » de la section « Follow-up ») ;
  8. prochains services des véhicules — fait (ligne « Services » de la section « Vehicles ») ;
  9. prochains contrôles des véhicules (SAN) — fait (ligne « SAN ») ;
  10. vins à boire, et à boire dans les 12 prochains mois — fait (section « Wine cellar » ; années de garde des
      vins en stock estimées et saisies le 2026-12-14).
- Solde des cartes de crédit dans le Ledger (à étudier plus tard, demande de Michel du 2026-12-10) : l'ancrer sur le
  modèle des factures de l'indicateur de l'accueil (date de facture, factures archivées, paiements) plutôt que sur le
  report manuel `998` (« carried »).

- Gestion des comptes et des banques dans Master data (à faire plus tard) : libellés, ordre `SeqNb`, statut.
- Gestion des indicateurs dans Master data (demande de Michel du 2026-12-20, plus tard) : créer, modifier et clôturer les
  indicateurs des familles saisies (Vehicles, Domestic, Weather) ; aujourd'hui la PWA ne saisit que leurs valeurs et les
  services des véhicules, la création se fait en SQL. Besoin concret : les véhicules de Fantoine. À définir d'abord dans
  `../Backend/docs/indicators-contract.md` (nouveaux événements `PWA-IND_…`), sans capacité requise.
- Échéance d'une facture (à faire plus tard) : la QR-facture n'a pas de champ d'échéance, seulement parfois des
  conditions de paiement (balise `/40/` de `//S1/`, « net à N jours »), conservées brutes par le Mac dans
  `archiveqrbill.BillInfo`. Évolution possible du contrat `archive-qrbill-contract.md` : mesurer leur fréquence,
  puis publier un champ facultatif `dueDate` dans `qrBill`, que la fiche prendrait comme date de paiement avant la
  règle actuelle (15 ou fin du mois, vendredi si week-end, `computeNextDTADate`).
- Frais transactionnels du Portfolio (à faire plus tard) : `totals.feesChf` ne cumule que les transactions `FEE`
  (« Other fees » dans l'en-tête), les frais d'achat et de vente étant dans le prix de revient. Évolution possible du
  contrat `portfolio-contract.md` : un total en CHF de ces frais publié par le Mac (aucun calcul dans la PWA).
- Écart au budget dans Follow-up (à faire plus tard, comme iHomeTools) : par sous-catégorie, delta budget − consommé
  (réel + non confirmé), affiché « N left » ou « N over » ; vert sous (100 − p) % du budget, orange de (100 − p) % à
  100 %, rouge au-delà ; aucune couleur sans budget. `p` = `followUp.warningPercent` d'`AppParameters.json` (10 par
  défaut ou si invalide). Seule soustraction admise : le delta d'une ligne, jamais de total.
- Document « Bills » d'une allocation (demande de Michel du 2026-12-19, plus tard) : depuis une allocation, ouvrir la
  facture de « Bills » qu'elle règle, s'il y en a une (le rapprochement facture ↔ paiement existe côté Mac,
  `upcoming_bills.py`, § 3 du contrat des factures à venir ; à publier par le Mac).
- Accès au Tracker (choix de Michel du 2026-12-17) : l'icône de l'en-tête de Portfolio reste l'accès provisoire.
  Quand le contrat Generali sera un titre du portefeuille (prévu en janvier 2027), la page lui sera rattachée
  (par exemple depuis le détail de sa position) ; la manière reste à décider avec Michel à ce moment-là.
- Changer `PROXY_API_KEY` (`proxy.env`) une fois tous les appareils passés à la version avec coffre : l'ancienne clé
  figure dans les bundles déjà publiés sur `gh-pages`.

## Règles de travail

- Fichiers complets et propres, prêts pour la production : aucun reliquat de POC, code de test ou code commenté transitoire.
- Travail par petites étapes : une modification, vérification (build + type-check), puis on continue.
- Michel décide de l'architecture : proposer les options et attendre son accord avant tout changement structurel.
- Respecter la langue et le style des commentaires existants.
- Ne jamais lire ni afficher de fichier `.env*` ou contenant des secrets.
