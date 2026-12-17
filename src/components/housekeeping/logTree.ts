import type {
  HousekeepingLogLine,
  HousekeepingStep,
} from "@/contracts/housekeeping";

/* =========================
   Journal du jour en trois niveaux

   Contrat ../Backend/docs/housekeeping-log-contract.md
   (version 2) : chaque ligne porte son contexte, posé par
   le Mac. La PWA ne fait que regrouper.

   1. Blocs : une exécution du housekeeping par « run »,
      puis l'activité du jour (lignes sans « run »).
   2. Groupes et feuilles : étapes d'une exécution, par
      groupe du catalogue ; événements de la journée par
      type (trigramme du nom), lignes sans contexte par job
      (services).
   3. Lignes d'une feuille.

   Journal antérieur à la version 2 (aucun contexte) : un
   seul bloc, ses lignes à plat.
========================= */

export type LogHealth =
  | "ok"
  | "warning"
  | "error";

export interface LogEntry {
  /* Position dans le journal du jour. */
  index: number;
  line: HousekeepingLogLine;
}

export interface LogLeaf {
  id: string;
  label: string;
  /* Ligne qui résume la feuille : premier problème, sinon synthèse. */
  hint: string;
  start: string | null;
  end: string | null;
  health: LogHealth;
  errors: number;
  warnings: number;
  /* Étape présente mais non exécutée (non demandée, désactivée). */
  skipped: boolean;
  entries: LogEntry[];
}

export interface LogGroup {
  id: string;
  label: string;
  health: LogHealth;
  leaves: LogLeaf[];
}

export type LogBlockKind =
  | "night"
  | "manual"
  | "day"
  | "legacy";

export interface LogBlock {
  id: string;
  kind: LogBlockKind;
  label: string;
  start: string | null;
  end: string | null;
  health: LogHealth;
  errors: number;
  warnings: number;
  firstProblem: string | null;
  groups: LogGroup[];
  /* Étapes non exécutées, hors des groupes. */
  skipped: LogLeaf[];
  /* Feuille unique d'un journal sans contexte. */
  flat: LogLeaf | null;
}

export interface LogProblem {
  index: number;
  blockId: string;
  leafId: string;
}

export interface LogTree {
  blocks: LogBlock[];
  problems: LogProblem[];
  errors: number;
  warnings: number;
}

/* =========================
   Libellés
========================= */

/*
  Sections d'une exécution hors du catalogue des étapes
  (contrat, § 2).
*/
const RUN_SECTIONS: Record<string, { label: string; group: string }> = {
  start: { label: "Start", group: "Start" },
  cleanIcons: { label: "Clean icon files", group: "Cleanup" },
  marketRates: { label: "Export market rates", group: "Imports" },
  diagnostics: { label: "Check MySQL backup", group: "Completion" },
  publication: { label: "Publication", group: "Completion" },
  end: { label: "End of run", group: "Completion" },
};

/* Types d'événements, par trigramme du nom de fichier. */
const EVENT_TYPES: Record<string, string> = {
  ATG: "Allocation tags",
  BAT: "Bank downloads",
  BUD: "Budget",
  CAT: "Categories",
  HKP: "Housekeeping requests",
  IMP: "Import deletions",
  IND: "Indicators",
  LDG: "Ledger refreshes",
  MEX: "iPhone",
  PFL: "Portfolio",
  PTY: "Parties",
  REA: "Re-allocations",
  RUL: "Allocation rules",
  TAG: "Tags",
  TOC: "Archive classifications",
  TRF: "Transfer types",
  WIN: "Wine cellar",
};

/* Événements écrits par le Mac lui-même (sans préfixe « PWA- »). */
const LOCAL_EVENT_TYPES: Record<string, string> = {
  TOC: "Downloads archived",
};

const SERVICES_GROUP = "Services";

/*
  Étape non exécutée : lignes de logSkipped (housekeeping)
  et des marchés fermés, seules dans l'étape.
*/
const SKIPPED_TEXT =
  /^\S+ (not requested|skipped|not available for a manual run|not in the jobs of environment\b.*|skipped: markets closed)$/;

const RUN_ID =
  /^(night|manual)-(\d{2})(\d{2})(\d{2})$/;

/* =========================
   Problèmes
========================= */

/*
  Comme le résumé du Mac : un avertissement « … skipped »
  (étape désactivée pour la nuit) n'est pas un problème.
*/
export function isLogError(
  line: HousekeepingLogLine
): boolean {
  return line.level === "error";
}

export function isLogWarning(
  line: HousekeepingLogLine
): boolean {
  return (
    line.level === "warning" &&
    !line.text.endsWith("skipped")
  );
}

