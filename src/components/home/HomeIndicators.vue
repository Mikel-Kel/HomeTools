<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";

import { useAppParameters } from "@/composables/useAppParameters";
import { useRemoteJson } from "@/composables/useRemoteJson";

import {
  compareStates,
  useVehicleDues,
  worstState,
  type VehicleDue,
} from "@/composables/useVehicleDues";

import {
  HOME_INDICATORS_FILE,
  HOME_INDICATORS_FOLDER,
  readHomeIndicators,
  type CardBillLine,
  type ReconciliationSpread,
} from "@/contracts/homeIndicators";

import { HOME_ALERT_DEFAULTS } from "@/contracts/homeAlerts";

import type { ReconciliationSet } from "@/contracts/reconciliation";

import {
  readSpending,
  SPENDING_FILE,
  SPENDING_FOLDER,
} from "@/contracts/spending";

import {
  useWinesToDrink,
  type WineToDrink,
} from "@/composables/useWinesToDrink";

import { hasCapability } from "@/services/environment/environmentState";

import type { DueState } from "@/utils/vehicleService";

import {
  formatAmount,
  formatInteger,
} from "@/utils/amountFormat";
import { formatDate } from "@/utils/dateFormat";

/* =========================
   Indicateurs de l'accueil

   settings/homeIndicators.json, calculé et publié par le Mac
   (contrat src/contracts/homeIndicators.ts). Section « Bank balances »
   sur deux lignes : total en CHF des comptes, puis des
   prochaines factures des cartes de crédit (choix de Michel :
   la facture déjà émise n'est que dans le détail) ; détail
   par compte et par carte dans l'info-bulle. Aucun calcul
   sur ces chiffres. Les deux lignes ouvrent le Ledger.

   Troisième ligne, « To allocate » : mouvements de
   spending/spending.json (le fichier de Spending, toujours à
   jour), nombre et somme des montants en valeur absolue, sans
   compensation (choix de Michel), détail par compte dans
   l'info-bulle ; ouvre Spending.

   Section « Follow-up » : allocations « To be reimbursed »
   (toutes années, calculées par le Mac), nombre, total et
   date de la plus ancienne, liste dans l'info-bulle ; ouvre
   la vue « To be reimbursed » de Follow-up. Puis une ligne par
   ensemble de rapprochement (Transfers, Off B/S) : écart In − Out
   des allocations ouvertes sur 18 mois, calculé par le Mac, nombre
   de lignes ouvertes de chaque côté, détail dans l'info-bulle ;
   ouvre la page Reconciliation sur l'ensemble. Enfin « Off
   budget » : dépenses hors budget de l'année (calculées par le
   Mac), nombre et total de l'année précédente, détail par
   catégorie dans l'info-bulle ; ouvre la page Off budget
   (anneau des catégories et sous-catégories, allocations).

   Section « Vehicles » (points 8 et 9 de l'accueil) : prochain
   service et prochain contrôle SAN, le véhicule le plus pressé
   en tête, nombre de véhicules en retard ou bientôt dus, liste
   dans l'info-bulle. Échéances calculées par la PWA à la date
   du jour avec les règles de la page Indicators (choix de
   Michel, useVehicleDues) ; ouvre Indicators sur les véhicules
   avec la capacité portfolio.

   Section « Wine cellar » (point 10, capacité wineCellar) :
   bouteilles à boire cette année ou en retard, puis l'année
   prochaine (12 mois, dates à l'année), d'après l'année
   « Drink before » des vins en stock (useWinesToDrink), liste
   dans l'info-bulle ; ouvre Wine cellar trié par « Drink
   before ». Puis « Value » : valeur de marché des vins en
   stock, prix d'achat et plus-value dans l'indication, détail
   par couleur dans l'info-bulle (somme de la PWA,
   useWinesToDrink) ; ouvre Wine cellar.

   Montant estimé (facture pas encore classée, prochaine
   facture) ou solde sans relevé (report ou aucun) : en
   italique, comme dans le Ledger.
========================= */

/*
  Partie de l'accueil affichée (choix de Michel) : « alerts »,
  seulement ce qui demande de l'attention, en tête ; « finance »
  (soldes, suivi) et « home » (véhicules, cave), dans les onglets.
*/
const props =
  defineProps<{
    section: "alerts" | "finance" | "home";
  }>();

const showFinance =
  computed(() => props.section === "finance");

const showHome =
  computed(() => props.section === "home");

