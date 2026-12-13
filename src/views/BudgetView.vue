<script setup lang="ts">
import {
  computed,
  ref,
  watch,
} from "vue";

import {
  useRoute,
  useRouter,
} from "vue-router";

import PageHeader from "@/components/PageHeader.vue";
import ChipSelector from "@/components/ChipSelector.vue";
import PillButton from "@/components/ui/PillButton.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import StatusPill from "@/components/ui/StatusPill.vue";
import BudgetLineSheet from "@/components/budget/BudgetLineSheet.vue";
import BudgetAddLineSheet, { type BudgetAddLineGroup } from "@/components/budget/BudgetAddLineSheet.vue";
import MemoTooltip from "@/components/budget/MemoTooltip.vue";

import { useStorageAccess } from "@/composables/useStorageAccess";
import { useAppBootstrap } from "@/composables/useAppBootstrap";
import { useRemoteJson } from "@/composables/useRemoteJson";
import { useEventRequest } from "@/composables/useEventRequest";
import { useMemoTooltip } from "@/composables/useMemoTooltip";

import {
  lineValues,
  sameValues,
  useBudgetDraft,
  type BudgetLineValues,
} from "@/composables/useBudgetDraft";

import {
  useCategories,
  type CategoryNature,
} from "@/composables/useCategories";

import {
  BUDGET_FILE,
  BUDGET_FOLDER,
  readBudgetYears,
  type BudgetLine,
} from "@/contracts/budget";

import { formatInteger } from "@/utils/amountFormat";
import { deviceName } from "@/services/environment/environmentState";
import { confirmDialog } from "@/services/dialog/appDialog";
import { usePersistentRef } from "@/composables/usePersistentRef";

import {
  pendingMessage,
  processingMessage,
  waitingElsewhereMessage,
} from "@/services/events/requestMessages";

/* =========================
   Page Budget

   Budget mensuel par sous-catégorie, lu dans budget.json.
   Contrat : src/contracts/budget.ts.

   « Open » : montants encore à confirmer. Ces lignes sont
   mises en évidence ; « Open only » ne montre qu'elles.

   Saisie sur tous les appareils, en brouillon par année
   (useBudgetDraft) : fiche d'une ligne (« Apply »), ajout
   d'une sous-catégorie active absente de l'année
   (« + Line ») ; matrice et totaux montrent le brouillon.
   « Save all » envoie le brouillon de l'année en un seul
   événement :
     events/PWA-BUD_<AAAAMMJJHHMMSS>_BATCH.json
     { "eventType": "BUDGET_BATCH_UPDATED",
       "payload": { "year", "lines": [ { "subCategoryId",
                    "months", "open", "memo" } ], "source" } }
   tout ou rien côté Mac. Aucune saisie tant que l'envoi
   attend le Mac (5 minutes au plus). Suppression d'une
   ligne et création d'année restent immédiates, hors
   brouillon.

   ?category=<id> (Follow-up filtré sur une catégorie) :
   filtre sur cette catégorie, nature élargie à « All » si
   elle l'excluait, puis adresse nettoyée.
========================= */

type NatureFilter =
  | "-"
  | "I"
  | "E";

interface BudgetRow {
  line: BudgetLine;
  label: string;
  seq: number;
  total: number;
}

interface BudgetGroup {
  categoryId: number;
  label: string;
  months: number[];
  total: number;
  rows: BudgetRow[];
}

const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/*
  Le budget de l'année suivante peut être créé à partir
  d'octobre de l'année la plus récente (0 = janvier).
*/
const NEW_YEAR_FROM_MONTH = 9;

const NO_ANSWER_DELAY_MS =
  2 * 60 * 1000;

const natureOptions: {
  value: NatureFilter;
  label: string;
}[] = [
  { value: "-", label: "All" },
  { value: "I", label: "Income" },
  { value: "E", label: "Expenses" },
];

/* =========================
   Storage / bootstrap
========================= */

const router =
  useRouter();

const {
  storageReady,
  ensureStorageReady,
} = useStorageAccess();

const {
  loadSettings,
} = useAppBootstrap();

const categoriesStore =
  useCategories();

const bootstrapping =
  ref(false);

const bootstrapped =
  ref(false);

const bootstrapError =
  ref<string | null>(null);

/*
  Budget de toutes les années exportées, relu dès que
  budget.json change sur le stockage.
*/
const budgetFile =
  useRemoteJson({
    folder:
      BUDGET_FOLDER,

    file:
      BUDGET_FILE,

    read:
      readBudgetYears,
  });

const loading =
  computed(() =>
    bootstrapping.value ||
    budgetFile.loading.value
  );

const loadError =
  computed(() =>
    bootstrapError.value ??
    budgetFile.error.value
  );

const initialized =
  computed(() =>
    bootstrapped.value &&
    budgetFile.data.value !== null
  );

