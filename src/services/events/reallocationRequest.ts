import {
  emitEvent,
  eventFilePattern,
} from "@/services/events/eventFiles";

/* =========================
   Demande de ré-allocation (REALLOCATION_REQUEST)

   events/PWA-REA_<AAAAMMJJHHMMSS>_<FITID>.json : le Mac écrit
   un draft des allocations actuelles, puis les supprime ; le
   mouvement revient dans Spending, à allouer. « Pending »
   tant que le fichier est à la racine de events/, quel que
   soit l'appareil. Émise depuis Follow-up et Reconciliation.
========================= */

const REALLOCATION_TRIGRAM = "REA";

/* Groupe 1 : FITID (anciens noms sans préfixe compris). */
const REALLOCATION_FILE_PATTERN =
  eventFilePattern(REALLOCATION_TRIGRAM);

/* FITID d'un nom de fichier de events/, null pour un autre événement. */
export function reallocationFitid(
  fileName: string
): string | null {
  return REALLOCATION_FILE_PATTERN.exec(fileName)?.[1] ?? null;
}

/*
  En Object Storage, l'écriture dans events/ crée aussi le
  STORAGE_PULL_REQUESTED qui la signale au Mac.
*/
export function emitReallocationRequest(
  fitid: string
): Promise<string> {
  return emitEvent(
    REALLOCATION_TRIGRAM,
    {
      eventType: "REALLOCATION_REQUEST",
      version: 1,
      timestamp: new Date().toISOString(),
      allocationMetadata: {
        allocationId: fitid,
      },
    },
    fitid
  );
}

/* Textes de la confirmation, communs aux pages qui la demandent. */
export const REALLOCATION_CONFIRM_TITLE =
  "Request allocation change for this transaction?";

export const REALLOCATION_CONFIRM_MESSAGE =
  "Its allocations are removed from Follow-up and it goes back to Spending as a draft.";