const indicators =
  useRemoteJson({
    folder:
      HOME_INDICATORS_FOLDER,

    file:
      HOME_INDICATORS_FILE,

    read:
      readHomeIndicators,

    optional:
      true,
  });

const accounts =
  computed(() =>
    indicators.data.value?.accounts ?? null
  );

const cards =
  computed(() =>
    indicators.data.value?.cards ?? null
  );

const router =
  useRouter();

const spendingFile =
  useRemoteJson({
    folder:
      SPENDING_FOLDER,

    file:
      SPENDING_FILE,

    read:
      readSpending,

    optional:
      true,
  });

interface UnallocatedTotal {
  label: string;
  count: number;
  absoluteAmount: number;
  oldestDate: string | null;
}

function oldestOf(
  dates: (string | null)[]
): string | null {
  return dates
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(0) ?? null;
}

/* Par compte, dans l'ordre de Spending ; montants en valeur absolue. */
const unallocatedByAccount =
  computed<UnallocatedTotal[]>(() => {
    const file =
      spendingFile.data.value;

    if (!file) {
      return [];
    }

    return file.accounts.map(account => {
      const records =
        file.records.filter(
          record => record.accountId === account.id
        );

      return {
        label: account.label,
        count: records.length,
        absoluteAmount: records.reduce(
          (total, record) =>
            total + Math.abs(record.amount),
          0
        ),
        oldestDate: oldestOf(records.map(record => record.date)),
      };
    });
  });

const unallocated =
  computed<UnallocatedTotal | null>(() =>
    spendingFile.data.value
      ? {
          label: "To allocate",
          count: unallocatedByAccount.value.reduce(
            (total, account) => total + account.count,
            0
          ),
          absoluteAmount: unallocatedByAccount.value.reduce(
            (total, account) => total + account.absoluteAmount,
            0
          ),
          oldestDate: oldestOf(
            unallocatedByAccount.value.map(account => account.oldestDate)
          ),
        }
      : null
  );

const unallocatedTitle =
  computed(() =>
    [
      ...unallocatedByAccount.value.map(account =>
        `${account.label}: ${account.count} movement${account.count === 1 ? "" : "s"},` +
        ` ${formatAmount(account.absoluteAmount)}`
      ),
      "Absolute amounts, no netting. Click to open Spending.",
    ].join("\n")
  );

const toBeReimbursed =
  computed(() =>
    indicators.data.value?.toBeReimbursed ?? null
  );

const toBeReimbursedTitle =
  computed(() =>
    (toBeReimbursed.value?.items ?? [])
      .map(item =>
        `${formatDate(item.valueDate, "text")}: ${formatAmount(item.amount)}` +
        (item.comment ? ` — ${item.comment}` : "")
      )
      .concat("Click to open Follow-up")
      .join("\n")
  );

async function openToBeReimbursed() {
  await router.push({
    name: "followup",
    query: {
      filter: "toBeReimbursed",
    },
  });
}

const reconciliation =
  computed(() =>
    indicators.data.value?.reconciliation ?? []
  );

const RECONCILIATION_LABELS: Record<ReconciliationSet, string> = {
  TRANSFERS: "Transfers",
  OFF_BS: "Off B/S",
};

function reconciliationHint(
  spread: ReconciliationSpread
): string {
  return spread.inCount || spread.outCount
    ? `${spread.inCount} in · ${spread.outCount} out open`
    : "all reconciled";
}

function reconciliationTitle(
  spread: ReconciliationSpread
): string {
  const lines =
    (count: number) =>
      `${count} line${count === 1 ? "" : "s"}`;

  return [
    `In: ${lines(spread.inCount)}, ${formatAmount(spread.inChf)}`,
    `Out: ${lines(spread.outCount)}, ${formatAmount(spread.outChf)}`,
    ...(spread.oldestDate
      ? [`Oldest open: ${formatDate(spread.oldestDate, "text")}`]
      : []),
    "Open lines of the last 18 months. Click to open Reconciliation.",
  ].join("\n");
}

const offBudget =
  computed(() =>
    indicators.data.value?.offBudget ?? null
  );

const offBudgetHint =
  computed(() => {
    const value =
      offBudget.value;

    if (!value) {
      return "";
    }

    return (
      (value.count
        ? `${value.count} allocation${value.count === 1 ? "" : "s"}`
        : "none") +
      ` · ${value.previousYear}: ${formatAmount(value.previousTotalChf)}`
    );
  });

