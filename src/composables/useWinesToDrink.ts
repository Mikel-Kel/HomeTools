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

   valuation : valorisation des vins en stock, bouteilles ×
   prix par bouteille de leur taille, en valeur de marché
   (priceChf) et en prix d'achat (purchasePriceChf), par
   couleur ; vins sans prix comptés à part. Somme faite par
   la PWA (choix de Michel), rien côté Mac.
========================= */

export interface WineToDrink {
  wine: Wine;
  late: boolean;
}

export interface CellarValue {
  label: string;
  bottles: number;
  marketChf: number;
  purchaseChf: number;
}

export interface CellarValuation extends CellarValue {
  byColor: CellarValue[];
  estimatedPurchaseChf: number;
  withoutMarket: number;
  withoutPurchase: number;
}

function addWine(
  value: CellarValue,
  wine: Wine
) {
  value.bottles += wine.quantity;
  value.marketChf += wine.quantity * (wine.priceChf ?? 0);
  value.purchaseChf += wine.quantity * (wine.purchasePriceChf ?? 0);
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

  const valuation =
    computed<CellarValuation>(() => {
      const total: CellarValuation = {
        label: "Total",
        bottles: 0,
        marketChf: 0,
        purchaseChf: 0,
        byColor: [],
        estimatedPurchaseChf: 0,
        withoutMarket: 0,
        withoutPurchase: 0,
      };

      const colors =
        new Map<string, CellarValue>();

      for (const wine of cellar.data.value?.wines ?? []) {
        if (wine.quantity <= 0) {
          continue;
        }

        const label =
          wine.color ?? "No colour";

        if (!colors.has(label)) {
          colors.set(label, { label, bottles: 0, marketChf: 0, purchaseChf: 0 });
        }

        addWine(total, wine);
        addWine(colors.get(label)!, wine);

        if (wine.purchasePriceEstimated && wine.purchasePriceChf !== null) {
          total.estimatedPurchaseChf += wine.quantity * wine.purchasePriceChf;
        }

        if (wine.priceChf === null) {
          total.withoutMarket += 1;
        }

        if (wine.purchasePriceChf === null) {
          total.withoutPurchase += 1;
        }
      }

      total.byColor =
        [...colors.values()].sort((a, b) => b.marketChf - a.marketChf);

      return total;
    });

  return {
    loaded: computed(() => cellar.data.value !== null),
    currentYear,
    toDrink,
    nextYear,
    valuation,
  };
}
