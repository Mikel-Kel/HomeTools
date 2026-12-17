import {
  asArray,
  asNullableNumber,
  asNumber,
  asObject,
  asString,
  ContractError,
  type JsonObject,
} from "@/contracts/read";

/* =========================
   tracker/ : plans de placement reconstitués (version 1)

   Contrat complet : ../Backend/docs/tracker-contract.md (§ 7).

   Le Mac reconstitue au jour le jour la valeur d'un plan sans
   ISIN propre (base 100 au startDate) à partir des cours de
   ses fonds, et la compare aux fiches mensuelles du
   fournisseur. Il publie tous les calculs : rendements par
   période, contribution des fonds, écarts avec les fiches.
   La PWA affiche seulement (page en lecture seule, aucun
   événement).

   - series : jours ouvrables, du plus ancien au plus récent ;
     le premier point (100) est la dernière clôture avant
     startDate.
   - periods : 1m, 3m, 6m, ytd, 1y, 3y, 5y, start ; from et
     returnPct à null quand la période précède startDate.
   - contributions : mêmes clés, sauf celles à null ; la ligne
     des frais a isin null et name « fees ».
   - compositions et factsheets : de la plus récente à la plus
     ancienne ; changes vide pour la première composition,
     model null (ou ses champs à null) sans fiche précédente.
   - officialLevel : base 100 au lancement du plan, pas à
     startDate.
   - warnings : état en cours du plan, textes à afficher tels
     quels.

   Fichier absent ou sans plan : pas de page. Une version
   plus récente est lue avec les champs connus ; une version
   inférieure à 1 rend le fichier invalide.
========================= */

export const TRACKER_FOLDER = "tracker";
export const TRACKER_FILE = "tracker.json";

const TRACKER_VERSION = 1;

export type TrackerPeriodKey =
  | "1m"
  | "3m"
  | "6m"
  | "ytd"
  | "1y"
  | "3y"
  | "5y"
  | "start";

export const TRACKER_PERIOD_KEYS: TrackerPeriodKey[] = [
  "1m",
  "3m",
  "6m",
  "ytd",
  "1y",
  "3y",
  "5y",
  "start",
];

/* Ligne des frais dans les contributions. */
export const TRACKER_FEES_NAME = "fees";

export interface TrackerPoint {
  date: string;
  value: number;
}

export interface TrackerPeriod {
  key: string;
  from: string | null;
  to: string;
  returnPct: number | null;
}

export interface TrackerContributionItem {
  isin: string | null;
  name: string;

  /* null : fonds sorti de la composition, ou frais. */
  weightPct: number | null;
  contributionPct: number;
}

export interface TrackerContribution {
  key: string;
  items: TrackerContributionItem[];
}

export interface TrackerFund {
  seq: number;
  name: string;
  weightPct: number;
  valor: string;
  isin: string;
  fundCurrency: string;
  symbol: string;
  quoteCurrency: string;
}

export interface TrackerFundWeight {
  isin: string;
  name: string;
  weightPct: number;
}

export interface TrackerReweight {
  isin: string;
  name: string;
  fromPct: number;
  toPct: number;
}

export interface TrackerCompositionChanges {
  added: TrackerFundWeight[];
  removed: TrackerFundWeight[];
  reweighted: TrackerReweight[];
}

export interface TrackerComposition {
  effectiveDate: string;
  funds: TrackerFund[];
  changes: TrackerCompositionChanges;
}

export interface TrackerFactsheetModel {
  fromReportDate: string | null;
  officialReturnPct: number | null;
  modelReturnPct: number | null;
  differencePct: number | null;
  ytdModelPct: number | null;
  ytdDifferencePct: number | null;
}

export interface TrackerFactsheet {
  reportDate: string;
  ytdPct: number | null;
  oneYearPct: number | null;
  threeYearsPct: number | null;
  fiveYearsPct: number | null;
  sevenYearsPct: number | null;
  sinceLaunchPct: number | null;

  /* Rendements annuels publiés, par année croissante. */
  annual: { year: string; returnPct: number }[];
  terPct: number | null;
  officialLevel: number | null;
  model: TrackerFactsheetModel | null;
}

export interface TrackerWarning {
  code: string;
  text: string;
}

export interface TrackerPlan {
  planId: number;
  provider: string;
  planNumber: string;
  label: string;
  currency: string;
  launchDate: string;
  startDate: string;
  calculatedUntil: string | null;
  lastReportDate: string | null;
  value: number | null;
  series: TrackerPoint[];
  periods: TrackerPeriod[];
  contributions: TrackerContribution[];
  compositions: TrackerComposition[];
  factsheets: TrackerFactsheet[];
  warnings: TrackerWarning[];
}

export interface TrackerFile {
  version: number;
  generatedAt: string;
  plans: TrackerPlan[];
}

/* =========================
   Lecture
========================= */

function objects(
  value: unknown
): JsonObject[] {
  return asArray(value)
    .map(asObject)
    .filter((item): item is JsonObject => item !== null);
}

function nullableString(
  value: unknown
): string | null {
  return asString(value) || null;
}

