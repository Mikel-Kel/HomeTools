import { isProxyConfigured, ProxyError, proxyFetch } from "@/services/proxy/proxyClient";
import { SERVER_NOT_ANSWERING } from "@/services/events/requestMessages";
import { hasCapability, hasLocalFiles } from "@/services/environment/environmentState";
import { shallowRef } from "vue";
import { detectDevice, isPWA } from "@/utils/deviceDetection";

/* =========================
   Ouverture d'un document d'archives

   Par le proxy Tailscale : disque sur le Mac serveur,
   magasin S3 archives ailleurs. Utilisée par
   DocumentsArchiveView.vue (openDocument) et Follow-up
   (factures à venir) ; l'aperçu de la fiche de classement
   lit le PDF par loadArchiveDocumentUrl.
   Sur Mac (choix de Michel du 2026-12-22) : PDF dans la
   fenêtre flottante de HomeTools (ArchiveDocumentWindow.vue,
   montée dans App.vue), sans Aperçu ni autre fenêtre, donc
   sans changer d'espace quand l'app est en plein écran ;
   Aperçu reste proposé par la fenêtre sur le Mac serveur.
   iPad : PDF dans la fenêtre de l'app, inchangé.
========================= */

/*
  Archives sur le disque de cet appareil : l'environnement a
  la capacité localArchive et l'appareil est le serveur
  (§3.4), hors visite d'un autre environnement (§10). Alors seulement, le PDF est lu sur le disque
  (/api/local/read), ou ouvert dans Aperçu (/api/local/open) à la demande.
  Ailleurs, iPad compris : lu dans le magasin S3 archives de
  l'environnement et affiché dans le navigateur.
*/
function archivesOnThisDevice(): boolean {
  return (
    hasCapability("localArchive") &&
    hasLocalFiles()
  );
}

async function openNativelyOnMac(
  physicalName: string
): Promise<boolean> {
  if (!isProxyConfigured()) {
    return false;
  }

  try {
    /*
      Délai court : en cas d'échec, l'affichage dans le
      navigateur prend le relais.
    */
    const response =
      await proxyFetch(
        "/api/local/open",
        {
          method: "POST",
          params: { key: physicalName },
          timeoutMs: 10_000,
        }
      );

    return response.ok;

  } catch (err) {
    console.error(
      "Native open via proxy failed",
      err
    );

    return false;
  }
}

const LOCAL_SOURCE =
  "local archive";

const STORE_SOURCE =
  "archive storage";

/*
  Distingue un vrai "fichier absent" (404) d'un autre
  echec (reseau, Tailscale pas encore reconnecte, cle
  invalide, etc.) - utile pour diagnostiquer les
  echecs intermittents sur iPad.
*/
function readFailure(
  source: string,
  response: Response
): string {
  return response.status === 404
    ? `Document not found in ${source}`
    : `Read from ${source} failed (HTTP ${response.status})`;
}

/*
  Lecture du PDF par le proxy, renvoyée en URL blob: :
  - sur le Mac serveur (archivesOnThisDevice) : sur le
    disque, /api/local/read ; si la copie locale ne l'a pas
    (404 : en retard, ou fichier pas téléchargé par iCloud),
    dans le magasin S3 archives, qui fait référence (§6,
    §10). Une autre erreur ne déclenche pas de repli ;
  - ailleurs : magasin S3 archives de l'environnement,
    /api/s3/read (octets bruts, §5.3).
  La clé est le même chemin relatif sur le disque et dans le
  magasin ; le proxy essaie ses formes NFC et NFD.
  Le délai de proxyFetch ne court que jusqu'aux en-têtes :
  un gros PDF n'est pas coupé pendant son téléchargement.
*/
async function fetchArchiveDocumentUrl(
  physicalName: string
): Promise<string> {
  let localFailure =
    "";

  if (archivesOnThisDevice()) {
    const localResponse =
      await proxyFetch(
        "/api/local/read",
        { params: { key: physicalName } }
      );

    if (localResponse.ok) {
      return toPdfObjectUrl(
        localResponse,
        physicalName
      );
    }

    localFailure =
      readFailure(LOCAL_SOURCE, localResponse);

    if (localResponse.status !== 404) {
      throw new Error(localFailure);
    }
  }

  const response =
    await proxyFetch(
      "/api/s3/read",
      { params: { store: "archives", key: physicalName } }
    );

  if (!response.ok) {
    const storeFailure =
      readFailure(STORE_SOURCE, response);

    throw new Error(
      localFailure
        ? `${localFailure}. ${storeFailure}.`
        : `${storeFailure}.`
    );
  }

  return toPdfObjectUrl(
    response,
    physicalName
  );
}

