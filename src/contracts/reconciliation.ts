import {
  asArray,
  asObject,
} from "@/contracts/read";

/* =========================
   Rapprochement des transferts et des flux hors bilan

   Contrat complet : ../Backend/docs/reconciliation-contract.md
   (version 1.1). Lignes lues dans FollowUpDetails-<année>.json
   (src/contracts/followUp.ts) ; changement de tag par
   l'événement events/PWA-ATG_<AAAAMMJJHHMMSS>.json :

     { "version": 1, "eventType": "ALLOCATION_TAGS_SET",
       "timestamp": "…",
       "payload": { "items": [ { "fitid": "…", "nb": 0,
                                 "tagId": 4 } ] } }
========================= */

export const RECONCILIATION_EVENT_TRIGRAM = "ATG";

export const RECONCILIATION_EVENT_VERSION = 1;

/* Lignes d'un événement, au plus. */
export const RECONCILIATION_MAX_ITEMS = 500;

export type ReconciliationSet =
  | "TRANSFERS"
  | "OFF_BS";

/*
  Catégories de chaque ensemble (§ 1) : montants positifs,
  le sens vient de la catégorie.
*/
export const RECONCILIATION_CATEGORIES: Record<
  ReconciliationSet,
  {
    inCategoryId: number;
    outCategoryId: number;
  }
> = {
  TRANSFERS: {
    inCategoryId: 16,
    outCategoryId: 17,
  },

  OFF_BS: {
    inCategoryId: 18,
    outCategoryId: 19,
  },
};

/* Tag réservé « Off budget » : affiché, jamais changé ici (§ 3). */
export { OFF_BUDGET_TAG_ID } from "@/contracts/allocationTags";

/*
  Tag réservé « Paid elsewhere » (version 1.1) : réglé par un
  compte hors HomeTools (paiements Corner Banca), rien à
  rapprocher ; proposé sur la ligne, qui quitte ensuite la
  page (lignes au tag 39 exclues).
*/
export const PAID_ELSEWHERE_TAG_ID = 39;

/* Tag réservé « Reconciled » : seul statut qui ferme une ligne. */
export const RECONCILED_TAG_ID = 4;

/*
  Statuts proposés (§ 3) : sans tag, To be reimbursed,
  Reimbursed, Reconciled, Paid elsewhere.
*/
export const RECONCILIATION_TAG_IDS = [0, 2, 3, 4, 39] as const;

export interface AllocationTagChange {
  fitid: string;
  nb: number;
  tagId: number;
}

/* Identifiant d'une allocation : FITID et numéro. */
export function allocationKey(
  fitid: string,
  nb: number
): string {
  return `${fitid}#${nb}`;
}

export function buildAllocationTagsEvent(
  items: AllocationTagChange[]
): object {
  return {
    version: RECONCILIATION_EVENT_VERSION,
    eventType: "ALLOCATION_TAGS_SET",
    timestamp: new Date().toISOString(),
    payload: {
      items,
    },
  };
}

/*
  Allocations d'un événement en attente (fichier relu dans
  events/) : clés allocationKey, lignes illisibles ignorées.
*/
export function readAllocationTagsEventKeys(
  raw: unknown
): string[] {
  return asArray(
    asObject(asObject(raw)?.payload)?.items
  ).flatMap(
    value => {
      const item =
        asObject(value);

      return typeof item?.fitid === "string" &&
        typeof item.nb === "number"
        ? [allocationKey(item.fitid, item.nb)]
        : [];
    }
  );
}
