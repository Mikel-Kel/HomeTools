import {
  asArray,
  asBoolean,
  asNullableNumber,
  asNumber,
  asObject,
  asString,
  ContractError,
  type JsonObject,
} from "@/contracts/read";
import type { ReconciliationSet } from "@/contracts/reconciliation";

/* =========================
   settings/homeIndicators.json : indicateurs de l'accueil

   Contrat complet : ../Backend/docs/home-indicators-contract.md
   (version 1.5). Écrit par home_indicators.py à la fin de chaque
   export du ledger (après un import, la nuit) ; le Mac calcule
   tout, la PWA affiche seulement.

     { "version": 1, "updatedAt": "…",
       "rates": { "date": "…", "chfPer": { "EUR": 0.93 } },
       "accounts": { "totalChf": 0, "incomplete": false,
         "items": [
           { "accountId": 15, "label": "…", "bank": "…",
             "seq": 0 | null, "currency": "CHF",
             "balance": 0, "balanceDate": "…" | null,
             "balanceSource": "statement" | "carried" | "none",
             "balanceChf": 0 | null } ] },
       "cards": { "nextTotalChf": 0, "totalChf": 0,
         "incomplete": false,
         "items": [
           { "accountId": 16, "label": "…", "bank": "…",
             "seq": 1 | null,
             "lastBillDate": "…", "nextBillDate": "…",
             "due": [ { "currency": "CHF", "amount": 0,
                        "amountChf": 0 | null,
                        "paymentDate": "…",
                        "source": "archive" | "estimate" } ],
             "next": [ { "currency": "CHF", "amount": 0,
                         "amountChf": 0 | null,
                         "paymentDate": "…" } ],
             "nextChf": 0, "totalChf": 0,
             "incomplete": false } ] },
       "followUp": { "toBeReimbursed": {
         "count": 0, "totalChf": 0, "oldestDate": "…" | null,
         "items": [ { "valueDate": "…", "amount": 0,
                      "comment": "…" } ] } },
       "reconciliation": { "since": "…",
         "transfers" | "offBalanceSheet": {
           "inCount": 0, "inChf": 0, "outCount": 0, "outChf": 0,
           "spreadChf": 0, "oldestDate": "…" | null } },
       "offBudget": { "year": 2026, "count": 0, "totalChf": 0,
         "previousYear": 2025, "previousTotalChf": 0,
         "income": { "count": 0, "totalChf": 0 },
         "categories": [ { "categoryId": 0, "label": "…",
           "count": 0, "totalChf": 0,
           "subCategories": [ { "subCategoryId": 0, "label": "…",
             "count": 0, "totalChf": 0 } ] } ] } }

   Montants des cartes positifs (ce qui est dû). due : facture
   de lastBillDate pas encore payée (classée dans les archives,
   sinon estimée) ; next : prochaine facture estimée, nextChf
   et nextTotalChf (1.1) en CHF, mises en avant par l'accueil. amountChf
   et balanceChf null : devise sans cours, total incomplet.

   followUp.toBeReimbursed (1.2) : allocations au tag réservé
   « To be reimbursed », toutes années, de la plus ancienne à la
   plus récente (montant positif pour une dépense) ; absente
   d'un fichier plus ancien : aucune.

   reconciliation (1.3) : allocations ouvertes (hors tags 4 et 39)
   des ensembles du contrat de rapprochement sur 18 mois glissants
   (depuis since), entrées, sorties et écart In − Out ; absente d'un
   fichier plus ancien, ou ensemble absent : rien à afficher.

   offBudget (1.4) : dépenses au tag réservé 1 « Off budget »
   de l'année courante entière (mois de référence), par
   catégorie puis sous-catégorie, de la plus grosse à la plus
   petite ; total de l'année précédente entière ; revenus hors
   budget à part. Absente d'un fichier plus ancien : rien.
   years (1.5) : même détail pour les trois dernières années,
   l'année courante en premier ; absent : l'année courante seule.

   Une version autre que 1 rend le fichier invalide.
========================= */

export const HOME_INDICATORS_FOLDER = "settings";
export const HOME_INDICATORS_FILE = "homeIndicators.json";

