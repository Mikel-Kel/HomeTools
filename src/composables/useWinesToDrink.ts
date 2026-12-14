import { computed } from "vue";

import { useRemoteJson } from "@/composables/useRemoteJson";

import {
  readWineCellar,
  WINE_CELLAR_FILE,
  WINE_CELLAR_FOLDER,
  type Wine,
} from "@/contracts/wineCellar";

/* =========================
   Vins à boire (accueil, point 10)

   Vins en stock de wine/cellar.json avec une année « Drink
   before » (fin d'apogée) :
   - toDrink : année en cours ou déjà passée (late : passée,
     comme le retard de la page Wine cellar) ;
   - nextYear : l'année prochaine, soit les 12 prochains mois
     (dates à l'année).
   Simple filtre de la PWA, rien côté Mac (choix de Michel).
   Un vin sans année n'apparaît jamais (ex. vins « témoins »
   gardés sans date). Fichier facultatif : sans lui, rien.
========================= */

export interface WineToDrink {
  wine: Wine;
  late: boolean;
}

export function useWinesToDrink() {
  const cellar =
    useRemoteJson({
      folder: WINE_CELLAR_FOLDER,
      file: WINE_CELLAR_FILE,
      read: readWineCellar,
      optional: true,
    });

  const currentYear =
    new Date().getFullYear();

  const dated =
    computed(() =>
      (cellar.data.value?.wines ?? [])
        .filter(wine => wine.quantity > 0 && wine.drinkBefore !== null)
        .sort((a, b) =>
          a.drinkBefore! - b.drinkBefore! ||
          a.name.localeCompare(b.name) ||
          (a.vintage ?? 0) - (b.vintage ?? 0)
        )
    );

  const toDrink =
    computed<WineToDrink[]>(() =>
      dated.value
        .filter(wine => wine.drinkBefore! <= currentYear)
        .map(wine => ({
          wine,
          late: wine.drinkBefore! < currentYear,
        }))
    );

  const nextYear =
    computed<WineToDrink[]>(() =>
      dated.value
        .filter(wine => wine.drinkBefore === currentYear + 1)
        .map(wine => ({
          wine,
          late: false,
        }))
    );

  return {
    loaded: computed(() => cellar.data.value !== null),
    currentYear,
    toDrink,
    nextYear,
  };
}