const offBudgetTitle =
  computed(() => {
    const value =
      offBudget.value;

    if (!value) {
      return "";
    }

    return [
      ...value.categories.flatMap(category => [
        `${category.label}: ${formatAmount(category.totalChf)}`,
        ...category.subCategories.map(sub =>
          `   ${sub.label}: ${formatAmount(sub.totalChf)}`
        ),
      ]),
      ...(value.incomeCount
        ? [`Off-budget income (not deducted): ${formatAmount(value.incomeChf)}`]
        : []),
      `Expenses of the whole year ${value.year}. Click to open Off budget.`,
    ].join("\n");
  });

async function openOffBudget() {
  await router.push({
    name: "offBudget",
  });
}

/* =========================
   Véhicules
========================= */

const {
  vehicles,
} = useVehicleDues();

const indicatorsLink =
  computed(() =>
    hasCapability("portfolio")
  );

function dueClass(
  state: DueState
): string {
  return state === "ok"
    ? ""
    : `due-${state}`;
}

function stateSuffix(
  state: DueState
): string {
  return state === "ok"
    ? ""
    : ` — ${state}`;
}

function stateCounts(
  states: DueState[]
): string {
  const overdue =
    states.filter(state => state === "overdue").length;

  const soon =
    states.filter(state => state === "soon").length;

  return [
    ...(overdue ? [`${overdue} overdue`] : []),
    ...(soon ? [`${soon} soon`] : []),
  ]
    .map(part => ` · ${part}`)
    .join("");
}

function dueDate(
  date: string | null
): string {
  return date
    ? formatDate(date, "short")
    : "—";
}

/*
  Services : le plus pressé d'abord (état, puis échéance du
  service annuel, puis distance restante).
*/
const services =
  computed(() =>
    [...vehicles.value].sort((a, b) =>
      compareStates(a.serviceState, b.serviceState) ||
      (a.serviceDate.due ?? "9999").localeCompare(b.serviceDate.due ?? "9999") ||
      (a.remainingKm ?? Infinity) - (b.remainingKm ?? Infinity)
    )
  );

/* Montant de la ligne : distance restante, ou date si c'est elle qui presse. */
function serviceAmount(
  vehicle: VehicleDue
): string {
  return vehicle.remainingKm !== null &&
    compareStates(vehicle.kmState, vehicle.serviceDate.state) <= 0
    ? `${formatInteger(vehicle.remainingKm)} km`
    : dueDate(vehicle.serviceDate.due);
}

const nextService =
  computed(() =>
    services.value[0] ?? null
  );

const servicesHint =
  computed(() =>
    nextService.value
      ? nextService.value.label +
        stateCounts(services.value.map(vehicle => vehicle.serviceState))
      : ""
  );

const servicesTitle =
  computed(() =>
    [
      ...services.value.map(vehicle =>
        `${vehicle.label}: ` +
        (vehicle.remainingKm !== null
          ? `${formatInteger(vehicle.remainingKm)} km left` +
            ` (next at ${formatInteger(vehicle.nextServiceKm)} km)`
          : "no mileage") +
        `, yearly ${dueDate(vehicle.serviceDate.due)}` +
        stateSuffix(vehicle.serviceState)
      ),
      "Mileage of the last reading." +
        (indicatorsLink.value ? " Click to open Indicators." : ""),
    ].join("\n")
  );

/* SAN : par échéance, la plus proche d'abord (sans échéance en dernier). */
const sanList =
  computed(() =>
    [...vehicles.value].sort((a, b) =>
      (a.san.due ?? "9999").localeCompare(b.san.due ?? "9999")
    )
  );

const nextSan =
  computed(() =>
    sanList.value[0] ?? null
  );

const sanHint =
  computed(() =>
    nextSan.value
      ? nextSan.value.label +
        stateCounts(sanList.value.map(vehicle => vehicle.san.state))
      : ""
  );

const sanTitle =
  computed(() =>
    [
      ...sanList.value.map(vehicle =>
        `${vehicle.label}: ${dueDate(vehicle.san.due)}` +
        stateSuffix(vehicle.san.state)
      ),
      "Periodic inspection (SAN)." +
        (indicatorsLink.value ? " Click to open Indicators." : ""),
    ].join("\n")
  );

async function openVehicles() {
  if (!indicatorsLink.value) {
    return;
  }

  await router.push({
    name: "indicators",
    query: {
      family: "vehicles",
    },
  });
}

/* =========================
   Cave à vins
========================= */

const wineCellarShown =
  computed(() =>
    hasCapability("wineCellar")
  );

