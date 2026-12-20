<script setup lang="ts">
import {
  computed,
  ref,
  watch,
} from "vue";

import { useRoute, useRouter } from "vue-router";

import AppIcon from "@/components/AppIcon.vue";
import PageHeader from "@/components/PageHeader.vue";
import FollowUpBar from "@/components/followup/FollowUpBar.vue";
import CategorySheet from "@/components/followup/CategorySheet.vue";
import FollowUpDetails from "@/components/followup/FollowUpDetails.vue";
import ChipSelector from "@/components/ChipSelector.vue";
import PillButton from "@/components/ui/PillButton.vue";
import FiltersPanel from "@/components/ui/FiltersPanel.vue";
import StatusPill from "@/components/ui/StatusPill.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import BudgetMemoSheet from "@/components/budget/BudgetMemoSheet.vue";
import MemoTooltip from "@/components/budget/MemoTooltip.vue";
import { useMemoTooltip } from "@/composables/useMemoTooltip";

import { useStorageAccess } from "@/composables/useStorageAccess";
import { useRemoteJson } from "@/composables/useRemoteJson";

import { useAppBootstrap } from "@/composables/useAppBootstrap";
import { useCategories } from "@/composables/useCategories";
import { useAllocationTags } from "@/composables/allocations/useAllocationTags";
import {
  OFF_BUDGET_TAG_ID,
  TO_BE_REIMBURSED_TAG_ID,
} from "@/contracts/allocationTags";
import { useAppParameters } from "@/composables/useAppParameters";

import {
  BUDGET_FILE,
  FOLLOW_UP_FILE,
  FOLLOW_UP_FOLDER,
  readBudget,
  readFollowUp,
} from "@/contracts/followUp";

import {
  readUpcomingBills,
  UPCOMING_BILLS_FILE,
  UPCOMING_BILLS_FOLDER,
  type UpcomingBill,
  type UpcomingBillShare,
} from "@/contracts/upcomingBills";

import { formatDate } from "@/utils/dateFormat";
import { formatAmount, formatInteger } from "@/utils/amountFormat";

import type {
  CategoryNature,
  SubCategory,
} from "@/composables/useCategories";
import { usePersistentRef } from "@/composables/usePersistentRef";

/* =========================
   Types
========================= */

type AnalysisScope =
  | "FULL"
  | "MTD"
  | "YTD";

type NatureFilter =
  | "ALL"
  | "I"
  | "E";

interface FollowUpItem {
  id: string;
  label: string;

  /* Réalisé, plus la part à venir quand elle est affichée. */
  amount: number;

  /* Part des factures à venir comprise dans amount. */
  upcoming?: number;
  budget?: number;
}

/* =========================
   Router / Storage
========================= */

const router =
  useRouter();

/* Budget : hors du menu, ouvert par l'icône de l'en-tête. */
/* Budget filtré sur la catégorie choisie ici, s'il y en a une. */
async function openBudget() {
  await router.push({
    name: "budget",
    query:
      selectedCategory.value === "*"
        ? {}
        : { category: selectedCategory.value },
  });
}

/* Rapprochement (transferts, Off B/S) : hors du menu, icône de l'en-tête. */
async function openReconciliation() {
  await router.push({
    name: "reconciliation",
  });
}

const {
  storageReady,
  storageUnavailableMessage,
  ensureStorageReady,
} = useStorageAccess();

/* =========================
   Bootstrap
========================= */

const {
  loadSettings,
} = useAppBootstrap();

/* =========================
   Stores
========================= */

const categoriesStore =
  useCategories();

const {
  appParameters,
} = useAppParameters();

/* =========================
   State
========================= */

/*
  Connexion au stockage et référentiels communs.
*/
const bootstrapping =
  ref(false);

const bootstrapped =
  ref(false);

const bootstrapError =
  ref<string | null>(null);

const categorySheetOpen =
  ref(false);

const year =
  usePersistentRef<number>(
    "followUp.year",
    new Date().getFullYear()
  );

const selectedCategory =
  usePersistentRef<string>("followUp.selectedCategory", "*");

const selectedSubCategory =
  usePersistentRef<string | null>("followUp.selectedSubCategory", null);

const includeOffBudget =
  usePersistentRef("followUp.includeOffBudget", true);

/* Part « Upcoming » (factures à venir) affichée. */
const includeUpcoming =
  usePersistentRef("followUp.includeUpcoming", true);

/*
  Agrégats et budget, relus dès qu’ils changent sur le
  stockage. Contrat : src/contracts/followUp.ts.
*/
const followUp =
  useRemoteJson({
    folder:
      FOLLOW_UP_FOLDER,

    file:
      FOLLOW_UP_FILE,

    read:
      readFollowUp,
  });

const budget =
  useRemoteJson({
    folder:
      FOLLOW_UP_FOLDER,

    file:
      BUDGET_FILE,

    read:
      readBudget,
  });

/*
  Factures à venir (contrat src/contracts/upcomingBills.ts) :
  fichier facultatif, absent = aucune part « Upcoming ».
*/
const upcomingBills =
  useRemoteJson({
    folder:
      UPCOMING_BILLS_FOLDER,

    file:
      UPCOMING_BILLS_FILE,

    read:
      readUpcomingBills,

    optional:
      true,
  });

const followUpRaw =
  followUp.data;

const budgetRaw =
  budget.data;

const loading =
  computed(() =>
    bootstrapping.value ||
    followUp.loading.value ||
    budget.loading.value
  );

const loadError =
  computed(() =>
    bootstrapError.value ??
    followUp.error.value ??
    budget.error.value
  );

const initialized =
  computed(() =>
    bootstrapped.value &&
    followUpRaw.value !== null &&
    budgetRaw.value !== null
  );

