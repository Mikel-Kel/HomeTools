<script setup lang="ts">
import { computed } from "vue";
import { useRouter, useRoute } from "vue-router";
import AppIcon from "@/components/AppIcon.vue";

const router = useRouter();
const route = useRoute();

const props = defineProps<{
  disabled?: boolean;

  /*
    Retour propre à la vue (sous-vue sans route, ex. détail
    d'une position du Portfolio) : affiche la flèche quel que
    soit le niveau de la route, à la place de l'historique.
  */
  back?: () => void;
}>();

/*
  Flèche retour sur toutes les pages sauf l'accueil :
  - niveau 2 (page ouverte depuis une autre) : page précédente ;
  - niveau 1 (pages du menu) : retour à l'accueil (Summary),
    par l'historique si l'on en vient, sinon en l'ouvrant.
*/
function goBack() {
  if (props.disabled) return;

  if (props.back) {
    props.back();
    return;
  }

  if (level >= 2) {
    router.back();
    return;
  }

  const home =
    router.resolve({ name: "home" }).fullPath;

  if (window.history.state?.back === home) {
    router.back();
  } else {
    router.push({ name: "home" });
  }
}

const level = (route.meta.level as number) ?? 0;
const showBack = computed(() => level >= 1 || !!props.back);
</script>

<template>
  <div class="nav-buttons">
    <button
      v-if="showBack"
      class="nav-btn"
      @click="goBack"
      :disabled="disabled"
      title="Back"
    >
      <AppIcon name="back" :size="32" />
    </button>

  </div>
</template>

<style scoped>
.nav-buttons {
  display: flex;
  align-items: center;
  gap: 6px;
}

.nav-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;

  padding: 6px;
  border-radius: 8px;
  border: none;
  background: none;
  color: var(--text); /* 🔥 important */

  cursor: pointer;

  transition: all 0.15s ease; /* 🔥 UX fluide */
}

/* hover */
.nav-btn:hover {
  background: var(--primary-soft); /* 🔥 FIX */
  color: var(--primary);
}

/* active (tap iPad) */
.nav-btn:active {
  transform: scale(0.95);
}

/* disabled */
.nav-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  pointer-events: none;
}
</style>