const {
  loaded: winesLoaded,
  currentYear,
  toDrink: winesToDrink,
  nextYear: winesNextYear,
  valuation: cellarValue,
} = useWinesToDrink();

function signedAmount(
  value: number
): string {
  return `${value >= 0 ? "+" : "−"}${formatAmount(Math.abs(value))}`;
}

const cellarValueHint =
  computed(() =>
    `cost ${formatAmount(cellarValue.value.purchaseChf)} · ` +
    signedAmount(cellarValue.value.marketChf - cellarValue.value.purchaseChf)
  );

const cellarValueTitle =
  computed(() => {
    const value =
      cellarValue.value;

    return [
      ...value.byColor.map(color =>
        `${color.label}: ${color.bottles} bottle${color.bottles === 1 ? "" : "s"}, ` +
        `${formatAmount(color.marketChf)} (cost ${formatAmount(color.purchaseChf)})`
      ),
      `Total: ${value.bottles} bottles, ${formatAmount(value.marketChf)}` +
        ` (cost ${formatAmount(value.purchaseChf)})`,
      ...(value.estimatedPurchaseChf
        ? [`Estimated purchase prices: ${formatAmount(value.estimatedPurchaseChf)} of the cost.`]
        : []),
      ...(value.withoutMarket
        ? [`${value.withoutMarket} wine${value.withoutMarket === 1 ? "" : "s"} without market value.`]
        : []),
      ...(value.withoutPurchase
        ? [`${value.withoutPurchase} wine${value.withoutPurchase === 1 ? "" : "s"} without purchase price.`]
        : []),
      "Market value of the wines in stock. Click to open Wine cellar.",
    ].join("\n");
  });

async function openCellar() {
  await router.push({
    name: "wineCellar",
  });
}

function bottleCount(
  list: WineToDrink[]
): number {
  return list.reduce((sum, item) => sum + item.wine.quantity, 0);
}

function wineCount(
  list: WineToDrink[]
): string {
  return list.length
    ? `${list.length} wine${list.length === 1 ? "" : "s"}`
    : "none";
}

const lateWines =
  computed(() =>
    winesToDrink.value.filter(item => item.late).length
  );

function wineTitle(
  list: WineToDrink[],
  note: string
): string {
  return [
    ...list.map(({ wine, late }) =>
      `${wine.name}${wine.vintage ? ` ${wine.vintage}` : ""}: ` +
      `${wine.quantity} bottle${wine.quantity === 1 ? "" : "s"}, ` +
      `drink before ${wine.drinkBefore}` +
      (late ? " — late" : "")
    ),
    `${note} Click to open Wine cellar.`,
  ].join("\n");
}

async function openWineCellar() {
  await router.push({
    name: "wineCellar",
    query: {
      view: "toDrink",
    },
  });
}

async function openReconciliation(
  set: ReconciliationSet
) {
  await router.push({
    name: "reconciliation",
    query: {
      set,
    },
  });
}

async function openLedger() {
  await router.push({
    name: "ledger",
  });
}

async function openSpending() {
  await router.push({
    name: "spending",
  });
}

const hasData =
  computed(() =>
    Boolean(
      accounts.value?.items.length ||
      cards.value?.items.length ||
      unallocated.value
    )
  );

/* =========================
   Alertes

   Seulement ce qui demande de l'attention, le plus grave en
   tête ; même info-bulle et même clic que la ligne détaillée.
========================= */

type AlertLevel = "critical" | "warning" | "info";

interface HomeAlert {
  key: string;
  level: AlertLevel;
  label: string;
  hint: string;
  value: string;
  title: string;
  open: () => void;
}

const ALERT_RANK: Record<AlertLevel, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/* Seuils : section homeAlerts d'AppParameters.json (src/contracts/homeAlerts.ts). */
const { appParameters } =
  useAppParameters();

const thresholds =
  computed(() =>
    appParameters.value?.homeAlerts ?? HOME_ALERT_DEFAULTS
  );

function daysFromToday(
  isoDate: string
): number {
  const today =
    new Date();

  const midnight =
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());

  return Math.round(
    (Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) - midnight) / 86_400_000
  );
}

function vehicleAlert(
  key: string,
  label: string,
  states: DueState[],
  value: string,
  title: string
): HomeAlert | null {
  const worst =
    states.reduce<DueState>((a, b) => worstState(a, b), "ok");

  return worst === "ok"
    ? null
    : {
        key,
        level: worst === "overdue" ? "critical" : "warning",
        label,
        hint: stateCounts(states).replace(/^ · /, ""),
        value,
        title,
        open: openVehicles,
      };
}

