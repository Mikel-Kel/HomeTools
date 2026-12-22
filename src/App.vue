<script setup lang="ts">
import { computed, watchEffect } from "vue";
import { useRoute } from "vue-router";
import AppNavRail from "@/components/AppNavRail.vue";
import AppDialog from "@/components/ui/AppDialog.vue";
import AppUnavailable from "@/components/AppUnavailable.vue";
import ArchiveDocumentWindow from "@/components/archive/ArchiveDocumentWindow.vue";
import {
  environment,
  environmentBlock,
  environmentReady,
  isVisitingEnvironment,
} from "@/services/environment/environmentState";

const route = useRoute();

/* Hauteur du bandeau de visite (--env-banner-height, theme.css). */
watchEffect(() => {
  document.documentElement.classList.toggle(
    "visiting-environment",
    isVisitingEnvironment()
  );
});

/*
  Les pages ne sont montées qu'une fois l'environnement
  connu (/api/whoami) et le stockage du navigateur
  préparé (main.ts) : aucune ne lit le stockage avant.
*/
const environmentKnown = computed(() =>
  environmentReady.value
);

/*
  Barre de navigation sur toutes les pages, sauf l'accueil
  (qui a son menu) et le choix du dossier local.
*/
const showNavRail = computed(() =>
  environmentKnown.value &&
  route.name !== undefined &&
  route.name !== "home" &&
  route.name !== "selectFolder"
);
</script>

<template>
  <AppNavRail v-if="showNavRail" />

  <div
    class="app-content"
    :class="{ 'with-nav-rail': showNavRail }"
  >
    <router-view v-if="environmentKnown" />

    <p
      v-else-if="!environmentBlock"
      class="connecting"
    >
      Connecting…
    </p>
  </div>

  <!-- Visite d'un autre environnement : toujours visible, fiches et dialogues compris. -->
  <div
    v-if="isVisitingEnvironment()"
    class="env-banner"
  >
    Environment: {{ environment?.label }}
  </div>

  <!-- Document d'archives ouvert sur Mac : fenêtre flottante, au-dessus des pages. -->
  <ArchiveDocumentWindow v-if="environmentKnown" />

  <AppUnavailable />

  <AppDialog />
</template>

<style scoped>
.app-content {
  padding-top: var(--env-banner-height);
}

.app-content.with-nav-rail {
  margin-left: var(--nav-rail-width);
}

.env-banner {
  position: fixed;
  top: 0;
  right: 0;
  left: 0;
  z-index: 4000;

  display: flex;
  align-items: center;
  justify-content: center;

  height: var(--env-banner-height);

  /* Texte sombre dans les deux thèmes : lisible sur --warning. */
  background: var(--warning);
  color: #1c1300;

  font-size: var(--font-size-sm);
  font-weight: 700;
  pointer-events: none;
}

.connecting {
  margin: 0;
  padding: 2rem 16px;

  color: var(--text-soft);
  text-align: center;
}
</style>