/* =========================
   Filters
========================= */

const year =
  usePersistentRef<number>(
    "budget.year",
    new Date().getFullYear()
  );

const nature =
  usePersistentRef<NatureFilter>("budget.nature", "-");

const categoryId =
  usePersistentRef<number | null>("budget.categoryId", null);

const openOnly =
  usePersistentRef("budget.openOnly", false);

/* Catégorie demandée par Follow-up, appliquée une fois les catégories chargées. */
const route =
  useRoute();

watch(
  [() => route.query.category, () => categoriesStore.categories.value],

  ([value]) => {
    if (typeof value !== "string") {
      return;
    }

    const category =
      categoriesStore.getCategory(Number(value));

    if (!category) {
      return;
    }

    categoryId.value =
      category.id;

    if (nature.value !== "-" && nature.value !== category.nature) {
      nature.value = "-";
    }

    void router.replace({
      query: {},
    });
  },

  {
    immediate: true,
  }
);

const budgetYears =
  computed(() =>
    budgetFile.data.value ?? []
  );

/* Année avec un brouillon : marquée « • ». */
const yearOptions =
  computed(() =>
    budgetYears.value.map(
      item => ({
        value: item.year,
        label:
          budgetDraft.count(item.year)
            ? `${item.year} •`
            : String(item.year),
      })
    )
  );

/*
  L'année affichée doit exister dans le fichier : l'année
  en cours si possible, sinon la plus récente.
*/
watch(
  budgetYears,

  years => {
    if (
      years.length &&
      !years.some(
        item => item.year === year.value
      )
    ) {
      year.value =
        years[0].year;
    }
  }
);

/* =========================
   New year

   events/PWA-BUD_<AAAAMMJJHHMMSS>_NEWYEAR.json : le Mac
   copie l'année la plus récente (montants et mémos des
   sous-catégories actives, toutes les lignes « Open »),
   puis republie budget.json.

   Premier budget (environnement neuf, budget.json sans
   aucune année) : même événement, sourceYear null ; le Mac
   crée une ligne « Open » sans montant par sous-catégorie
   active pour l'année en cours.
========================= */

const latestYear =
  computed(() =>
    budgetYears.value[0]?.year ?? null
  );

const newYearRequest =
  useEventRequest({
    trigram: "BUD",
    noAnswerDelayMs: NO_ANSWER_DELAY_MS,
  });

/*
  Demande envoyée depuis un autre onglet ou avant un
  rechargement, encore en attente dans events/.
*/
const newYearWaiting =
  computed(() =>
    newYearRequest.request.value === null &&
    newYearRequest.waitingFiles.value.some(
      name => name.endsWith("_NEWYEAR.json")
    )
  );

const canCreateNewYear =
  computed(() =>
    latestYear.value !== null &&
    Date.now() >=
      new Date(
        latestYear.value,
        NEW_YEAR_FROM_MONTH,
        1
      ).getTime() &&
    !newYearRequest.inProgress.value &&
    !newYearWaiting.value
  );

async function createNewYear() {
  if (
    !canCreateNewYear.value ||
    latestYear.value === null
  ) {
    return;
  }

  const sourceYear =
    latestYear.value;

  const targetYear =
    sourceYear + 1;

  const confirmed =
    await confirmDialog({
      title: `Create the ${targetYear} budget from ${sourceYear}?`,
      message:
        "Amounts and memos of the active sub-categories are copied; " +
        "every line starts as Open (to confirm).",
      confirmLabel: "Create",
    });

  if (!confirmed) {
    return;
  }

  await newYearRequest.send(
    {
      eventType: "BUDGET_YEAR_CREATED",
      version: 1,
      timestamp: new Date().toISOString(),
      payload: {
        sourceYear,
        targetYear,
        source: deviceName(),
      },
    },
    "NEWYEAR"
  );
}

const currentYear =
  new Date().getFullYear();

/* Premier budget demandé depuis cet onglet : ses messages restent ceux du premier budget. */
const firstBudgetSent =
  ref(false);

const firstBudget =
  computed(() =>
    firstBudgetSent.value ||
    !budgetYears.value.length
  );

const canCreateFirstBudget =
  computed(() =>
    !budgetYears.value.length &&
    !newYearRequest.inProgress.value &&
    !newYearWaiting.value
  );

async function createFirstBudget() {
  if (!canCreateFirstBudget.value) {
    return;
  }

  const confirmed =
    await confirmDialog({
      title: `Create the ${currentYear} budget with one line per active subcategory?`,
      message:
        "Every line starts as Open with no amount; amounts are entered line by line.",
      confirmLabel: "Create",
    });

  if (!confirmed) {
    return;
  }

  firstBudgetSent.value =
    true;

  await newYearRequest.send(
    {
      eventType: "BUDGET_YEAR_CREATED",
      version: 1,
      timestamp: new Date().toISOString(),
      payload: {
        sourceYear: null,
        targetYear: currentYear,
        source: deviceName(),
      },
    },
    "NEWYEAR"
  );
}

