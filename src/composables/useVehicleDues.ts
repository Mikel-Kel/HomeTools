import { computed } from "vue";

import { useRemoteJson } from "@/composables/useRemoteJson";

import {
  INDICATORS_FILE,
  INDICATORS_FOLDER,
  indicatorValuesFile,
  isMeasuredDuring,
  readIndicators,
  readIndicatorValues,
  VEHICLES_FAMILY_ID,
} from "@/contracts/indicators";

import {
  sanDue,
  serviceDateDue,
  serviceKmState,
  type DateDue,
  type DueState,
} from "@/utils/vehicleService";

import { formatDate } from "@/utils/dateFormat";

/* =========================
   Échéances des véhicules à ce jour (accueil)

   Véhicules mesurés aujourd'hui (famille Vehicles de
   indicators/indicators.json, avec une fiche d'entretien),
   dernier relevé de values-1.json. Mêmes règles que la page
   Indicators (src/utils/vehicleService.ts), appliquées à la
   date du jour : choix de Michel, une seule source de règles
   plutôt qu'un calcul du Mac.
   Fichiers facultatifs : sans eux, aucune échéance.
========================= */

export interface VehicleDue {
  itemId: number;
  label: string;
  lastKm: number | null;
  lastReadingDate: string | null;
  nextServiceKm: number | null;
  remainingKm: number | null;
  kmState: DueState;
  serviceDate: DateDue;

  /* Le plus pressant du kilométrage et du service annuel. */
  serviceState: DueState;
  san: DateDue;
}

const STATE_RANK: Record<DueState, number> = {
  overdue: 0,
  soon: 1,
  ok: 2,
};

export function worstState(
  a: DueState,
  b: DueState
): DueState {
  return STATE_RANK[a] <= STATE_RANK[b] ? a : b;
}

export function compareStates(
  a: DueState,
  b: DueState
): number {
  return STATE_RANK[a] - STATE_RANK[b];
}

export function useVehicleDues() {
  const indicators =
    useRemoteJson({
      folder: INDICATORS_FOLDER,
      file: INDICATORS_FILE,
      read: readIndicators,
      optional: true,
    });

  const values =
    useRemoteJson({
      folder: INDICATORS_FOLDER,
      file: indicatorValuesFile(VEHICLES_FAMILY_ID),
      read: readIndicatorValues,
      optional: true,
    });

  const vehicles =
    computed<VehicleDue[]>(() => {
      const today =
        formatDate(new Date(), "iso");

      const readings =
        values.data.value ?? [];

      return (indicators.data.value?.items ?? [])
        .filter(item =>
          item.familyId === VEHICLES_FAMILY_ID &&
          item.service !== null &&
          isMeasuredDuring(item, today, today)
        )
        .sort((a, b) =>
          a.seq - b.seq ||
          a.label.localeCompare(b.label)
        )
        .map(item => {
          const last =
            readings
              .filter(value => value.itemId === item.itemId && value.date <= today)
              .reduce<typeof readings[number] | null>(
                (latest, value) =>
                  !latest || value.date > latest.date ? value : latest,
                null
              );

          const nextServiceKm =
            item.service?.nextServiceKm ?? null;

          const remainingKm =
            nextServiceKm !== null && last
              ? nextServiceKm - last.value
              : null;

          const kmState =
            serviceKmState(remainingKm, item.service);

          const serviceDate =
            serviceDateDue(item.service, today);

          return {
            itemId: item.itemId,
            label: item.label,
            lastKm: last?.value ?? null,
            lastReadingDate: last?.date ?? null,
            nextServiceKm,
            remainingKm,
            kmState,
            serviceDate,
            serviceState: worstState(kmState, serviceDate.state),
            san: sanDue(item.service, today),
          };
        });
    });

  return {
    vehicles,
  };
}