const analysisScope =
  usePersistentRef<AnalysisScope>("followUp.analysisScope", "YTD");

const labelFilter =
  usePersistentRef("followUp.labelFilter", "");

/*
  Vue « To be reimbursed » : allocations au tag réservé, toutes
  catégories et toutes années, comme une recherche
  transversale ; année, période, nature, off-budget,
  catégories et tags n'y jouent plus (réglages grisés).
  Ouverte aussi par l'accueil (?filter=toBeReimbursed).
*/
const toBeReimbursedOnly =
  usePersistentRef("followUp.toBeReimbursed", false);

const route =
  useRoute();

/*
  Tags retenus pour les allocations : vide = tous.
*/
const tagFilter =
  usePersistentRef<number[]>("followUp.tagFilter", []);

const {
  tags: allocationTags,
} = useAllocationTags();

const tagChipItems =
  computed(() =>
    allocationTags.value.map(
      tag => ({
        id: tag.id,
        label: tag.tagName,
      })
    )
  );

const filtersOpen =
  ref(true);

const natureFilter =
  usePersistentRef<NatureFilter>("followUp.natureFilter", "E");

/* Demandes de l'accueil (?filter=…), appliquées puis adresse nettoyée. */
watch(
  () => route.query.filter,

  filter => {
    if (filter === "toBeReimbursed") {
      toBeReimbursedOnly.value =
        true;

    } else {
      return;
    }

    void router.replace({
      query: {},
    });
  },

  {
    immediate: true,
  }
);

const followUpSpreadLimit =
  ref(10);

/* =========================
   Filters
========================= */

watch(
  natureFilter,
  () => {
    selectedCategory.value =
      "*";

    selectedSubCategory.value =
      null;
  }
);

/* =========================
   Year / scope validity
========================= */

const currentYear =
  new Date().getFullYear();

const isCurrentYear =
  computed(() =>
    year.value === currentYear
  );

const yearOptions =
  computed(() =>
    availableYears.value.map(
      availableYear => ({
        value: availableYear,
        label: String(availableYear),
      })
    )
  );

/*
  MTD et YTD n’ont de sens que pour l’année en cours.
*/
const scopeOptions =
  computed(() =>
    (["FULL", "MTD", "YTD"] as AnalysisScope[]).map(
      scope => ({
        value: scope,
        label: scope,
        disabled:
          !isCurrentYear.value &&
          scope !== "FULL",
      })
    )
  );

const natureOptions: {
  value: NatureFilter;
  label: string;
}[] = [
  { value: "ALL", label: "All" },
  { value: "I", label: "Income" },
  { value: "E", label: "Expenses" },
];

watch(
  year,
  () => {
    if (
      !isCurrentYear.value &&
      analysisScope.value !== "FULL"
    ) {
      analysisScope.value =
        "FULL";
    }
  }
);

/* =========================
   Helpers
========================= */

function getMonthIndex():
  number {

  return (
    new Date().getMonth() + 1
  );
}

/*
  Montant de la ligne Total : arrondi, sauf lorsque des
  allocations sont listées en dessous (sous-catégorie
  sélectionnée ou recherche transversale), où il s’aligne
  sur leurs montants à deux décimales.
*/
function fmtTotal(
  value: number
): string {

  return selectedSubCategory.value !==
      null ||
    crossSearchActive.value
    ? formatAmount(value)
    : formatInteger(value);
}

function normalizeText(
  value: string
): string {

  return value
    .normalize("NFD")
    .replace(
      /\p{Diacritic}/gu,
      ""
    )
    .toLowerCase()
    .trim();
}

/* =========================
   Category visibility
========================= */

function isCategoryVisible(
  meta: any
): boolean {

  if (!meta) {
    return false;
  }

  if (
    meta.displayScope === "X"
  ) {
    return false;
  }

  if (
    natureFilter.value !==
      "ALL" &&
    meta.nature !==
      natureFilter.value
  ) {
    return false;
  }

  return true;
}

/* =========================
   Category chips
========================= */

const categoryChips =
  computed(() => {
    if (!followUpRaw.value) {
      return [];
    }

    return followUpRaw.value
      .categories
      .map(category =>
        categoriesStore
          .getCategory(
            category.categoryId
          )
      )
      .filter(
        (
          meta
        ): meta is NonNullable<
          typeof meta
        > => !!meta
      )
      .filter(
        isCategoryVisible
      )
      .sort(
        (a, b) =>
          a.seq - b.seq
      );
  });

const categoryChipItems =
  computed(() => {
    const base =
      categoryChips.value.map(
        category => ({
          id:
            String(
              category.id
            ),

          label:
            category.label,
        })
      );

    return [
      {
        id: "*",
        label: "All",
      },
      ...base,
    ];
  });

/* =========================
   Derived state
========================= */

const availableYears =
  computed(() => {
    if (!followUpRaw.value) {
      return [];
    }

    return followUpRaw.value
      .categories
      .flatMap(category =>
        category.years.map(
          item => item.year
        )
      )
      .filter(
        (
          value,
          index,
          array
        ) =>
          array.indexOf(value) ===
          index
      )
      .sort(
        (a, b) => b - a
      );
  });

const activeCategory =
  computed(() => {
    if (
      selectedCategory.value ===
      "*"
    ) {
      return null;
    }

    return categoriesStore
      .getCategory(
        Number(
          selectedCategory.value
        )
      );
  });

/*
  Sous-catégories de la catégorie choisie qui ont un montant
  dans l'année : une sous-catégorie clôturée n'est affichée
  (pastille et barre) que si elle en a un.
*/
const subCategoriesWithAmount =
  computed(() => {
    const ids =
      new Set<number>();

    const category =
      followUpRaw.value?.categories.find(
        item =>
          item.categoryId ===
          activeCategory.value?.id
      );

    const yearData =
      category?.years.find(
        item =>
          item.year ===
          year.value
      );

    for (const item of yearData?.items ?? []) {
      if (
        item.amount ||
        item.amountOffBudget
      ) {
        ids.add(item.subCategoryId);
      }
    }

    return ids;
  });

