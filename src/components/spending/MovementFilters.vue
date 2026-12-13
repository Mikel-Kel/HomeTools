<script setup lang="ts">
import ChipSelector from "@/components/ChipSelector.vue";
import DateChip from "@/components/DateChip.vue";
import FiltersPanel from "@/components/ui/FiltersPanel.vue";

import type { MovementFilterState } from "@/composables/spending/useMovementFilters";

/* =========================
   Panneau des filtres d'une liste de mouvements

   Panneau standard FiltersPanel (en-tête « Filters »
   repliable, Reset à sa droite) ; corps : Owner, sélecteurs propres à la
   vue, Currency (s'il y a des devises étrangères), Period et dates
   (From et To à droite des années), montant. État : useMovementFilters.

   Slots :
   - header : options après Reset (le clic n'atteint pas
     l'en-tête) ;
   - selectors : sélecteurs propres à la vue, après Owner.
========================= */

const props =
  defineProps<{
    filters: MovementFilterState;
  }>();

const {
  filtersOpen,
  dateFrom,
  dateTo,
  minAmount,
  maxAmount,
  ownerItems,
  ownerModel,
  currencyItems,
  currencyModel,
  yearFilter,
  yearItems,
  resetFilters,
} = props.filters;
</script>

<template>
  <FiltersPanel
    v-model:open="filtersOpen"
    @reset="resetFilters"
  >
    <template
      v-if="$slots.header"
      #header
    >
      <slot name="header" />
    </template>

    <ChipSelector
      v-model="ownerModel"
      label="Owner"
      :items="ownerItems"
      :multiple="true"
      :show-all="true"
      :align-with-content="true"
    />

    <slot name="selectors" />

    <ChipSelector
      v-if="currencyItems.length > 0"
      v-model="currencyModel"
      label="Currency"
      :items="currencyItems"
      :multiple="true"
      :show-all="true"
      :align-with-content="true"
    />

    <ChipSelector
      v-model="yearFilter"
      label="Period"
      :items="yearItems"
      :show-all="true"
      :align-with-content="true"
    >
      <template #after>
        <DateChip
          v-model="dateFrom"
          placeholder="From"
        />

        <DateChip
          v-model="dateTo"
          placeholder="To"
        />
      </template>
    </ChipSelector>

    <div class="filter-row">
      <span class="label">
        Amount
      </span>

      <div class="filter-content">
        <div class="inline-fields">
          <input
            v-model.number="minAmount"
            type="number"
            min="0"
            step="0.01"
            placeholder="Min"
          />

          <input
            v-model.number="maxAmount"
            type="number"
            min="0"
            step="0.01"
            placeholder="Max"
          />
        </div>
      </div>
    </div>
  </FiltersPanel>
</template>

<style scoped>
.filter-row {
  display: grid;
  grid-template-columns: 110px minmax(0, 1fr);
  align-items: center;
  gap: 0.75rem;
}

.filter-content {
  min-width: 0;
  margin-left: -14px;
}

.inline-fields {
  display: flex;
  gap: 10px;
}

.label {
  font-size: 0.9rem;
  color: var(--text-soft);
}

input {
  width: 80px;
  height: 30px;
  padding: 0 8px;

  border-radius: 18px;
  border: 1px solid var(--border);

  background: var(--surface);
  color: var(--text);

  font-size: var(--font-size-xs);
  font-weight: 600;
  font-family: inherit;
}

input:focus {
  outline: none;
  border-color: var(--primary);
  box-shadow: 0 0 0 2px var(--primary-soft);
}
</style>
