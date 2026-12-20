<script setup lang="ts">
import {
  computed,
  ref,
  watch,
} from "vue";

import ChipSelector from "@/components/ChipSelector.vue";
import PillButton from "@/components/ui/PillButton.vue";
import StatusPill from "@/components/ui/StatusPill.vue";
import PartySheet from "@/components/masterData/PartySheet.vue";

import {
  isFolderType,
  isPartyUsed,
  isStandardParty,
  type PartiesData,
  type Party,
} from "@/contracts/parties";

import { formatInteger } from "@/utils/amountFormat";
import { usePersistentRef } from "@/composables/usePersistentRef";

/* =========================
   Section « Parties » de la page Master data

   À gauche la recherche (nom ou alias) et la liste, filtrée
   par type ; à droite le détail de la partie choisie.
   Création, modification et suppression par fiche
   (PartySheet). Seulement les vraies parties : les dossiers
   d'archives se gèrent dans « Party types », les parties
   réservées (-1, 0) jamais.

   Recherche : une partie est trouvée si son nom ou l'un de
   ses alias contient le texte saisi. Un libellé bancaire
   collé tel quel est aussi reconnu comme le fait le Mac
   pour la contrepartie d'un mouvement
   (../Backend/docs/parties-contract.md, § 3,
   sp_fill_movement_party), dans l'ordre :
   1. libellé égal à un alias, puis à un nom de partie ;
   2. sinon, alias d'au moins 4 caractères contenus dans le
      libellé, retenus s'ils sont tous de la même partie ;
   3. sinon, aucune partie.
   Comparaison comme MySQL (utf8mb4_unicode_ci) : casse et
   accents ignorés ; espaces de fin ignorés pour l'égalité.
========================= */

const props = defineProps<{
  data: PartiesData;
}>();

/* Alias assez long pour être cherché dans un libellé. */
const CONTAINED_ALIAS_MIN_LENGTH = 4;

const query =
  usePersistentRef("masterData.parties.query", "");

/* Type choisi, null = tous. */
const typeFilter =
  usePersistentRef<number | null>("masterData.parties.typeFilter", null);

const typeItems =
  computed(() =>
    props.data.partyTypes
      .filter(type => !isFolderType(type.id))
      .sort((a, b) => a.label.localeCompare(b.label))
      .map(type => ({ id: type.id, label: type.label }))
  );

/* Type retrouvé de la session mais supprimé depuis : tous. */
watch(
  typeItems,

  items => {
    if (
      typeFilter.value !== null &&
      !items.some(item => item.id === typeFilter.value)
    ) {
      typeFilter.value =
        null;
    }
  },

  {
    immediate: true,
  }
);

const unusedOnly =
  usePersistentRef("masterData.parties.unusedOnly", false);

const genericOnly =
  usePersistentRef("masterData.parties.genericOnly", false);

const hasFilters =
  computed(() =>
    query.value.trim() !== "" ||
    typeFilter.value !== null ||
    unusedOnly.value ||
    genericOnly.value
  );

function resetFilters() {
  query.value = "";
  typeFilter.value = null;
  unusedOnly.value = false;
  genericOnly.value = false;
}

const selectedId =
  ref<number | null>(null);

const typeLabels =
  computed(() =>
    new Map(
      props.data.partyTypes.map(type => [type.id, type.label])
    )
  );

function typeLabel(
  typeId: number
): string {
  return typeLabels.value.get(typeId) ?? `#${typeId}`;
}

const parties =
  computed(() =>
    props.data.parties.filter(isStandardParty)
  );

/* =========================
   Recherche
========================= */

const normalizedQuery =
  computed(() =>
    query.value.trim().toLowerCase()
  );

/* Casse et accents ignorés, comme utf8mb4_unicode_ci. */
function fold(
  text: string
): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/* Égalité MySQL (PAD SPACE) : espaces de fin ignorés. */
function foldEqual(
  text: string
): string {
  return fold(text.replace(/ +$/, ""));
}