function isSubCategoryShown(
  subCategory: SubCategory
): boolean {
  return (
    subCategory.status === "A" ||
    subCategoriesWithAmount.value.has(
      subCategory.id
    )
  );
}

const subCategoryChips =
  computed(() => {
    if (!activeCategory.value) {
      return [];
    }

    return categoriesStore
      .getSubcategories(
        activeCategory.value.id
      )
      .filter(
        isSubCategoryShown
      )
      .sort(
        (a, b) =>
          a.seq - b.seq
      );
  });

const subCategoryChipItems =
  computed(() => {
    if (!activeCategory.value) {
      return [];
    }

    return [
      {
        id: "*",
        label: "All",
      },

      ...subCategoryChips.value.map(
        subCategory => ({
          id:
            String(
              subCategory.id
            ),

          label:
            subCategory.label,
        })
      ),
    ];
  });

function selectAllCategories() {
  selectedCategory.value =
    "*";

  selectedSubCategory.value =
    null;
}

function selectCategory(
  id: number
) {
  selectedCategory.value =
    String(id);

  selectedSubCategory.value =
    null;
}

function onCategorySelect(
  id: string
) {
  if (id === "*") {
    selectAllCategories();
    return;
  }

  selectCategory(
    Number(id)
  );
}

function selectSubCategory(
  id: number
) {
  selectedSubCategory.value =
    String(id);
}

function onSubCategorySelect(
  id: string
) {
  if (id === "*") {
    selectedSubCategory.value =
      null;

    return;
  }

  selectSubCategory(
    Number(id)
  );
}

function analysedValue(
  amount: number,
  offBudget?: number
): number {

  if (
    includeOffBudget.value
  ) {
    return amount;
  }

  return (
    amount -
    (offBudget ?? 0)
  );
}

/* =========================
   Upcoming bills
========================= */

/*
  Lignes prévues des factures à venir retenues par la vue,
  d'après la date d'allocation publiée par le Mac (aucune
  prédiction recalculée) :
  - FULL : allocation dans l'année choisie ;
  - YTD (année en cours) : dans l'année, jusqu'au mois en
    cours compris, comme les mois du budget ;
  - MTD : rien.
  Tag hors budget : écarté avec l'off-budget. Rien pendant une
  recherche d'allocations (ce ne sont pas des allocations).
*/
interface UpcomingEntry {
  bill: UpcomingBill;
  categoryId: number;
  subCategoryId: number;
  tagId: number;
  amount: number;
}

const upcomingEntries =
  computed<UpcomingEntry[]>(() => {
    if (
      !includeUpcoming.value ||
      allocationSearchActive.value ||
      analysisScope.value === "MTD"
    ) {
      return [];
    }

    if (
      analysisScope.value === "YTD" &&
      !isCurrentYear.value
    ) {
      return [];
    }

    const lastMonth =
      analysisScope.value === "YTD"
        ? getMonthIndex()
        : 12;

    const entries: UpcomingEntry[] = [];

    for (const bill of upcomingBills.data.value?.bills ?? []) {
      const allocationYear =
        Number(bill.prediction.allocationDate.slice(0, 4));

      const allocationMonth =
        Number(bill.prediction.allocationDate.slice(5, 7));

      if (
        allocationYear !== year.value ||
        allocationMonth > lastMonth
      ) {
        continue;
      }

      for (const line of bill.prediction.lines) {
        if (
          !includeOffBudget.value &&
          line.tagId === OFF_BUDGET_TAG_ID
        ) {
          continue;
        }

        entries.push({
          bill,
          categoryId: line.categoryId,
          subCategoryId: line.subCategoryId,
          tagId: line.tagId,
          amount: line.amount,
        });
      }
    }

    return entries;
  });

/* Parts de la sous-catégorie choisie, pour son détail par mois. */
const detailsUpcoming =
  computed<UpcomingBillShare[]>(() => {
    if (
      selectedSubCategory.value === null ||
      selectedCategory.value === "*"
    ) {
      return [];
    }

    const categoryId =
      Number(selectedCategory.value);

    const subCategoryId =
      Number(selectedSubCategory.value);

    return upcomingEntries.value
      .filter(entry =>
        entry.categoryId === categoryId &&
        entry.subCategoryId === subCategoryId
      )
      .map(entry => ({
        bill: entry.bill,
        tagId: entry.tagId,
        amount: entry.amount,
      }));
  });

function upcomingAmount(
  categoryId: number,
  subCategoryId?: number
): number {
  return upcomingEntries.value
    .filter(entry =>
      entry.categoryId === categoryId &&
      (
        subCategoryId === undefined ||
        entry.subCategoryId === subCategoryId
      )
    )
    .reduce(
      (total, entry) =>
        total + entry.amount,
      0
    );
}

/* =========================
   Follow-up computation
========================= */

