<script setup lang="ts">
import {
  computed,
} from "vue";

import PageHeader from "@/components/PageHeader.vue";
import LineChart, { type LineSeries } from "@/components/charts/LineChart.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { usePersistentRef } from "@/composables/usePersistentRef";
import { useRemoteJson } from "@/composables/useRemoteJson";

import {
  readTracker,
  TRACKER_FEES_NAME,
  TRACKER_FILE,
  TRACKER_FOLDER,
  TRACKER_PERIOD_KEYS,
  type TrackerCompositionChanges,
  type TrackerContributionItem,
  type TrackerPeriod,
  type TrackerPeriodKey,
  type TrackerPlan,
} from "@/contracts/tracker";

import { formatAmount } from "@/utils/amountFormat";
import { formatDate } from "@/utils/dateFormat";

/* =========================
   Tracker des plans de placement (lecture)

   Contrat : ../Backend/docs/tracker-contract.md (§ 7). Le Mac
   reconstitue la valeur de chaque plan (base 100 au début du
   calcul) et publie tous les chiffres : rendements, contribution
   des fonds, écarts avec les fiches. Aucun calcul de rendement
   ici.

   Page de niveau 2, ouverte depuis l'en-tête de Portfolio quand
   tracker/tracker.json contient un plan.

   Par plan : en-tête (valeur, dates), avertissements, courbe sur
   la période choisie (gardée en session) avec les niveaux des
   fiches en surimpression, rendements par période, contribution
   des fonds sur la période, comparaison avec les fiches,
   rendements annuels officiels, composition en vigueur et
   historique des changements.

   Niveaux des fiches : base 100 au lancement du plan, pas au
   début du calcul. Seule opération de la page : ils sont
   ramenés sur la valeur du modèle à la première fiche de la
   période (dernière clôture avant sa date), pour que les deux
   courbes partent du même point.
========================= */

const PERIOD_LABELS: Record<TrackerPeriodKey, string> = {
  "1m": "1M",
  "3m": "3M",
  "6m": "6M",
  ytd: "YTD",
  "1y": "1Y",
  "3y": "3Y",
  "5y": "5Y",
  start: "Since start",
};

/* Écart modèle − fiche signalé au-delà d'un point. */
const DIFFERENCE_ALERT = 1;

const trackerFile =
  useRemoteJson({
    folder: TRACKER_FOLDER,
    file: TRACKER_FILE,
    read: readTracker,
    optional: true,
  });

const plans =
  computed(() =>
    trackerFile.data.value?.plans ?? []
  );

/* =========================
   Période choisie
========================= */

const period =
  usePersistentRef<TrackerPeriodKey>("tracker.period", "ytd");

if (!TRACKER_PERIOD_KEYS.includes(period.value)) {
  period.value = "ytd";
}

/* Périodes affichables d'un plan : celles qui ont un début. */
function availablePeriods(
  plan: TrackerPlan
): TrackerPeriod[] {
  return TRACKER_PERIOD_KEYS
    .map(key => plan.periods.find(item => item.key === key))
    .filter((item): item is TrackerPeriod =>
      !!item && item.from !== null
    );
}

/* Choix commun aux plans : plus récent que le début du plan, « Since start ». */
function planPeriod(
  plan: TrackerPlan
): TrackerPeriod | null {
  const available =
    availablePeriods(plan);

  return (
    available.find(item => item.key === period.value) ??
    available.find(item => item.key === "start") ??
    available.at(-1) ??
    null
  );
}

function periodOptions(
  plan: TrackerPlan
): { value: TrackerPeriodKey; label: string }[] {
  return availablePeriods(plan).map(item => ({
    value: item.key as TrackerPeriodKey,
    label: periodLabel(item.key),
  }));
}

function periodLabel(
  key: string
): string {
  return PERIOD_LABELS[key as TrackerPeriodKey] ?? key;
}

function periodReturn(
  plan: TrackerPlan,
  key: TrackerPeriodKey
): number | null {
  return plan.periods.find(item => item.key === key)?.returnPct ?? null;
}

/* =========================
   Courbe
========================= */