const newYearMessage =
  computed(() => {
    const label =
      firstBudget.value
        ? "First budget"
        : "New year";

    if (newYearWaiting.value) {
      return waitingElsewhereMessage(
        firstBudget.value
          ? "A first budget request"
          : "A new year request"
      );
    }

    const current =
      newYearRequest.request.value;

    switch (current?.phase) {
      case "requested":
        return pendingMessage(`${label} requested`, newYearRequest.noAnswerYet.value);

      case "started":
        return processingMessage(
          firstBudget.value
            ? "Creating the first budget"
            : "Creating the new year"
        );

      case "completed":
        return `${label} created.`;

      case "error":
        return `${label} rejected: ${current.message ?? "unknown error"}`;

      default:
        return "";
    }
  });

/*
  L'année créée est affichée dès que budget.json la
  contient.
*/
watch(
  latestYear,

  (current, previous) => {
    if (
      current !== null &&
      previous !== null &&
      current > previous &&
      newYearRequest.request.value?.phase === "completed"
    ) {
      year.value =
        current;
    }
  }
);

/* =========================
   Rows
========================= */

/*
  Catégorie et sous-catégorie de chaque ligne, depuis
  settings/categories.json.
*/
const subCategoryIndex =
  computed(() => {
    const index =
      new Map<number, {
        categoryId: number;
        categoryLabel: string;
        categorySeq: number;
        nature: CategoryNature;
        label: string;
        seq: number;
        closed: boolean;
      }>();

    for (const category of categoriesStore.categories.value) {
      for (const sub of category.subcategories) {
        index.set(
          sub.id,
          {
            categoryId: category.id,
            categoryLabel: category.label,
            categorySeq: category.seq,
            nature: category.nature,
            label: sub.label,
            seq: sub.seq,
            closed: sub.status !== "A",
          }
        );
      }
    }

    return index;
  });

/* Lignes publiées (budget.json) de l'année affichée. */
const publishedLines =
  computed(() =>
    budgetYears.value.find(
      item => item.year === year.value
    )?.lines ?? []
  );

const publishedById =
  computed(() =>
    new Map(
      publishedLines.value.map(
        line => [line.subCategoryId, line]
      )
    )
  );

function publishedValues(
  subCategoryId: number
): BudgetLineValues {
  return lineValues(
    publishedById.value.get(subCategoryId)
  );
}

/* =========================
   Brouillon
========================= */

const budgetDraft =
  useBudgetDraft();

const draftEntries =
  computed(() =>
    budgetDraft.entries(year.value)
  );

const draftCount =
  computed(() =>
    Object.keys(draftEntries.value).length
  );

/*
  Valeurs envoyées par le dernier « Save all » de cet
  onglet : une ligne modifiée à nouveau pendant l'envoi
  n'est pas en conflit avec sa propre publication.
*/
const sentValues =
  new Map<number, BudgetLineValues>();

let sentYear: number | null = null;

/*
  Valeurs publiées identiques au brouillon : ligne
  enregistrée, retirée du brouillon. Valeurs publiées
  identiques à l'envoi : la saisie suivante repart de là.
*/
watch(
  [budgetYears, year],

  () => {
    if (!budgetYears.value.length) {
      return;
    }

    budgetDraft.prune(year.value, publishedValues);

    if (sentYear !== year.value) {
      return;
    }

    for (const [id, sent] of sentValues) {
      const published =
        publishedValues(id);

      if (sameValues(sent, published)) {
        if (budgetDraft.entry(year.value, id)) {
          budgetDraft.rebase(year.value, id, published);
        }

        sentValues.delete(id);
      }
    }
  },

  {
    immediate: true,
  }
);

/*
  Lignes du brouillon changées ailleurs depuis leur saisie :
  la version publiée n'est plus celle sur laquelle la saisie
  a été faite.
*/
const conflictIds =
  computed(() =>
    Object.entries(draftEntries.value)
      .filter(
        ([id, entry]) =>
          !sameValues(entry.base, publishedValues(Number(id)))
      )
      .map(([id]) => Number(id))
  );

/* Lignes affichées : budget.json, brouillon appliqué par-dessus. */
const yearLines =
  computed<BudgetLine[]>(() => {
    const entries =
      draftEntries.value;

    const lines =
      publishedLines.value.map(
        line => {
          const entry =
            entries[line.subCategoryId];

          return entry
            ? { ...line, ...entry.values }
            : line;
        }
      );

    for (const [id, entry] of Object.entries(entries)) {
      const subCategoryId =
        Number(id);

      if (publishedById.value.has(subCategoryId)) {
        continue;
      }

      lines.push({
        categoryId:
          subCategoryIndex.value.get(subCategoryId)?.categoryId ?? 0,
        subCategoryId,
        ...entry.values,
      });
    }

    return lines;
  });

