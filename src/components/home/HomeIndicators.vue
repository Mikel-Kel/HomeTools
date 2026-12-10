<script setup lang="ts">
import { computed } from "vue";

import { useRemoteJson } from "@/composables/useRemoteJson";

import {
  HOME_INDICATORS_FILE,
  HOME_INDICATORS_FOLDER,
  readHomeIndicators,
  type CardBillLine,
} from "@/contracts/homeIndicators";

import { formatAmount } from "@/utils/amountFormat";
import { formatDate } from "@/utils/dateFormat";

/* =========================
   Indicateurs de l'accueil

   settings/homeIndicators.json, calculé et publié par le Mac
   (contrat src/contracts/homeIndicators.ts). Section « Bank balances »
   sur deux lignes : total en CHF des comptes, puis des
   prochaines factures des cartes de crédit (choix de Michel :
   la facture déjà émise n'est que dans le détail) ; détail
   par compte et par carte dans l'info-bulle. Aucun calcul ici.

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

const hasData =
  computed(() =>
    Boolean(
      accounts.value?.items.length ||
      cards.value?.items.length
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
    v-else-if="hasData"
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
      class="indicator-row indicator-grid"
      :title="accountsTitle"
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
      class="indicator-row indicator-grid"
      :title="cardsTitle"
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