export function isLogProblem(
  line: HousekeepingLogLine
): boolean {
  return (
    isLogError(line) ||
    isLogWarning(line)
  );
}

function healthOf(
  errors: number,
  warnings: number
): LogHealth {
  if (errors) {
    return "error";
  }

  return warnings
    ? "warning"
    : "ok";
}

function worstHealth(
  values: LogHealth[]
): LogHealth {
  if (values.includes("error")) {
    return "error";
  }

  return values.includes("warning")
    ? "warning"
    : "ok";
}

/* =========================
   Feuilles
========================= */

function buildLeaf(
  id: string,
  label: string,
  entries: LogEntry[],
  routineHint: RegExp | null = null
): LogLeaf {
  const lines =
    entries.map(
      entry => entry.line
    );

  const errors =
    lines.filter(isLogError).length;

  const warnings =
    lines.filter(isLogWarning).length;

  const problem =
    lines.find(isLogError) ??
    lines.find(isLogWarning);

  const summary =
    [...lines]
      .reverse()
      .find(
        line =>
          line.level === "ok" &&
          !(routineHint?.test(line.text))
      );

  return {
    id,
    label,

    hint:
      (problem ?? summary ?? lines[lines.length - 1])?.text ?? "",

    start:
      lines.find(line => line.time)?.time ?? null,

    end:
      [...lines].reverse().find(line => line.time)?.time ?? null,

    health:
      healthOf(errors, warnings),

    errors,
    warnings,

    skipped:
      !errors &&
      lines.every(
        line =>
          SKIPPED_TEXT.test(line.text)
      ),

    entries,
  };
}

/*
  Lignes groupées par clé, dans l'ordre de leur première
  apparition.
*/
function groupEntries(
  entries: LogEntry[],
  keyOf: (line: HousekeepingLogLine) => string
): Map<string, LogEntry[]> {
  const groups =
    new Map<string, LogEntry[]>();

  for (const entry of entries) {
    const key =
      keyOf(entry.line);

    const list =
      groups.get(key);

    if (list) {
      list.push(entry);
    } else {
      groups.set(key, [entry]);
    }
  }

  return groups;
}

function buildGroups(
  leaves: { group: string; leaf: LogLeaf }[]
): LogGroup[] {
  const groups =
    new Map<string, LogLeaf[]>();

  for (const { group, leaf } of leaves) {
    const list =
      groups.get(group);

    if (list) {
      list.push(leaf);
    } else {
      groups.set(group, [leaf]);
    }
  }

  return [...groups.entries()].map(
    ([label, groupLeaves]) => ({
      id: label,
      label,

      health:
        worstHealth(
          groupLeaves.map(
            leaf => leaf.health
          )
        ),

      leaves: groupLeaves,
    })
  );
}

/* =========================
   Blocs
========================= */

function buildBlock(
  id: string,
  kind: LogBlockKind,
  label: string,
  entries: LogEntry[],
  groups: LogGroup[],
  skipped: LogLeaf[],
  flat: LogLeaf | null
): LogBlock {
  const lines =
    entries.map(
      entry => entry.line
    );

  const errors =
    lines.filter(isLogError).length;

  const warnings =
    lines.filter(isLogWarning).length;

  return {
    id,
    kind,
    label,

    start:
      lines.find(line => line.time)?.time ?? null,

    end:
      [...lines].reverse().find(line => line.time)?.time ?? null,

    health:
      healthOf(errors, warnings),

    errors,
    warnings,

    firstProblem:
      (lines.find(isLogError) ?? lines.find(isLogWarning))?.text ?? null,

    groups,
    skipped,
    flat,
  };
}

function runBlock(
  runId: string,
  entries: LogEntry[],
  catalogue: Map<string, HousekeepingStep>
): LogBlock {
  const match =
    RUN_ID.exec(runId);

  const kind: LogBlockKind =
    match?.[1] === "manual"
      ? "manual"
      : "night";

  const label =
    `${kind === "manual" ? "Manual" : "Night"}` +
    (match ? ` ${match[2]}:${match[3]}` : ` ${runId}`);

  const leaves =
    [...groupEntries(entries, line => line.step ?? "").entries()].map(
      ([step, stepEntries]) => {
        const known =
          catalogue.get(step);

        const section =
          RUN_SECTIONS[step];

        return {
          group:
            known?.group ?? section?.group ?? "Other",

          leaf:
            buildLeaf(
              `step:${step}`,
              known?.label ?? section?.label ?? (step || "Other"),
              stepEntries
            ),
        };
      }
    );

  return buildBlock(
    `run:${runId}`,
    kind,
    label,
    entries,
    buildGroups(
      leaves.filter(
        item => !item.leaf.skipped
      )
    ),
    leaves
      .filter(item => item.leaf.skipped)
      .map(item => item.leaf),
    null
  );
}