/*
  Partie identifiée par le texte saisi, lu comme un libellé
  bancaire. aliases : alias reconnus (vide pour un nom).
  ambiguous : alias contenus de plusieurs parties.
*/
type BankTextMatch =
  | { party: Party; aliases: string[]; by: "alias" | "name" | "contained" }
  | { ambiguous: true };

const bankTextMatch =
  computed<BankTextMatch | null>(() => {
    const text =
      query.value.trim();

    if (!text) {
      return null;
    }

    /* Toutes les parties d'identifiant positif, comme le Mac. */
    const candidates =
      props.data.parties.filter(party => party.id > 0);

    const equal =
      foldEqual(text);

    for (const party of candidates) {
      const alias =
        party.aliases.find(other => foldEqual(other) === equal);

      if (alias !== undefined) {
        return { party, aliases: [alias], by: "alias" };
      }
    }

    const named =
      candidates.find(party => foldEqual(party.label) === equal);

    if (named) {
      return { party: named, aliases: [], by: "name" };
    }

    const folded =
      fold(query.value);

    const found =
      new Map<Party, string[]>();

    for (const party of candidates) {
      const aliases =
        party.aliases.filter(
          alias =>
            alias.length >= CONTAINED_ALIAS_MIN_LENGTH &&
            folded.includes(fold(alias))
        );

      if (aliases.length) {
        found.set(party, aliases);
      }
    }

    if (found.size > 1) {
      return { ambiguous: true };
    }

    const [match] =
      found;

    return match
      ? { party: match[0], aliases: match[1], by: "contained" }
      : null;
  });

/* Partie identifiée (ni ambiguïté ni absence). */
const bankTextParty =
  computed(() => {
    const match =
      bankTextMatch.value;

    return match && "party" in match
      ? match
      : null;
  });

const filteredParties =
  computed(() => {
    const text =
      normalizedQuery.value;

    const matchId =
      bankTextParty.value?.party.id;

    return parties.value.filter(
      party =>
        (typeFilter.value === null ||
          party.typeId === typeFilter.value) &&
        (!unusedOnly.value || !isPartyUsed(party)) &&
        (!genericOnly.value || party.generic) &&
        (!text ||
          party.id === matchId ||
          party.label.toLowerCase().includes(text) ||
          party.aliases.some(
            alias => alias.toLowerCase().includes(text)
          ))
    );
  });

/*
  Partie choisie absente de la liste filtrée : la première.
*/
watch(
  filteredParties,

  list => {
    if (!list.some(party => party.id === selectedId.value)) {
      selectedId.value =
        list[0]?.id ?? null;
    }
  },

  {
    immediate: true,
  }
);

const selected =
  computed(() =>
    parties.value.find(
      party => party.id === selectedId.value
    ) ?? null
  );

/* =========================
   Fiche

   undefined : fermée ; null : nouvelle partie.
========================= */

const sheetParty =
  ref<Party | null | undefined>(undefined);

/* =========================
   Affichage
========================= */

/*
  Espaces de début et de fin rendus visibles : ils font
  partie de l'alias.
*/
function showAlias(
  alias: string
): string {
  return alias
    .replace(/^ +/, spaces => "␣".repeat(spaces.length))
    .replace(/ +$/, spaces => "␣".repeat(spaces.length));
}

function plural(
  count: number,
  word: string
): string {
  return `${formatInteger(count)} ${word}${count === 1 ? "" : "s"}`;
}

const usageText =
  computed(() => {
    const usage =
      selected.value?.usage;

    if (!usage) {
      return "";
    }

    return [
      plural(usage.movements, "movement"),
      plural(usage.allocations, "allocation"),
      plural(usage.rules, "rule"),
      plural(usage.archives, "archive"),
      plural(usage.banks, "bank"),
    ].join(" · ");
  });
</script>