function computeCategoryItems():
  FollowUpItem[] {

  if (!followUpRaw.value) {
    return [];
  }

  /* Ordre des catégories (seq puis id), comme les pastilles. */
  const output:
    {
      item: FollowUpItem;
      seq: number;
      categoryId: number;
    }[] = [];

  /* Catégories du suivi, et celles qui n'ont qu'une part à venir. */
  const categoryIds =
    new Set([
      ...followUpRaw.value.categories.map(
        category => category.categoryId
      ),
      ...upcomingEntries.value.map(
        entry => entry.categoryId
      ),
    ]);

  for (
    const categoryId
    of categoryIds
  ) {
    const meta =
      categoriesStore
        .getCategory(
          categoryId
        );

    if (!meta) {
      continue;
    }

    if (
      !isCategoryVisible(meta)
    ) {
      continue;
    }

    const yearData =
      followUpRaw.value.categories
        .find(
          category =>
            category.categoryId ===
            categoryId
        )
        ?.years.find(
          item =>
            item.year ===
            year.value
        );

    const upcoming =
      upcomingAmount(categoryId);

    if (
      !yearData &&
      !upcoming
    ) {
      continue;
    }

    const realized =
      (yearData?.items ?? []).reduce(
        (
          total,
          item
        ) => {
          const base =
            analysisScope.value ===
              "MTD"
              ? item.monthToDate
              : item.amount;

          const offBudget =
            analysisScope.value ===
              "MTD"
              ? item
                  .monthToDateOffBudget
              : item
                  .amountOffBudget;

          return (
            total +
            analysedValue(
              base,
              offBudget
            )
          );
        },
        0
      );

    output.push({
      item: {
        id:
          String(
            categoryId
          ),

        label:
          meta.label,

        amount:
          realized + upcoming,

        upcoming,
      },

      seq:
        meta.seq,

      categoryId,
    });
  }

  return output
    .sort(
      (a, b) =>
        a.seq - b.seq ||
        a.categoryId - b.categoryId
    )
    .map(
      entry =>
        entry.item
    );
}

function computeSubCategoryItems():
  FollowUpItem[] {

  if (!followUpRaw.value) {
    return [];
  }

  const categoryId =
    Number(
      selectedCategory.value
    );

  const category =
    followUpRaw.value
      .categories
      .find(
        item =>
          item.categoryId ===
          categoryId
      );

  const meta =
    categoriesStore
      .getCategory(
        categoryId
      );

  if (!meta) {
    return [];
  }

  const yearData =
    category?.years.find(
      item =>
        item.year ===
        year.value
    );

  const subTotals =
    new Map<
      number,
      number
    >();

  for (
    const item
    of yearData?.items ?? []
  ) {
    const base =
      analysisScope.value ===
        "MTD"
        ? item.monthToDate
        : item.amount;

    const offBudget =
      analysisScope.value ===
        "MTD"
        ? item
            .monthToDateOffBudget
        : item
            .amountOffBudget;

    const value =
      analysedValue(
        base,
        offBudget
      );

    subTotals.set(
      item.subCategoryId,

      (
        subTotals.get(
          item.subCategoryId
        ) ?? 0
      ) + value
    );
  }

  /* Part à venir, ajoutée au réalisé de la sous-catégorie. */
  const subUpcoming =
    new Map<
      number,
      number
    >();

  for (const entry of upcomingEntries.value) {
    if (entry.categoryId !== categoryId) {
      continue;
    }

    subUpcoming.set(
      entry.subCategoryId,
      (subUpcoming.get(entry.subCategoryId) ?? 0) + entry.amount
    );

    subTotals.set(
      entry.subCategoryId,
      (subTotals.get(entry.subCategoryId) ?? 0) + entry.amount
    );
  }

  const output:
    FollowUpItem[] = [];

  const officialSubCategories =
    meta.subcategories
      .slice()
      .sort(
        (a, b) =>
          a.seq - b.seq
      );

  for (
    const subCategory
    of officialSubCategories
  ) {
    if (
      !subTotals.has(
        subCategory.id
      ) ||
      !isSubCategoryShown(
        subCategory
      )
    ) {
      continue;
    }

    if (
      selectedSubCategory.value !==
        null &&
      Number(
        selectedSubCategory.value
      ) !== subCategory.id
    ) {
      continue;
    }

    output.push({
      id:
        String(
          subCategory.id
        ),

      label:
        subCategory.label,

      amount:
        subTotals.get(
          subCategory.id
        ) ?? 0,

      upcoming:
        subUpcoming.get(
          subCategory.id
        ) ?? 0,
    });
  }

  return output;
}

const items =
  computed<FollowUpItem[]>(
    () => {
      if (
        selectedCategory.value ===
        "*"
      ) {
        return computeCategoryItems();
      }

      return computeSubCategoryItems();
    }
  );

/* =========================
   Allocation search
========================= */

/*
  Le libellé recherché, les tags et la vue « To be
  reimbursed » portent sur les allocations, jamais sur les
  libellés de catégories.

  - Sous-catégorie sélectionnée : le détail par mois
    est filtré.
  - Sinon : recherche transversale. Les barres laissent
    la place aux allocations trouvées dans le périmètre
    sélectionné, regroupées par sous-catégorie.
*/
const allocationSearchActive =
  computed(() =>
    toBeReimbursedOnly.value ||
    tagFilter.value.length > 0 ||
    normalizeText(
      labelFilter.value
    ) !== ""
  );

const crossSearchActive =
  computed(() =>
    allocationSearchActive.value &&
    (
      selectedSubCategory.value ===
        null ||
      toBeReimbursedOnly.value
    )
  );

/* =========================
   Reset
========================= */

function resetFilters() {
  year.value =
    currentYear;

  analysisScope.value =
    "YTD";

  natureFilter.value =
    "E";

  includeOffBudget.value =
    true;

  includeUpcoming.value =
    true;

  labelFilter.value =
    "";

  toBeReimbursedOnly.value =
    false;

  tagFilter.value =
    [];

  selectedCategory.value =
    "*";

  selectedSubCategory.value =
    null;
}

/* =========================
   Budget computation
========================= */