function isDrafted(
  line: BudgetLine
): boolean {
  return line.subCategoryId in draftEntries.value;
}

/* Mois modifiés par le brouillon (différents de la version publiée). */
function isChangedMonth(
  line: BudgetLine,
  index: number
): boolean {
  return (
    isDrafted(line) &&
    line.months[index] !==
      publishedValues(line.subCategoryId).months[index]
  );
}

/* =========================
   Save all
========================= */

/* Limite du contrat par événement. */
const BATCH_MAX_LINES = 500;

/*
  Sans réponse du Mac au-delà de ce délai, l'envoi passe en
  erreur et la saisie est débloquée (brouillon intact).
*/
const BATCH_TIMEOUT_MS =
  5 * 60 * 1000;

const batchRequest =
  useEventRequest({
    trigram: "BUD",
    noAnswerDelayMs: NO_ANSWER_DELAY_MS,
    timeoutMs: BATCH_TIMEOUT_MS,
    persistKey: "budgetBatchEvent",
  });

/*
  Lot envoyé depuis un autre onglet ou avant un
  rechargement, encore en attente dans events/.
*/
const batchWaiting =
  computed(() =>
    batchRequest.request.value === null &&
    batchRequest.waitingFiles.value.some(
      name => name.endsWith("_BATCH.json")
    )
  );

/*
  Envoi en attente du Mac (depuis cet onglet, ou depuis un
  autre appareil) : aucune saisie tant qu'il n'est pas
  traité ou refusé.
*/
const editLocked =
  computed(() =>
    batchRequest.inProgress.value ||
    batchWaiting.value
  );

const canSaveAll =
  computed(() =>
    draftCount.value > 0 &&
    draftCount.value <= BATCH_MAX_LINES &&
    !conflictIds.value.length &&
    !editLocked.value
  );

async function saveAll() {
  if (!canSaveAll.value) {
    return;
  }

  const lines =
    Object.entries(draftEntries.value)
      .map(([id, entry]) => ({
        subCategoryId: Number(id),
        months: entry.values.months,
        open: entry.values.open,
        memo: entry.values.memo?.trim() || null,
      }));

  sentValues.clear();
  sentYear = year.value;

  for (const line of lines) {
    sentValues.set(line.subCategoryId, {
      months: line.months,
      open: line.open,
      memo: line.memo,
    });
  }

  await batchRequest.send(
    {
      eventType: "BUDGET_BATCH_UPDATED",
      version: 1,
      timestamp: new Date().toISOString(),
      payload: {
        year: year.value,
        lines,
        source: deviceName(),
      },
    },
    "BATCH"
  );
}

async function discardAll() {
  if (
    !draftCount.value ||
    editLocked.value ||
    !(await confirmDialog({
      title: `Discard the ${draftCount.value} pending changes of ${year.value}?`,
      message: "The published values are shown again.",
      confirmLabel: "Discard",
      destructive: true,
    }))
  ) {
    return;
  }

  budgetDraft.discard(year.value);
}

/* Conflits : garder sa saisie (sur la version publiée) ou l'abandonner. */
function keepMine() {
  if (editLocked.value) {
    return;
  }

  for (const id of conflictIds.value) {
    budgetDraft.rebase(year.value, id, publishedValues(id));
  }
}

async function useTheirs() {
  if (
    editLocked.value ||
    !(await confirmDialog({
      title: "Discard your changes on these lines?",
      message: "The values published from the other device are kept.",
      confirmLabel: "Discard mine",
      destructive: true,
    }))
  ) {
    return;
  }

  budgetDraft.discard(year.value, conflictIds.value);
}

const batchMessage =
  computed(() => {
    if (batchWaiting.value) {
      return waitingElsewhereMessage("A budget update");
    }

    const current =
      batchRequest.request.value;

    switch (current?.phase) {
      case "requested":
        return pendingMessage("Budget sent", batchRequest.noAnswerYet.value);

      case "started":
        return processingMessage("Saving the budget");

      case "completed":
        return "Budget saved.";

      case "error":
        return `Budget rejected: ${current.message ?? "unknown error"}`;

      default:
        return draftCount.value > BATCH_MAX_LINES
          ? `At most ${BATCH_MAX_LINES} lines per save.`
          : "";
    }
  });

function natureOf(
  line: BudgetLine
): CategoryNature | null {
  return (
    subCategoryIndex.value.get(
      line.subCategoryId
    )?.nature ??
    null
  );
}

function sum(
  values: number[]
): number {
  return values.reduce(
    (total, value) => total + value,
    0
  );
}