<template>
  <div class="parties-section">
    <!-- Parties -->

    <section class="panel">
      <header class="panel-header">
        <slot name="title" />

        <span class="panel-actions">
          <span class="count">
            {{ formatInteger(filteredParties.length) }} / {{ formatInteger(parties.length) }}
          </span>

          <PillButton @click="sheetParty = null">
            + Party
          </PillButton>
        </span>
      </header>

      <div class="search-line">
        <input
          v-model="query"
          type="search"
          class="search-input"
          placeholder="Name, alias or bank text"
          autocomplete="off"
          spellcheck="false"
        />

        <PillButton
          v-if="hasFilters"
          @click="resetFilters"
        >
          Reset
        </PillButton>
      </div>

      <div class="filter-line">
        <PillButton
          :active="unusedOnly"
          @click="unusedOnly = !unusedOnly"
        >
          Unused only
        </PillButton>

        <PillButton
          :active="genericOnly"
          @click="genericOnly = !genericOnly"
        >
          Generic only
        </PillButton>
      </div>

      <ChipSelector
        v-model="typeFilter"
        label="Type"
        :items="typeItems"
        :bottom-spacing="8"
      />

      <button
        v-if="bankTextParty"
        type="button"
        class="bank-match"
        @click="selectedId = bankTextParty.party.id"
      >
        <template v-if="bankTextParty.by === 'name'">
          Bank text equals the name
        </template>

        <template v-else>
          Bank text {{ bankTextParty.by === "alias" ? "equals" : "contains" }}
          <code
            v-for="alias in bankTextParty.aliases"
            :key="alias"
          >{{ showAlias(alias) }}</code>
        </template>

        → <strong>{{ bankTextParty.party.label }}</strong>
      </button>

      <p
        v-else-if="bankTextMatch"
        class="bank-match ambiguous"
      >
        Bank text contains aliases of several parties: no party identified.
      </p>

      <p
        v-if="!filteredParties.length"
        class="empty"
      >
        No party found.
      </p>

      <ul
        v-else
        class="item-list"
      >
        <li
          v-for="party in filteredParties"
          :key="party.id"
        >
          <button
            type="button"
            class="item-row"
            :class="{ selected: party.id === selectedId }"
            @click="selectedId = party.id"
          >
            <span class="item-label">{{ party.label }}</span>

            <span class="item-meta">
              <StatusPill v-if="party.generic">
                Generic
              </StatusPill>

              <StatusPill
                v-if="!isPartyUsed(party)"
                dashed
              >
                Unused
              </StatusPill>

              <span class="item-type">{{ typeLabel(party.typeId) }}</span>

              <span
                class="item-count"
                :title="`${party.aliases.length} aliases`"
              >
                {{ party.aliases.length || "" }}
              </span>
            </span>
          </button>
        </li>
      </ul>
    </section>

    <!-- Detail -->

    <section class="panel detail">
      <p
        v-if="!selected"
        class="empty"
      >
        Select a party.
      </p>

      <template v-else>
        <header class="panel-header">
          <h2>{{ selected.label }}</h2>

          <span class="panel-actions">
            <StatusPill v-if="selected.generic">
              Generic
            </StatusPill>

            <StatusPill
              v-if="!isPartyUsed(selected)"
              dashed
            >
              Unused
            </StatusPill>

            <PillButton @click="sheetParty = selected">
              Edit
            </PillButton>
          </span>
        </header>

        <dl class="facts">
          <dt>Type</dt>
          <dd>{{ typeLabel(selected.typeId) }}</dd>

          <dt>ID</dt>
          <dd>{{ selected.id }}</dd>

          <dt>Used by</dt>
          <dd>{{ usageText }}</dd>
        </dl>

        <h3>Aliases</h3>

        <p
          v-if="!selected.aliases.length"
          class="empty"
        >
          No alias.
        </p>

        <ul
          v-else
          class="alias-list"
        >
          <li
            v-for="alias in selected.aliases"
            :key="alias"
            class="alias"
            :class="{ matched: selected.id === bankTextParty?.party.id && bankTextParty.aliases.includes(alias) }"
          >
            {{ showAlias(alias) }}
          </li>
        </ul>
      </template>
    </section>

    <PartySheet
      v-if="sheetParty !== undefined"
      :party="sheetParty"
      :data="data"
      :default-type-id="typeFilter ?? undefined"
      @close="sheetParty = undefined"
    />
  </div>
