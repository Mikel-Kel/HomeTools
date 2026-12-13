<script setup lang="ts">
import {
  computed,
  ref,
  watch,
} from "vue";

import PillButton from "@/components/ui/PillButton.vue";

import type { OffBudget } from "@/contracts/homeIndicators";

import { formatInteger } from "@/utils/amountFormat";

/* =========================
   Dépenses hors budget par sous-catégorie (accueil)

   Fenêtre ouverte par la ligne « Off budget » des indicateurs :
   anneau des sous-catégories de l'année (offBudget publié par
   le Mac), de la plus grosse à la plus petite, dans le sens
   des aiguilles d'une montre à partir de midi ; total au
   centre, montants au franc (choix de Michel).
   Couleurs dans l'ordre fixe de la palette des séries : les
   cinq plus grosses, les suivantes regroupées en « Other »
   (gris) au-delà de six. La légende liste toutes les
   sous-catégories.
   Clic sur une part ou une ligne de la légende : Follow-up
   filtré sur la sous-catégorie ; sur le total ou « Other » :
   Follow-up sur toutes les catégories.
========================= */

export interface OffBudgetTarget {
  categoryId: number;
  subCategoryId: number;
}

const props = defineProps<{
  offBudget: OffBudget;
}>();

const open =
  defineModel<boolean>("open", {
    required: true,
  });

const emit = defineEmits<{
  (e: "select", target: OffBudgetTarget | null): void;
}>();

const SERIES_COLORS = [
  "var(--chart-series-1)",
  "var(--chart-series-2)",
  "var(--chart-series-3)",
  "var(--chart-series-4)",
  "var(--chart-series-5)",
  "var(--chart-series-6)",
];

const OTHER_COLOR =
  "var(--text-muted)";

interface Entry {
  key: string;
  target: OffBudgetTarget;
  categoryLabel: string;
  label: string;
  count: number;
  totalChf: number;
  color: string;
  folded: boolean;
}

interface Slice {
  key: string;
  label: string;
  totalChf: number;
  color: string;
  path: string;
  target: OffBudgetTarget | null;
  keys: string[];
}

const entries =
  computed<Entry[]>(() => {
    const lines =
      props.offBudget.categories
        .flatMap(category =>
          category.subCategories.map(sub => ({
            key: `${category.id}-${sub.id}`,
            target: {
              categoryId: category.id,
              subCategoryId: sub.id,
            },
            categoryLabel: category.label,
            label: sub.label,
            count: sub.count,
            totalChf: sub.totalChf,
          }))
        )
        .filter(line => line.totalChf > 0)
        .sort((a, b) => b.totalChf - a.totalChf);

    const colored =
      lines.length > SERIES_COLORS.length
        ? SERIES_COLORS.length - 1
        : lines.length;

    return lines.map((line, index) => ({
      ...line,
      color: index < colored ? SERIES_COLORS[index] : OTHER_COLOR,
      folded: index >= colored,
    }));
  });

const total =
  computed(() =>
    entries.value.reduce((sum, entry) => sum + entry.totalChf, 0)
  );

/* =========================
   Géométrie de l'anneau
========================= */

const SIZE = 220;
const CENTER = SIZE / 2;
const OUTER = 104;
const INNER = 68;

function point(
  radius: number,
  angle: number
): string {
  return `${(CENTER + radius * Math.sin(angle)).toFixed(2)} ` +
    `${(CENTER - radius * Math.cos(angle)).toFixed(2)}`;
}

function arcPath(
  start: number,
  end: number
): string {
  /* Part unique : deux demi-anneaux (un arc ne fait pas le tour). */
  if (end - start >= 2 * Math.PI - 1e-6) {
    return arcPath(0, Math.PI) + " " + arcPath(Math.PI, 2 * Math.PI);
  }

  const large =
    end - start > Math.PI ? 1 : 0;

  return [
    `M ${point(OUTER, start)}`,
    `A ${OUTER} ${OUTER} 0 ${large} 1 ${point(OUTER, end)}`,
    `L ${point(INNER, end)}`,
    `A ${INNER} ${INNER} 0 ${large} 0 ${point(INNER, start)}`,
    "Z",
  ].join(" ");
}

