<script setup lang="ts">
import {
  computed,
  ref,
} from "vue";

import type { OffBudgetYear } from "@/contracts/homeIndicators";

import { formatInteger } from "@/utils/amountFormat";

/* =========================
   Anneau des dépenses hors budget (page Off budget)

   Deux niveaux (choix de Michel) : les catégories de l'année
   (offBudget publié par le Mac), puis, une catégorie choisie,
   ses sous-catégories à la place. Parts de la plus grosse à
   la plus petite, dans le sens des aiguilles d'une montre à
   partir de midi ; total au centre, montants au franc.
   Couleurs dans l'ordre fixe de la palette des séries : les
   cinq plus grosses, les suivantes regroupées en « Other »
   (gris) au-delà de six. La légende liste toutes les parts
   du niveau, chacune cliquable.
   Clic sur une catégorie : categoryId ; sur une
   sous-catégorie : subCategoryId (un second clic la
   désélectionne). La sous-catégorie choisie reste en avant.
========================= */

const props = defineProps<{
  offBudget: OffBudgetYear;
}>();

const categoryId =
  defineModel<number | null>("categoryId", {
    required: true,
  });

const subCategoryId =
  defineModel<number | null>("subCategoryId", {
    required: true,
  });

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
  id: number;
  label: string;
  hint: string;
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
  entry: Entry | null;
  keys: string[];
}

const category =
  computed(() =>
    props.offBudget.categories.find(item => item.id === categoryId.value) ?? null
  );

function plural(
  count: number
): string {
  return `${count} allocation${count === 1 ? "" : "s"}`;
}

const entries =
  computed<Entry[]>(() => {
    const opened =
      category.value;

    const lines =
      (opened
        ? opened.subCategories.map(sub => ({
            key: `s${sub.id}`,
            id: sub.id,
            label: sub.label,
            hint: plural(sub.count),
            totalChf: sub.totalChf,
          }))
        : props.offBudget.categories.map(item => ({
            key: `c${item.id}`,
            id: item.id,
            label: item.label,
            hint:
              `${item.subCategories.length} sub-categor${item.subCategories.length === 1 ? "y" : "ies"}` +
              ` · ${plural(item.count)}`,
            totalChf: item.totalChf,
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

/* Sous-catégorie choisie, au second niveau. */
const selectedEntry =
  computed(() =>
    category.value
      ? entries.value.find(entry => entry.id === subCategoryId.value) ?? null
      : null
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

    const folded =
      entries.value.filter(entry => entry.folded);

    const parts =
      entries.value
        .filter(entry => !entry.folded)
        .map(entry => ({
          key: entry.key,
          label: entry.label,
          totalChf: entry.totalChf,
          color: entry.color,
          entry: entry as Entry | null,
          keys: [entry.key],
        }));

    if (folded.length) {
      parts.push({
        key: "other",
        label: `Other (${folded.length})`,
        totalChf: folded.reduce((sum, entry) => sum + entry.totalChf, 0),
        color: OTHER_COLOR,
        entry: null,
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
   Survol et sélection : part et lignes de la légende ensemble
========================= */

const hovered =
  ref<Slice | null>(null);

/* Part en avant : survolée, sinon la sous-catégorie choisie. */
const focused =
  computed<Slice | null>(() =>
    hovered.value ??
    (selectedEntry.value
      ? slices.value.find(slice => slice.keys.includes(selectedEntry.value!.key)) ?? null
      : null)
  );

const focusedKeys =
  computed(() =>
    new Set(
      hovered.value
        ? hovered.value.keys
        : selectedEntry.value
          ? [selectedEntry.value.key]
          : []
    )
  );

/* Montant au centre : survol, sinon sous-catégorie choisie, sinon total. */
const center =
  computed(() => {
    if (hovered.value) {
      return {
        label: hovered.value.label,
        value: hovered.value.totalChf,
      };
    }

    if (selectedEntry.value) {
      return {
        label: selectedEntry.value.label,
        value: selectedEntry.value.totalChf,
      };
    }

    return {
      label: category.value?.label ?? "Total",
      value: total.value,
    };
  });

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

function choose(
  entry: Entry | null
) {
  if (!entry) {
    return;
  }

  hovered.value = null;

  if (!category.value) {
    categoryId.value = entry.id;
    subCategoryId.value = null;
    return;
  }

  subCategoryId.value =
    subCategoryId.value === entry.id
      ? null
      : entry.id;
}
</script>

<template>
  <div class="off-budget-donut">
    <p
      v-if="!entries.length"
      class="empty"
    >
      No off-budget expenses.
    </p>

    <template v-else>
      <svg
        class="donut"
        :viewBox="`0 0 ${SIZE} ${SIZE}`"
        role="img"
        :aria-label="`${category?.label ?? 'Off budget'}: ${formatInteger(total)}`"
      >
        <path
          v-for="slice in slices"
          :key="slice.key"
          class="slice"
          :class="{
            dimmed: focused && focused.key !== slice.key,
            clickable: slice.entry !== null,
          }"
          :d="slice.path"
          :fill="slice.color"
          @mouseenter="hovered = slice"
          @mouseleave="hovered = null"
          @click="choose(slice.entry)"
        />

        <text
          :x="CENTER"
          :y="CENTER - 16"
          class="center-label"
        >
          {{ center.label }}
        </text>

        <text
          :x="CENTER"
          :y="CENTER + 8"
          class="center-value"
        >
          {{ formatInteger(center.value) }}
        </text>

        <text
          :x="CENTER"
          :y="CENTER + 28"
          class="center-label"
        >
          {{ center.value === total ? "CHF" : percent(center.value) }}
        </text>
      </svg>

      <ul class="legend">
        <li
          v-for="entry in entries"
          :key="entry.key"
          class="legend-row"
          :class="{ active: focusedKeys.has(entry.key) }"
          @mouseenter="hoverEntry(entry)"
          @mouseleave="hoverEntry(null)"
          @click="choose(entry)"
        >
          <span
            class="swatch"
            :style="{ background: entry.color }"
          />

          <span class="legend-label">
            {{ entry.label }}

            <span class="legend-hint">
              {{ entry.hint }}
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
    </template>
  </div>
</template>

<style scoped>
.off-budget-donut {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 16px 32px;
}

.empty {
  margin: 0;

  font-size: var(--font-size-sm);
  color: var(--text-soft);
}

.donut {
  display: block;
  flex: none;
  width: 220px;
  max-width: 100%;
}

/* Espace de 2 px entre les parts : contour couleur du fond. */
.slice {
  stroke: var(--bg);
  stroke-width: 2;

  transition: opacity 0.15s;
}

.slice.clickable {
  cursor: pointer;
}

.slice.dimmed {
  opacity: 0.35;
}

.donut text {
  text-anchor: middle;
  dominant-baseline: middle;

  font-variant-numeric: tabular-nums;
}

.center-value {
  font-size: 22px;
  font-weight: 700;
  fill: var(--text);
}

.center-label {
  font-size: 11px;
  fill: var(--text-soft);
}

.legend {
  flex: 1 1 320px;
  max-width: 460px;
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

.legend-hint {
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
</style>