/*
  Lignes de l'année après les filtres nature et « Open
  only », regroupées par catégorie (avant le filtre de
  catégorie, qui s'applique ensuite).
*/
const allGroups =
  computed<BudgetGroup[]>(() => {
    const groups =
      new Map<number, BudgetGroup & { seq: number }>();

    for (const line of yearLines.value) {
      const meta =
        subCategoryIndex.value.get(
          line.subCategoryId
        );

      if (
        nature.value !== "-" &&
        meta?.nature !== nature.value
      ) {
        continue;
      }

      if (openOnly.value && !line.open) {
        continue;
      }

      const groupId =
        meta?.categoryId ?? line.categoryId;

      let group =
        groups.get(groupId);

      if (!group) {
        group = {
          categoryId: groupId,
          label: meta?.categoryLabel ?? `#${groupId}`,
          seq: meta?.categorySeq ?? Number.MAX_SAFE_INTEGER,
          months: Array(12).fill(0),
          total: 0,
          rows: [],
        };

        groups.set(groupId, group);
      }

      const total =
        sum(line.months);

      group.rows.push({
        line,
        label: meta?.label ?? `#${line.subCategoryId}`,
        seq: meta?.seq ?? Number.MAX_SAFE_INTEGER,
        total,
      });

      line.months.forEach(
        (amount, index) => {
          group.months[index] += amount;
        }
      );

      group.total += total;
    }

    return [...groups.values()]
      .sort((a, b) => a.seq - b.seq)
      .map(group => ({
        ...group,
        rows: group.rows.sort(
          (a, b) => a.seq - b.seq
        ),
      }));
  });

const categoryItems =
  computed(() =>
    allGroups.value.map(
      group => ({
        id: group.categoryId,
        label: group.label,
      })
    )
  );

/*
  Une catégorie qui disparaît de la liste (autre année,
  autre nature) ramène le filtre à « All ».
*/
watch(
  categoryItems,

  items => {
    if (
      items.length &&
      categoryId.value !== null &&
      !items.some(
        item => item.id === categoryId.value
      )
    ) {
      categoryId.value =
        null;
    }
  }
);

const groups =
  computed(() =>
    categoryId.value === null
      ? allGroups.value
      : allGroups.value.filter(
          group =>
            group.categoryId ===
            categoryId.value
        )
  );

/* =========================
   Catégories repliées

   Un clic sur la ligne d'une catégorie masque ou affiche
   ses sous-catégories ; conservé pendant la session.
========================= */

const collapsedCategories =
  usePersistentRef<number[]>("budget.collapsedCategories", []);

function isCollapsed(
  group: BudgetGroup
): boolean {
  return collapsedCategories.value.includes(
    group.categoryId
  );
}

function toggleCategory(
  group: BudgetGroup
) {
  collapsedCategories.value =
    isCollapsed(group)
      ? collapsedCategories.value.filter(
          id => id !== group.categoryId
        )
      : [...collapsedCategories.value, group.categoryId];
}

/* =========================
   Line sheet
========================= */

const editedLine =
  ref<{
    row: BudgetRow;
    categoryLabel: string;
  } | null>(null);

/*
  Mémo au survol du libellé (Mac) ; au toucher, la fiche
  l'affiche.
*/
const memoTooltip =
  useMemoTooltip();

function openLine(
  row: BudgetRow,
  group: BudgetGroup
) {
  memoTooltip.hide();

  editedLine.value = {
    row,
    categoryLabel: group.label,
  };
}

/* =========================
   Ajout d'une ligne

   Sous-catégories actives sans ligne dans l'année, selon
   les filtres de nature et de catégorie. La fiche s'ouvre
   avec 12 mois à 0, Open et sans mémo.
========================= */

const addingLine =
  ref(false);

const missingGroups =
  computed<BudgetAddLineGroup[]>(() => {
    const present =
      new Set(
        yearLines.value.map(
          line => line.subCategoryId
        )
      );

    return [...categoriesStore.categories.value]
      .filter(
        category =>
          (nature.value === "-" || category.nature === nature.value) &&
          (categoryId.value === null || category.id === categoryId.value)
      )
      .sort((a, b) => a.seq - b.seq)
      .map(category => ({
        categoryId: category.id,
        label: category.label,
        subCategories: category.subcategories
          .filter(
            sub =>
              sub.status === "A" &&
              !present.has(sub.id)
          )
          .sort((a, b) => a.seq - b.seq)
          .map(sub => ({
            id: sub.id,
            label: sub.label,
          })),
      }))
      .filter(group => group.subCategories.length);
  });

function addLine(
  subCategoryId: number
) {
  const meta =
    subCategoryIndex.value.get(
      subCategoryId
    );

  if (!meta) {
    return;
  }

  addingLine.value =
    false;

  editedLine.value = {
    row: {
      line: {
        categoryId: meta.categoryId,
        subCategoryId,
        months: Array(12).fill(0),
        open: true,
        memo: null,
      },
      label: meta.label,
      seq: meta.seq,
      total: 0,
    },
    categoryLabel: meta.categoryLabel,
  };
}

