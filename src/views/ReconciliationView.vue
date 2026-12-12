<script setup lang="ts">
import {
  computed,
  onMounted,
  ref,
  watch,
} from "vue";

import {
  useRoute,
  useRouter,
} from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import PillButton from "@/components/ui/PillButton.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import StatusPill from "@/components/ui/StatusPill.vue";

import { useStorageAccess } from "@/composables/useStorageAccess";
import { useAppBootstrap } from "@/composables/useAppBootstrap";
import { useParties } from "@/composables/useParties";
import { useAllocationTags } from "@/composables/allocations/useAllocationTags";
import { usePersistentRef } from "@/composables/usePersistentRef";
import { useReconciliation } from "@/composables/reconciliation/useReconciliation";

import {
  allocationKey,
  OFF_BUDGET_TAG_ID,
  RECONCILED_TAG_ID,
  RECONCILIATION_CATEGORIES,
  RECONCILIATION_TAG_IDS,
  type ReconciliationSet,
} from "@/contracts/reconciliation";

import type { FollowUpDetailItem } from "@/contracts/followUp";

import { formatDate } from "@/utils/dateFormat";
import { formatAmount } from "@/utils/amountFormat";

import { confirmDialog } from "@/services/dialog/appDialog";

import {
  REALLOCATION_CONFIRM_MESSAGE,
  REALLOCATION_CONFIRM_TITLE,
} from "@/services/events/reallocationRequest";

/* =========================
   Rapprochement des transferts et des flux hors bilan

   Contrat : ../Backend/docs/reconciliation-contract.md.
   Deux ensembles distincts (Transfers, Off B/S), entrées et
   sorties côte à côte ; le statut (tag réservé) se change
   sur la ligne, ou pour une sélection : « Mark as
   Reconciled », ou « Mark as draft », qui renvoie les
   mouvements dans Spending (ré-allocation, toutes leurs
   allocations).
   Aucun calcul publié : sommes des lignes affichées.
========================= */

type PeriodFilter =
  | "M18"
  | "YEAR"
  | "ALL";

type StatusFilter =
  | "OPEN"
  | "RECONCILED"
  | "ALL";

/* Période par défaut : les 18 derniers mois (choix de Michel). */
const DEFAULT_PERIOD_MONTHS = 18;

const setOptions: {
  value: ReconciliationSet;
  label: string;
}[] = [
  { value: "TRANSFERS", label: "Transfers" },
  { value: "OFF_BS", label: "Off B/S" },
];

const currentYear =
  new Date().getFullYear();

const periodOptions: {
  value: PeriodFilter;
  label: string;
}[] = [
  { value: "M18", label: `${DEFAULT_PERIOD_MONTHS} months` },
  { value: "YEAR", label: String(currentYear) },
  { value: "ALL", label: "All" },
];

const statusOptions: {
  value: StatusFilter;
  label: string;
}[] = [
  { value: "OPEN", label: "Open" },
  { value: "RECONCILED", label: "Reconciled" },
  { value: "ALL", label: "All" },
];

/* =========================
   Stockage, référentiels, données
========================= */

const {
  storageReady,
  storageUnavailableMessage,
} = useStorageAccess();

const {
  loadSettings,
} = useAppBootstrap();

const partiesStore =
  useParties();

const tagsStore =
  useAllocationTags();

const settingsError =
  ref<string | null>(null);

onMounted(async () => {
  try {
    await loadSettings();

  } catch (err) {
    settingsError.value =
      err instanceof Error
        ? err.message
        : String(err);
  }
});

const {
  lines,
  loaded,
  loadError,
  isPending,
  sending,
  message,
  messageTone,
  setTags,
  requestReallocations,
} = useReconciliation();

const error =
  computed(() =>
    settingsError.value ??
    (loaded.value ? null : loadError.value)
  );

/* =========================
   Filtres
========================= */

const selectedSet =
  usePersistentRef<ReconciliationSet>("reconciliation.set", "TRANSFERS");

const period =
  usePersistentRef<PeriodFilter>("reconciliation.period", "M18");

const status =
  usePersistentRef<StatusFilter>("reconciliation.status", "OPEN");

/* Ensemble demandé par l'accueil (?set=TRANSFERS|OFF_BS), puis adresse nettoyée. */
const route =
  useRoute();

const router =
  useRouter();

watch(
  () => route.query.set,

  value => {
    if (value !== "TRANSFERS" && value !== "OFF_BS") {
      return;
    }

    selectedSet.value =
      value;

    void router.replace({
      query: {},
    });
  },

  {
    immediate: true,
  }
);