const HOME_INDICATORS_VERSION = 1;

export type BalanceSource =
  | "statement"
  | "carried"
  | "none";

export interface HomeAccountBalance {
  accountId: number;
  label: string;
  bank: string;
  currency: string;
  balance: number;
  balanceDate: string | null;
  balanceSource: BalanceSource;
  balanceChf: number | null;
}

export interface CardBillLine {
  currency: string;
  amount: number;
  amountChf: number | null;
  paymentDate: string | null;
  estimated: boolean;
}

export interface HomeCard {
  accountId: number;
  label: string;
  bank: string;
  lastBillDate: string | null;
  nextBillDate: string | null;
  due: CardBillLine[];
  next: CardBillLine[];
  nextChf: number;
  totalChf: number;
  incomplete: boolean;
}

export interface HomeIndicatorTotal<T> {
  totalChf: number;
  incomplete: boolean;
  items: T[];
}

export interface ReimbursementItem {
  valueDate: string;
  amount: number;
  comment: string;
}

export interface ToBeReimbursed {
  count: number;
  totalChf: number;
  oldestDate: string | null;
  items: ReimbursementItem[];
}

export interface ReconciliationSpread {
  set: ReconciliationSet;
  inCount: number;
  inChf: number;
  outCount: number;
  outChf: number;
  spreadChf: number;
  oldestDate: string | null;
}

/* Clé de l'ensemble dans le fichier → ensemble de la page Reconciliation. */
const RECONCILIATION_SECTIONS: ReadonlyArray<[string, ReconciliationSet]> = [
  ["transfers", "TRANSFERS"],
  ["offBalanceSheet", "OFF_BS"],
];

export interface OffBudgetLine {
  id: number;
  label: string;
  count: number;
  totalChf: number;
}

export interface OffBudgetCategory extends OffBudgetLine {
  subCategories: OffBudgetLine[];
}

/* Détail d'une année entière. */
export interface OffBudgetYear {
  year: number;
  count: number;
  totalChf: number;
  incomeCount: number;
  incomeChf: number;
  categories: OffBudgetCategory[];
}

export interface OffBudget extends OffBudgetYear {
  previousYear: number;
  previousTotalChf: number;

  /* Trois dernières années, l'année courante en premier (1.5). */
  years: OffBudgetYear[];
}

export interface HomeIndicators {
  updatedAt: string | null;
  accounts: HomeIndicatorTotal<HomeAccountBalance>;
  cards: HomeIndicatorTotal<HomeCard> & {
    nextTotalChf: number;
  };
  toBeReimbursed: ToBeReimbursed | null;
  reconciliation: ReconciliationSpread[];
  offBudget: OffBudget | null;
}

function readOffBudgetLine(
  item: JsonObject,
  idField: "categoryId" | "subCategoryId"
): OffBudgetLine {
  return {
    id: asNumber(item[idField]),
    label: asString(item.label),
    count: asNumber(item.count),
    totalChf: asNumber(item.totalChf),
  };
}

function readOffBudgetYear(
  section: JsonObject
): OffBudgetYear {
  const income =
    asObject(section.income);

  return {
    year: asNumber(section.year),
    count: asNumber(section.count),
    totalChf: asNumber(section.totalChf),
    incomeCount: asNumber(income?.count),
    incomeChf: asNumber(income?.totalChf),
    categories:
      objects(section.categories).map(category => ({
        ...readOffBudgetLine(category, "categoryId"),
        subCategories:
          objects(category.subCategories).map(sub =>
            readOffBudgetLine(sub, "subCategoryId")
          ),
      })),
  };
}

function readOffBudget(
  value: unknown
): OffBudget | null {
  const section =
    asObject(value);

  if (!section) {
    return null;
  }

  const current =
    readOffBudgetYear(section);

  const years =
    objects(section.years).map(readOffBudgetYear);

  return {
    ...current,
    previousYear: asNumber(section.previousYear),
    previousTotalChf: asNumber(section.previousTotalChf),

    /* Fichier antérieur à 1.5 : l'année courante seule. */
    years: years.length ? years : [current],
  };
}