</template>

<style scoped>
.parties-section {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: start;
  gap: 1.25rem;
}

@media (max-width: 760px) {
  .parties-section {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* =========================
   Panels
========================= */

.panel {
  min-width: 0;
  padding: 12px 14px;

  border: 1px solid var(--border);
  border-radius: 12px;

  background: var(--surface);
}

/* Le détail reste visible pendant le défilement de la liste. */
.panel.detail {
  position: sticky;
  top: calc(1rem + var(--env-banner-height));
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;

  min-height: 32px;
  margin-bottom: 0.5rem;
}

.panel-actions {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.panel-header h2 {
  margin: 0;

  font-size: var(--font-size-lg);
}

h3 {
  margin: 1rem 0 0.5rem;

  color: var(--text-soft);
  font-size: var(--font-size-sm);
  font-weight: 700;
}

.count {
  color: var(--text-soft);
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
}

.empty {
  margin: 0.5rem 0;

  color: var(--text-soft);
  font-size: var(--font-size-sm);
}

/* =========================
   Search
========================= */

.search-line {
  display: flex;
  align-items: center;
  gap: 0.5rem;

  margin-bottom: 0.5rem;
}

.search-input {
  flex: 0 1 20rem;
  min-width: 0;
  box-sizing: border-box;

  padding: 6px 10px;

  border: 1px solid var(--input-border);
  border-radius: 8px;

  font-size: var(--font-size-sm);
}

.filter-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;

  margin-bottom: 0.5rem;
}

.bank-match {
  display: block;

  width: 100%;
  margin-bottom: 0.5rem;
  padding: 6px 10px;

  border: 1px dashed var(--border-strong);
  border-radius: 8px;

  background: var(--bg-soft);
  color: var(--text);
  font: inherit;
  font-size: var(--font-size-sm);
  text-align: left;

  cursor: pointer;
}

.bank-match code {
  font-family: ui-monospace, Menlo, monospace;
}

.bank-match code + code {
  margin-left: 0.4rem;
}

.bank-match.ambiguous {
  color: var(--text-soft);
  cursor: default;
}

/* =========================
   Rows
========================= */

.item-list {
  max-height: 65vh;
  margin: 0;
  padding: 0;
  overflow-y: auto;

  list-style: none;
}

.item-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;

  width: 100%;
  min-height: 36px;
  padding: 4px 10px;

  border: none;
  border-radius: 8px;

  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;

  cursor: pointer;
}

.item-row:hover {
  background: var(--bg-soft);
}

.item-row.selected {
  background: var(--primary-soft);
}

.item-label {
  min-width: 0;

  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-meta {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  gap: 0.5rem;
}

.item-type {
  max-width: 9rem;

  overflow: hidden;
  color: var(--text-soft);
  font-size: var(--font-size-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-count {
  min-width: 1.5rem;

  color: var(--text-soft);
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

/* =========================
   Detail
========================= */

.facts {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 6px 1rem;

  margin: 0;

  font-size: var(--font-size-sm);
}

.facts dt {
  color: var(--text-soft);
  font-weight: 600;
}

.facts dd {
  margin: 0;
}

.alias-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;

  max-height: 50vh;
  margin: 0;
  padding: 0;
  overflow-y: auto;

  list-style: none;
}

.alias {
  padding: 3px 8px;

  border: 1px solid var(--chip-border);
  border-radius: 999px;

  background: var(--chip-bg);
  font-family: ui-monospace, Menlo, monospace;
  font-size: var(--font-size-xs);
  white-space: pre;
}

.alias.matched {
  border-color: var(--chip-active-border);

  background: var(--chip-active-bg);
}
</style>