/*
  Mémo budget d'une sous-catégorie pour l'année affichée
  (lignes de sous-catégories seulement).
*/
function budgetMemoOf(
  item: FollowUpItem
): string | null {
  if (
    selectedCategory.value === "*" ||
    !budgetRaw.value
  ) {
    return null;
  }

  const subCategoryId =
    Number(item.id);

  return (
    budgetRaw.value.memos.find(
      memo =>
        memo.year === year.value &&
        memo.subCategoryId === subCategoryId
    )?.memo ??
    null
  );
}

/*
  Mémo au survol du libellé de la sous-catégorie (Mac),
  ou au toucher (iPad).
*/
const memoTooltip =
  useMemoTooltip();

const shownMemo =
  ref<{
    title: string;
    subtitle: string;
    memo: string;
  } | null>(null);

function showBudgetMemo(
  item: FollowUpItem
) {
  const memo =
    budgetMemoOf(item);

  if (!memo) {
    return;
  }

  memoTooltip.hide();

  const categoryLabel =
    categoriesStore.getCategory(
      Number(selectedCategory.value)
    )?.label ?? "";

  shownMemo.value = {
    title: item.label,
    subtitle: `Budget memo · ${categoryLabel} · ${year.value}`,
    memo,
  };
}

function displayedBudget(
  item: FollowUpItem
): number | undefined {

  if (!budgetRaw.value) {
    return undefined;
  }

  const currentMonth =
    getMonthIndex();

  const rows =
    budgetRaw.value.budgets
      .filter(row => {
        if (
          row.year !==
          year.value
        ) {
          return false;
        }

        if (
          analysisScope.value ===
          "FULL"
        ) {
          return true;
        }

        if (
          analysisScope.value ===
          "MTD"
        ) {
          return (
            row.month <
            currentMonth
          );
        }

        if (
          analysisScope.value ===
          "YTD"
        ) {
          return (
            row.month <=
            currentMonth
          );
        }

        return false;
      });

  let total = 0;

  if (
    selectedCategory.value ===
    "*"
  ) {
    const categoryId =
      Number(item.id);

    for (
      const row
      of rows
    ) {
      for (
        const budgetItem
        of row.items
      ) {
        if (
          budgetItem.categoryId ===
          categoryId
        ) {
          total +=
            budgetItem.amount;
        }
      }
    }

    return (
      total ||
      undefined
    );
  }

  const categoryId =
    Number(
      selectedCategory.value
    );

  const subCategoryId =
    Number(item.id);

  for (
    const row
    of rows
  ) {
    for (
      const budgetItem
      of row.items
    ) {
      if (
        budgetItem.categoryId ===
          categoryId &&
        budgetItem.subCategoryId ===
          subCategoryId
      ) {
        total +=
          budgetItem.amount;
      }
    }
  }

  return (
    total ||
    undefined
  );
}

/* Réalisé seul : la part à venir n'apparaît que dans la barre. */
function allocatedValue(
  item: FollowUpItem
): number {

  return item.amount - (item.upcoming ?? 0);
}

/*
  Pendant une recherche d’allocations, le montant de la
  ligne Total est celui des allocations retenues,
  transmis par FollowUpDetails : les agrégats ignorent
  ce filtre.
*/
const detailsFilteredTotal =
  ref(0);

function totalAllocatedValue():
  number {

  if (allocationSearchActive.value) {
    return detailsFilteredTotal.value;
  }

  return items.value.reduce(
    (
      total,
      item
    ) =>
      total + item.amount,
    0
  );
}

const totalItem =
  computed<
    FollowUpItem | null
  >(() => {
    if (
      !items.value.length
    ) {
      return null;
    }

    const amount =
      totalAllocatedValue();

    /*
      En recherche transversale, les allocations trouvées
      ne sont pas comparées au budget entier du périmètre.
    */
    const budget =
      crossSearchActive.value
        ? undefined
        : items.value
            .map(
              item =>
                displayedBudget(
                  item
                ) ?? 0
            )
            .reduce(
              (a, b) => a + b,
              0
            );

    const upcoming =
      items.value.reduce(
        (total, item) =>
          total + (item.upcoming ?? 0),
        0
      );

    return {
      id: "total",
      label: "Total",
      amount,
      upcoming,
      budget,
    };
  });

/* =========================
   Display helpers
========================= */

const currentNature =
  computed<
    CategoryNature | "-"
  >(() => {
    if (
      natureFilter.value ===
      "ALL"
    ) {
      return "-";
    }

    return natureFilter.value;
  });

const scale =
  computed(() => {
    const values =
      items.value.map(
        item =>
          Math.abs(
            item.amount
          )
      );

    const max =
      Math.max(
        ...values,
        1
      );

    return {
      min: 0,
      max,
    };
  });

function allocatedClass(
  amount: number,
  budget?: number
): string {

  const budgetValue =
    budget ?? 0;

  if (
    amount >
    budgetValue
  ) {
    return "allocated-bad";
  }

  if (
    amount <
    budgetValue
  ) {
    return "allocated-good";
  }

  return "allocated-neutral";
}

/* =========================
   Labels
========================= */

const statusAsOfLabel =
  computed(() => {
    if (
      !followUpRaw.value
        ?.updatedAt
    ) {
      return "";
    }

    const date =
      new Date(
        followUpRaw.value
          .updatedAt
      );

    return (
      "as of " +
      formatDate(
        date,
        "text"
      )
    );
  });

const allocatedColumnLabel =
  computed(() => {
    if (
      analysisScope.value ===
      "MTD"
    ) {
      return "MTD";
    }

    if (
      analysisScope.value ===
      "YTD"
    ) {
      return "YTD";
    }

    return "Total";
  });

/* =========================
   Details
========================= */