function readFundWeight(
  raw: JsonObject
): TrackerFundWeight {
  return {
    isin: asString(raw.isin),
    name: asString(raw.name),
    weightPct: asNumber(raw.weightPct),
  };
}

function readComposition(
  raw: JsonObject
): TrackerComposition {
  const changes =
    asObject(raw.changes) ?? {};

  return {
    effectiveDate: asString(raw.effectiveDate),

    funds: objects(raw.funds)
      .map(fund => ({
        seq: asNumber(fund.seq),
        name: asString(fund.name),
        weightPct: asNumber(fund.weightPct),
        valor: asString(fund.valor),
        isin: asString(fund.isin),
        fundCurrency: asString(fund.fundCurrency),
        symbol: asString(fund.symbol),
        quoteCurrency: asString(fund.quoteCurrency),
      }))
      .sort((a, b) => a.seq - b.seq),

    changes: {
      added: objects(changes.added).map(readFundWeight),
      removed: objects(changes.removed).map(readFundWeight),
      reweighted: objects(changes.reweighted).map(item => ({
        isin: asString(item.isin),
        name: asString(item.name),
        fromPct: asNumber(item.fromPct),
        toPct: asNumber(item.toPct),
      })),
    },
  };
}

function readFactsheet(
  raw: JsonObject
): TrackerFactsheet {
  const annual =
    asObject(raw.annual) ?? {};

  const model =
    asObject(raw.model);

  return {
    reportDate: asString(raw.reportDate),
    ytdPct: asNullableNumber(raw.ytdPct),
    oneYearPct: asNullableNumber(raw.oneYearPct),
    threeYearsPct: asNullableNumber(raw.threeYearsPct),
    fiveYearsPct: asNullableNumber(raw.fiveYearsPct),
    sevenYearsPct: asNullableNumber(raw.sevenYearsPct),
    sinceLaunchPct: asNullableNumber(raw.sinceLaunchPct),

    annual: Object.entries(annual)
      .map(([year, value]) => ({
        year,
        returnPct: asNullableNumber(value),
      }))
      .filter((item): item is { year: string; returnPct: number } =>
        item.returnPct !== null
      )
      .sort((a, b) => a.year.localeCompare(b.year)),

    terPct: asNullableNumber(raw.terPct),
    officialLevel: asNullableNumber(raw.officialLevel),

    model: model
      ? {
          fromReportDate: nullableString(model.fromReportDate),
          officialReturnPct: asNullableNumber(model.officialReturnPct),
          modelReturnPct: asNullableNumber(model.modelReturnPct),
          differencePct: asNullableNumber(model.differencePct),
          ytdModelPct: asNullableNumber(model.ytdModelPct),
          ytdDifferencePct: asNullableNumber(model.ytdDifferencePct),
        }
      : null,
  };
}

function readPlan(
  raw: JsonObject
): TrackerPlan {
  return {
    planId: asNumber(raw.planId),
    provider: asString(raw.provider),
    planNumber: asString(raw.planNumber),
    label: asString(raw.label),
    currency: asString(raw.currency, "CHF"),
    launchDate: asString(raw.launchDate),
    startDate: asString(raw.startDate),
    calculatedUntil: nullableString(raw.calculatedUntil),
    lastReportDate: nullableString(raw.lastReportDate),
    value: asNullableNumber(raw.value),

    series: objects(raw.series)
      .map(point => ({
        date: asString(point.date),
        value: asNullableNumber(point.value),
      }))
      .filter((point): point is TrackerPoint =>
        point.date !== "" && point.value !== null
      ),

    periods: objects(raw.periods).map(period => ({
      key: asString(period.key),
      from: nullableString(period.from),
      to: asString(period.to),
      returnPct: asNullableNumber(period.returnPct),
    })),

    contributions: objects(raw.contributions).map(contribution => ({
      key: asString(contribution.key),
      items: objects(contribution.items).map(item => ({
        isin: nullableString(item.isin),
        name: asString(item.name),
        weightPct: asNullableNumber(item.weightPct),
        contributionPct: asNumber(item.contributionPct),
      })),
    })),

    compositions: objects(raw.compositions).map(readComposition),
    factsheets: objects(raw.factsheets).map(readFactsheet),

    warnings: objects(raw.warnings).map(warning => ({
      code: asString(warning.code),
      text: asString(warning.text),
    })),
  };
}

export function readTracker(
  raw: unknown
): TrackerFile {
  const root =
    asObject(raw);

  const version =
    asNumber(root?.version, Number.NaN);

  if (!root || !(version >= TRACKER_VERSION)) {
    throw new ContractError(
      TRACKER_FILE,
      `version ${String(root?.version)} not supported (expected ${TRACKER_VERSION})`
    );
  }

  const plans =
    objects(root.plans).map(readPlan);

  if (plans.some(plan => !plan.planId)) {
    throw new ContractError(
      TRACKER_FILE,
      "plan without planId"
    );
  }

  return {
    version,
    generatedAt: asString(root.generatedAt),
    plans,
  };
}