/*
  « PWA-TOC_20261217105422_13750.json » : type TOC envoyé
  par la PWA, libellé « 13750 » (ce qui suit l'horodatage) ;
  sans suffixe (« PWA-HKP_20261217104759.json »), le type.
*/
function eventInfo(
  fileName: string
): { group: string; label: string } {
  const fromPwa =
    fileName.startsWith("PWA-");

  const name =
    (fromPwa ? fileName.slice(4) : fileName)
      .replace(/\.json$/, "");

  const trigram =
    name.slice(0, 3);

  const parts =
    name.split("_");

  const label =
    parts.slice(2).join("_") || trigram;

  const types =
    fromPwa
      ? EVENT_TYPES
      : LOCAL_EVENT_TYPES;

  return {
    group:
      `${types[trigram] ?? trigram} (${trigram})`,

    label,
  };
}

function dayBlock(
  entries: LogEntry[]
): LogBlock {
  const eventLeaves =
    [...groupEntries(
      entries.filter(entry => entry.line.event),
      line => line.event ?? ""
    ).entries()].map(
      ([event, eventEntries]) => {
        const info =
          eventInfo(event);

        return {
          group: info.group,

          leaf:
            buildLeaf(
              `event:${event}`,
              info.label,
              eventEntries,
              /process completed$/
            ),
        };
      }
    );

  const serviceLeaves =
    [...groupEntries(
      entries.filter(entry => !entry.line.event),
      line => line.job
    ).entries()].map(
      ([job, jobEntries]) => ({
        group: SERVICES_GROUP,

        leaf:
          buildLeaf(
            `job:${job}`,
            job || "Other",
            jobEntries
          ),
      })
    );

  return buildBlock(
    "day",
    "day",
    "Day activity",
    entries,
    buildGroups([
      ...eventLeaves,
      ...serviceLeaves,
    ]),
    [],
    null
  );
}

/* =========================
   Arbre du jour
========================= */

export function buildLogTree(
  lines: HousekeepingLogLine[],
  steps: HousekeepingStep[]
): LogTree {
  const entries =
    lines.map(
      (line, index) => ({
        index,
        line,
      })
    );

  const hasContext =
    lines.some(
      line =>
        line.run ||
        line.event
    );

  const catalogue =
    new Map(
      steps.map(
        step => [step.key, step]
      )
    );

  const blocks: LogBlock[] = [];

  if (!hasContext) {
    if (entries.length) {
      blocks.push(
        buildBlock(
          "all",
          "legacy",
          "All lines",
          entries,
          [],
          [],
          buildLeaf("all", "All lines", entries)
        )
      );
    }

  } else {
    for (const [runId, runEntries] of groupEntries(
      entries.filter(entry => entry.line.run),
      line => line.run ?? ""
    )) {
      blocks.push(
        runBlock(runId, runEntries, catalogue)
      );
    }

    const dayEntries =
      entries.filter(
        entry => !entry.line.run
      );

    if (dayEntries.length) {
      blocks.push(
        dayBlock(dayEntries)
      );
    }
  }

  const problems: LogProblem[] = [];

  for (const block of blocks) {
    const leaves = [
      ...block.groups.flatMap(group => group.leaves),
      ...block.skipped,
      ...(block.flat ? [block.flat] : []),
    ];

    for (const leaf of leaves) {
      for (const entry of leaf.entries) {
        if (isLogProblem(entry.line)) {
          problems.push({
            index: entry.index,
            blockId: block.id,
            leafId: leaf.id,
          });
        }
      }
    }
  }

  problems.sort(
    (a, b) =>
      a.index - b.index
  );

  return {
    blocks,
    problems,

    errors:
      lines.filter(isLogError).length,

    warnings:
      lines.filter(isLogWarning).length,
  };
}

/* =========================
   Lignes répétées
========================= */

export interface LogRow {
  entry: LogEntry;
  /* Lignes identiques successives (job, niveau, texte). */
  count: number;
  lastTime: string | null;
  indexes: number[];
}

export function collapseRepeats(
  entries: LogEntry[]
): LogRow[] {
  const rows: LogRow[] = [];

  for (const entry of entries) {
    const previous =
      rows[rows.length - 1];

    if (
      previous &&
      previous.entry.line.job === entry.line.job &&
      previous.entry.line.level === entry.line.level &&
      previous.entry.line.text === entry.line.text
    ) {
      previous.count += 1;
      previous.lastTime = entry.line.time;
      previous.indexes.push(entry.index);
    } else {
      rows.push({
        entry,
        count: 1,
        lastTime: entry.line.time,
        indexes: [entry.index],
      });
    }
  }

  return rows;
}
