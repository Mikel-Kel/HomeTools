import {
  asArray,
  asNumber,
  asObject,
  asString,
  type JsonObject,
} from "@/contracts/read";

import { FOLLOW_UP_FOLDER } from "@/contracts/followUp";

/* =========================
   allocations/budget/upcomingBills.json (version 1)

   Contrat complet : ../Backend/docs/upcoming-bills-contract.md
   (version 0.5, § 5).

   Factures de « Bills » pas encore réglées, avec l'allocation
   probable de leur paiement, calculée par le Mac d'après la
   facture précédente de la même partie : le Follow-up les
   montre comme une part « Upcoming », distincte du réalisé.
   La PWA ne recalcule aucune prédiction.

   - Seules les factures à échéance à venir (DTA aujourd'hui
     ou plus tard, aucun paiement trouvé) : status vaut toujours
     « upcoming » ; une facture d'un autre état (fichier antérieur
     à 0.5) est ignorée.
   - prediction.lines : jamais vide, montants positifs en CHF
     comme dans FollowUpDetails ; leur somme vaut amount.
   - allocationDate : premier jour du mois d'allocation prévu.
   - Une facture sort du fichier dès que son paiement est
     alloué : pas de double compte avec le réalisé.

   Fichier absent ou version inconnue : aucune facture, sans
   erreur.
========================= */

export const UPCOMING_BILLS_FOLDER = FOLLOW_UP_FOLDER;
export const UPCOMING_BILLS_FILE = "upcomingBills.json";

const UPCOMING_BILLS_VERSION = 1;

export type UpcomingBillSource =
  | "partyInfo1"
  | "party";

export interface UpcomingBillLine {
  categoryId: number;
  subCategoryId: number;
  tagId: number;
  amount: number;
}

export interface UpcomingBillPrediction {
  source: UpcomingBillSource | string;
  basedOnTocid: number | null;
  basedOnDtaDate: string | null;
  allocationDate: string;
  lines: UpcomingBillLine[];
}

export interface UpcomingBill {
  tocid: number;
  partyId: number;
  documentDate: string | null;
  dtaDate: string;
  amount: number;
  info1: string;
  info2: string;

  /* Chemin du document d'archive (0.4) ; null s'il manque. */
  physicalName: string | null;
  prediction: UpcomingBillPrediction;
}

export interface UpcomingBillsFile {
  asOf: string | null;
  bills: UpcomingBill[];
}

function objects(
  value: unknown
): JsonObject[] {
  return asArray(value)
    .map(asObject)
    .filter((item): item is JsonObject => item !== null);
}

function readBill(
  raw: JsonObject
): UpcomingBill | null {
  const prediction =
    asObject(raw.prediction);

  const lines =
    objects(prediction?.lines).map(line => ({
      categoryId: asNumber(line.categoryId),
      subCategoryId: asNumber(line.subCategoryId),
      tagId: asNumber(line.tagId),
      amount: asNumber(line.amount),
    }));

  const allocationDate =
    asString(prediction?.allocationDate);

  if (
    asString(raw.status) !== "upcoming" ||
    !prediction ||
    !lines.length ||
    !allocationDate
  ) {
    return null;
  }

  const basedOnTocid =
    asNumber(prediction.basedOnTocid, Number.NaN);

  return {
    tocid: asNumber(raw.tocid),
    partyId: asNumber(raw.partyId),
    documentDate: asString(raw.documentDate) || null,
    dtaDate: asString(raw.dtaDate),
    amount: asNumber(raw.amount),
    info1: asString(raw.info1),
    info2: asString(raw.info2),
    physicalName: asString(raw.physicalName) || null,

    prediction: {
      source: asString(prediction.source),
      basedOnTocid: Number.isNaN(basedOnTocid) ? null : basedOnTocid,
      basedOnDtaDate: asString(prediction.basedOnDtaDate) || null,
      allocationDate,
      lines,
    },
  };
}

/* Version inconnue : aucune facture (la part « Upcoming » disparaît). */
export function readUpcomingBills(
  raw: unknown
): UpcomingBillsFile {
  const root =
    asObject(raw);

  if (root?.version !== UPCOMING_BILLS_VERSION) {
    return { asOf: null, bills: [] };
  }

  return {
    asOf: asString(root.asOf) || null,
    bills: objects(root.bills)
      .map(readBill)
      .filter((bill): bill is UpcomingBill => bill !== null),
  };
}

/*
  Part d'une facture dans une sous-catégorie (ligne prévue du
  détail du Follow-up) : une facture ventilée a une part par
  ligne de sa prédiction.
*/
export interface UpcomingBillShare {
  bill: UpcomingBill;
  tagId: number;
  amount: number;
}

export const UPCOMING_SOURCE_LABELS: Record<UpcomingBillSource, string> = {
  partyInfo1: "same party & Info1",
  party: "same party",
};
