import { asObject } from "@/contracts/read";

/* =========================
   Seuils des alertes de l'accueil

   Section facultative « homeAlerts » de settings/AppParameters.json,
   lue par la PWA seulement (le Mac ne s'en sert pas). Une clé
   absente, ou qui n'est pas un nombre positif ou nul, prend la valeur
   par défaut.

     "homeAlerts": {
       "cardDueDays": 10,          facture de carte due dans N jours au plus
       "reimburseLateDays": 60,    « To be reimbursed » en orange au-delà de N jours
       "unallocatedLateDays": 14,  « To allocate » en orange au-delà de N jours
       "unallocatedHighChf": 1000, « To allocate » en rouge au-delà de CHF N
       "lowBalanceChf": 1000,      solde d'un compte sous CHF N (rouge si négatif)
       "offBudgetHighChf": 35000   dépenses hors budget de l'année au-delà de CHF N
     }
========================= */

export interface HomeAlertThresholds {
  cardDueDays: number;
  reimburseLateDays: number;
  unallocatedLateDays: number;
  unallocatedHighChf: number;
  lowBalanceChf: number;
  offBudgetHighChf: number;
}

export const HOME_ALERT_DEFAULTS: HomeAlertThresholds = {
  cardDueDays: 10,
  reimburseLateDays: 60,
  unallocatedLateDays: 14,
  unallocatedHighChf: 1000,
  lowBalanceChf: 1000,
  offBudgetHighChf: 35000,
};

export function readHomeAlertThresholds(
  value: unknown
): HomeAlertThresholds {
  const raw =
    asObject(value) ?? {};

  const thresholds =
    { ...HOME_ALERT_DEFAULTS };

  for (const key of Object.keys(thresholds) as (keyof HomeAlertThresholds)[]) {
    const candidate =
      raw[key];

    if (
      typeof candidate === "number" &&
      Number.isFinite(candidate) &&
      candidate >= 0
    ) {
      thresholds[key] = candidate;
    }
  }

  return thresholds;
}