function isoDate(
  date: Date
): string {
  const pad = (value: number) =>
    String(value).padStart(2, "0");

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/* Première date retenue (AAAA-MM-JJ), "" = aucune limite. */
const periodStart =
  computed(() => {
    if (period.value === "YEAR") {
      return `${currentYear}-01-01`;
    }

    if (period.value === "M18") {
      const start =
        new Date();

      start.setMonth(start.getMonth() - DEFAULT_PERIOD_MONTHS);

      return isoDate(start);
    }

    return "";
  });

function matchesStatus(
  item: FollowUpDetailItem
): boolean {
  const reconciled =
    item.tagId === RECONCILED_TAG_ID;

  switch (status.value) {
    case "OPEN":
      return !reconciled;

    case "RECONCILED":
      return reconciled;

    default:
      return true;
  }
}

function sideLines(
  categoryId: number
): FollowUpDetailItem[] {
  return lines.value
    .filter(item =>
      item.categoryId === categoryId &&
      item.allocationDate >= periodStart.value &&
      matchesStatus(item)
    )
    .sort((a, b) =>
      b.allocationDate.localeCompare(a.allocationDate) ||
      b.amount - a.amount ||
      a.allocationId.localeCompare(b.allocationId) ||
      a.allocationNb - b.allocationNb
    );
}

const categories =
  computed(() =>
    RECONCILIATION_CATEGORIES[selectedSet.value]
  );

const inLines =
  computed(() =>
    sideLines(categories.value.inCategoryId)
  );

const outLines =
  computed(() =>
    sideLines(categories.value.outCategoryId)
  );

function sum(
  items: FollowUpDetailItem[]
): number {
  return items.reduce((total, item) => total + item.amount, 0);
}

const inTotal =
  computed(() => sum(inLines.value));

const outTotal =
  computed(() => sum(outLines.value));

/* =========================
   Sélection
========================= */

const selection =
  ref(new Set<string>());

function keyOf(
  item: FollowUpDetailItem
): string {
  return allocationKey(item.allocationId, item.allocationNb);
}

watch(
  [selectedSet, period, status],
  () => {
    selection.value = new Set();
  }
);

/* Une ligne qui quitte l'affichage quitte aussi la sélection. */
watch(
  [inLines, outLines],
  ([inside, outside]) => {
    const visible =
      new Set([...inside, ...outside].map(keyOf));

    const kept =
      [...selection.value].filter(key => visible.has(key));

    if (kept.length !== selection.value.size) {
      selection.value = new Set(kept);
    }
  }
);

/* Ligne en attente du Mac : ni sélection, ni changement. */
function toggleSelection(
  item: FollowUpDetailItem
) {
  if (isPending(item)) {
    return;
  }

  const next =
    new Set(selection.value);

  const key =
    keyOf(item);

  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }

  selection.value = next;
}

const selectedIn =
  computed(() =>
    inLines.value.filter(item => selection.value.has(keyOf(item)))
  );

const selectedOut =
  computed(() =>
    outLines.value.filter(item => selection.value.has(keyOf(item)))
  );

const selectedCount =
  computed(() =>
    selectedIn.value.length + selectedOut.value.length
  );

const selectedSpread =
  computed(() =>
    sum(selectedIn.value) - sum(selectedOut.value)
  );

/*
  Lignes de la sélection encore à passer en « Reconciled » :
  Off budget exclu (ré-allocation seulement).
*/
const selectionToReconcile =
  computed(() =>
    [...selectedIn.value, ...selectedOut.value].filter(item =>
      item.tagId !== RECONCILED_TAG_ID &&
      item.tagId !== OFF_BUDGET_TAG_ID &&
      !isPending(item)
    )
  );

/* Mouvements de la sélection (une ré-allocation par FITID). */
const selectionMovements =
  computed(() => [
    ...new Set(
      [...selectedIn.value, ...selectedOut.value]
        .filter(item => !isPending(item))
        .map(item => item.allocationId)
    ),
  ]);

async function reconcileSelection() {
  const items =
    selectionToReconcile.value;

  await setTags(
    items.map(item => ({
      fitid: item.allocationId,
      nb: item.allocationNb,
      tagId: RECONCILED_TAG_ID,
    }))
  );

  selection.value = new Set();
}

async function draftSelection() {
  const fitids =
    selectionMovements.value;

  const confirmed =
    await confirmDialog({
      title:
        fitids.length === 1
          ? REALLOCATION_CONFIRM_TITLE
          : `Request allocation change for these ${fitids.length} transactions?`,

      message: REALLOCATION_CONFIRM_MESSAGE,
      confirmLabel: "Request",
    });

  if (!confirmed) {
    return;
  }

  await requestReallocations(fitids);

  selection.value = new Set();
}

