<script setup lang="ts">
import {
  computed,
  watch,
} from "vue";

import { useRouter } from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import FollowUpDetails from "@/components/followup/FollowUpDetails.vue";
import OffBudgetDonut from "@/components/followup/OffBudgetDonut.vue";

import { useStorageAccess } from "@/composables/useStorageAccess";
import { useRemoteJson } from "@/composables/useRemoteJson";
import { usePersistentRef } from "@/composables/usePersistentRef";

import {
  HOME_INDICATORS_FILE,
  HOME_INDICATORS_FOLDER,
  readHomeIndicators,
} from "@/contracts/homeIndicators";

import { OFF_BUDGET_TAG_ID } from "@/contracts/allocationTags";

import { formatInteger } from "@/utils/amountFormat";

/* =========================
   Off budget (route /off-budget, niveau 2)

   Ouverte par la ligne « Off budget » de l'accueil, rattachée
   à Follow-up. Dépenses au tag réservé « Off budget » d'une
   année entière, au choix parmi les trois dernières (choix de
   Michel), telles que publiées par le Mac (offBudget.years de
   settings/homeIndicators.json, contrat 1.5) : aucun calcul
   ici. Anneau des catégories, puis de leurs sous-catégories
   (OffBudgetDonut.vue) ; une sous-catégorie choisie affiche
   la liste de ses allocations de l'année, sans détail par
   mois (FollowUpDetails en liste à plat, choix de Michel).
   La flèche retour et le fil d'Ariane remontent d'un niveau.
   Année et niveau affichés gardés en session (usePersistentRef).
========================= */

const router =
  useRouter();

const {
  storageReady,
  storageUnavailableMessage,
} = useStorageAccess();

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

const offBudget =
  computed(() =>
    indicators.data.value?.offBudget ?? null
  );

/* Année affichée parmi les trois publiées ; null = l'année courante. */
const selectedYear =
  usePersistentRef<number | null>("offBudget.year", null);

const detail =
  computed(() =>
    offBudget.value
      ? offBudget.value.years.find(item => item.year === selectedYear.value) ??
        offBudget.value.years[0]
      : null
  );

const year =
  computed({
    get: () =>
      detail.value?.year ?? 0,

    set: value => {
      selectedYear.value = value;
    },
  });

/* Années de la plus ancienne à la plus récente. */
const yearOptions =
  computed(() =>
    [...(offBudget.value?.years ?? [])]
      .reverse()
      .map(item => ({
        value: item.year,
        label: String(item.year),
      }))
  );

const categoryId =
  usePersistentRef<number | null>("offBudget.categoryId", null);

const subCategoryId =
  usePersistentRef<number | null>("offBudget.subCategoryId", null);

const category =
  computed(() =>
    detail.value?.categories.find(item => item.id === categoryId.value) ?? null
  );

const subCategory =
  computed(() =>
    category.value?.subCategories.find(item => item.id === subCategoryId.value) ?? null
  );

/*
  Catégorie ou sous-catégorie absente de l'année affichée
  (autre année, export changé) : niveau au-dessus.
*/
watch(
  detail,

  value => {
    if (!value) {
      return;
    }

    if (categoryId.value !== null && !category.value) {
      categoryId.value = null;
    }

    if (subCategoryId.value !== null && !subCategory.value) {
      subCategoryId.value = null;
    }
  },

  {
    immediate: true,
  }
);

function showCategories() {
  categoryId.value = null;
  subCategoryId.value = null;
}

function showCategory() {
  subCategoryId.value = null;
}

/* Flèche retour : un niveau plus haut, puis la page précédente. */
function back() {
  if (subCategoryId.value !== null) {
    showCategory();
  } else if (categoryId.value !== null) {
    showCategories();
  } else {
    router.back();
  }
}
</script>

<template>
  <div class="off-budget-page">
    <PageHeader
      title="Off budget"
      icon="budget"
      :back="back"
    />

    <div
      v-if="!storageReady"
      class="loading-state"
    >
      {{ storageUnavailableMessage || "Storage not available." }}
    </div>

    <div
      v-else-if="indicators.error.value"
      class="loading-state error"
    >
      {{ indicators.error.value }}
    </div>

    <div
      v-else-if="indicators.loading.value && !indicators.data.value"
      class="loading-state"
    >
      Loading…
    </div>

    <div
      v-else-if="!detail"
      class="loading-state"
    >
      No off-budget summary published yet.
    </div>

    <div
      v-else
      class="off-budget-scroll"
    >
      <div class="off-budget-content">
        <SegmentedControl
          v-model="year"
          :options="yearOptions"
        />

        <nav class="breadcrumb">
          <button
            type="button"
            class="crumb"
            :class="{ current: !category }"
            @click="showCategories"
          >
            {{ detail.year }}
          </button>

          <template v-if="category">
            <span class="crumb-separator">›</span>

            <button
              type="button"
              class="crumb"
              :class="{ current: !subCategory }"
              @click="showCategory"
            >
              {{ category.label }}
            </button>
          </template>

          <template v-if="subCategory">
            <span class="crumb-separator">›</span>

            <span class="crumb current">
              {{ subCategory.label }}
            </span>
          </template>
        </nav>

        <OffBudgetDonut
          v-model:category-id="categoryId"
          v-model:sub-category-id="subCategoryId"
          :off-budget="detail"
        />

        <p
          v-if="detail.incomeCount && !category"
          class="note"
        >
          Off-budget income (not deducted): {{ formatInteger(detail.incomeChf) }}
        </p>

        <p
          v-if="!subCategory"
          class="note"
        >
          {{
            category
              ? "Click a sub-category for its allocations."
              : "Click a category for its sub-categories."
          }}
        </p>
      </div>

      <FollowUpDetails
        v-if="category && subCategory"
        :year="detail.year"
        :category-ids="[category.id]"
        :sub-category-id="subCategory.id"
        nature="E"
        :max-month="null"
        :include-off-budget="true"
        :tag-ids="[OFF_BUDGET_TAG_ID]"
        flat
      />
    </div>
  </div>
</template>

<style scoped>
.off-budget-page {
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--env-banner-height));
  height: calc(100dvh - var(--env-banner-height));
}

.off-budget-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  background: var(--bg);
}

.off-budget-content {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;

  padding: 0.75rem 1rem 1rem;
}

.breadcrumb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;

  font-size: var(--font-size-lg);
}

.crumb {
  padding: 0;

  border: none;
  background: none;

  font: inherit;
  font-weight: 600;
  color: var(--primary);

  cursor: pointer;
}

.crumb.current {
  color: var(--text);

  cursor: default;
}

.crumb-separator {
  color: var(--text-muted);
}

.note {
  margin: 0;

  text-align: center;
  font-size: var(--font-size-sm);
  color: var(--text-soft);
}

.loading-state {
  padding: 1rem;
  color: var(--text-soft);
}

.loading-state.error {
  color: var(--negative);
}
</style>