/*
  FollowUpDetails est toujours monté : il n’affiche le
  détail que pour une sous-catégorie ou une recherche.

  Sans catégorie sélectionnée, le périmètre est celui des
  catégories visibles avec les filtres courants ; dans la
  vue « To be reimbursed », toutes les catégories du suivi.
*/
const allocationCategoryIds =
  computed(() => {
    if (toBeReimbursedOnly.value) {
      return (followUpRaw.value?.categories ?? []).map(
        category =>
          category.categoryId
      );
    }

    if (
      selectedCategory.value ===
      "*"
    ) {
      return categoryChips.value.map(
        category =>
          category.id
      );
    }

    return [
      Number(
        selectedCategory.value
      ),
    ];
  });

const allocationSubCategoryId =
  computed(() => {
    if (
      toBeReimbursedOnly.value ||
      !selectedSubCategory.value
    ) {
      return null;
    }

    return Number(
      selectedSubCategory.value
    );
  });

const detailsMonthlyBudgetMap =
  computed<
    Record<string, number>
  >(() => {
    if (
      !budgetRaw.value ||
      selectedCategory.value ===
        "*" ||
      !selectedSubCategory.value
    ) {
      return {};
    }

    const categoryId =
      Number(
        selectedCategory.value
      );

    const subCategoryId =
      Number(
        selectedSubCategory.value
      );

    const map:
      Record<
        string,
        number
      > = {};

    for (
      const month
      of budgetRaw.value.budgets
    ) {
      if (
        month.year !==
        year.value
      ) {
        continue;
      }

      const budget =
        month.items
          .filter(item =>
            item.categoryId ===
              categoryId &&
            item.subCategoryId ===
              subCategoryId
          )
          .reduce(
            (
              total,
              item
            ) =>
              total +
              item.amount,
            0
          );

      const key =
        `${month.year}-${String(
          month.month
        ).padStart(2, "0")}`;

      map[key] =
        budget;
    }

    return map;
  });

const detailsNature =
  computed(() => {
    return (
      currentNature.value ===
      "-"
        ? null
        : currentNature.value
    );
  });

const detailsMaxMonth =
  computed<number | null>(
    () => {
      const currentMonth =
        getMonthIndex();

      if (
        analysisScope.value ===
        "FULL"
      ) {
        return null;
      }

      if (
        analysisScope.value ===
        "MTD"
      ) {
        return (
          currentMonth - 1
        );
      }

      if (
        analysisScope.value ===
        "YTD"
      ) {
        return currentMonth;
      }

      return null;
    }
  );

/* =========================
   Initialization
========================= */

async function initializeView() {
  if (bootstrapping.value) {
    return;
  }

  bootstrapping.value =
    true;

  bootstrapError.value =
    null;

  try {
    const ready =
      await ensureStorageReady();

    if (!ready) {
      await router.replace({
        name:
          "authentication",
      });

      return;
    }

    await loadSettings();

    followUpSpreadLimit.value =
      appParameters.value
        ?.followUpSpreadLimit ??
      10;

    bootstrapped.value =
      true;

  } catch (err) {
    console.error(
      "Follow-up initialization failed",
      err
    );

    bootstrapError.value =
      err instanceof Error
        ? err.message
        : String(err);

  } finally {
    bootstrapping.value =
      false;
  }
}

/*
  Au premier chargement des agrégats, l’année affichée doit
  exister dans le fichier.
*/
watch(
  followUpRaw,

  (current, previous) => {
    if (
      current &&
      !previous &&
      availableYears.value.length &&
      !availableYears.value.includes(
        year.value
      )
    ) {
      year.value =
        availableYears.value[0];
    }
  }
);

/*
  Filtres retrouvés de la session : la catégorie, la
  sous-catégorie et les tags doivent encore exister.
*/
watch(
  categoryChips,

  chips => {
    if (
      chips.length &&
      selectedCategory.value !== "*" &&
      !chips.some(
        category =>
          String(category.id) ===
          selectedCategory.value
      )
    ) {
      selectAllCategories();
    }
  },

  {
    immediate: true,
  }
);

watch(
  subCategoryChips,

  chips => {
    if (
      chips.length &&
      selectedSubCategory.value !== null &&
      !chips.some(
        subCategory =>
          String(subCategory.id) ===
          selectedSubCategory.value
      )
    ) {
      selectedSubCategory.value =
        null;
    }
  },

  {
    immediate: true,
  }
);

watch(
  allocationTags,

  tags => {
    if (!tags.length) {
      return;
    }

    const kept =
      tagFilter.value.filter(
        id =>
          tags.some(tag => tag.id === id)
      );

    if (kept.length !== tagFilter.value.length) {
      tagFilter.value =
        kept;
    }
  },

  {
    immediate: true,
  }
);

/* =========================
   Storage readiness watcher
========================= */

watch(
  storageReady,

  async ready => {
    if (!ready) {
      bootstrapped.value =
        false;

      return;
    }

    await initializeView();
  },

  {
    immediate: true,
  }
);
</script>