function chartSeries(
  plan: TrackerPlan
): LineSeries[] {
  const selected =
    planPeriod(plan);

  const from =
    selected?.from ?? "";

  const points =
    plan.series.filter(point => point.date >= from);

  const result: LineSeries[] = [
    {
      label: "Model",
      color: "var(--chart-series-1)",
      dates: points.map(point => point.date),
      values: points.map(point => point.value),
    },
  ];

  const official =
    officialPoints(plan, points);

  if (official.dates.length >= 2) {
    result.push({
      label: plan.provider ? `${plan.provider} factsheet` : "Factsheet",
      color: "var(--chart-series-2)",
      ...official,
    });
  }

  return result;
}

/*
  Fiches de la période, ramenées sur la valeur du modèle à la
  première d'entre elles ; chaque niveau est placé à la dernière
  clôture avant la date du rapport, comme la comparaison du Mac.
*/
function officialPoints(
  plan: TrackerPlan,
  points: { date: string; value: number }[]
): { dates: string[]; values: number[] } {
  const dates: string[] = [];
  const values: number[] = [];

  const factsheets =
    plan.factsheets
      .filter(sheet => sheet.officialLevel !== null)
      .slice()
      .sort((a, b) => a.reportDate.localeCompare(b.reportDate));

  let base: { level: number; value: number } | null = null;

  for (const sheet of factsheets) {
    const close =
      points.filter(point => point.date < sheet.reportDate).at(-1);

    if (!close || sheet.officialLevel === null) {
      continue;
    }

    base ??= { level: sheet.officialLevel, value: close.value };

    dates.push(close.date);
    values.push(base.value * sheet.officialLevel / base.level);
  }

  return { dates, values };
}

function chartSummary(
  plan: TrackerPlan
): string {
  const selected =
    planPeriod(plan);

  return (
    `${planTitle(plan)}: reconstructed value, base 100 on ${shortDate(plan.startDate)}, ` +
    `${periodLabel(selected?.key ?? "")} period, factsheet levels rebased on the model`
  );
}

/* =========================
   Contribution des fonds
========================= */

function contributionItems(
  plan: TrackerPlan
): TrackerContributionItem[] {
  const key =
    planPeriod(plan)?.key;

  const items =
    plan.contributions.find(item => item.key === key)?.items ?? [];

  return [
    ...items.filter(item => !isFees(item)),
    ...items.filter(isFees),
  ];
}

function isFees(
  item: TrackerContributionItem
): boolean {
  return item.isin === null && item.name === TRACKER_FEES_NAME;
}

/* Barres de part et d'autre de zéro, à l'échelle de la plus grande. */
function contributionBar(
  plan: TrackerPlan,
  item: TrackerContributionItem
): Record<string, string> {
  const scale =
    Math.max(
      0,
      ...contributionItems(plan).map(line => Math.abs(line.contributionPct))
    );

  const width =
    scale > 0 ? (Math.abs(item.contributionPct) / scale) * 50 : 0;

  return {
    width: `${width}%`,
    left: item.contributionPct < 0 ? `${50 - width}%` : "50%",
  };
}

/* =========================
   Formats
========================= */

function planTitle(
  plan: TrackerPlan
): string {
  const provider =
    [plan.provider, plan.planNumber].filter(Boolean).join(" ");

  return [provider, plan.label].filter(Boolean).join(" · ");
}

function shortDate(
  value: string | null
): string {
  return value ? formatDate(value, "short") : "–";
}

/* Pour cent à deux décimales ; « – » sans valeur. */
function percent(
  value: number | null,
  signed = false
): string {
  if (value === null) {
    return "–";
  }

  const sign =
    signed && value > 0 ? "+" : "";

  return `${sign}${formatAmount(value)} %`;
}

function returnClass(
  value: number | null
): string {
  if (value === null || value === 0) {
    return "";
  }

  return value > 0 ? "gain" : "loss";
}

function differenceClass(
  value: number | null
): string {
  return value !== null && Math.abs(value) > DIFFERENCE_ALERT
    ? "difference-alert"
    : "";
}

function hasChanges(
  changes: TrackerCompositionChanges
): boolean {
  return (
    changes.added.length > 0 ||
    changes.removed.length > 0 ||
    changes.reweighted.length > 0
  );
}

/* Rendements annuels de la fiche la plus récente. */
function annualReturns(
  plan: TrackerPlan
): { year: string; returnPct: number }[] {
  return plan.factsheets[0]?.annual ?? [];
}
</script>

