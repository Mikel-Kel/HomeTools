import {
  computed,
  ref,
  shallowRef,
  watch,
} from "vue";

import { useStorageAccess } from "@/composables/useStorageAccess";
import { useDriveWatcher } from "@/composables/useDriveWatcher";

import {
  listFiles,
  loadJSONFromFolder,
} from "@/services/driveAdapter";

import {
  emitEvent,
  EVENT_PROCESSING_FOLDER,
  EVENT_STATUS_FOLDER,
  EVENTS_FOLDER,
  eventFilePattern,
  loadEventStatus,
} from "@/services/events/eventFiles";

import { REJECTED_BY_SERVER } from "@/services/events/requestMessages";

import {
  emitReallocationRequest,
  reallocationFitid,
} from "@/services/events/reallocationRequest";

import {
  FOLLOW_UP_FOLDER,
  readFollowUpDetails,
  type FollowUpDetailItem,
} from "@/contracts/followUp";

import {
  allocationKey,
  buildAllocationTagsEvent,
  PAID_ELSEWHERE_TAG_ID,
  readAllocationTagsEventKeys,
  RECONCILIATION_CATEGORIES,
  RECONCILIATION_EVENT_TRIGRAM,
  RECONCILIATION_MAX_ITEMS,
  type AllocationTagChange,
} from "@/contracts/reconciliation";

/* =========================
   Rapprochement : lignes et changements de tag

   Contrat : ../Backend/docs/reconciliation-contract.md.

   - Lignes : allocations des catégories de rapprochement,
     hors « Paid elsewhere », lues dans tous les
     FollowUpDetails-<année>.json publiés ;
     seuls les fichiers dont la date a changé sont relus.
   - Pending : allocations d'un PWA-ATG_…, ou mouvement d'un
     PWA-REA_… (ré-allocation : toutes ses lignes), encore à
     la racine de events/ ou dans events/processing/, quel
     que soit l'appareil ; une demande envoyée d'ici le reste
     jusqu'à son statut, dont le message est affiché.
========================= */

const DETAILS_FILE_PATTERN =
  /^FollowUpDetails-(\d{4})\.json$/;

const ATG_FILE_PATTERN =
  eventFilePattern(RECONCILIATION_EVENT_TRIGRAM);

const RECONCILIATION_CATEGORY_IDS =
  new Set(
    Object.values(RECONCILIATION_CATEGORIES).flatMap(
      set => [set.inCategoryId, set.outCategoryId]
    )
  );

interface CachedYear {
  modifiedTime: string;
  items: FollowUpDetailItem[];
}

export type ReconciliationMessageTone =
  | "completed"
  | "error";

