<script setup lang="ts">
import PillButton from "@/components/ui/PillButton.vue";

/* =========================
   Panneau de filtres

   Présentation standard des filtres d'une page : en-tête
   « Filters » cliquable (ouvre ou ferme le panneau), Reset
   à sa droite quand il est ouvert ; corps : les filtres de
   la page.

   v-model:open : panneau ouvert (état gardé par la page,
   usePersistentRef) ; reset : clic sur Reset.

   Slots :
   - default : filtres ;
   - header : options calées à droite de l'en-tête (le clic
     n'atteint pas l'en-tête).
========================= */

const open =
  defineModel<boolean>("open", { required: true });

const emit =
  defineEmits<{
    reset: [];
  }>();
</script>

<template>
  <section class="filters-panel">
    <header
      class="filters-header"
      @click="open = !open"
    >
      <span class="arrow">
        {{ open ? "▼" : "►" }}
      </span>

      <h2>Filters</h2>

      <PillButton
        v-if="open"
        @click.stop="emit('reset')"
      >
        Reset
      </PillButton>

      <span
        v-if="$slots.header"
        class="header-options"
        @click.stop
      >
        <slot name="header" />
      </span>
    </header>

    <div
      v-if="open"
      class="filters-body"
    >
      <slot />
    </div>
  </section>
</template>

<style scoped>
.filters-panel {
  font-size: var(--font-size-sm);
  background: var(--bg);
}

.filters-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;

  padding: 0.5rem;

  cursor: pointer;
}

.filters-header h2 {
  margin: 0;

  color: var(--text-soft);
  font-size: var(--font-size-sm);
  font-weight: 600;
}

/* Options d'affichage, calées à droite de l'en-tête. */
.header-options {
  margin-left: auto;

  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
}

.filters-body {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;

  padding: 0.5rem 0.5rem 0.75rem;
}
</style>
