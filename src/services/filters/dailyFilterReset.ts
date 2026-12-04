import {
  getCurrentScope,
  onScopeDispose,
} from "vue";

import {
  clearSessionItems,
  getSessionItem,
  setSessionItem,
} from "@/services/environment/browserStorage";

/* =========================
   Remise à zéro quotidienne des filtres

   Choix de Michel : chaque matin, toutes les pages
   reprennent leur état initial (filtres, onglets,
   présentations, dernière saisie du Portfolio). Une
   journée commence à 4 h : un travail après minuit ne
   perd pas ses filtres.

   Au premier contrôle d'une nouvelle journée, tout ce que
   la session garde pour l'environnement est effacé (le
   sessionStorage ne contient que ces états), puis les
   pages montées remettent leurs valeurs par défaut (fonctions
   inscrites par onDailyFilterReset).

   Contrôle au démarrage, avant chaque navigation, au
   retour au premier plan et toutes les 5 minutes tant que
   l'app est visible (Mac laissé ouvert la nuit).
========================= */

const DAY_KEY =
  "filters.day";

const DAY_START_HOUR =
  4;

const PERIODIC_CHECK_MS =
  5 * 60 * 1000;

const resets =
  new Set<() => void>();

/*
  Inscrit la remise à zéro d'un état monté ; retirée avec
  le composant (ou le scope) qui l'a inscrite.
*/
export function onDailyFilterReset(
  reset: () => void
): void {
  resets.add(reset);

  if (getCurrentScope()) {
    onScopeDispose(() => {
      resets.delete(reset);
    });
  }
}

/* Journée de travail (AAAA-MM-JJ, heure locale), décalée de 4 h. */
function workDay(
  now: Date
): string {
  const shifted =
    new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      now.getHours() - DAY_START_HOUR
    );

  const month =
    String(shifted.getMonth() + 1).padStart(2, "0");

  const day =
    String(shifted.getDate()).padStart(2, "0");

  return `${shifted.getFullYear()}-${month}-${day}`;
}

/*
  Sans effet tant que l'environnement n'est pas connu
  (stockage illisible). Première session sans journée
  enregistrée : la journée est seulement notée.
*/
export function checkDailyFilterReset(): void {
  const today =
    workDay(new Date());

  const stored =
    getSessionItem(DAY_KEY);

  if (stored === today) {
    return;
  }

  if (stored !== null) {
    clearSessionItems();

    for (const reset of [...resets]) {
      reset();
    }
  }

  setSessionItem(DAY_KEY, today);
}

/* Déclencheurs hors navigation, posés une fois au démarrage (main.ts). */
export function startDailyFilterResetWatch(): void {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      checkDailyFilterReset();
    }
  });

  window.setInterval(() => {
    if (document.visibilityState === "visible") {
      checkDailyFilterReset();
    }
  }, PERIODIC_CHECK_MS);
}
