<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";

import type {
  FXRate,
  MarketIndex,
} from "@/contracts/home";

import type { SecuritySummary } from "./homeMarkets";

import { hasCapability } from "@/services/environment/environmentState";

import {
  formatAmount,
  formatInteger,
} from "@/utils/amountFormat";
import { formatDate } from "@/utils/dateFormat";

/* =========================
   Marchés de l'accueil

   Indices, changes et titres de homeSummary.json, lus par
   HomeView.vue (contrat src/contracts/home.ts) ; aucun calcul.
   Clic sur un titre : détail de sa position dans Portfolio
   (par l'ISIN, sinon la liste), avec la capacité seulement.
========================= */

const props =
  defineProps<{
    markets: MarketIndex[];
    fxRates: FXRate[];
    securities: SecuritySummary[];
  }>();

const router =
  useRouter();

const portfolioLink =
  computed(() =>
    hasCapability("portfolio")
  );

async function openPortfolio(
  isin: string | null
) {
  if (!portfolioLink.value) {
    return;
  }

  await router.push({
    name: "portfolio",
    query: isin ? { isin } : {},
  });
}

/* Date la plus récente, toutes sections confondues (dates ISO). */
const asOf =
  computed(() =>
    [
      ...props.markets.map(item => item.asOf),
      ...props.fxRates.map(item => item.asOf),
      ...props.securities.map(item => item.asOf),
    ]
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(-1) ?? null
  );

function formatPercent(
  value: number | null,
  decimals = 1
): string {
  if (
    value === null ||
    Number.isNaN(value)
  ) {
    return "–";
  }

  return (
    `${value >= 0 ? "+" : ""}` +
    `${value.toFixed(decimals)}%`
  );
}

function performanceClass(
  value: number | null
): {
  positive: boolean;
  negative: boolean;
} {
  return {
    positive:
      value !== null &&
      value >= 0,

    negative:
      value !== null &&
      value < 0,
  };
}
</script>