/*
  PDF en URL blob: pour un aperçu dans la page (fiche de
  classement) : même lecture que l'ouverture, jamais Aperçu ni
  nouvel onglet. L'appelant libère l'URL (revokeObjectURL).
*/
export async function loadArchiveDocumentUrl(
  physicalName: string
): Promise<string> {
  try {
    return await fetchArchiveDocumentUrl(
      physicalName
    );

  } catch (err) {
    if (
      err instanceof ProxyError &&
      (err.kind === "unreachable" || err.kind === "timeout")
    ) {
      throw new Error(SERVER_NOT_ANSWERING);
    }

    throw err;
  }
}

async function toPdfObjectUrl(
  response: Response,
  physicalName: string
): Promise<string> {
  let blob =
    await response.blob();

  /*
    Objet S3 sans type enregistré (application/octet-stream) :
    l'iPad le téléchargerait au lieu de l'afficher.
  */
  if (
    blob.type !== "application/pdf" &&
    physicalName.toLowerCase().endsWith(".pdf")
  ) {
    blob =
      new Blob([blob], { type: "application/pdf" });
  }

  /*
    L'URL blob:// generee ici n'est valide que dans cet onglet
    et est liberee automatiquement par le navigateur a sa
    fermeture - pas besoin de revokeObjectURL manuel pour ce
    cas d'usage ponctuel (ouverture d'un document).
  */
  return URL.createObjectURL(blob);
}

/* =========================
   Fenêtre flottante (Mac)
========================= */

export type DocumentWindowState = {
  physicalName: string;
  url: string | null;
  error: string | null;
};

/* Document affiché, lu par ArchiveDocumentWindow.vue ; null : fermée. */
export const documentWindow =
  shallowRef<DocumentWindowState | null>(null);

/* Dernière demande : un document arrivé après un autre choix est ignoré. */
let windowRequest = 0;

function releaseWindowUrl() {
  const url =
    documentWindow.value?.url;

  if (url) {
    URL.revokeObjectURL(url);
  }
}

/* Affiche physicalName dans la fenêtre, qui remplace le document précédent. */
export async function showInDocumentWindow(
  physicalName: string
): Promise<void> {
  const request =
    ++windowRequest;

  releaseWindowUrl();

  documentWindow.value = {
    physicalName,
    url: null,
    error: null,
  };

  try {
    const url =
      await loadArchiveDocumentUrl(
        physicalName
      );

    if (request !== windowRequest) {
      URL.revokeObjectURL(url);
      return;
    }

    documentWindow.value = {
      physicalName,
      url,
      error: null,
    };

  } catch (err) {
    if (request !== windowRequest) {
      return;
    }

    console.error(
      "Failed to load archive document",
      physicalName,
      err
    );

    documentWindow.value = {
      physicalName,
      url: null,
      error: err instanceof Error
        ? err.message
        : String(err),
    };
  }
}

export function closeDocumentWindow() {
  windowRequest++;
  releaseWindowUrl();
  documentWindow.value = null;
}

/* Aperçu proposé par la fenêtre : archives sur le disque de ce Mac. */
export function canOpenInPreview(): boolean {
  return archivesOnThisDevice();
}

/* Ouvre physicalName dans Aperçu (Mac serveur) ; false en cas d'échec. */
export function openInPreview(
  physicalName: string
): Promise<boolean> {
  return openNativelyOnMac(
    physicalName
  );
}

/*
  Ouvre le document de chemin physicalName ; renvoie null,
  ou la raison de l'échec, à afficher.
*/
export async function openArchiveDocument(
  physicalName: string
): Promise<string | null> {
  if (!physicalName) {
    return "This document has no file.";
  }

  if (detectDevice() === "Mac") {
    void showInDocumentWindow(
      physicalName
    );

    return null;
  }

  try {
    const objectUrl =
      await fetchArchiveDocumentUrl(
        physicalName
      );

    if (isPWA()) {
      /*
        PWA installée (écran d'accueil de l'iPad, Dock ou
        Chrome sur Mac) : le PDF s'affiche dans la fenêtre de
        l'app, comme sur l'iPad. window.open() y est peu
        fiable (pas d'onglets, échec souvent silencieux sur
        iOS) et ouvrirait une fenêtre de navigateur sur Mac.
      */
      window.location.href =
        objectUrl;

      return null;
    }

    window.open(
      objectUrl,
      "_blank",
      "noopener"
    );

    return null;

  } catch (err) {
    console.error(
      "Failed to open archive document",
      physicalName,
      err
    );

    if (
      err instanceof ProxyError &&
      (err.kind === "unreachable" || err.kind === "timeout")
    ) {
      return SERVER_NOT_ANSWERING;
    }

    return err instanceof Error
      ? err.message
      : String(err);
  }
}
