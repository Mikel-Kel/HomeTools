import { alertDialog, confirmDialog } from "@/services/dialog/appDialog";

import {
  clearTargetEnvironment,
  readTargetEnvironment,
  storeTargetEnvironment,
} from "./browserStorage";

import { environment } from "./environmentState";

/* =========================
   Visite d'un autre environnement (contrat, §3.5 et §10)

   Réservée aux opérateurs : le proxy publie les
   environnements permis (whoami) et refuse les autres.
   Le choix reste sur l'appareil jusqu'au prochain
   changement ; en changer recharge l'app sur l'accueil,
   pour ne rien garder de l'environnement précédent.
========================= */

/*
  Environnement demandé, lu une seule fois par chargement :
  un changement fait dans un autre onglet ne s'applique ici
  qu'au prochain rechargement. null : environnement
  d'origine, aucun en-tête envoyé (proxyClient.ts).
*/
export const requestedEnvironment: string | null =
  readTargetEnvironment();

function reloadOnHome() {
  window.history.replaceState(null, "", "#/");
  window.location.reload();
}

/* Retour à l'environnement d'origine, aussi depuis l'écran bloquant (AppUnavailable.vue). */
export function returnToHomeEnvironment() {
  clearTargetEnvironment();
  reloadOnHome();
}

/* Choix de l'utilisateur (AuthenticationView.vue), après confirmation. */
export async function switchEnvironment(
  env: string
) {
  const current =
    environment.value;

  const target =
    current?.environments.find(item => item.env === env);

  if (!current || !target || env === current.env) {
    return;
  }

  const confirmed =
    await confirmDialog({
      title: `Switch to ${target.label}?`,
      message:
        "The app reloads; anything not saved on this page is lost.\n\n" +
        `Everything you then do applies to the data of ${target.label}.`,
      confirmLabel: "Switch",
    });

  if (!confirmed) {
    return;
  }

  if (env === current.homeEnv) {
    returnToHomeEnvironment();
    return;
  }

  if (!storeTargetEnvironment(env)) {
    await alertDialog({
      title: "Environment not changed",
      message: "This browser does not allow the app to store the choice.",
    });
    return;
  }

  reloadOnHome();
}
