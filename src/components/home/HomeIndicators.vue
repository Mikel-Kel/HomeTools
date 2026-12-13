<script setup lang="ts">
import {
  computed,
  ref,
} from "vue";
import { useRouter } from "vue-router";

import OffBudgetChart, {
  type OffBudgetTarget,
} from "@/components/home/OffBudgetChart.vue";

import { useRemoteJson } from "@/composables/useRemoteJson";

import {
  HOME_INDICATORS_FILE,
  HOME_INDICATORS_FOLDER,
  readHomeIndicators,
  type CardBillLine,
  type ReconciliationSpread,
} from "@/contracts/homeIndicators";

import type { ReconciliationSet } from "@/contracts/reconciliation";

import {
  readSpending,
  SPENDING_FILE,
  SPENDING_FOLDER,
} from "@/contracts/spending";

import { formatAmount } from "@/utils/amountFormat";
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
   catégorie dans l'info-bulle ; ouvre l'anneau des
   sous-catégories (OffBudgetChart.vue), d'où une part ouvre
   Follow-up filtré sur le tag « Off budget » pour l'année et
   sur la sous-catégorie, le total sur toutes les catégories.

   Montant estimé (facture pas encore classée, prochaine
   facture) ou solde sans relevé (report ou aucun) : en
   italique, comme dans le Ledger.
========================= */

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
      `Expenses of the whole year ${value.year}. Click for the chart.`,
    ].join("\n");
  });

const offBudgetChartOpen =
  ref(false);

async function openOffBudget(
  target: OffBudgetTarget | null
) {
  await router.push({
    name: "followup",
    query: {
      filter: "offBudget",
      ...(target
        ? {
            category: String(target.categoryId),
            subCategory: String(target.subCategoryId),
          }
        : {}),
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
    v-if="indicators.error.value"
    class="indicators-error"
  >
    {{ indicators.error.value }}
  </div>

  <div
    v-if="hasData"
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
    v-if="toBeReimbursed || reconciliation.length || offBudget"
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
      @click="offBudgetChartOpen = true"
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

  <OffBudgetChart
    v-if="offBudget"
    v-model:open="offBudgetChartOpen"
    :off-budget="offBudget"
    @select="openOffBudget"
  />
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

.indicators-error {
  margin-bottom: 18px;

  font-size: 0.75rem;
  color: var(--negative);
}
</style>