function clearSelection() {
  selection.value = new Set();
}

/* =========================
   Statut d'une ligne
========================= */

function tagLabel(
  tagId: number
): string {
  if (tagId === 0) {
    return "No tag";
  }

  return tagsStore.getTag(tagId)?.tagName ?? `Tag ${tagId}`;
}

const statusChoices =
  computed(() =>
    RECONCILIATION_TAG_IDS.map(tagId => ({
      value: tagId as number,
      label: tagLabel(tagId),
    }))
  );

function currentTag(
  item: FollowUpDetailItem
): number {
  return item.tagId ?? 0;
}

/* Tag non proposé (non réservé) : affiché, remplaçable. */
function hasOtherTag(
  item: FollowUpDetailItem
): boolean {
  return !statusChoices.value.some(choice => choice.value === currentTag(item));
}

async function changeTag(
  item: FollowUpDetailItem,
  event: Event
) {
  const select =
    event.target as HTMLSelectElement;

  const tagId =
    Number(select.value);

  /* Le menu garde le statut actuel jusqu'au traitement. */
  select.value =
    String(currentTag(item));

  if (tagId === currentTag(item)) {
    return;
  }

  await setTags([
    {
      fitid: item.allocationId,
      nb: item.allocationNb,
      tagId,
    },
  ]);
}

function partyLabel(
  partyId: number | null
): string {
  if (partyId === null) {
    return "";
  }

  return partiesStore.getParty(partyId)?.label ?? `#${partyId}`;
}

function lineText(
  item: FollowUpDetailItem
): string {
  return [item.description, item.bankDescription]
    .filter(Boolean)
    .join(" · ");
}

const sides =
  computed(() => [
    { key: "in", label: "In", lines: inLines.value, total: inTotal.value },
    { key: "out", label: "Out", lines: outLines.value, total: outTotal.value },
  ]);
</script>

<template>
  <PageHeader
    title="Reconciliation"
    icon="update_element"
  />

  <div
    v-if="!storageReady"
    class="loading-state"
  >
    {{ storageUnavailableMessage || "Storage not available." }}
  </div>

  <div
    v-else-if="error"
    class="loading-state error"
  >
    {{ error }}
  </div>

  <div
    v-else-if="!loaded"
    class="loading-state"
  >
    Loading allocations…
  </div>

  <div
    v-else
    class="reconciliation-scroll"
  >
    <div class="sticky-zone">
      <div class="filters">
        <SegmentedControl
          v-model="selectedSet"
          :options="setOptions"
        />

        <SegmentedControl
          v-model="period"
          :options="periodOptions"
        />

        <SegmentedControl
          v-model="status"
          :options="statusOptions"
        />
      </div>

      <div class="totals">
        <span>In <strong>{{ formatAmount(inTotal) }}</strong></span>
        <span>Out <strong>{{ formatAmount(outTotal) }}</strong></span>

        <span>
          Spread
          <strong
            :class="{
              positive: inTotal - outTotal > 0.005,
              negative: inTotal - outTotal < -0.005,
            }"
          >
            {{ formatAmount(inTotal - outTotal, { showPlus: true }) }}
          </strong>
        </span>
      </div>

      <div
        v-if="selectedCount"
        class="selection-bar"
      >
        <span>
          {{ selectedCount }} selected · In − Out
          <strong>{{ formatAmount(selectedSpread, { showPlus: true }) }}</strong>
        </span>

        <PillButton
          variant="primary"
          :disabled="!selectionToReconcile.length || sending"
          @click="reconcileSelection"
        >
          Mark as Reconciled
        </PillButton>

        <PillButton
          :disabled="!selectionMovements.length || sending"
          title="Back to Spending as a draft: all the allocations of each transaction are removed"
          @click="draftSelection"
        >
          Mark as draft
        </PillButton>

        <PillButton @click="clearSelection">
          Clear
        </PillButton>
      </div>

      <p
        v-if="message"
        class="request-message"
        :class="messageTone"
      >
        {{ message }}
      </p>
    </div>

    <div class="columns">
      <section
        v-for="side in sides"
        :key="side.key"
        class="column"
      >
        <header class="column-header">
          <h2>{{ side.label }}</h2>

          <span class="column-count">
            {{ side.lines.length }} · {{ formatAmount(side.total) }}
          </span>
        </header>

        <p
          v-if="!side.lines.length"
          class="empty"
        >
          No allocation.
        </p>

        <ul
          v-else
          class="lines"
        >
          <li
            v-for="item in side.lines"
            :key="keyOf(item)"
            class="line"
            :class="{
              selected: selection.has(keyOf(item)),
              reconciled: item.tagId === RECONCILED_TAG_ID,
            }"
          >
            <input
              type="checkbox"
              class="line-check"
              :checked="selection.has(keyOf(item))"
              :disabled="isPending(item)"
              @change="toggleSelection(item)"
            />

            <div
              class="line-main"
              @click="toggleSelection(item)"
            >
              <div class="line-top">
                <span class="line-date">{{ formatDate(item.allocationDate) }}</span>
                <span class="line-party">{{ partyLabel(item.partyId) }}</span>
                <span class="line-amount">{{ formatAmount(item.amount) }}</span>
              </div>

              <div class="line-text">
                {{ lineText(item) }}
              </div>
            </div>

            <div class="line-status">
              <StatusPill
                v-if="isPending(item)"
                tone="warning"
              >
                Pending
              </StatusPill>

              <StatusPill
                v-else-if="item.tagId === OFF_BUDGET_TAG_ID"
                dashed
              >
                {{ tagLabel(OFF_BUDGET_TAG_ID) }}
              </StatusPill>

              <select
                v-else
                class="status-select"
                :class="{ reconciled: item.tagId === RECONCILED_TAG_ID }"
                :value="currentTag(item)"
                :disabled="sending"
                @change="changeTag(item, $event)"
              >
                <option
                  v-if="hasOtherTag(item)"
                  :value="currentTag(item)"
                  disabled
                >
                  {{ tagLabel(currentTag(item)) }}
                </option>

                <option
                  v-for="choice in statusChoices"
                  :key="choice.value"
                  :value="choice.value"
                >
                  {{ choice.label }}
                </option>
              </select>
            </div>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style scoped>