<template>
  <PageHeader
    title="Tracker"
    icon="indicators"
  />

  <div
    v-if="trackerFile.error.value"
    class="state-message error"
  >
    {{ trackerFile.error.value }}
  </div>

  <div
    v-else-if="trackerFile.loading.value && !trackerFile.data.value"
    class="state-message"
  >
    Loading the tracker…
  </div>

  <div
    v-else-if="!plans.length"
    class="state-message"
  >
    No tracked plan.
  </div>

  <main
    v-else
    class="tracker-view"
  >
    <article
      v-for="plan in plans"
      :key="plan.planId"
      class="plan"
    >
      <!-- En-tête -->
      <section class="totals">
        <div class="total plan-title">
          <span class="total-label">Plan</span>
          <strong>{{ planTitle(plan) }}</strong>
          <span class="total-hint">
            Base 100 on {{ shortDate(plan.startDate) }} · {{ plan.currency }}
          </span>
        </div>

        <div class="total">
          <span class="total-label">Reconstructed value</span>
          <strong class="value">{{ plan.value === null ? "–" : formatAmount(plan.value) }}</strong>
          <span
            class="total-hint"
            :class="returnClass(periodReturn(plan, 'start'))"
          >
            {{ percent(periodReturn(plan, "start"), true) }} since start
          </span>
        </div>

        <div class="total">
          <span class="total-label">Calculated until</span>
          <strong>{{ shortDate(plan.calculatedUntil) }}</strong>
        </div>

        <div class="total">
          <span class="total-label">Last factsheet</span>
          <strong>{{ shortDate(plan.lastReportDate) }}</strong>
        </div>
      </section>

      <!-- Avertissements -->
      <ul
        v-if="plan.warnings.length"
        class="warnings"
      >
        <li
          v-for="(warning, index) in plan.warnings"
          :key="index"
        >
          {{ warning.text || warning.code }}
        </li>
      </ul>

      <!-- Courbe et rendements -->
      <section class="panel">
        <div class="panel-header">
          <h2>Performance</h2>

          <SegmentedControl
            v-if="periodOptions(plan).length"
            v-model="period"
            :options="periodOptions(plan)"
          />
        </div>

        <LineChart
          v-if="plan.series.length"
          :series="chartSeries(plan)"
          :format-value="formatAmount"
          :summary="chartSummary(plan)"
        />

        <p
          v-else
          class="empty-message"
        >
          No calculated value yet.
        </p>

        <div class="table-scroll">
          <table class="returns">
            <thead>
              <tr>
                <th
                  v-for="key in TRACKER_PERIOD_KEYS"
                  :key="key"
                  class="number"
                  :class="{ selected: planPeriod(plan)?.key === key }"
                >
                  {{ periodLabel(key) }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td
                  v-for="key in TRACKER_PERIOD_KEYS"
                  :key="key"
                  class="number"
                  :class="[
                    returnClass(periodReturn(plan, key)),
                    { selected: planPeriod(plan)?.key === key },
                  ]"
                >
                  {{ percent(periodReturn(plan, key), true) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Contribution des fonds -->
      <section
        v-if="contributionItems(plan).length"
        class="panel"
      >
        <div class="panel-header">
          <h2>Contribution · {{ periodLabel(planPeriod(plan)?.key ?? "") }}</h2>
          <span class="panel-hint">
            {{ shortDate(planPeriod(plan)?.from ?? null) }} – {{ shortDate(planPeriod(plan)?.to ?? null) }}
          </span>
        </div>

        <div class="contributions">
          <template
            v-for="item in contributionItems(plan)"
            :key="item.isin ?? item.name"
          >
            <span
              class="contribution-name"
              :class="{ fees: isFees(item) }"
            >
              {{ isFees(item) ? "Fees" : item.name }}
            </span>
            <span class="contribution-weight">
              {{ item.weightPct === null ? "" : percent(item.weightPct) }}
            </span>
            <span class="contribution-track">
              <span
                class="contribution-bar"
                :class="item.contributionPct < 0 ? 'negative' : 'positive'"
                :style="contributionBar(plan, item)"
              />
            </span>
            <span
              class="contribution-value"
              :class="returnClass(item.contributionPct)"
            >
              {{ percent(item.contributionPct, true) }}
            </span>
          </template>

          <span class="contribution-name total-line">Total</span>
          <span class="total-line" />
          <span class="total-line" />
          <span
            class="contribution-value total-line"
            :class="returnClass(planPeriod(plan)?.returnPct ?? null)"
          >
            {{ percent(planPeriod(plan)?.returnPct ?? null, true) }}
          </span>
        </div>
      </section>

      <!-- Comparaison avec les fiches -->
      <section
        v-if="plan.factsheets.length"
        class="panel"
      >
        <div class="panel-header">
          <h2>Comparison with {{ plan.provider || "the factsheets" }}</h2>
          <span class="panel-hint">Difference = model − official, in points</span>
        </div>

        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th rowspan="2">Factsheet</th>
                <th
                  colspan="3"
                  class="group"
                >
                  Year to date
                </th>
                <th
                  colspan="4"
                  class="group"
                >
                  Since previous factsheet
                </th>
              </tr>
              <tr>
                <th class="number">Official</th>
                <th class="number">Model</th>
                <th class="number">Difference</th>
                <th>From</th>
                <th class="number">Official</th>
                <th class="number">Model</th>
                <th class="number">Difference</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="sheet in plan.factsheets"
                :key="sheet.reportDate"
              >
                <td>{{ shortDate(sheet.reportDate) }}</td>
                <td class="number">{{ percent(sheet.ytdPct, true) }}</td>
                <td class="number">{{ percent(sheet.model?.ytdModelPct ?? null, true) }}</td>
                <td
                  class="number"
                  :class="differenceClass(sheet.model?.ytdDifferencePct ?? null)"
                >
                  {{ percent(sheet.model?.ytdDifferencePct ?? null, true) }}
                </td>
                <td>{{ shortDate(sheet.model?.fromReportDate ?? null) }}</td>
                <td class="number">{{ percent(sheet.model?.officialReturnPct ?? null, true) }}</td>
                <td class="number">{{ percent(sheet.model?.modelReturnPct ?? null, true) }}</td>
                <td
                  class="number"
                  :class="differenceClass(sheet.model?.differencePct ?? null)"
                >
                  {{ percent(sheet.model?.differencePct ?? null, true) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Rendements annuels officiels -->
      <section
        v-if="annualReturns(plan).length"
        class="panel"
      >
        <div class="panel-header">
          <h2>Annual returns (official)</h2>
          <span class="panel-hint">Factsheet of {{ shortDate(plan.factsheets[0]?.reportDate ?? null) }}</span>
        </div>

        <div class="table-scroll">
          <table class="annual">
            <thead>
              <tr>
                <th
                  v-for="item in annualReturns(plan)"
                  :key="item.year"
                  class="number"
                >
                  {{ item.year }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td
                  v-for="item in annualReturns(plan)"
                  :key="item.year"
                  class="number"
                  :class="returnClass(item.returnPct)"
                >
                  {{ percent(item.returnPct, true) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Composition en vigueur -->
      <section
        v-if="plan.compositions.length"
        class="panel"
      >
        <div class="panel-header">
          <h2>Composition</h2>
          <span class="panel-hint">Effective {{ shortDate(plan.compositions[0].effectiveDate) }}</span>
        </div>

        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Fund</th>
                <th class="number">Weight</th>
                <th>ISIN</th>
                <th>Valor</th>
                <th>Currency</th>
                <th>Quote</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="fund in plan.compositions[0].funds"
                :key="fund.isin"
              >
                <td class="name">{{ fund.name }}</td>
                <td class="number">{{ percent(fund.weightPct) }}</td>
                <td class="code">{{ fund.isin }}</td>
                <td class="code">{{ fund.valor }}</td>
                <td>{{ fund.fundCurrency }}</td>
                <td>
                  <span v-if="fund.symbol">
                    {{ fund.symbol }}
                    <span class="secondary-inline">{{ fund.quoteCurrency }}</span>
                  </span>
                  <span
                    v-else
                    class="missing"
                  >
                    No quote
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Historique des compositions -->
      <section
        v-if="plan.compositions.length > 1"
        class="panel"
      >
        <h2>Composition history</h2>

        <ul class="history">
          <li
            v-for="composition in plan.compositions"
            :key="composition.effectiveDate"
          >
            <span class="history-date">{{ shortDate(composition.effectiveDate) }}</span>

            <div
              v-if="hasChanges(composition.changes)"
              class="history-changes"
            >
              <div
                v-for="fund in composition.changes.added"
                :key="`added-${fund.isin}`"
              >
                <span class="change added">Added</span>
                {{ fund.name }} · {{ percent(fund.weightPct) }}
              </div>
              <div
                v-for="fund in composition.changes.removed"
                :key="`removed-${fund.isin}`"
              >
                <span class="change removed">Removed</span>
                {{ fund.name }} · {{ percent(fund.weightPct) }}
              </div>
              <div
                v-for="fund in composition.changes.reweighted"
                :key="`reweighted-${fund.isin}`"
              >
                <span class="change">Weight</span>
                {{ fund.name }} · {{ percent(fund.fromPct) }} → {{ percent(fund.toPct) }}
              </div>
            </div>

            <div
              v-else
              class="history-changes secondary"
            >
              Initial composition · {{ composition.funds.length }} funds
            </div>
          </li>
        </ul>
      </section>
    </article>
  </main>
</template>

<style scoped>
.tracker-view {
  display: flex;
  flex-direction: column;
  gap: 2rem;
  padding: 1rem 1.5rem 2rem;
}

.plan {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.state-message {
  padding: 2rem 1.5rem;
  color: var(--text-soft);
}

.state-message.error {
  color: var(--negative);
}

.empty-message {
  margin: 0;
  padding: 1rem 0;
  color: var(--text-soft);
}

/* =========================
   Totals
========================= */

.totals {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 0.6rem;
}

.total {
  display: flex;
  flex: 1 1 160px;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  font-variant-numeric: tabular-nums;
}

.total.plan-title {
  flex: 2 1 280px;
}

.total-label,
.total-hint {
  color: var(--text-soft);
  font-size: var(--font-size-xs);
}

.total .value {
  font-size: 1.4rem;
}

/* =========================
   Warnings
========================= */

.warnings {
  margin: 0;
  padding: 8px 12px 8px 28px;
  border: 1px solid var(--warning);
  border-radius: 8px;
  color: var(--warning);
  font-size: var(--font-size-sm);
}

/* =========================
   Panels and tables
========================= */

.panel {
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
}

.panel h2 {
  margin: 0 0 8px;
  font-size: 1rem;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  margin-bottom: 8px;
}

.panel-header h2 {
  margin: 0;
}

.panel-hint {
  color: var(--text-muted);
  font-size: var(--font-size-xs);
}

.table-scroll {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--font-size-sm);
}

th,
td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: top;
  white-space: nowrap;
}

th {
  color: var(--text-soft);
  font-weight: 600;
}

th.group {
  text-align: center;
}

.returns {
  margin-top: 12px;
}

.returns .selected {
  background: var(--primary-soft);
}

.returns th.selected {
  color: var(--text);
}

.annual {
  width: auto;
}

.number {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.name {
  font-weight: 600;
}

.code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: var(--font-size-xs);
}

.secondary,
.secondary-inline {
  color: var(--text-muted);
  font-size: var(--font-size-xs);
}

.missing {
  color: var(--warning);
}

.gain {
  color: var(--positive);
}

.loss {
  color: var(--negative);
}

.difference-alert {
  color: var(--warning);
  font-weight: 600;
}

/* =========================
   Contributions
========================= */

.contributions {
  display: grid;
  grid-template-columns: minmax(140px, max-content) auto minmax(80px, 1fr) auto;
  align-items: center;
  gap: 6px 12px;
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
}

.contribution-name {
  overflow: hidden;
  max-width: 340px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.contribution-name.fees {
  color: var(--text-soft);
  font-style: italic;
}

.contribution-weight {
  color: var(--text-muted);
  font-size: var(--font-size-xs);
  text-align: right;
}

.contribution-track {
  position: relative;
  height: 12px;
}

.contribution-track::before {
  content: "";
  position: absolute;
  top: -3px;
  bottom: -3px;
  left: 50%;
  border-left: 1px solid var(--text-muted);
}

.contribution-bar {
  position: absolute;
  top: 0;
  bottom: 0;
}

.contribution-bar.positive {
  border-radius: 0 4px 4px 0;
  background: var(--positive);
}

.contribution-bar.negative {
  border-radius: 4px 0 0 4px;
  background: var(--negative);
}

.contribution-value {
  text-align: right;
}

.total-line {
  padding-top: 6px;
  border-top: 1px solid var(--border);
  font-weight: 600;
}

/* =========================
   Composition history
========================= */

.history {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--font-size-sm);
}

.history li {
  display: grid;
  grid-template-columns: 90px 1fr;
  gap: 12px;
}

.history-date {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.history-changes {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.change {
  display: inline-block;
  min-width: 64px;
  color: var(--text-soft);
  font-size: var(--font-size-xs);
}

.change.added {
  color: var(--positive);
}

.change.removed {
  color: var(--negative);
}
</style>