export function useReconciliation() {
  const {
    storageReady,
  } = useStorageAccess();

  /* =========================
     Lignes
  ========================= */

  const lines =
    shallowRef<FollowUpDetailItem[]>([]);

  const loading =
    ref(false);

  const loaded =
    ref(false);

  const loadError =
    ref<string | null>(null);

  const cache =
    new Map<string, CachedYear>();

  const detailsRemoteState =
    ref<string | null>(null);

  async function loadLines(): Promise<void> {
    if (!storageReady.value) {
      return;
    }

    loading.value = true;

    try {
      const files =
        (await listFiles(FOLLOW_UP_FOLDER)).filter(
          file => DETAILS_FILE_PATTERN.test(file.name)
        );

      const names =
        new Set(files.map(file => file.name));

      for (const name of [...cache.keys()]) {
        if (!names.has(name)) {
          cache.delete(name);
        }
      }

      await Promise.all(
        files.map(async file => {
          const modifiedTime =
            file.modifiedTime ?? "";

          if (
            modifiedTime &&
            cache.get(file.name)?.modifiedTime === modifiedTime
          ) {
            return;
          }

          const content =
            await loadJSONFromFolder<unknown>(
              FOLLOW_UP_FOLDER,
              file.name
            );

          cache.set(
            file.name,
            {
              modifiedTime,

              items:
                content === null
                  ? []
                  : readFollowUpDetails(content).items.filter(
                      item =>
                        RECONCILIATION_CATEGORY_IDS.has(item.categoryId) &&
                        item.tagId !== PAID_ELSEWHERE_TAG_ID
                    ),
            }
          );
        })
      );

      lines.value =
        [...cache.values()].flatMap(year => year.items);

      loadError.value = null;
      loaded.value = true;

    } catch (err) {
      loadError.value =
        err instanceof Error
          ? err.message
          : String(err);

    } finally {
      loading.value = false;
    }
  }

  /* =========================
     Pending
  ========================= */

  /*
    Événements en attente : nom → allocations concernées
    (clés allocationKey pour un ATG, FITID seul pour un REA).
  */
  const waitingEvents =
    shallowRef(new Map<string, string[]>());

  /* Demandes envoyées d'ici, suivies jusqu'à leur statut. */
  const sentEvents =
    shallowRef(new Map<string, string[]>());

  const eventsRemoteState =
    ref<string | null>(null);

  const statusRemoteState =
    ref<string | null>(null);

  const message =
    ref("");

  const messageTone =
    ref<ReconciliationMessageTone>("completed");

  const pendingKeys =
    computed(() =>
      new Set([
        ...[...waitingEvents.value.values()].flat(),
        ...[...sentEvents.value.values()].flat(),
      ])
    );

  function isPending(
    item: FollowUpDetailItem
  ): boolean {
    return (
      pendingKeys.value.has(allocationKey(item.allocationId, item.allocationNb)) ||
      pendingKeys.value.has(item.allocationId)
    );
  }

  async function listEventNames(
    folder: string
  ): Promise<string[]> {
    try {
      return (await listFiles(folder))
        .map(file => file.name)
        .filter(name =>
          ATG_FILE_PATTERN.test(name) ||
          reallocationFitid(name) !== null
        );

    } catch {
      /* dossier absent (aucun traitement en cours) */
      return [];
    }
  }

  async function loadPending(): Promise<void> {
    if (!storageReady.value) {
      return;
    }

    try {
      const waiting =
        await listEventNames(EVENTS_FOLDER);

      const processing =
        await listEventNames(EVENT_PROCESSING_FOLDER);

      const next =
        new Map<string, string[]>();

      for (const [folder, names] of [
        [EVENTS_FOLDER, waiting],
        [EVENT_PROCESSING_FOLDER, processing],
      ] as const) {
        for (const name of names) {
          const known =
            waitingEvents.value.get(name) ??
            sentEvents.value.get(name);

          if (known) {
            next.set(name, known);
            continue;
          }

          const fitid =
            reallocationFitid(name);

          if (fitid !== null) {
            next.set(name, [fitid]);
            continue;
          }

          const content =
            await loadJSONFromFolder<unknown>(folder, name).catch(() => null);

          next.set(name, readAllocationTagsEventKeys(content));
        }
      }

      /* Demandes d'ici sorties des dossiers : statut du Mac. */
      const sent =
        new Map(sentEvents.value);

      for (const name of sent.keys()) {
        if (next.has(name)) {
          continue;
        }

        const status =
          await loadEventStatus(name);

        if (!status) {
          continue;
        }

        sent.delete(name);

        if (status.status === "success") {
          message.value =
            reallocationFitid(name) !== null
              ? "Sent back to Spending as a draft."
              : status.message;

          messageTone.value = "completed";
        } else {
          message.value = status.message || REJECTED_BY_SERVER;
          messageTone.value = "error";
        }
      }

      /*
        Un événement traité a déjà republié FollowUpDetails :
        les lignes sont relues avant de retirer leur
        « Pending », pour qu'elles changent d'un coup.
      */
      const someProcessed =
        [...waitingEvents.value.keys()].some(name => !next.has(name)) ||
        sent.size < sentEvents.value.size;

      if (someProcessed) {
        await loadLines();
      }

      waitingEvents.value = next;
      sentEvents.value = sent;

    } catch (err) {
      /* Erreur de lecture passagère : l'état affiché est gardé. */
      console.error("Unable to load pending tag changes", err);
    }
  }

  /* =========================
     Envoi
  ========================= */

  const sending =
    ref(false);

  async function setTags(
    changes: AllocationTagChange[]
  ): Promise<void> {
    if (!changes.length || sending.value) {
      return;
    }

    sending.value = true;
    message.value = "";

    try {
      for (
        let start = 0;
        start < changes.length;
        start += RECONCILIATION_MAX_ITEMS
      ) {
        const chunk =
          changes.slice(start, start + RECONCILIATION_MAX_ITEMS);

        const fileName =
          await emitEvent(
            RECONCILIATION_EVENT_TRIGRAM,
            buildAllocationTagsEvent(chunk)
          );

        sentEvents.value =
          new Map([
            ...sentEvents.value,
            [fileName, chunk.map(change => allocationKey(change.fitid, change.nb))],
          ]);
      }

    } catch (err) {
      message.value =
        err instanceof Error
          ? err.message
          : String(err);

      messageTone.value = "error";

    } finally {
      sending.value = false;
    }
  }

  /*
    Ré-allocation : chaque mouvement revient entier dans
    Spending (un REA par FITID).
  */
  async function requestReallocations(
    fitids: string[]
  ): Promise<void> {
    if (!fitids.length || sending.value) {
      return;
    }

    sending.value = true;
    message.value = "";

    try {
      for (const fitid of fitids) {
        const fileName =
          await emitReallocationRequest(fitid);

        sentEvents.value =
          new Map([
            ...sentEvents.value,
            [fileName, [fitid]],
          ]);
      }

    } catch (err) {
      message.value =
        err instanceof Error
          ? err.message
          : String(err);

      messageTone.value = "error";

    } finally {
      sending.value = false;
    }
  }



  /* =========================
     Surveillance
  ========================= */

  useDriveWatcher({
    folderId: FOLLOW_UP_FOLDER,
    lastKnownState: detailsRemoteState,
    onChanged: loadLines,
  });

  useDriveWatcher({
    folderId: EVENTS_FOLDER,
    lastKnownState: eventsRemoteState,
    onChanged: loadPending,
  });

  /* Le statut est écrit après le retrait de l'événement de events/. */
  useDriveWatcher({
    folderId: EVENT_STATUS_FOLDER,
    lastKnownState: statusRemoteState,
    onChanged: loadPending,
  });

  watch(
    storageReady,

    async ready => {
      if (!ready) {
        return;
      }

      await loadLines();
      await loadPending();
    },

    {
      immediate: true,
    }
  );

  return {
    lines,
    loading,
    loaded,
    loadError,
    isPending,
    sending,
    message,
    messageTone,
    setTags,
    requestReallocations,
  };
}