const alerts =
  computed<HomeAlert[]>(() => {
    const list: (HomeAlert | null)[] = [];

    const payment =
      nextPaymentDate.value;

    if (
      cards.value &&
      payment &&
      daysFromToday(payment) <= thresholds.value.cardDueDays
    ) {
      list.push({
        key: "cards",
        level: "warning",
        label: "Credit card bill",
        hint: `due ${shortDate(payment)}`,
        value: formatAmount(cards.value.nextTotalChf),
        title: cardsTitle.value,
        open: openLedger,
      });
    }

    for (const account of accounts.value?.items ?? []) {
      if (
        account.balanceChf !== null &&
        account.balanceChf < thresholds.value.lowBalanceChf
      ) {
        list.push({
          key: `balance-${account.accountId}`,
          level: account.balanceChf < 0 ? "critical" : "warning",
          label: `Low balance — ${account.label}`,
          hint: account.balanceDate ? shortDate(account.balanceDate) : "",
          value: `${account.currency === "CHF" ? "" : `${account.currency} `}${formatAmount(account.balance)}`,
          title: accountsTitle.value,
          open: openLedger,
        });
      }
    }

    const toAllocate =
      unallocated.value;

    if (toAllocate?.count) {
      const late =
        toAllocate.oldestDate !== null &&
        -daysFromToday(toAllocate.oldestDate) > thresholds.value.unallocatedLateDays;

      list.push({
        key: "unallocated",
        level:
          toAllocate.absoluteAmount > thresholds.value.unallocatedHighChf
            ? "critical"
            : late ? "warning" : "info",
        label: "To allocate",
        hint:
          `${toAllocate.count} movement${toAllocate.count === 1 ? "" : "s"}` +
          (toAllocate.oldestDate ? ` since ${formatDate(toAllocate.oldestDate, "text")}` : ""),
        value: formatAmount(toAllocate.absoluteAmount),
        title: unallocatedTitle.value,
        open: openSpending,
      });
    }

    const reimbursed =
      toBeReimbursed.value;

    if (reimbursed?.count) {
      const late =
        reimbursed.oldestDate !== null &&
        -daysFromToday(reimbursed.oldestDate) > thresholds.value.reimburseLateDays;

      list.push({
        key: "toBeReimbursed",
        level: late ? "warning" : "info",
        label: "To be reimbursed",
        hint:
          `${reimbursed.count} allocation${reimbursed.count === 1 ? "" : "s"}` +
          (reimbursed.oldestDate ? ` since ${formatDate(reimbursed.oldestDate, "text")}` : ""),
        value: formatAmount(reimbursed.totalChf),
        title: toBeReimbursedTitle.value,
        open: openToBeReimbursed,
      });
    }

    if (
      offBudget.value &&
      offBudget.value.totalChf > thresholds.value.offBudgetHighChf
    ) {
      list.push({
        key: "offBudget",
        level: "warning",
        label: `Off budget ${offBudget.value.year}`,
        hint: `over ${formatAmount(thresholds.value.offBudgetHighChf)}`,
        value: formatAmount(offBudget.value.totalChf),
        title: offBudgetTitle.value,
        open: openOffBudget,
      });
    }

    for (const spread of reconciliation.value) {
      if (Math.abs(spread.spreadChf) >= 0.005) {
        list.push({
          key: `reconciliation-${spread.set}`,
          level: "warning",
          label: `${RECONCILIATION_LABELS[spread.set]} gap`,
          hint: reconciliationHint(spread),
          value: formatAmount(spread.spreadChf),
          title: reconciliationTitle(spread),
          open: () => openReconciliation(spread.set),
        });
      }
    }

    if (nextService.value) {
      list.push(
        vehicleAlert(
          "services",
          `Service — ${nextService.value.label}`,
          services.value.map(vehicle => vehicle.serviceState),
          serviceAmount(nextService.value),
          servicesTitle.value
        )
      );
    }

    if (nextSan.value) {
      list.push(
        vehicleAlert(
          "san",
          `SAN — ${nextSan.value.label}`,
          sanList.value.map(vehicle => vehicle.san.state),
          dueDate(nextSan.value.san.due),
          sanTitle.value
        )
      );
    }

    if (wineCellarShown.value && winesToDrink.value.length) {
      list.push({
        key: "wines",
        level: lateWines.value ? "critical" : "warning",
        label: lateWines.value ? "Wines late" : "Wines to drink",
        hint:
          wineCount(winesToDrink.value) +
          (lateWines.value ? ` · ${lateWines.value} late` : ""),
        value: `${bottleCount(winesToDrink.value)} btl`,
        title: wineTitle(winesToDrink.value, `Drink before ${currentYear} or earlier.`),
        open: openWineCellar,
      });
    }

    return list
      .filter((alert): alert is HomeAlert => alert !== null)
      .sort((a, b) => ALERT_RANK[a.level] - ALERT_RANK[b.level]);
  });