const slices =
  computed<Slice[]>(() => {
    if (total.value <= 0) {
      return [];
    }

    const shown =
      entries.value.filter(entry => !entry.folded);

    const folded =
      entries.value.filter(entry => entry.folded);

    const parts =
      shown.map(entry => ({
        key: entry.key,
        label: `${entry.categoryLabel} › ${entry.label}`,
        totalChf: entry.totalChf,
        color: entry.color,
        target: entry.target as OffBudgetTarget | null,
        keys: [entry.key],
      }));

    if (folded.length) {
      parts.push({
        key: "other",
        label: `Other (${folded.length})`,
        totalChf: folded.reduce((sum, entry) => sum + entry.totalChf, 0),
        color: OTHER_COLOR,
        target: null,
        keys: folded.map(entry => entry.key),
      });
    }

    let angle =
      0;

    return parts.map(part => {
      const start =
        angle;

      angle +=
        (part.totalChf / total.value) * 2 * Math.PI;

      return {
        ...part,
        path: arcPath(start, angle),
      };
    });
  });

/* =========================
   Survol : part et lignes de la légende ensemble
========================= */

const hovered =
  ref<Slice | null>(null);

const hoveredKeys =
  computed(() =>
    new Set(hovered.value?.keys ?? [])
  );

function hoverEntry(
  entry: Entry | null
) {
  hovered.value =
    entry
      ? slices.value.find(slice => slice.keys.includes(entry.key)) ?? null
      : null;
}

function percent(
  value: number
): string {
  return total.value > 0
    ? `${Math.round((value / total.value) * 100)} %`
    : "";
}

/* =========================
   Fenêtre
========================= */

const dialog =
  ref<HTMLDialogElement | null>(null);

watch(
  [open, dialog],
  ([isOpen, element]) => {
    if (!element) {
      return;
    }

    if (isOpen && !element.open) {
      element.showModal();
    } else if (!isOpen && element.open) {
      element.close();
    }

    hovered.value = null;
  },

  {
    flush: "post",
  }
);

function close() {
  open.value = false;
}

function onBackdropClick(
  event: MouseEvent
) {
  if (event.target === dialog.value) {
    close();
  }
}

function select(
  target: OffBudgetTarget | null
) {
  close();
  emit("select", target);
}
</script>

