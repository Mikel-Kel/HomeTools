<script setup lang="ts">
import { computed } from "vue";
import { formatInteger } from "@/utils/amountFormat";

/* =========================
   Props
========================= */
const props = defineProps<{
  /* Réalisé, part à venir comprise. */
  amount: number;

  /* Part des factures à venir comprise dans amount : hachurée. */
  upcoming?: number;
  budget?: number;
  scale: { min: number; max: number };
  spreadLimit?: number;
  nature?: "E" | "I" | null;
}>();

/* =========================
   Delta (business)
========================= */
const delta = computed(() => {
  if (props.budget === undefined) return 0;

  // Expenses → budget - amount
  if (props.nature === "E") {
    return props.budget - props.amount;
  }

  // Income → amount - budget
  if (props.nature === "I") {
    return props.amount - props.budget;
  }

  // fallback
  return props.budget - props.amount;
});

const showLabel = computed(() => {
  if (props.budget === undefined) return false;
  if (props.spreadLimit === undefined) return true;

  return (
    Math.abs(delta.value) / props.budget >
    props.spreadLimit / 100
  );
});

/* =========================
   Geometry (SVG space)
========================= */
const ZERO_X = 50; // % (center)

/* =========================
   Ratio (0..1)
========================= */
const ratio = computed(() => {
  if (!props.scale.max) return 0;
  return Math.min(Math.abs(delta.value) / props.scale.max, 1);
});

/* =========================
   Bar geometry
========================= */
const barSize = computed(() => ratio.value * ZERO_X);

const barX = computed(() =>
  delta.value >= 0
    ? ZERO_X
    : ZERO_X - barSize.value
);

/* =========================
   Upcoming part (hatched)
========================= */

/*
  Écart sans les factures à venir : la part hachurée va de
  cet écart à l'écart affiché, de part et d'autre de zéro au
  besoin. Elle dit ce que les factures retirent (dépenses) ou
  ajoutent (revenus) à l'écart.
*/
function deltaPosition(
  value: number
): number {
  if (!props.scale.max) return ZERO_X;

  const ratio =
    Math.max(-1, Math.min(1, value / props.scale.max));

  return ZERO_X + ratio * ZERO_X;
}

const upcomingStyle = computed(() => {
  const upcoming = props.upcoming ?? 0;

  if (!upcoming || props.budget === undefined) return null;

  const withoutUpcoming =
    props.nature === "I"
      ? delta.value - upcoming
      : delta.value + upcoming;

  const from = deltaPosition(withoutUpcoming);
  const to = deltaPosition(delta.value);

  const left = Math.min(from, to);
  const width = Math.abs(to - from);

  if (width <= 0) return null;

  return {
    left: `${left}%`,
    width: `${width}%`,
  };
});

/* =========================
   Neutral zone (relative)
========================= */
const isNeutral = computed(() => {
  if (
    props.budget === undefined ||
    props.budget === 0 ||
    props.spreadLimit === undefined
  ) {
    return false;
  }

  return (
    Math.abs(delta.value) / props.budget <=
    props.spreadLimit / 100
  );
});

/* =========================
   Gradients (CSS-driven)
========================= */
const posStart = computed(() => "var(--delta-pos-soft)");
const posEnd   = computed(() => "var(--delta-pos-strong)");

const negStart = computed(() => "var(--delta-neg-soft)");
const negEnd   = computed(() => "var(--delta-neg-strong)");

/* =========================
   Label (HTML overlay)
========================= */
const label = computed(() => {
  const v = Math.round(delta.value);
  if (v === 0) return "0";

  const abs = formatInteger(Math.abs(v));
  return v < 0 ? `-${abs}` : abs;
});

/* =========================
   Label positioning
========================= */
const MIN_BAR_FOR_LABEL = 6; // % SVG space

/*
  Barre presque pleine : l'étiquette placée après son
  extrémité déborderait sur la colonne voisine (YTD) ;
  elle passe à l'intérieur de la barre.
*/
const MAX_BAR_FOR_OUTER_LABEL = 38; // % SVG space (demi-largeur : 50)