/* Pas de « rien à signaler » avant le premier chargement. */
const alertsReady =
  computed(() =>
    Boolean(indicators.data.value || spendingFile.data.value)
  );

const incompleteNote =
  "Some amounts have no exchange rate and are not included.";

function shortDate(
  value: string | null
): string {
  return formatDate(
    value,
    "compact"
  );
}

function billLines(
  lines: CardBillLine[]
): string {
  return lines
    .map(line =>
      `${line.currency} ${formatAmount(line.amount)}` +
      (line.estimated ? " (est.)" : "")
    )
    .join(", ");
}

/* Date des soldes : la plus récente des comptes. */
const accountsDate =
  computed(() =>
    (accounts.value?.items ?? [])
      .map(account => account.balanceDate)
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(-1) ?? null
  );

const accountsEstimated =
  computed(() =>
    (accounts.value?.items ?? []).some(
      account => account.balanceSource !== "statement"
    )
  );

const accountsTitle =
  computed(() =>
    [
      ...(accounts.value?.items ?? []).map(account =>
        `${account.label}: ${account.currency} ${formatAmount(account.balance)}` +
        (account.balanceDate ? ` (${shortDate(account.balanceDate)})` : "")
      ),
      ...(accounts.value?.incomplete ? [incompleteNote] : []),
      "Click to open Ledger.",
    ].join("\n")
  );

/* Prochaine échéance des prochaines factures, toutes cartes confondues. */
const nextPaymentDate =
  computed(() =>
    (cards.value?.items ?? [])
      .flatMap(card => card.next)
      .map(line => line.paymentDate)
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(0) ?? null
  );

const cardsTitle =
  computed(() =>
    [
      ...(cards.value?.items ?? []).flatMap(card => [
        card.label,
        `  Next bill ${shortDate(card.nextBillDate)}: ${billLines(card.next)}` +
          (card.next.length ? ` — due ${shortDate(card.next[0].paymentDate)}` : ""),
        card.due.length
          ? `  Last bill ${shortDate(card.lastBillDate)}: ${billLines(card.due)}` +
            ` — due ${shortDate(card.due[0].paymentDate)}`
          : `  Last bill ${shortDate(card.lastBillDate)}: paid`,
      ]),
      ...(cards.value?.incomplete ? [incompleteNote] : []),
      "Click to open Ledger.",
    ].join("\n")
  );
</script>

