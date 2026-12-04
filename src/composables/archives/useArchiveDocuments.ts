import {
  computed,
  ref,
  watch,
  type Ref,
} from "vue";

import { loadJSONFromFolder } from "@/services/driveAdapter";

import { useRemoteJson } from "@/composables/useRemoteJson";
import { useStorageAccess } from "@/composables/useStorageAccess";

import {
  ARCHIVE_FOLDER,
  ARCHIVE_INDEX_FILE,
  ARCHIVE_TO_FILE_FILE,
  archiveYearFile,
  readArchiveIndex,
  readArchiveToFile,
  readArchiveYear,
  TO_FILE_BUCKET,
  type ArchiveIndex,
  type ArchiveItem,
} from "@/contracts/archive";

/* =========================
   Documents d'archives

   Index des archives (archive/index.json), relu dès qu'il
   change : chaque nouvelle version recharge les fichiers
   qu'il désigne, toFile.json et les fichiers d'année.
   Contrat : src/contracts/archive.ts et
   ../Backend/docs/documents-contract.md (§ 7).

   Première version : tout est lu. Ensuite, seuls les
   fichiers dont l'updatedAt publié dans l'index diffère de
   celui de la copie gardée (ou pas encore lus) sont relus,
   et les années retirées de l'index sont oubliées. Index
   sans ces dates (plus ancien) : fichiers de foldersUpdated,
   ou tout si la liste est vide.

   Options :
   - ready : configuration chargée (archiveFolders) ; avant,
     aucun fichier n'est lu, sinon les groupes garderaient
     leur libellé et chaque dossier apparaîtrait deux fois ;
   - folderOfLabel : nom du dossier d'un groupe d'année
     (libellé « Bills » → « Factures ») ;
   - onLoaded : appelé après chaque chargement réussi.

   items reste modifiable par la vue (mise à jour immédiate
   d'un classement, retour arrière en cas d'échec). Stockage
   perdu : documents effacés.
========================= */

export interface ArchiveDocumentsOptions {
  ready: Ref<boolean>;
  folderOfLabel: (label: string) => string;
  onLoaded: () => void;
}