function applyLine(
  values: BudgetLineValues
) {
  const line =
    editedLine.value?.row.line;

  if (!line) {
    return;
  }

  budgetDraft.apply(
    year.value,
    line.subCategoryId,
    publishedValues(line.subCategoryId),
    values
  );

  editedLine.value =
    null;
}

function revertLine() {
  const line =
    editedLine.value?.row.line;

  if (!line) {
    return;
  }

  budgetDraft.discard(year.value, [line.subCategoryId]);

  editedLine.value =
    null;
}

/* Ligne supprimée sur le Mac : sa saisie éventuelle n'a plus d'objet. */
function lineDeleted() {
  revertLine();
}

function natureLabelOf(
  line: BudgetLine
): string {
  switch (natureOf(line)) {
    case "I":
      return "Income";

    case "E":
      return "Expense";

    default:
      return "No nature";
  }
}

/* =========================
   Summary

   Toute l'année, indépendamment des filtres.
========================= */

const summary =
  computed(() => {
    const income =
      Array(12).fill(0);

    const expenses =
      Array(12).fill(0);

    for (const line of yearLines.value) {
      const lineNature =
        natureOf(line);

      const target =
        lineNature === "I"
          ? income
          : lineNature === "E"
            ? expenses
            : null;

      line.months.forEach(
        (amount, index) => {
          if (target) {
            target[index] += amount;
          }
        }
      );
    }

    const balance =
      income.map(
        (amount, index) =>
          amount - expenses[index]
      );

    return [
      { label: "Income", months: income, total: sum(income), signed: false },
      { label: "Expenses", months: expenses, total: sum(expenses), signed: false },
      { label: "Balance", months: balance, total: sum(balance), signed: true },
    ];
  });

/*
  Matrice creuse : les montants nuls ne sont pas affichés.
*/
function formatCell(
  value: number
): string {
  return value === 0
    ? ""
    : formatInteger(value);
}

