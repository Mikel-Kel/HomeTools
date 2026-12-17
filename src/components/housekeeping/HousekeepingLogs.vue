<script setup lang="ts">
import {
  computed,
  nextTick,
  ref,
  watch,
} from "vue";

import PillButton from "@/components/ui/PillButton.vue";
import StatusPill from "@/components/ui/StatusPill.vue";

import {
  useRemoteJson,
} from "@/composables/useRemoteJson";

import {
  usePersistentRef,
} from "@/composables/usePersistentRef";

import {
  HOUSEKEEPING_LOG_INDEX_FILE,
  HOUSEKEEPING_LOGS_FOLDER,
  HOUSEKEEPING_STEPS_FILE,
  HOUSEKEEPING_STEPS_FOLDER,
  housekeepingLogFile,
  readHousekeepingLog,
  readHousekeepingLogIndex,
  readHousekeepingSteps,
  type HousekeepingLogLine,
} from "@/contracts/housekeeping";

import {
  buildLogTree,
  collapseRepeats,
  isLogProblem,
  type LogBlock,
  type LogGroup,
  type LogLeaf,
} from "@/components/housekeeping/logTree";

import {
  formatDate,
} from "@/utils/dateFormat";

/* =========================
   Data

   Contrat des fichiers : src/contracts/housekeeping.ts.
   Le dossier diagnostics/ reste plat : le backend Local
   Drive ne résout pas les noms contenant « / ».
========================= */

/*
  Index des jours, rechargé à la fin de chaque housekeeping,
  de nuit comme manuel.
*/
const index =
  useRemoteJson({
    folder:
      HOUSEKEEPING_LOGS_FOLDER,

    file:
      HOUSEKEEPING_LOG_INDEX_FILE,

    read:
      readHousekeepingLogIndex,
  });

const availableRuns =
  computed(() =>
    index.data.value ?? []
  );

const loadingIndex =
  index.loading;

const indexError =
  index.error;

const hasRuns =
  computed(() =>
    availableRuns.value.length > 0
  );

const selectedDate =
  ref<string | null>(null);

/*
  Journal du jour sélectionné. Il est réécrit en même temps
  que l’index : il est relu à chaque changement de celui-ci.
*/
const log =
  useRemoteJson({
    folder:
      HOUSEKEEPING_LOGS_FOLDER,

    file:
      () =>
        selectedDate.value
          ? housekeepingLogFile(selectedDate.value)
          : null,

    read:
      raw =>
        readHousekeepingLog(
          raw,
          selectedDate.value ?? ""
        ),

    watchRemote:
      false,
  });

const currentRun =
  log.data;

const loadingRun =
  log.loading;

const runError =
  log.error;

/*
  Catalogue des étapes : libellés et groupes des étapes
  d’une exécution. Absent : clés affichées telles quelles.
*/
const stepCatalogue =
  useRemoteJson({
    folder:
      HOUSEKEEPING_STEPS_FOLDER,

    file:
      HOUSEKEEPING_STEPS_FILE,

    read:
      readHousekeepingSteps,
  });

/*
  Le jour consulté reste sélectionné tant qu’il existe ;
  à défaut, le plus récent.
*/
watch(
  availableRuns,

  async runs => {
    if (
      selectedDate.value &&
      runs.some(
        run =>
          run.date ===
          selectedDate.value
      )
    ) {
      await log.reload();
      return;
    }

    selectedDate.value =
      runs[0]?.date ?? null;
  }
);

function handleDateChange(
  event: Event
) {
  const date =
    (event.target as HTMLSelectElement)
      .value;

  if (date) {
    selectedDate.value = date;
    showDay();
  }
}

/* =========================
   Tree

   Trois niveaux (logTree.ts) : la journée (exécutions et
   activité du jour), le contenu d’un bloc (étapes,
   événements, services), puis les lignes.
========================= */

const tree =
  computed(() =>
    buildLogTree(
      currentRun.value?.lines ?? [],
      stepCatalogue.data.value ?? []
    )
  );

/*
  Niveau consulté, gardé en session. Un bloc ou une feuille
  disparus (autre jour) ramènent au niveau supérieur.
*/
const blockId =
  usePersistentRef<string | null>("housekeeping.logs.block", null);

const leafId =
  usePersistentRef<string | null>("housekeeping.logs.leaf", null);