<template>
  <div
    v-if="!storageReady"
    class="loading"
  >
    <p>
      {{
        storageUnavailableMessage ||
        "Storage not available."
      }}
    </p>
  </div>

  <div
    v-else-if="loading && !initialized"
    class="loading"
  >
    <p>Loading follow-up…</p>
  </div>

  <div
    v-else-if="loadError"
    class="loading error"
  >
    <p>{{ loadError }}</p>
  </div>

  <div v-else>
    <PageHeader
      title="Follow-up"
      icon="followup"
    >
      <template #actions>
        <AppIcon
          name="reco"
          :size="32"
          class="header-icon"
          title="Reconciliation"
          @click="openReconciliation"
        />

        <AppIcon
          name="budget"
          :size="32"
          class="header-icon"
          title="Budget"
          @click="openBudget"
        />
      </template>
    </PageHeader>

    <!-- =========================
         STICKY STACK
    ========================== -->

    <div
      class="sticky-stack"
      :key="
        selectedCategory +
        '-' +
        selectedSubCategory
      "
    >
      <!-- Filters -->

      <FiltersPanel
        v-model:open="filtersOpen"
        @reset="resetFilters"
      >
        <div class="primary-group">
          <SegmentedControl
            v-model="year"
            :options="yearOptions"
            :class="{ inactive: toBeReimbursedOnly }"
          />

          <SegmentedControl
            v-model="analysisScope"
            :options="scopeOptions"
            :class="{ inactive: toBeReimbursedOnly }"
          />

          <SegmentedControl
            v-model="natureFilter"
            :options="natureOptions"
            :class="{ inactive: toBeReimbursedOnly }"
          />

          <PillButton
            class="offbudget-toggle"
            :class="{ inactive: toBeReimbursedOnly }"
            :active="includeOffBudget"
            :title="
              includeOffBudget
                ? 'Off-budget included'
                : 'Off-budget excluded'
            "
            @click="
              includeOffBudget =
                !includeOffBudget
            "
          >
            Off-Budget
          </PillButton>

          <PillButton
            class="offbudget-toggle"
            :class="{ inactive: toBeReimbursedOnly }"
            :active="includeUpcoming"
            :title="
              includeUpcoming
                ? 'Upcoming bills included (hatched)'
                : 'Upcoming bills excluded'
            "
            @click="
              includeUpcoming =
                !includeUpcoming
            "
          >
            Upcoming
          </PillButton>
        </div>

        <div class="text-filter-row">
          <input
            v-model="labelFilter"
            class="text-filter"
            type="search"
            placeholder="Search label…"
            autocomplete="off"
          />

          <PillButton
            :active="toBeReimbursedOnly"
            :title="
              toBeReimbursedOnly
                ? 'Allocations to be reimbursed, all years'
                : 'Show the allocations to be reimbursed, all years'
            "
            @click="
              toBeReimbursedOnly =
                !toBeReimbursedOnly
            "
          >
            To be reimbursed
          </PillButton>
        </div>

        <div
          class="category-block"
          :class="{ inactive: toBeReimbursedOnly }"
        >
          <ChipSelector
            label="Category"
            :items="
              categoryChipItems
            "
            :model-value="
              selectedCategory
            "
            :align-with-content="
              false
            "
            @update:model-value="
              onCategorySelect
            "
          />

          <ChipSelector
            v-if="activeCategory"
            label=""
            :items="
              subCategoryChipItems
            "
            :model-value="
              selectedSubCategory ??
              '*'
            "
            :align-with-content="
              false
            "
            @update:model-value="
              onSubCategorySelect
            "
          />

          <ChipSelector
            v-model="tagFilter"
            label="Tag"
            :items="tagChipItems"
            :multiple="true"
            :show-all="true"
            :align-with-content="
              false
            "
          />
        </div>
      </FiltersPanel>

      <!-- Header -->

      <div class="followup-header-wrapper">
        <div class="followup-grid followup-header">
          <div class="col-label">
            Categories
          </div>

          <div class="col-chart centered">
            <StatusPill tone="primary">
              {{ statusAsOfLabel }}
            </StatusPill>
          </div>

          <div class="col-allocated">
            {{ allocatedColumnLabel }}
          </div>

          <div class="col-budget">
            Budget
          </div>
        </div>
      </div>

      <!-- Total -->

      <div
        v-if="totalItem"
        class="followup-total-wrapper"
      >
        <div class="followup-grid followup-row total">
          <div class="label">
            {{ totalItem.label }}
          </div>

          <div class="chart">
            <FollowUpBar
              :amount="
                totalItem.amount
              "
              :upcoming="
                totalItem.upcoming
              "
              :budget="
                totalItem.budget
              "
              :scale="scale"
              :spread-limit="
                followUpSpreadLimit
              "
              :nature="
                currentNature ===
                  '-'
                  ? null
                  : currentNature
              "
            />
          </div>

          <div
            class="allocated"
            :class="
              allocatedClass(
                allocatedValue(totalItem),
                totalItem.budget
              )
            "
          >
            {{
              fmtTotal(
                allocatedValue(totalItem)
              )
            }}
          </div>

          <div class="budget">
            <span
              v-if="
                totalItem.budget !==
                undefined
              "
            >
              {{
                formatInteger(
                  totalItem.budget
                )
              }}
            </span>

            <span
              v-else
              class="muted"
            >
              —
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- =========================
         CONTENT
    ========================== -->

    <div class="followup-table">
      <div
        v-for="item in items"
        v-if="
          selectedSubCategory ===
            null &&
          !crossSearchActive
        "
        :key="item.id"
        class="followup-grid followup-row"
      >
        <div
          class="label"
          :class="{
            'memo-corner has-memo':
              budgetMemoOf(item)
          }"
          @mouseenter="
            memoTooltip.show(
              $event,
              budgetMemoOf(item)
            )
          "
          @mouseleave="memoTooltip.hide()"
          @click="showBudgetMemo(item)"
        >
          {{ item.label }}
        </div>

        <div class="chart">
          <FollowUpBar
            :amount="item.amount"
            :upcoming="item.upcoming"
            :budget="
              displayedBudget(
                item
              ) ?? 0
            "
            :scale="scale"
            :spread-limit="
              followUpSpreadLimit
            "
            :nature="
              currentNature ===
                '-'
                ? null
                : currentNature
            "
          />
        </div>

        <div
          class="allocated"
          :class="
            allocatedClass(
              allocatedValue(item),
              displayedBudget(
                item
              )
            )
          "
        >
          {{
            formatInteger(
              allocatedValue(item)
            )
          }}
        </div>

        <div class="budget">
          <span
            v-if="
              displayedBudget(
                item
              ) !== undefined
            "
          >
            {{
              formatInteger(
                displayedBudget(
                  item
                )!
              )
            }}
          </span>

          <span
            v-else
            class="muted"
          >
            —
          </span>
        </div>
      </div>
    </div>

    <MemoTooltip :tooltip="memoTooltip.tooltip.value" />

    <BudgetMemoSheet
      v-if="shownMemo"
      :title="shownMemo.title"
      :subtitle="shownMemo.subtitle"
      :memo="shownMemo.memo"
      @close="shownMemo = null"
    />

    <CategorySheet
      v-model="
        selectedCategory
      "
      :open="
        categorySheetOpen
      "
      :categories="[]"
      @close="
        categorySheetOpen =
          false
      "
    />

    <FollowUpDetails
      :year="year"
      :category-ids="
        allocationCategoryIds
      "
      :sub-category-id="
        allocationSubCategoryId
      "
      :monthly-budget-map="
        detailsMonthlyBudgetMap
      "
      :nature="
        detailsNature
      "
      :max-month="
        toBeReimbursedOnly
          ? null
          : detailsMaxMonth
      "
      :include-off-budget="
        toBeReimbursedOnly ||
        includeOffBudget
      "
      :label-filter="
        labelFilter
      "
      :tag-ids="
        toBeReimbursedOnly
          ? [TO_BE_REIMBURSED_TAG_ID]
          : tagFilter
      "
      :group-by-sub-category="
        crossSearchActive
      "
      :extra-years="
        toBeReimbursedOnly
          ? availableYears
          : []
      "
      :upcoming="
        detailsUpcoming
      "
      @filtered-total="
        detailsFilteredTotal = $event
      "
    />
  </div>