function readReconciliation(
  value: unknown
): ReconciliationSpread[] {
  const section =
    asObject(value);

  if (!section) {
    return [];
  }

  return RECONCILIATION_SECTIONS.flatMap(([key, set]) => {
    const item =
      asObject(section[key]);

    return item
      ? [{
          set,
          inCount: asNumber(item.inCount),
          inChf: asNumber(item.inChf),
          outCount: asNumber(item.outCount),
          outChf: asNumber(item.outChf),
          spreadChf: asNumber(item.spreadChf),
          oldestDate: asString(item.oldestDate) || null,
        }]
      : [];
  });
}

function readToBeReimbursed(
  value: unknown
): ToBeReimbursed | null {
  const section =
    asObject(value);

  if (!section) {
    return null;
  }

  return {
    count:
      asNumber(section.count),

    totalChf:
      asNumber(section.totalChf),

    oldestDate:
      asString(section.oldestDate) || null,

    items:
      objects(section.items).map(item => ({
        valueDate: asString(item.valueDate),
        amount: asNumber(item.amount),
        comment: asString(item.comment),
      })),
  };
}

function objects(
  value: unknown
): JsonObject[] {
  return asArray(value)
    .map(asObject)
    .filter(
      (item): item is JsonObject =>
        item !== null
    );
}

function readBalanceSource(
  value: unknown
): BalanceSource {
  return value === "statement" ||
    value === "carried"
    ? value
    : "none";
}

function readBillLines(
  value: unknown,
  estimatedByDefault: boolean
): CardBillLine[] {
  return objects(value).map(line => ({
    currency:
      asString(line.currency),

    amount:
      asNumber(line.amount),

    amountChf:
      asNullableNumber(line.amountChf),

    paymentDate:
      asString(line.paymentDate) || null,

    estimated:
      estimatedByDefault ||
      line.source !== "archive",
  }));
}

function readSection<T>(
  value: unknown,
  readItem: (item: JsonObject) => T
): HomeIndicatorTotal<T> {
  const section =
    asObject(value);

  return {
    totalChf:
      asNumber(section?.totalChf),

    incomplete:
      asBoolean(section?.incomplete),

    items:
      objects(section?.items).map(readItem),
  };
}

export function readHomeIndicators(
  raw: unknown
): HomeIndicators {
  const root =
    asObject(raw);

  if (root?.version !== HOME_INDICATORS_VERSION) {
    throw new ContractError(
      HOME_INDICATORS_FILE,
      `version ${String(root?.version)} not supported (expected ${HOME_INDICATORS_VERSION})`
    );
  }

  return {
    updatedAt:
      asString(root.updatedAt) || null,

    accounts:
      readSection(
        root.accounts,
        (item): HomeAccountBalance => ({
          accountId: asNumber(item.accountId),
          label: asString(item.label),
          bank: asString(item.bank),
          currency: asString(item.currency),
          balance: asNumber(item.balance),
          balanceDate: asString(item.balanceDate) || null,
          balanceSource: readBalanceSource(item.balanceSource),
          balanceChf: asNullableNumber(item.balanceChf),
        })
      ),

    cards: {
      ...readSection(
        root.cards,
        (item): HomeCard => ({
          accountId: asNumber(item.accountId),
          label: asString(item.label),
          bank: asString(item.bank),
          lastBillDate: asString(item.lastBillDate) || null,
          nextBillDate: asString(item.nextBillDate) || null,
          due: readBillLines(item.due, false),
          next: readBillLines(item.next, true),
          nextChf: asNumber(item.nextChf),
          totalChf: asNumber(item.totalChf),
          incomplete: asBoolean(item.incomplete),
        })
      ),

      nextTotalChf:
        asNumber(asObject(root.cards)?.nextTotalChf),
    },

    toBeReimbursed:
      readToBeReimbursed(
        asObject(root.followUp)?.toBeReimbursed
      ),

    reconciliation:
      readReconciliation(root.reconciliation),

    offBudget:
      readOffBudget(root.offBudget),
  };
}