export function useArchiveDocuments(
  options: ArchiveDocumentsOptions
) {
  const {
    storageReady,
  } = useStorageAccess();

  const archiveIndex =
    useRemoteJson({
      folder:
        ARCHIVE_FOLDER,

      file:
        ARCHIVE_INDEX_FILE,

      read:
        readArchiveIndex,
    });

  const items =
    ref<ArchiveItem[]>([]);

  const itemsLoading =
    ref(false);

  const loaded =
    ref(false);

  const itemsError =
    ref<string | null>(null);

  const loading =
    computed(() =>
      archiveIndex.loading.value ||
      itemsLoading.value
    );

  const error =
    computed(() =>
      archiveIndex.error.value ??
      itemsError.value
    );

  /*
    Documents d’un fichier de l’index : « toFile » ou une
    année. Un fichier absent ne contient aucun document.
  */
  async function loadBucket(
    bucket: string
  ): Promise<ArchiveItem[]> {
    if (bucket === TO_FILE_BUCKET) {
      return readArchiveToFile(
        await loadJSONFromFolder<unknown>(
          ARCHIVE_FOLDER,
          ARCHIVE_TO_FILE_FILE
        )
      );
    }

    return readArchiveYear(
      await loadJSONFromFolder<unknown>(
        ARCHIVE_FOLDER,
        archiveYearFile(bucket)
      ),
      bucket,
      options.folderOfLabel
    );
  }

  /* Fichiers désignés par l'index : « toFile » et les années. */
  function indexBuckets(
    index: ArchiveIndex
  ): string[] {
    return [
      TO_FILE_BUCKET,
      ...index.years.map(String),
    ];
  }

  /*
    updatedAt publié pour un fichier ; null : inconnu (index
    sans dates, ou date manquante).
  */
  function publishedDate(
    index: ArchiveIndex,
    bucket: string
  ): string | null {
    if (index.yearsUpdatedAt === null) {
      return null;
    }

    return bucket === TO_FILE_BUCKET
      ? index.toFileUpdatedAt
      : index.yearsUpdatedAt[bucket] ?? null;
  }

  /*
    updatedAt des fichiers gardés, d'après l'index qui les a
    fait lire ; null : date inconnue, fichier relu à chaque
    nouvelle version de l'index.
  */
  const loadedDates =
    new Map<string, string | null>();

  /* Fichiers à relire pour une nouvelle version de l'index. */
  function bucketsToReload(
    index: ArchiveIndex
  ): string[] {
    const buckets =
      indexBuckets(index);

    if (index.yearsUpdatedAt === null) {
      const updated =
        index.foldersUpdated.filter(
          bucket =>
            buckets.includes(bucket)
        );

      return updated.length > 0
        ? updated
        : buckets;
    }

    return buckets.filter(bucket => {
      const date =
        publishedDate(index, bucket);

      return (
        date === null ||
        !loadedDates.has(bucket) ||
        loadedDates.get(bucket) !== date
      );
    });
  }

  /*
    Lecture complète (première version de l’index), ou
    partielle : seuls les fichiers à relire le sont, les
    autres documents gardés sauf ceux des années retirées.
    Échec d'une lecture partielle : copie gardée, fichiers
    relus à la version suivante de l'index.
  */
  async function load(
    index: ArchiveIndex,
    partial: boolean
  ) {
    const kept =
      indexBuckets(index);

    const buckets =
      partial
        ? bucketsToReload(index)
        : kept;

    for (const bucket of [...loadedDates.keys()]) {
      if (!kept.includes(bucket)) {
        loadedDates.delete(bucket);
      }
    }

    if (!partial) {
      itemsLoading.value =
        true;
    }

    itemsError.value =
      null;

    try {
      const loadedItems =
        (
          await Promise.all(
            buckets.map(loadBucket)
          )
        ).flat();

      items.value =
        partial
          ? [
              ...items.value.filter(
                item =>
                  kept.includes(
                    item.sourceBucket
                  ) &&
                  !buckets.includes(
                    item.sourceBucket
                  )
              ),
              ...loadedItems,
            ]
          : loadedItems;

      for (const bucket of buckets) {
        loadedDates.set(
          bucket,
          publishedDate(index, bucket)
        );
      }

      loaded.value =
        true;

      options.onLoaded();

    } catch (err) {
      console.error(
        "Archive loading failed",
        err
      );

      for (const bucket of buckets) {
        loadedDates.set(
          bucket,
          null
        );
      }

      if (!partial) {
        itemsError.value =
          err instanceof Error
            ? err.message
            : "Failed to load archive";
      }

    } finally {
      itemsLoading.value =
        false;
    }
  }

  /* Dernière version de l'index chargée ; null : aucune. */
  let loadedIndex: ArchiveIndex | null =
    null;

  watch(
    [
      () => archiveIndex.data.value,
      options.ready,
    ],

    async ([index, ready]) => {
      if (
        !index ||
        !ready ||
        index === loadedIndex
      ) {
        return;
      }

      const partial =
        loaded.value &&
        loadedIndex !== null;

      loadedIndex =
        index;

      if (partial) {
        /*
          L’index peut être publié un instant avant les
          fichiers qu’il désigne.
        */
        await new Promise<void>(
          resolve =>
            window.setTimeout(
              resolve,
              200
            )
        );
      }

      await load(
        index,
        partial
      );
    }
  );

  watch(
    storageReady,
    ready => {
      if (!ready) {
        loaded.value =
          false;

        loadedIndex =
          null;

        loadedDates.clear();

        items.value =
          [];
      }
    }
  );

  return {
    items,
    loaded,
    loading,
    error,
  };
}