</template>

<style scoped>
/* =========================================================
   1. STICKY STACK
========================================================= */

.sticky-stack {
  position: sticky;
  top: var(--env-banner-height);
  z-index: 200;

  background:
    color-mix(
      in srgb,
      var(--bg) 92%,
      transparent
    );

  transform:
    translateZ(0);
}

/* =========================================================
   2. FILTERS
========================================================= */

.filter-row.with-label {
  display:
    flex;

  align-items:
    center;

  gap:
    0.75rem;

  flex-wrap:
    wrap;

  margin-top:
    6px;
}

.filter-label {
  width:
    90px;

  font-size:
    0.85rem;

  font-weight:
    500;

  color:
    var(--text-soft);
}

.category-block {
  display:
    flex;

  flex-direction:
    column;

  gap:
    6px;
}

.subcategory-row {
  margin-top:
    6px;

  padding-left:
    110px;
}

/* Réglage sans effet dans la vue « To be reimbursed ». */
.inactive {
  opacity: 0.4;
  pointer-events: none;
}

.primary-group {
  display:
    flex;

  align-items:
    center;

  gap:
    1.5rem;

  flex-wrap:
    wrap;
}

.offbudget-toggle {
  margin-left:
    4px;
}

.text-filter-row {
  display:
    flex;

  align-items:
    center;

  gap:
    1.5rem;

  flex-wrap:
    wrap;
}

.text-filter {
  width:
    100%;

  max-width:
    360px;

  padding:
    7px 12px;

  border-radius:
    999px;

  border:
    1px solid
    var(--border);

  background:
    var(--surface);

  color:
    var(--text);

  font-size:
    var(--font-size-sm);

  font-weight:
    500;
}

.text-filter::placeholder {
  color:
    var(--text-soft);

  opacity:
    0.6;
}

/* =========================================================
   3. HEADER BAND
========================================================= */

.followup-header-wrapper {
  background:
    var(--bg-soft);

  border-top:
    1px solid
    var(--border);

  border-bottom:
    1px solid
    var(--border);

  padding:
    0 12px;

  margin-top:
    10px;
}

.followup-header {
  padding:
    10px 0;

  font-size:
    var(--font-size-xs);

  font-weight:
    700;

  text-transform:
    uppercase;

  letter-spacing:
    0.04em;

  color:
    var(--text-soft);
}

/* =========================================================
   4. TOTAL
========================================================= */

.followup-total-wrapper {
  background:
    var(--bg);

  border-bottom:
    1px solid
    var(--border);
}

.followup-row.total {
  font-weight:
    700;

  padding:
    10px 12px;

  margin:
    0;
}

/* =========================================================
   5. TABLE & GRID
========================================================= */

.followup-table {
  padding:
    0 12px;

  display:
    flex;

  flex-direction:
    column;

  gap:
    10px;
}

.followup-grid {
  display:
    grid;

  grid-template-columns:
    220px
    1fr
    90px
    90px;

  align-items:
    center;

  column-gap:
    16px;
}

.label {
  font-size:
    0.85rem;

  font-weight:
    500;

  white-space:
    nowrap;

  overflow:
    hidden;

  text-overflow:
    ellipsis;
}

.chart {
  height:
    20px;
}

.col-chart.centered {
  text-align:
    center;
}

.col-allocated,
.col-budget,
.allocated,
.label.has-memo {
  position: relative;
  padding-right: 12px;

  cursor: pointer;
}

.budget {
  text-align:
    right;

  font-size:
    0.85rem;

  font-weight:
    600;

  white-space:
    nowrap;
}

.muted {
  opacity:
    0.4;
}

/* =========================================================
   6. CONTROLS
========================================================= */

/* =========================================================
   7. STATUS & STATES
========================================================= */

.header-icon {
  cursor: pointer;
}

.allocated-good {
  color:
    var(--positive);
}

.allocated-bad {
  color:
    var(--negative);

  font-weight:
    700;
}

.allocated-neutral {
  color:
    var(--primary);
}

.loading {
  padding:
    1rem;

  color:
    var(--text-soft);
}

.error {
  color:
    var(--negative);
}
</style>