const currentBlock =
  computed<LogBlock | null>(() => {
    const blocks =
      tree.value.blocks;

    /* Journal sans contexte : un seul bloc, ouvert d’emblée. */
    if (blocks[0]?.kind === "legacy") {
      return blocks[0];
    }

    return blocks.find(
      block =>
        block.id === blockId.value
    ) ?? null;
  });

function blockLeaves(
  block: LogBlock
): LogLeaf[] {
  return [
    ...block.groups.flatMap(group => group.leaves),
    ...block.skipped,
  ];
}

const currentLeaf =
  computed<LogLeaf | null>(() => {
    const block =
      currentBlock.value;

    if (!block) {
      return null;
    }

    if (block.flat) {
      return block.flat;
    }

    return blockLeaves(block).find(
      leaf =>
        leaf.id === leafId.value
    ) ?? null;
  });

function showDay() {
  blockId.value = null;
  leafId.value = null;
  currentProblem.value = -1;
}

function showBlock(
  block: LogBlock
) {
  blockId.value = block.id;
  leafId.value = null;
  currentProblem.value = -1;
}

function showLeaf(
  leaf: LogLeaf
) {
  leafId.value = leaf.id;
  currentProblem.value = -1;
}

/* =========================
   Level 1: day
========================= */

function blockContent(
  block: LogBlock
): string {
  const leaves =
    block.groups.flatMap(
      group => group.leaves
    );

  if (block.kind === "day") {
    const services =
      block.groups.find(
        group => group.id === "Services"
      )?.leaves.length ?? 0;

    const events =
      leaves.length - services;

    return [
      events ? `${events} event${events > 1 ? "s" : ""}` : "",
      services ? `${services} service${services > 1 ? "s" : ""}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }

  return `${leaves.length} step${leaves.length > 1 ? "s" : ""}`;
}

function timeRange(
  start: string | null,
  end: string | null
): string {
  if (!start) {
    return "";
  }

  const from =
    start.slice(0, 5);

  const to =
    end?.slice(0, 5) ?? from;

  return from === to
    ? from
    : `${from} → ${to}`;
}

/* =========================
   Level 2: groups

   Un groupe avec un problème, ou seul dans son bloc, est
   ouvert ; les autres sont repliés. Un clic inverse l’état
   par défaut, jusqu’au changement de bloc.
========================= */

const toggledGroups =
  ref<string[]>([]);

watch(
  () => currentBlock.value?.id,

  () => {
    toggledGroups.value = [];
  }
);

function isGroupOpen(
  group: LogGroup
): boolean {
  const openByDefault =
    group.health !== "ok" ||
    (currentBlock.value?.groups.length ?? 0) <= 1;

  return toggledGroups.value.includes(group.id)
    ? !openByDefault
    : openByDefault;
}

function toggleGroup(
  group: LogGroup
) {
  toggledGroups.value =
    toggledGroups.value.includes(group.id)
      ? toggledGroups.value.filter(id => id !== group.id)
      : [...toggledGroups.value, group.id];
}

function problemCounts(
  item: { errors: number; warnings: number }
): string {
  return [
    item.errors ? `${item.errors} ERR` : "",
    item.warnings ? `${item.warnings} WARN` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/* =========================
   Level 3: lines
========================= */

const showInfo =
  usePersistentRef("housekeeping.logs.showInfo", false);

/*
  Lignes d’information, masquées par défaut : les lignes
  INFO (sauf l’ouverture d’une exécution) et les lignes de
  routine de la journée (enchaînement des événements et
  publications). Les succès métier restent affichés.
*/
const RUN_START =
  /^(Early morning|Manual) housekeeping started\b/;

const ROUTINE_TEXT_PATTERNS = [
  /process completed$/,
  /^Event import (started|completed)$/,
  /^No event files found$/,
  /^Publication completed\b/,
  /^Archives publication completed$/,
  /^Control event processed\b/,
  /^Pull completed\b/,
];

function isInfoEntry(
  line: HousekeepingLogLine
): boolean {
  if (isLogProblem(line)) {
    return false;
  }

  if (line.level === "info") {
    return !RUN_START.test(line.text);
  }

  return ROUTINE_TEXT_PATTERNS.some(
    pattern =>
      pattern.test(line.text)
  );
}

const leafRows =
  computed(() =>
    collapseRepeats(
      (currentLeaf.value?.entries ?? []).filter(
        entry =>
          showInfo.value ||
          !isInfoEntry(entry.line)
      )
    )
  );

/* =========================
   Problem navigation

   Problèmes de toute la journée, dans l’ordre du journal :
   chaque saut ouvre le bloc et la feuille de la ligne.
========================= */

const linesContainer =
  ref<HTMLElement | null>(null);

const currentProblem =
  ref(-1);

watch(
  () => tree.value.problems.length,

  () => {
    currentProblem.value = -1;
  }
);

const activeIndex =
  computed(() =>
    currentProblem.value >= 0
      ? tree.value.problems[currentProblem.value]?.index ?? -1
      : -1
  );

async function goToProblem(
  step: 1 | -1
) {
  const problems =
    tree.value.problems;

  const count =
    problems.length;

  if (!count) {
    return;
  }

  const position =
    currentProblem.value < 0
      ? (step === 1 ? 0 : count - 1)
      : (currentProblem.value + step + count) % count;

  const problem =
    problems[position];

  blockId.value = problem.blockId;
  leafId.value = problem.leafId;
  currentProblem.value = position;

  await nextTick();

  linesContainer.value
    ?.querySelector(
      `[data-index="${problem.index}"]`
    )
    ?.scrollIntoView({
      block: "center",
      behavior: "smooth",
    });
}

/* =========================
   Reset
========================= */

const resetAvailable =
  computed(() =>
    currentBlock.value !== null &&
    currentBlock.value.kind !== "legacy" ||
    showInfo.value
  );

function resetView() {
  showDay();
  showInfo.value = false;
}
</script>

<template>
  <div class="housekeeping-logs">
    <!-- =========================
         Loading / errors
    ========================== -->

    <div
      v-if="loadingIndex"
      class="state-message"
    >
      Loading logs…
    </div>

    <div
      v-else-if="indexError"
      class="state-message error"
    >
      {{ indexError }}
    </div>

    <!-- =========================
         Empty state
    ========================== -->

    <div
      v-else-if="!hasRuns"
      class="wip-box"
    >
      <div class="wip-title">
        No logs yet
      </div>

      <div class="wip-text">
        No housekeeping run has been
        published yet.<br />
        Check back after the next
        nightly run.
      </div>
    </div>

    <!-- =========================
         Runs
    ========================== -->

    <div v-else class="log-content">
      <div class="log-toolbar">
        <label class="run-selector">
          <span class="run-selector-label">
            Day
          </span>

          <select
            :value="selectedDate"
            @change="handleDateChange"
          >
            <option
              v-for="run in availableRuns"
              :key="run.date"
              :value="run.date"
            >
              {{
                formatDate(
                  run.date,
                  "text"
                )
              }}
            </option>
          </select>
        </label>

        <span
          v-if="currentRun"
          class="level-counts"
        >
          <StatusPill
            tone="negative"
            :class="{ faded: !tree.errors }"
          >
            {{ tree.errors }} ERR
          </StatusPill>

          <StatusPill
            tone="warning"
            :class="{ faded: !tree.warnings }"
          >
            {{ tree.warnings }} WARN
          </StatusPill>
        </span>

        <div
          v-if="currentRun"
          class="problem-nav"
          :class="{ disabled: !tree.problems.length }"
        >
          <button
            type="button"
            class="nav-btn"
            :disabled="!tree.problems.length"
            title="Previous problem"
            @click="goToProblem(-1)"
          >
            ◀
          </button>

          <span class="nav-position">
            {{
              tree.problems.length
                ? `${currentProblem >= 0 ? currentProblem + 1 : "–"} / ${tree.problems.length}`
                : "No problem"
            }}
          </span>

          <button
            type="button"
            class="nav-btn"
            :disabled="!tree.problems.length"
            title="Next problem"
            @click="goToProblem(1)"
          >
            ▶
          </button>
        </div>

        <PillButton
          v-if="currentRun && resetAvailable"
          @click="resetView"
        >
          Reset
        </PillButton>
      </div>

      <div
        v-if="loadingRun"
        class="state-message"
      >
        Loading run…
      </div>

      <div
        v-else-if="runError"
        class="state-message error"
      >
        {{ runError }}
      </div>

      <template v-else-if="currentRun">
        <!-- Breadcrumb -->

        <nav
          v-if="currentBlock && currentBlock.kind !== 'legacy'"
          class="breadcrumb"
        >
          <button
            type="button"
            class="crumb"
            @click="showDay"
          >
            {{ formatDate(currentRun.date, "text") }}
          </button>

          <span class="crumb-separator">›</span>

          <button
            type="button"
            class="crumb"
            :class="{ current: !currentLeaf }"
            @click="showBlock(currentBlock)"
          >
            {{ currentBlock.label }}
          </button>

          <template v-if="currentLeaf">
            <span class="crumb-separator">›</span>

            <span class="crumb current">
              {{ currentLeaf.label }}
            </span>
          </template>
        </nav>

        <!-- =========================
             Level 1: day
        ========================== -->

        <div
          v-if="!currentBlock"
          class="block-list"
        >
          <button
            v-for="block in tree.blocks"
            :key="block.id"
            type="button"
            class="block-row"
            @click="showBlock(block)"
          >
            <span
              class="status-dot"
              :class="block.health"
            ></span>

            <span class="block-label">
              {{ block.label }}
            </span>

            <span class="block-time">
              {{ timeRange(block.start, block.end) }}
            </span>

            <span class="block-content">
              {{ blockContent(block) }}
            </span>

            <span
              v-if="block.errors || block.warnings"
              class="problem-count"
              :class="block.health"
            >
              {{ problemCounts(block) }}
            </span>

            <span
              v-if="block.firstProblem"
              class="block-problem"
              :class="block.health"
              :title="block.firstProblem"
            >
              {{ block.firstProblem }}
            </span>
          </button>

          <div
            v-if="!tree.blocks.length"
            class="state-message"
          >
            This day has no log lines.
          </div>
        </div>

        <!-- =========================
             Level 2: groups and leaves
        ========================== -->

        <div
          v-else-if="!currentLeaf"
          class="group-list"
        >
          <section
            v-for="group in currentBlock.groups"
            :key="group.id"
            class="group"
          >
            <button
              type="button"
              class="group-header"
              :aria-expanded="isGroupOpen(group)"
              @click="toggleGroup(group)"
            >
              <span class="chevron">
                {{ isGroupOpen(group) ? "▾" : "▸" }}
              </span>

              <span
                class="status-dot"
                :class="group.health"
              ></span>

              <span class="group-label">
                {{ group.label }}
              </span>

              <span class="group-size">
                {{ group.leaves.length }}
              </span>
            </button>

            <div
              v-if="isGroupOpen(group)"
              class="leaf-list"
            >
              <button
                v-for="leaf in group.leaves"
                :key="leaf.id"
                type="button"
                class="leaf-row"
                @click="showLeaf(leaf)"
              >
                <span
                  class="status-dot"
                  :class="leaf.health"
                ></span>

                <span class="leaf-time">
                  {{ timeRange(leaf.start, leaf.end) }}
                </span>

                <span class="leaf-label">
                  {{ leaf.label }}
                </span>

                <span
                  class="leaf-hint"
                  :class="{ [leaf.health]: leaf.health !== 'ok' }"
                  :title="leaf.hint"
                >
                  {{ leaf.hint }}
                </span>

                <span
                  v-if="leaf.errors || leaf.warnings"
                  class="problem-count"
                  :class="leaf.health"
                >
                  {{ problemCounts(leaf) }}
                </span>

                <span class="leaf-lines">
                  {{ leaf.entries.length }}
                </span>
              </button>
            </div>
          </section>

          <p
            v-if="currentBlock.skipped.length"
            class="skipped-note"
            :title="currentBlock.skipped.map(leaf => leaf.label).join(', ')"
          >
            {{ currentBlock.skipped.length }}
            step{{ currentBlock.skipped.length > 1 ? "s" : "" }}
            not run:
            {{ currentBlock.skipped.map(leaf => leaf.label).join(", ") }}
          </p>

          <div
            v-if="!currentBlock.groups.length"
            class="state-message"
          >
            No step ran.
          </div>
        </div>

        <!-- =========================
             Level 3: lines
        ========================== -->

        <template v-else>
          <div class="lines-toolbar">
            <span class="leaf-heading">
              {{ timeRange(currentLeaf.start, currentLeaf.end) }}
              · {{ currentLeaf.entries.length }}
              line{{ currentLeaf.entries.length > 1 ? "s" : "" }}
            </span>

            <label class="info-toggle">
              <input
                v-model="showInfo"
                type="checkbox"
              />

              Display info log entries
            </label>
          </div>

          <div
            ref="linesContainer"
            class="log-lines"
          >
            <div
              v-for="row in leafRows"
              :key="row.entry.index"
              :data-index="row.entry.index"
              class="log-line"
              :class="{ active: row.indexes.includes(activeIndex) }"
            >
              <span
                class="status-dot"
                :class="row.entry.line.level"
              ></span>

              <span
                v-if="row.entry.line.job"
                class="log-job"
              >
                {{ row.entry.line.job }}
              </span>

              <span
                v-if="row.entry.line.time"
                class="log-time"
              >
                {{ row.entry.line.time }}
              </span>

              <span class="log-text">
                {{ row.entry.line.text }}
              </span>

              <span
                v-if="row.count > 1"
                class="log-repeat"
              >
                ×{{ row.count }}
                <template v-if="row.lastTime && row.lastTime !== row.entry.line.time">
                  (→ {{ row.lastTime.slice(0, 5) }})
                </template>
              </span>
            </div>

            <div
              v-if="!currentLeaf.entries.length"
              class="state-message"
            >
              No log lines.
            </div>

            <div
              v-else-if="!leafRows.length"
              class="state-message"
            >
              Info lines only: tick “Display info log entries”.
            </div>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.housekeeping-logs {
  color: var(--text);
}

/* =========================================================
   States
========================================================= */

.state-message {
  padding: 0.75rem 1rem;

  border: 1px solid var(--border);
  border-radius: 8px;

  background: var(--surface);
  color: var(--text-soft);
}

.state-message.error {
  color: var(--negative);
}

/* =========================================================
   Empty state
========================================================= */

.wip-box {
  max-width: 380px;
  margin: 2rem auto 0;
  padding: 1.25rem 1.5rem;

  border-radius: 14px;
  background: var(--primary-soft);
  border: 1px solid var(--border);

  text-align: center;
}

.wip-title {
  font-size: 1rem;
  font-weight: 700;
  margin-bottom: 0.5rem;
  color: var(--primary);
}

.wip-text {
  font-size: 0.85rem;
  opacity: 0.8;
  line-height: 1.4;
}

/* =========================================================
   Toolbar
========================================================= */

.log-toolbar {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 0.75rem;

  margin-bottom: 1rem;
}

.run-selector {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.run-selector-label {
  font-size: var(--font-size-sm);
  color: var(--text-soft);
}

.run-selector select {
  padding: 6px 10px;

  border: 1px solid var(--border);
  border-radius: 8px;

  background: var(--surface);
  color: var(--text);

  font-size: var(--font-size-sm);
}

.level-counts {
  display: inline-flex;
  gap: 0.4rem;
}

.faded {
  opacity: 0.45;
}

.problem-nav {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}

.problem-nav.disabled {
  opacity: 0.5;
}

.nav-btn {
  width: 28px;
  height: 24px;

  border-radius: 6px;
  border: 1px solid var(--border);

  background: var(--surface);
  color: var(--text-soft);

  font-size: 0.7rem;

  cursor: pointer;
}

.nav-btn:disabled {
  cursor: default;
}

.nav-position {
  min-width: 4.5em;

  font-size: var(--font-size-xs);
  color: var(--text-soft);
  text-align: center;
}

/* =========================================================
   Breadcrumb
========================================================= */

.breadcrumb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;

  margin-bottom: 0.75rem;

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

/* =========================================================
   Level 1: blocks
========================================================= */

.block-list,
.group-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.block-row {
  display: grid;
  grid-template-columns: auto 9rem 7.5rem 10rem auto minmax(0, 1fr);
  align-items: center;
  gap: 0.75rem;

  padding: 0.7rem 1rem;

  border: 1px solid var(--border);
  border-radius: 10px;

  background: var(--surface);
  color: var(--text);

  font: inherit;
  text-align: left;

  cursor: pointer;
}

.block-row:hover,
.leaf-row:hover,
.group-header:hover {
  background: var(--primary-soft);
}

.block-row .status-dot,
.group-header .status-dot,
.leaf-row .status-dot {
  margin-top: 0;
}

.block-label {
  font-weight: 600;
}

.block-time,
.leaf-time {
  color: var(--text-soft);
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
}

.block-content {
  color: var(--text-soft);
  font-size: var(--font-size-sm);
}

.block-problem {
  overflow: hidden;

  font-size: var(--font-size-sm);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.problem-count {
  font-size: var(--font-size-xs);
  font-weight: 600;
  white-space: nowrap;
}

.problem-count.error,
.block-problem.error,
.leaf-hint.error {
  color: var(--negative);
}

.problem-count.warning,
.block-problem.warning,
.leaf-hint.warning {
  color: var(--warning);
}

/* =========================================================
   Level 2: groups and leaves
========================================================= */

.group {
  border: 1px solid var(--border);
  border-radius: 10px;

  background: var(--surface);

  overflow: hidden;
}

.group-header {
  display: flex;
  align-items: center;
  gap: 0.6rem;

  width: 100%;
  padding: 0.6rem 1rem;

  border: none;
  background: none;
  color: var(--text);

  font: inherit;
  text-align: left;

  cursor: pointer;
}

.chevron {
  width: 1em;

  color: var(--text-muted);
}

.group-label {
  font-weight: 600;
}

.group-size {
  color: var(--text-muted);
  font-size: var(--font-size-sm);
}

.leaf-list {
  border-top: 1px solid var(--border);
}

.leaf-row {
  display: grid;
  grid-template-columns: auto 7.5rem 11rem minmax(0, 1fr) auto 2.5rem;
  align-items: center;
  gap: 0.75rem;

  width: 100%;
  padding: 0.45rem 1rem 0.45rem 2.6rem;

  border: none;
  border-bottom: 1px solid var(--border);
  background: none;
  color: var(--text);

  font: inherit;
  font-size: var(--font-size-sm);
  text-align: left;

  cursor: pointer;
}

.leaf-row:last-child {
  border-bottom: none;
}

.leaf-label {
  overflow: hidden;

  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.leaf-hint {
  overflow: hidden;

  color: var(--text-soft);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.leaf-lines {
  color: var(--text-muted);
  font-size: var(--font-size-xs);
  text-align: right;
}

.skipped-note {
  margin: 0.25rem 0 0;

  color: var(--text-muted);
  font-size: var(--font-size-xs);
}

/* =========================================================
   Level 3: lines
========================================================= */

.lines-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.75rem 1.25rem;

  margin-bottom: 0.75rem;
}

.leaf-heading {
  color: var(--text-soft);
  font-size: var(--font-size-sm);
}

.info-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;

  font-size: var(--font-size-xs);
  color: var(--text-soft);

  cursor: pointer;
}

.log-lines {
  border: 1px solid var(--border);
  border-radius: 10px;

  background: var(--surface);

  max-height: 65vh;
  overflow-y: auto;
}

.log-line {
  display: flex;
  align-items: flex-start;
  gap: 10px;

  padding: 6px 14px;

  border-bottom: 1px solid var(--border);

  font-size: 0.85rem;
  font-family:
    ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
}

.log-line:last-child {
  border-bottom: none;
}

.log-line.active {
  background: var(--primary-soft);
  box-shadow: inset 3px 0 0 var(--primary);
}

.log-time {
  flex-shrink: 0;

  color: var(--text-muted);
}

.log-job {
  flex-shrink: 0;

  /* 8 caractères + letter-spacing + padding horizontal */
  min-width: calc(8ch + 0.16em + 12px);
  padding: 0 6px;
  text-align: center;
  border-radius: 4px;

  background: var(--primary-soft);
  color: var(--primary);

  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.log-text {
  color: var(--text);
  white-space: pre-wrap;
  word-break: break-word;
}

.log-repeat {
  flex-shrink: 0;
  margin-left: auto;

  color: var(--text-soft);
  font-weight: 600;
  white-space: nowrap;
}

/* =========================================================
   Status dot (shared with Home)
========================================================= */

.status-dot {
  flex-shrink: 0;
  margin-top: 5px;

  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.status-dot.ok {
  background: var(--positive);
}

.status-dot.warning {
  background: var(--warning);
}

.status-dot.error {
  background: var(--negative);
}

.status-dot.info {
  background: var(--text-muted);
}

/* =========================================================
   Narrow screens
========================================================= */

@media (max-width: 900px) {
  .block-row {
    grid-template-columns: auto 1fr auto;
  }

  .block-content,
  .block-problem {
    grid-column: 2 / -1;
  }

  .leaf-row {
    grid-template-columns: auto 6rem minmax(0, 1fr) auto;
  }

  .leaf-hint,
  .leaf-lines {
    display: none;
  }
}

@media (max-width: 700px) {
  .log-toolbar {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