<template>
  <div
    v-if="section === 'alerts' && indicators.error.value"
    class="indicators-error"
  >
    {{ indicators.error.value }}
  </div>

  <!-- ALERTS -->

  <div
    v-if="section === 'alerts' && alertsReady"
    class="indicator-section alerts"
  >
    <div class="indicator-header indicator-grid">
      <span class="col-title-left">
        Attention
      </span>

      <span>{{ alerts.length || "" }}</span>
    </div>

    <div
      v-for="alert in alerts"
      :key="alert.key"
      class="indicator-row indicator-grid indicator-link alert-row"
      :title="alert.title"
      @click="alert.open"
    >
      <span class="indicator-label">
        <span
          class="alert-dot"
          :class="alert.level"
        ></span>

        {{ alert.label }}

        <span class="indicator-hint">
          {{ alert.hint }}
        </span>
      </span>

      <span
        class="indicator-amount"
        :class="`alert-${alert.level}`"
      >
        {{ alert.value }}
      </span>
    </div>

    <div
      v-if="!alerts.length"
      class="indicator-row all-clear"
    >
      Nothing needs attention.
    </div>
  </div>

  <div
    v-if="showFinance && hasData"
    class="indicator-section"
  >
    <div class="indicator-header indicator-grid">
      <span class="col-title-left">
        Bank balances
      </span>

      <span>CHF</span>
    </div>

    <div
      v-if="accounts && accounts.items.length"
      class="indicator-row indicator-grid indicator-link"
      :title="accountsTitle"
      @click="openLedger"
    >
      <span class="indicator-label">
        Banking accounts

        <span
          v-if="accountsDate"
          class="indicator-hint"
        >
          as of {{ shortDate(accountsDate) }}
        </span>
      </span>

      <span
        class="indicator-amount"
        :class="{
          estimated: accountsEstimated,
          negative: accounts.totalChf < 0,
        }"
      >
        {{ formatAmount(accounts.totalChf) }}{{ accounts.incomplete ? " *" : "" }}
      </span>
    </div>

    <div
      v-if="cards && cards.items.length"
      class="indicator-row indicator-grid indicator-link"
      :title="cardsTitle"
      @click="openLedger"
    >
      <span class="indicator-label">
        Credit cards

        <span
          v-if="nextPaymentDate"
          class="indicator-hint"
        >
          next bill due {{ shortDate(nextPaymentDate) }}
        </span>
      </span>

      <span class="indicator-amount estimated">
        {{ formatAmount(cards.nextTotalChf) }}{{ cards.incomplete ? " *" : "" }}
      </span>
    </div>

    <div
      v-if="unallocated"
      class="indicator-row indicator-grid indicator-link"
      :title="unallocatedTitle"
      @click="openSpending"
    >
      <span class="indicator-label">
        {{ unallocated.label }}

        <span class="indicator-hint">
          {{
            unallocated.count
              ? `${unallocated.count} movement${unallocated.count === 1 ? "" : "s"}`
              : "none"
          }}
        </span>
      </span>

      <span class="indicator-amount">
        {{ formatAmount(unallocated.absoluteAmount) }}
      </span>
    </div>
  </div>

  <!-- FOLLOW-UP -->

  <div
    v-if="showFinance && (toBeReimbursed || reconciliation.length || offBudget)"
    class="indicator-section"
  >
    <div class="indicator-header indicator-grid">
      <span class="col-title-left">
        Follow-up
      </span>

      <span>CHF</span>
    </div>

    <div
      v-if="toBeReimbursed"
      class="indicator-row indicator-grid indicator-link"
      :title="toBeReimbursedTitle"
      @click="openToBeReimbursed"
    >
      <span class="indicator-label">
        To be reimbursed

        <span class="indicator-hint">
          {{
            toBeReimbursed.count
              ? `${toBeReimbursed.count} allocation${toBeReimbursed.count === 1 ? "" : "s"}` +
                (toBeReimbursed.oldestDate ? ` since ${formatDate(toBeReimbursed.oldestDate, "text")}` : "")
              : "none"
          }}
        </span>
      </span>

      <span class="indicator-amount">
        {{ formatAmount(toBeReimbursed.totalChf) }}
      </span>
    </div>

    <div
      v-for="spread in reconciliation"
      :key="spread.set"
      class="indicator-row indicator-grid indicator-link"
      :title="reconciliationTitle(spread)"
      @click="openReconciliation(spread.set)"
    >
      <span class="indicator-label">
        {{ RECONCILIATION_LABELS[spread.set] }}

        <span class="indicator-hint">
          {{ reconciliationHint(spread) }}
        </span>
      </span>

      <span class="indicator-amount">
        {{ formatAmount(spread.spreadChf) }}
      </span>
    </div>

    <div
      v-if="offBudget"
      class="indicator-row indicator-grid indicator-link"
      :title="offBudgetTitle"
      @click="openOffBudget"
    >
      <span class="indicator-label">
        Off budget

        <span class="indicator-hint">
          {{ offBudgetHint }}
        </span>
      </span>

      <span class="indicator-amount">
        {{ formatAmount(offBudget.totalChf) }}
      </span>
    </div>
  </div>

  <!-- VEHICLES -->

  <div
    v-if="showHome && vehicles.length"
    class="indicator-section"
  >
    <div class="indicator-header indicator-grid">
      <span class="col-title-left">
        Vehicles
      </span>

      <span>Next</span>
    </div>

    <div
      v-if="nextService"
      class="indicator-row indicator-grid"
      :class="{ 'indicator-link': indicatorsLink }"
      :title="servicesTitle"
      @click="openVehicles"
    >
      <span class="indicator-label">
        Services

        <span class="indicator-hint">
          {{ servicesHint }}
        </span>
      </span>

      <span
        class="indicator-amount"
        :class="dueClass(nextService.serviceState)"
      >
        {{ serviceAmount(nextService) }}
      </span>
    </div>

    <div
      v-if="nextSan"
      class="indicator-row indicator-grid"
      :class="{ 'indicator-link': indicatorsLink }"
      :title="sanTitle"
      @click="openVehicles"
    >
      <span class="indicator-label">
        SAN

        <span class="indicator-hint">
          {{ sanHint }}
        </span>
      </span>

      <span
        class="indicator-amount"
        :class="dueClass(nextSan.san.state)"
      >
        {{ dueDate(nextSan.san.due) }}
      </span>
    </div>
  </div>

  <!-- WINE CELLAR -->

  <div
    v-if="showHome && wineCellarShown && winesLoaded"
    class="indicator-section"
  >
    <div class="indicator-header indicator-grid">
      <span class="col-title-left">
        Wine cellar
      </span>

      <span></span>
    </div>

    <div
      class="indicator-row indicator-grid indicator-link"
      :title="wineTitle(winesToDrink, `Drink before ${currentYear} or earlier.`)"
      @click="openWineCellar"
    >
      <span class="indicator-label">
        To drink

        <span class="indicator-hint">
          {{ wineCount(winesToDrink) }}{{ lateWines ? ` · ${lateWines} late` : "" }}
        </span>
      </span>

      <span
        class="indicator-amount"
        :class="{ 'due-overdue': lateWines > 0 }"
      >
        {{ bottleCount(winesToDrink) }} btl
      </span>
    </div>

    <div
      class="indicator-row indicator-grid indicator-link"
      :title="wineTitle(winesNextYear, `Drink before ${currentYear + 1}.`)"
      @click="openWineCellar"
    >
      <span class="indicator-label">
        Next 12 months

        <span class="indicator-hint">
          {{ wineCount(winesNextYear) }}
        </span>
      </span>

      <span
        class="indicator-amount"
        :class="{ 'due-soon': winesNextYear.length > 0 }"
      >
        {{ bottleCount(winesNextYear) }} btl
      </span>
    </div>

    <div
      v-if="cellarValue.bottles"
      class="indicator-row indicator-grid indicator-link"
      :title="cellarValueTitle"
      @click="openCellar"
    >
      <span class="indicator-label">
        Value

        <span class="indicator-hint">
          {{ cellarValueHint }}
        </span>
      </span>

      <span class="indicator-amount">
        CHF {{ formatAmount(cellarValue.marketChf) }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.indicator-section {
  width: 100%;
  max-width: 460px;
  margin-bottom: 24px;
}

.indicator-grid {
  display: grid;
  grid-template-columns:
    1fr
    150px;
  align-items: center;
  gap: 12px;
}

/* Titre de section : même présentation que les marchés (HomeView.vue). */
.indicator-header {
  margin-bottom: 4px;
  padding-bottom: 4px;

  border-bottom:
    1px solid
    var(--primary);

  font-size: 0.75rem;
  color: var(--text-soft);
}

.indicator-header span:not(:first-child) {
  padding-right: 10px;
  text-align: right;
}

.col-title-left {
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--primary);
}