.loading-state {
  padding: 1rem;
  color: var(--text-soft);
}

.loading-state.error {
  color: var(--negative);
}

.reconciliation-scroll {
  height: calc(100vh - 64px);
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  background: var(--bg);
}

.sticky-zone {
  position: sticky;
  top: 0;
  z-index: 200;

  display: flex;
  flex-direction: column;
  gap: 0.5rem;

  padding: 0.75rem 1rem;

  background: color-mix(in srgb, var(--bg) 92%, transparent);
  border-bottom: 1px solid var(--border);
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
}

.totals {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1.5rem;

  color: var(--text-soft);
  font-size: var(--font-size-sm);
}

.totals strong,
.selection-bar strong {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.totals strong.positive {
  color: var(--positive);
}

.totals strong.negative {
  color: var(--negative);
}

.selection-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;

  font-size: var(--font-size-sm);
}

.request-message {
  margin: 0;

  color: var(--text-soft);
  font-size: var(--font-size-sm);
}

.request-message.completed {
  color: var(--positive);
}

.request-message.error {
  color: var(--negative);
}

.columns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;

  padding: 0.75rem 1rem 1.5rem;
}

@media (max-width: 900px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
  }
}

.column-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;

  padding-bottom: 0.35rem;
  border-bottom: 2px solid var(--primary);
}

.column-header h2 {
  margin: 0;

  color: var(--primary);
  font-size: var(--font-size-md);
  text-transform: uppercase;
}

.column-count {
  color: var(--text-soft);
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
}

.empty {
  color: var(--text-soft);
  font-size: var(--font-size-sm);
}

.lines {
  margin: 0;
  padding: 0;
  list-style: none;
}

.line {
  display: flex;
  align-items: center;
  gap: 0.5rem;

  padding: 0.4rem 0.25rem;
  border-bottom: 1px solid var(--border);
}

.line.selected {
  background: color-mix(in srgb, var(--primary) 10%, transparent);
}

.line.reconciled .line-main {
  color: var(--text-soft);
}

.line-check {
  flex: none;
}

.line-main {
  flex: 1;
  min-width: 0;
  cursor: pointer;
}

.line-top {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
}

.line-date {
  flex: none;
  width: 6.5rem;

  font-size: var(--font-size-sm);
}

.line-party {
  flex: 1;
  min-width: 0;

  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.line-amount {
  flex: none;
  font-variant-numeric: tabular-nums;
}

.line-text {
  overflow: hidden;

  color: var(--text-soft);
  font-size: var(--font-size-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.line-status {
  flex: none;
  width: 9.5rem;

  display: flex;
  justify-content: flex-end;
}

.status-select {
  width: 100%;
  padding: 0.2rem 0.3rem;

  color: var(--text);
  font-size: var(--font-size-sm);

  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 6px;
}

.status-select.reconciled {
  color: var(--positive);
}
</style>