<template>
  <dialog
    ref="dialog"
    class="off-budget-dialog"
    aria-label="Off-budget expenses"
    @cancel.prevent="close"
    @close="close"
    @click="onBackdropClick"
  >
    <div class="dialog-body">
      <header class="dialog-header">
        <h2>Off budget {{ offBudget.year }}</h2>

        <span class="dialog-hint">
          {{ offBudget.previousYear }}: {{ formatInteger(offBudget.previousTotalChf) }}
        </span>
      </header>

      <p
        v-if="!entries.length"
        class="empty"
      >
        No off-budget expenses this year.
      </p>

      <template v-else>
        <svg
          class="donut"
          :viewBox="`0 0 ${SIZE} ${SIZE}`"
          role="img"
          :aria-label="`Off-budget expenses ${offBudget.year}: ${formatInteger(total)}`"
        >
          <path
            v-for="slice in slices"
            :key="slice.key"
            class="slice"
            :class="{ dimmed: hovered && hovered.key !== slice.key }"
            :d="slice.path"
            :fill="slice.color"
            @mouseenter="hovered = slice"
            @mouseleave="hovered = null"
            @click="select(slice.target)"
          />

          <g
            class="donut-center"
            @click="select(null)"
          >
            <circle
              :cx="CENTER"
              :cy="CENTER"
              :r="INNER - 4"
            />

            <text
              :x="CENTER"
              :y="CENTER - 14"
              class="center-label"
            >
              {{ hovered ? hovered.label.split(" › ").pop() : "Total" }}
            </text>

            <text
              :x="CENTER"
              :y="CENTER + 10"
              class="center-value"
            >
              {{ formatInteger(hovered ? hovered.totalChf : total) }}
            </text>

            <text
              :x="CENTER"
              :y="CENTER + 28"
              class="center-label"
            >
              {{ hovered ? percent(hovered.totalChf) : "CHF" }}
            </text>
          </g>
        </svg>

        <ul class="legend">
          <li
            v-for="entry in entries"
            :key="entry.key"
            class="legend-row"
            :class="{ active: hoveredKeys.has(entry.key) }"
            @mouseenter="hoverEntry(entry)"
            @mouseleave="hoverEntry(null)"
            @click="select(entry.target)"
          >
            <span
              class="swatch"
              :style="{ background: entry.color }"
            />

            <span class="legend-label">
              {{ entry.label }}

              <span class="legend-category">
                {{ entry.categoryLabel }} · {{ entry.count }}
              </span>
            </span>

            <span class="legend-percent">
              {{ percent(entry.totalChf) }}
            </span>

            <span class="legend-amount">
              {{ formatInteger(entry.totalChf) }}
            </span>
          </li>
        </ul>

        <p
          v-if="offBudget.incomeCount"
          class="note"
        >
          Off-budget income (not deducted): {{ formatInteger(offBudget.incomeChf) }}
        </p>
      </template>

      <footer class="dialog-actions">
        <PillButton @click="close">
          Close
        </PillButton>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.off-budget-dialog {
  width: 440px;
  max-width: calc(100vw - 32px);
  max-height: calc(100dvh - 32px);
  padding: 0;

  border: 1px solid var(--border);
  border-radius: 14px;

  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow-lg);
}

.off-budget-dialog::backdrop {
  background: var(--overlay);
}

.dialog-body {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;

  padding: 20px 22px 18px;
}

.dialog-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.dialog-header h2 {
  margin: 0;

  font-size: var(--font-size-lg);
}

.dialog-hint,
.empty,
.note {
  font-size: var(--font-size-sm);
  color: var(--text-soft);
}

.empty,
.note {
  margin: 0;
}

.donut {
  display: block;
  width: 220px;
  max-width: 100%;
  margin: 0 auto;
}

/* Espace de 2 px entre les parts : contour couleur du fond. */
.slice {
  stroke: var(--surface);
  stroke-width: 2;

  cursor: pointer;
  transition: opacity 0.15s;
}

.slice.dimmed {
  opacity: 0.35;
}

.donut-center {
  cursor: pointer;
}

.donut-center circle {
  fill: transparent;
}

.donut-center text {
  text-anchor: middle;
  dominant-baseline: middle;

  fill: var(--text);
  font-variant-numeric: tabular-nums;
}

.center-value {
  font-size: 22px;
  font-weight: 700;
}

.center-label {
  font-size: 11px;
  fill: var(--text-soft) !important;
}

.donut-center:hover .center-value {
  fill: var(--primary);
}

.legend {
  margin: 0;
  padding: 0;

  list-style: none;
}

.legend-row {
  display: grid;
  grid-template-columns:
    10px
    1fr
    40px
    80px;
  align-items: center;
  gap: 10px;

  padding: 5px 6px;

  border-bottom:
    1px solid
    var(--border);
  border-radius: 6px;

  font-size: 0.85rem;

  cursor: pointer;
}

.legend-row:last-child {
  border-bottom: none;
}

.legend-row.active {
  background: var(--surface-soft);
}

.legend-row.active .legend-label {
  color: var(--primary);
}

.swatch {
  width: 10px;
  height: 10px;

  border-radius: 3px;
}

.legend-label {
  overflow: hidden;

  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.legend-category {
  margin-left: 4px;

  font-size: 0.7rem;
  font-weight: 400;
  color: var(--text-muted);
}

.legend-percent,
.legend-amount {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.legend-percent {
  font-size: 0.75rem;
  color: var(--text-soft);
}

.dialog-actions {
  display: flex;
  justify-content: flex-end;
}
</style>