<template>
  <div class="home-markets">
    <!-- MARKETS -->

    <div
      v-if="markets.length"
      class="summary-section markets"
    >
      <div class="summary-header-grid">
        <span class="col-title-left">
          Markets
        </span>

        <span>Closing</span>
        <span>Δ D</span>
        <span>YTD</span>
        <span>1 Y</span>
      </div>

      <div class="summary-list">
        <div
          v-for="market in markets"
          :key="market.code"
          class="summary-item"
        >
          <span class="summary-code">
            {{ market.code }}
          </span>

          <span class="summary-value">
            {{
              formatInteger(
                market.value
              )
            }}
          </span>

          <span
            class="summary-change"
            :class="
              performanceClass(
                market.change
              )
            "
          >
            {{
              formatPercent(
                market.change,
                2
              )
            }}
          </span>

          <span
            class="summary-ytd"
            :class="
              performanceClass(
                market.ytd
              )
            "
          >
            {{
              formatPercent(
                market.ytd,
                1
              )
            }}
          </span>

          <span
            class="summary-y1"
            :class="
              performanceClass(
                market.y1
              )
            "
          >
            {{
              formatPercent(
                market.y1,
                1
              )
            }}
          </span>
        </div>
      </div>
    </div>

    <!-- FX -->

    <div
      v-if="fxRates.length"
      class="summary-section fx"
    >
      <div class="summary-header-grid">
        <span class="col-title-left">
          FX Rates
        </span>

        <span>Rate</span>
        <span>Δ D</span>
        <span>YTD</span>
        <span>1 Y</span>
      </div>

      <div class="summary-list">
        <div
          v-for="rate in fxRates"
          :key="rate.code"
          class="summary-item"
        >
          <span class="summary-code">
            {{ rate.code }}
          </span>

          <span class="summary-value">
            {{ rate.rate.toFixed(4) }}
          </span>

          <span
            class="summary-change"
            :class="
              performanceClass(
                rate.change
              )
            "
          >
            {{
              formatPercent(
                rate.change,
                2
              )
            }}
          </span>

          <span
            class="summary-ytd"
            :class="
              performanceClass(
                rate.ytd
              )
            "
          >
            {{
              formatPercent(
                rate.ytd,
                1
              )
            }}
          </span>

          <span
            class="summary-y1"
            :class="
              performanceClass(
                rate.y1
              )
            "
          >
            {{
              formatPercent(
                rate.y1,
                1
              )
            }}
          </span>
        </div>
      </div>
    </div>

    <!-- SECURITIES -->

    <div
      v-if="securities.length"
      class="summary-section securities"
    >
      <div class="summary-header-grid">
        <span class="col-title-left">
          Securities
        </span>

        <span>Closing</span>
        <span>Δ D</span>
        <span>YTD</span>
        <span>1 Y</span>
      </div>

      <div class="summary-list">
        <div
          v-for="security in securities"
          :key="security.code"
          class="summary-item"
          :class="{ 'summary-link': portfolioLink }"
          @click="openPortfolio(security.isin)"
        >
          <span
            class="summary-code security-code"
            :title="
              security.description
            "
          >
            {{ security.code }}
          </span>

          <span
            class="summary-value"
            :title="
              security.currency ?? ''
            "
          >
            {{
              formatAmount(
                security.value
              )
            }}
          </span>

          <span
            class="summary-change"
            :class="
              performanceClass(
                security.change
              )
            "
          >
            {{
              formatPercent(
                security.change,
                2
              )
            }}
          </span>

          <span
            class="summary-ytd"
            :class="
              performanceClass(
                security.ytd
              )
            "
          >
            {{
              formatPercent(
                security.ytd,
                1
              )
            }}
          </span>

          <span
            class="summary-y1"
            :class="
              performanceClass(
                security.y1
              )
            "
          >
            {{
              formatPercent(
                security.y1,
                1
              )
            }}
          </span>
        </div>
      </div>
    </div>

    <div
      v-if="asOf"
      class="markets-asof"
    >
      As of
      {{
        formatDate(
          asOf,
          "text"
        )
      }}
    </div>
  </div>
</template>

<style scoped>
/* =========================
   Summary
========================= */

.summary-section {
  width: 100%;
  max-width: 460px;
}

.summary-section +
.summary-section {
  margin-top: 24px;
}

.summary-header-grid,
.summary-item {
  display: grid;

  grid-template-columns:
    120px
    1fr
    70px
    70px
    70px;

  align-items: center;
  gap: 12px;
}

/*
  Titre de section distinct des lignes : petites capitales
  dans la couleur principale, rangée d'en-tête soulignée.
  Même présentation dans HomeIndicators.vue.
*/
.summary-header-grid {
  margin-bottom: 4px;
  padding-bottom: 4px;

  border-bottom:
    1px solid
    var(--primary);

  font-size: 0.75rem;
  color: var(--text-soft);
}

.col-title-left {
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--primary);
}

.summary-header-grid
span:not(:first-child) {
  padding-right: 10px;
  text-align: right;
}

.summary-item {
  padding: 5px 0;

  border-bottom:
    1px solid
    var(--border);

  font-size: 0.85rem;
}

.summary-item:last-child {
  border-bottom: none;
}

.summary-link {
  cursor: pointer;
}

.summary-link:hover .summary-code {
  color: var(--primary);
}

.summary-item
span:not(:first-child) {
  text-align: right;
}

.summary-code {
  overflow: hidden;

  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.security-code {
  cursor: help;
}

.summary-value,
.summary-change,
.summary-ytd,
.summary-y1 {
  font-variant-numeric:
    tabular-nums;
}

.summary-change.positive,
.summary-ytd.positive,
.summary-y1.positive {
  color: var(--positive);
}

.summary-change.negative,
.summary-ytd.negative,
.summary-y1.negative {
  color: var(--negative);
}

.markets-asof {
  margin-top: 8px;

  text-align: center;

  font-size: 0.7rem;
  color: var(--text-muted);
}
</style>