function balanceClass(
  value: number
): string {
  if (value > 0) return "positive";
  if (value < 0) return "negative";
  return "";
}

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
        name: "authentication",
      });

      return;
    }

    await loadSettings();

    bootstrapped.value =
      true;

  } catch (err) {
    console.error(
      "Budget initialization failed",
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
  <PageHeader
    title="Budget"
    icon="budget"
  />

  <div
    v-if="loading && !initialized"
    class="state-message"
  >
    Loading budget…
  </div>

  <div
    v-else-if="loadError"
    class="state-message error"
  >
    {{ loadError }}
  </div>

  <div
    v-else-if="!budgetYears.length"
    class="state-message first-budget"
  >
    <p>No budget yet</p>

    <PillButton
      v-if="canCreateFirstBudget"
      variant="primary"
      @click="createFirstBudget"
    >
      Create {{ currentYear }} budget
    </PillButton>

    <span
      v-if="newYearMessage"
      class="request-message"
      :class="newYearRequest.request.value?.phase"
    >
      {{ newYearMessage }}
    </span>
  </div>

  <main
    v-else
    class="budget-view"
  >
    <!-- Filters -->

    <section class="filters">
      <div class="filter-line">
        <SegmentedControl
          v-model="year"
          :options="yearOptions"
        />

        <SegmentedControl
          v-model="nature"
          :options="natureOptions"
        />

        <PillButton
          :active="openOnly"
          @click="openOnly = !openOnly"
        >
          Open only
        </PillButton>

        <PillButton
          :disabled="editLocked"
          @click="addingLine = true"
        >
          + Line
        </PillButton>

        <PillButton
          v-if="canCreateNewYear && latestYear !== null"
          :disabled="editLocked"
          @click="createNewYear"
        >
          + New year {{ latestYear + 1 }}
        </PillButton>

        <span
          v-if="newYearMessage"
          class="request-message"
          :class="newYearRequest.request.value?.phase"
        >
          {{ newYearMessage }}
        </span>
      </div>

      <ChipSelector
        v-model="categoryId"
        label="Category"
        :items="categoryItems"
      />

      <!-- Brouillon de l'année -->

      <div
        v-if="draftCount || batchMessage"
        class="draft-bar"
        :class="{ pending: draftCount > 0 }"
      >
        <span
          v-if="draftCount"
          class="draft-count"
        >
          {{ draftCount }} pending {{ draftCount === 1 ? "change" : "changes" }}
        </span>

        <span
          v-if="batchMessage"
          class="request-message"
          :class="batchRequest.request.value?.phase"
        >
          {{ batchMessage }}
        </span>

        <span
          v-if="draftCount"
          class="draft-actions"
        >
          <PillButton
            :disabled="editLocked"
            @click="discardAll"
          >
            Discard
          </PillButton>

          <PillButton
            variant="primary"
            :disabled="!canSaveAll"
            @click="saveAll"
          >
            Save all
          </PillButton>
        </span>
      </div>

      <div
        v-if="conflictIds.length"
        class="draft-bar conflict"
      >
        <span>
          {{ conflictIds.length }} {{ conflictIds.length === 1 ? "line was" : "lines were" }}
          changed on another device since your edit.
        </span>

        <span class="draft-actions">
          <PillButton
            :disabled="editLocked"
            @click="useTheirs"
          >
            Use theirs
          </PillButton>

          <PillButton
            variant="primary"
            :disabled="editLocked"
            @click="keepMine"
          >
            Keep mine
          </PillButton>
        </span>
      </div>
    </section>

    <!-- Summary -->

    <section class="table-wrapper">
      <table class="budget-table summary-table">
        <colgroup>
          <col class="col-label" />
          <col class="col-open" />
          <col
            v-for="month in MONTH_LABELS"
            :key="month"
          />
          <col class="col-total" />
        </colgroup>

        <thead>
          <tr>
            <th class="label-cell">
              {{ year }}
            </th>

            <th class="open-cell"></th>

            <th
              v-for="month in MONTH_LABELS"
              :key="month"
            >
              {{ month }}
            </th>

            <th>Total</th>
          </tr>
        </thead>

        <tbody>
          <tr
            v-for="row in summary"
            :key="row.label"
            :class="{ 'balance-row': row.signed }"
          >
            <th class="label-cell">
              {{ row.label }}
            </th>

            <td class="open-cell"></td>

            <td
              v-for="(amount, index) in row.months"
              :key="index"
              :class="row.signed ? balanceClass(amount) : ''"
            >
              {{ formatCell(amount) }}
            </td>

            <td
              class="total-cell"
              :class="row.signed ? balanceClass(row.total) : ''"
            >
              {{ formatCell(row.total) }}
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <!-- Matrix -->

    <section class="table-wrapper">
      <table class="budget-table">
        <colgroup>
          <col class="col-label" />
          <col class="col-open" />
          <col
            v-for="month in MONTH_LABELS"
            :key="month"
          />
          <col class="col-total" />
        </colgroup>

        <thead>
          <tr>
            <th class="label-cell">
              Sub-category
            </th>

            <th class="open-cell">Status</th>

            <th
              v-for="month in MONTH_LABELS"
              :key="month"
            >
              {{ month }}
            </th>

            <th>Total</th>
          </tr>
        </thead>

        <tbody
          v-for="group in groups"
          :key="group.categoryId"
        >
          <tr
            class="category-row"
            :title="isCollapsed(group) ? 'Show the sub-categories' : 'Hide the sub-categories'"
            :aria-expanded="!isCollapsed(group)"
            @click="toggleCategory(group)"
          >
            <th
              class="label-cell"
              colspan="2"
            >
              <span class="toggle-arrow">
                {{ isCollapsed(group) ? "►" : "▼" }}
              </span>

              {{ group.label }}
            </th>

            <td
              v-for="(amount, index) in group.months"
              :key="index"
            >
              {{ formatCell(amount) }}
            </td>

            <td class="total-cell">
              {{ formatCell(group.total) }}
            </td>
          </tr>

          <tr
            v-for="row in isCollapsed(group) ? [] : group.rows"
            :key="row.line.subCategoryId"
            class="line-row"
            :class="{
              'to-confirm': row.line.open,
              drafted: isDrafted(row.line),
              conflict: conflictIds.includes(row.line.subCategoryId),
            }"
            title="Edit this line"
            @click="openLine(row, group)"
          >
            <th
              class="label-cell"
              :class="{ 'memo-corner': row.line.memo }"
              @mouseenter="memoTooltip.show($event, row.line.memo)"
              @mouseleave="memoTooltip.hide()"
            >
              {{ row.label }}
            </th>

            <td class="open-cell">
              <StatusPill
                v-if="row.line.open"
                tone="warning"
              >
                Open
              </StatusPill>

              <span
                v-else
                class="confirmed-mark"
                title="Confirmed"
              >
                ✓
              </span>
            </td>

            <td
              v-for="(amount, index) in row.line.months"
              :key="index"
              :class="{ 'changed-cell': isChangedMonth(row.line, index) }"
            >
              {{ formatCell(amount) }}
            </td>

            <td class="total-cell">
              {{ formatCell(row.total) }}
            </td>
          </tr>
        </tbody>

        <tbody v-if="!groups.length">
          <tr>
            <td
              class="empty-cell"
              colspan="15"
            >
              No sub-category matches the filters.
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  </main>

  <MemoTooltip :tooltip="memoTooltip.tooltip.value" />

  <BudgetLineSheet
    v-if="editedLine"
    :key="`${year}-${editedLine.row.line.subCategoryId}`"
    :year="year"
    :line="editedLine.row.line"
    :label="editedLine.row.label"
    :category-label="editedLine.categoryLabel"
    :nature-label="natureLabelOf(editedLine.row.line)"
    :closed="subCategoryIndex.get(editedLine.row.line.subCategoryId)?.closed ?? false"
    :drafted="isDrafted(editedLine.row.line)"
    :locked="editLocked"
    @apply="applyLine"
    @revert="revertLine"
    @deleted="lineDeleted"
    @close="editedLine = null"
  />

  <BudgetAddLineSheet
    v-if="addingLine"
    :year="year"
    :groups="missingGroups"
    @pick="addLine"
    @close="addingLine = false"
  />
</template>

<style scoped>
.budget-view {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;

  padding: 1rem 1.5rem 2rem;
}

.state-message {
  padding: 2rem 1.5rem;

  color: var(--text-soft);
}

.state-message.error {
  color: var(--negative);
}

.first-budget {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.75rem;
}

.first-budget p {
  margin: 0;
}

/* =========================
   Filters
========================= */

.filters {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.filter-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem 1.5rem;
}

.request-message {
  color: var(--text-soft);
  font-size: var(--font-size-sm);
}

.request-message.completed {
  color: var(--positive);
}

.request-message.error {
  color: var(--negative);
}

/* =========================
   Brouillon
========================= */

.draft-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;

  padding: 8px 12px;

  border: 1px solid var(--border);
  border-radius: 10px;

  background: var(--surface);
  font-size: var(--font-size-sm);
}