const labelInside = computed(() =>
  barSize.value > MAX_BAR_FOR_OUTER_LABEL
);

const labelX = computed(() => {
  // barre trop courte → forcer l’autre côté de l’axe
  if (barSize.value < MIN_BAR_FOR_LABEL) {
    return delta.value >= 0
      ? ZERO_X - 2
      : ZERO_X + 2;
  }

  // cas normal : extrémité de la barre
  return delta.value >= 0
    ? ZERO_X + barSize.value
    : ZERO_X - barSize.value;
});

const labelTransform = computed(() => {
  if (barSize.value < MIN_BAR_FOR_LABEL) {
    return delta.value >= 0
      ? "translate(calc(-100% - 6px), -50%)"
      : "translate(6px, -50%)";
  }

  const towardEnd =
    delta.value >= 0
      ? !labelInside.value
      : labelInside.value;

  return towardEnd
    ? "translate(6px, -50%)"
    : "translate(calc(-100% - 6px), -50%)";
});
</script>

<template>
  <div class="bar-wrapper">
    <!-- SVG layer -->
    <svg
      class="bar-svg"
      viewBox="0 0 100 20"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id="posGradient" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" :stop-color="posStart" />
          <stop offset="100%" :stop-color="posEnd" />
        </linearGradient>

        <linearGradient id="negGradient" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0%" :stop-color="negStart" />
          <stop offset="100%" :stop-color="negEnd" />
        </linearGradient>
      </defs>

      <!-- Zero axis -->
      <line
        x1="50"
        y1="0"
        x2="50"
        y2="20"
        class="zero-line"
      />

      <!-- Delta bar -->
      <rect
        v-if="barSize > 0"
        :x="barX"
        y="4"
        :width="barSize"
        height="12"
        :fill="
          isNeutral
            ? 'var(--delta-neutral)'
            : delta >= 0
            ? 'url(#posGradient)'
            : 'url(#negGradient)'
        "
      />
    </svg>

    <!-- Upcoming part (hatched) -->
    <div
      v-if="upcomingStyle"
      class="upcoming-part"
      :style="upcomingStyle"
    />

    <!-- HTML overlay label -->
    <div
      v-if="barSize > 0 && showLabel"
      class="delta-label"
      :class="{ inside: labelInside }"
      :style="{
        left: labelX + '%',
        transform: labelTransform
      }"
    >
      {{ label }}
    </div>
  </div>
</template>

<style scoped>
.bar-wrapper {
  position: relative;
  width: 100%;
  height: 20px;
}

.bar-svg {
  width: 100%;
  height: 100%;
  display: block;
  overflow: visible;
}

/* zero axis */
.zero-line {
  stroke: var(--border);
  stroke-width: 1;              /* 🔥 un peu plus visible en dark */
  opacity: 0.6;                /* 🔥 évite trop fort en light */
}

/* part à venir : hachures par-dessus la barre */
.upcoming-part {
  position: absolute;
  top: 20%;
  height: 60%;

  border: 1px dashed var(--text-muted);
  box-sizing: border-box;

  background:
    repeating-linear-gradient(
      45deg,
      color-mix(in srgb, var(--text-muted) 55%, transparent) 0 2px,
      transparent 2px 5px
    );

  pointer-events: none;
}

/* label */
.delta-label {
  position: absolute;
  top: 50%;
  transform: translateY(-50%); /* 🔥 FIX vertical centering réel */

  font-family: inherit;
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--text);

  white-space: nowrap;
  pointer-events: none;

  /* 🔥 amélioration lisibilité sur barres */
  text-shadow: 0 0 2px rgba(0,0,0,0.15);
}

/* étiquette posée sur la barre (couleur forte de l'extrémité) */
.delta-label.inside {
  color: #fff;
  text-shadow: 0 0 3px rgba(0,0,0,0.6);
}
</style>