.indicator-row {
  padding: 5px 0;

  border-bottom:
    1px solid
    var(--border);

  font-size: 0.85rem;

  cursor: help;
}

.indicator-row:last-child {
  border-bottom: none;
}

.indicator-link {
  cursor: pointer;
}

.indicator-link:hover .indicator-label {
  color: var(--primary);
}

.indicator-label {
  overflow: hidden;

  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.indicator-hint {
  margin-left: 4px;

  font-size: 0.7rem;
  font-weight: 400;
  color: var(--text-muted);
}

.indicator-amount {
  text-align: right;
  font-variant-numeric:
    tabular-nums;
}

.indicator-amount.negative {
  color: var(--negative);
}

.estimated {
  font-style: italic;
}

/* Échéance proche ou dépassée : comme la page Indicators. */
.due-soon {
  color: var(--warning);
  font-weight: 700;
}

.due-overdue {
  color: var(--negative);
  font-weight: 700;
}

/* Alertes */
.alert-dot {
  display: inline-block;

  width: 8px;
  height: 8px;
  margin-right: 6px;

  border-radius: 50%;

  vertical-align: middle;
}

.alert-dot.critical {
  background: var(--negative);
}

.alert-dot.warning {
  background: var(--warning);
}

.alert-dot.info {
  background: var(--primary);
}

.alert-critical {
  color: var(--negative);
  font-weight: 700;
}

.alert-warning {
  color: var(--warning);
  font-weight: 700;
}

.all-clear {
  color: var(--positive);
  cursor: default;
}

.indicators-error {
  margin-bottom: 18px;

  font-size: 0.75rem;
  color: var(--negative);
}
</style>