.draft-bar.pending {
  border-color: var(--primary);
}

.draft-bar.conflict {
  border-color: var(--negative);

  color: var(--negative);
}

.draft-count {
  font-weight: 700;
}

.draft-actions {
  display: inline-flex;
  gap: 0.5rem;

  margin-left: auto;
}

/* =========================
   Tables
========================= */

.table-wrapper {
  overflow-x: auto;

  border: 1px solid var(--border);
  border-radius: 12px;

  background: var(--surface);
}

/*
  Mêmes colonnes pour le résumé et la matrice : les mois
  restent alignés d'un tableau à l'autre.
*/
.budget-table {
  width: 100%;
  min-width: 1100px;
  table-layout: fixed;
  border-collapse: collapse;

  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
}

.budget-table th,
.budget-table td {
  padding: 6px 10px;

  border-bottom: 1px solid var(--border);

  text-align: right;
  white-space: nowrap;
}

.budget-table thead th {
  position: sticky;
  top: 0;

  background: var(--surface-soft);
  color: var(--text-soft);

  font-size: var(--font-size-xs);
  font-weight: 700;
}

/*
  Colonnes de libellé fixes au défilement horizontal.
*/
.label-cell {
  position: sticky;
  left: 0;
  z-index: 1;

  overflow: hidden;
  text-overflow: ellipsis;

  background: var(--surface);

  text-align: left !important;
  font-weight: 600;
}

.col-label {
  width: 220px;
}

.col-open {
  width: 5.5rem;
}

.col-total {
  width: 6.5rem;
}

.open-cell {
  text-align: center !important;
}

.confirmed-mark {
  color: var(--positive);
  font-weight: 700;
}

.budget-table thead .label-cell {
  background: var(--surface-soft);
}

.total-cell {
  font-weight: 700;
}

.category-row th,
.category-row td {
  background: var(--bg-soft);
  color: var(--text);

  font-weight: 700;
}

.category-row {
  cursor: pointer;
}

.category-row:hover th,
.category-row:hover td {
  background: color-mix(in srgb, var(--primary-soft) 60%, var(--bg-soft));
}

.toggle-arrow {
  display: inline-block;
  width: 1.1em;

  color: var(--text-soft);
  font-size: 0.75em;
}

.line-row {
  cursor: pointer;
}

.line-row:hover th,
.line-row:hover td {
  background: var(--primary-soft);
}

/*
  Montants à confirmer : à revoir en priorité.
*/
tr.to-confirm th,
tr.to-confirm td {
  background: color-mix(in srgb, var(--warning) 8%, var(--surface));
}

tr.to-confirm .label-cell {
  box-shadow: inset 3px 0 0 var(--warning);
}

/*
  Brouillon : ligne modifiée, pas encore envoyée ; mois
  changés en gras. Conflit : changée ailleurs depuis.
*/
tr.drafted .label-cell {
  box-shadow: inset 3px 0 0 var(--primary);

  font-style: italic;
}

tr.conflict .label-cell {
  box-shadow: inset 3px 0 0 var(--negative);
}

td.changed-cell {
  color: var(--primary);
  font-weight: 700;
}

.balance-row th,
.balance-row td {
  border-bottom: none;
}

.positive {
  color: var(--positive);
}

.negative {
  color: var(--negative);
}

.empty-cell {
  padding: 1.5rem;

  color: var(--text-soft);
  text-align: center !important;
}
</style>
