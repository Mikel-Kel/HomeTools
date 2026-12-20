<script setup lang="ts">
import {
  computed,
  onMounted,
  ref,
} from "vue";

import { usePersistentRef } from "@/composables/usePersistentRef";

/* =========================
   Device detection
========================= */

import {
  detectDevice,
} from "@/utils/deviceDetection";

const device =
  detectDevice();

/* =========================
   Storage access
========================= */

import {
  useStorageAccess,
} from "@/composables/useStorageAccess";

/* Libellé de l'environnement, affiché avec l'état du stockage. */
import {
  environment,
  hasCapability,
} from "@/services/environment/environmentState";

const {
  backend,
  storageReady,
  storageUnavailableMessage,
  ensureStorageReady,
} = useStorageAccess();

const uiStorageStatus =
  computed(() =>
    storageReady.value
      ? "connected"
      : "disconnected"
  );

const storageStatusLabel =
  computed(() => {
    if (!storageReady.value) {
      return (
        storageUnavailableMessage.value ||
        `HomeTools not available (${device})`
      );
    }

    /* Nom de l'environnement (whoami) : « HomeTools ready (cloud) ». */
    const name =
      environment.value?.label || "HomeTools";

    switch (backend.value) {
      case "LOCAL_DRIVE":
        return `${name} ready (local)`;

      case "OBJECT_STORAGE":
        return `${name} ready (cloud)`;

      default:
        return `${name} ready`;
    }
  });

/* =========================
   Bootstrap
========================= */

import {
  useAppBootstrap,
} from "@/composables/useAppBootstrap";

const {
  loadSettings,
} = useAppBootstrap();

/* =========================
   Data access
========================= */

import {
  useRemoteJson,
} from "@/composables/useRemoteJson";

import {
  useHousekeepingHealth,
} from "@/composables/useHousekeepingHealth";

import {
  navigationItems,
} from "@/config/navigation";

import {
  APP_PARAMETERS_FILE,
  APP_PARAMETERS_FOLDER,
  HOME_SUMMARY_FILE,
  HOME_SUMMARY_FOLDER,
  readHomeSummary,
  readSecurityParameters,
} from "@/contracts/home";

/* =========================
   Theme
========================= */

import {
  useTheme,
} from "@/composables/useTheme";

const {
  toggle,
  theme,
} = useTheme();

/* =========================
   Components
========================= */

import AppTitle from "@/components/AppTitle.vue";
import AppIcon from "@/components/AppIcon.vue";
import HomeIndicators from "@/components/home/HomeIndicators.vue";
import HomeMarkets from "@/components/home/HomeMarkets.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import type { SecuritySummary } from "@/components/home/homeMarkets";

/* =========================
   App version
========================= */

const appVersion =
  __APP_VERSION__;

/* =========================
   Data

   Contrat des fichiers : src/contracts/home.ts. Les trois
   fichiers sont relus dès qu’ils changent sur le stockage.
========================= */

const summary =
  useRemoteJson({
    folder:
      HOME_SUMMARY_FOLDER,

    file:
      HOME_SUMMARY_FILE,

    read:
      readHomeSummary,

    optional:
      true,
  });

const securityParameters =
  useRemoteJson({
    folder:
      APP_PARAMETERS_FOLDER,

    file:
      APP_PARAMETERS_FILE,

    read:
      readSecurityParameters,
  });

/*
  Pastille d'état du menu Housekeeping (messages du jour).
*/
const {
  health: housekeepingHealth,
  title: housekeepingHealthTitle,
} = useHousekeepingHealth();

const markets =
  computed(() =>
    summary.data.value?.indices ?? []
  );

const fxRates =
  computed(() =>
    summary.data.value?.fx ?? []
  );

/*
  Les titres suivent l’ordre de securities.list
  (AppParameters.json) ; un titre désactivé, ou sans cours
  dans homeSummary.json, n’est pas affiché.
*/
const securities =
  computed<SecuritySummary[]>(() => {
    const quotes =
      new Map(
        (summary.data.value?.securities ?? []).map(
          quote => [
            quote.code,
            quote,
          ]
        )
      );

    return (securityParameters.data.value ?? [])
      .map(
        (parameter): SecuritySummary | null => {
          const quote =
            quotes.get(
              parameter.code
            );

          if (
            !quote ||
            quote.value === null
          ) {
            return null;
          }

          return {
            ...quote,
            value: quote.value,
            description: parameter.description,
            isin: parameter.isin,
            currency: parameter.currency,
          };
        }
      )
      .filter(
        (security): security is SecuritySummary =>
          security !== null
      );
  });

/* =========================
   Status
========================= */

const bootstrapping =
  ref(false);

const bootstrapError =
  ref<string | null>(null);

const loading =
  computed(() =>
    bootstrapping.value ||
    summary.loading.value
  );

const loadError =
  computed(() =>
    bootstrapError.value ??
    summary.error.value ??
    securityParameters.error.value
  );

/* =========================
   Initialization
========================= */

/*
  Connexion au stockage et référentiels communs ; les
  fichiers de la page se chargent dès que le stockage est
  prêt.
*/
async function initializeHome() {
  if (bootstrapping.value) {
    return;
  }

  bootstrapping.value = true;
  bootstrapError.value = null;

  try {
    const ready =
      await ensureStorageReady();

    if (!ready) {
      return;
    }

    await loadSettings();

  } catch (err) {
    bootstrapError.value =
      err instanceof Error
        ? err.message
        : String(err);

  } finally {
    bootstrapping.value = false;
  }
}

onMounted(async () => {
  await initializeHome();
});

/* =========================
   Présentation de l'accueil

   Trois colonnes (choix de Michel) : menu, liste « Attention »,
   puis le détail en onglets : Markets par défaut, Finance
   (soldes, suivi), Home (véhicules, cave). Sans la capacité
   portfolio, pas d'onglet Markets : Finance par défaut.
========================= */

type HomeTab = "markets" | "finance" | "home";

const marketsShown =
  hasCapability("portfolio");

const tabOptions: { value: HomeTab; label: string }[] = [
  ...(marketsShown
    ? [{ value: "markets" as const, label: "Markets" }]
    : []),
  { value: "finance", label: "Finance" },
  { value: "home", label: "Home" },
];

const tab =
  usePersistentRef<HomeTab>(
    "home.tab",
    marketsShown ? "markets" : "finance"
  );

/* Onglet gardé d'avant le retrait de la capacité. */
if (!marketsShown && tab.value === "markets") {
  tab.value = "finance";
}
</script>

<template>
  <div class="homepage">
    <!-- =========================
         Header
    ========================== -->

    <div class="home-header">
      <div class="title-block">
        <AppTitle
          text="Welcome"
          icon="home"
          :icon-size="64"
        />

        <div
          class="storage-status"
          :class="uiStorageStatus"
        >
          <span class="dot"></span>

          <span
            class="status-text"
            :title="environment?.device"
          >
            {{ storageStatusLabel }}
          </span>
        </div>
      </div>

      <div class="header-actions">
        <router-link
          to="/authentication"
          class="header-btn"
          title="Authentication"
          aria-label="Authentication"
        >
          <AppIcon
            name="locker"
            :size="24"
          />
        </router-link>

        <button
          type="button"
          class="header-btn"
          :title="theme === 'dark' ? 'Light mode' : 'Dark mode'"
          :aria-label="theme === 'dark' ? 'Light mode' : 'Dark mode'"
          @click="toggle"
        >
          <AppIcon
            :name="
              theme === 'dark'
                ? 'sun'
                : 'moon'
            "
            :size="24"
          />
        </button>
      </div>
    </div>

    <!-- =========================
         Storage status
    ========================== -->

    <div
      v-if="loading"
      class="home-message"
    >
      Loading HomeTools…
    </div>

    <div
      v-else-if="loadError"
      class="home-message error"
    >
      {{ loadError }}
    </div>

    <!-- =========================
         Content
    ========================== -->

    <div class="home-content">
      <!-- MENU -->

      <div class="home-left">
        <ul class="menu">
          <li
            v-for="item in navigationItems()"
            :key="item.path"
            :class="{ 'group-start': item.groupStart }"
          >
            <router-link
              :to="item.path"
              class="menu-item"
            >
              <AppIcon
                :name="item.icon"
                :size="32"
              />

              <span>
                {{ item.label }}
              </span>

              <span
                v-if="item.health && housekeepingHealth"
                class="status-dot menu-status-dot"
                :class="housekeepingHealth"
                :title="housekeepingHealthTitle"
                :aria-label="housekeepingHealthTitle"
              ></span>
            </router-link>
          </li>
        </ul>
      </div>

      <!--
        Onglets sur leur propre ligne de la grille : « Attention »
        commence à la hauteur de la première section des onglets.
      -->

      <div class="home-tabs">
        <SegmentedControl
          v-model="tab"
          :options="tabOptions"
        />
      </div>

      <!-- ATTENTION -->

      <div class="home-alerts">
        <HomeIndicators section="alerts" />
      </div>

      <!-- DÉTAIL -->

      <div class="home-details">

        <HomeMarkets
          v-if="tab === 'markets'"
          :markets="markets"
          :fx-rates="fxRates"
          :securities="securities"
        />

        <HomeIndicators
          v-else
          :section="tab"
        />
      </div>
    </div>

    <!-- =========================
         Version
    ========================== -->

    <div class="app-version">
      Version {{ appVersion }}
    </div>
  </div>
</template>

<style scoped>
.homepage {
  padding: 1rem;
  background: var(--bg);
  color: var(--text);
}

.home-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}

.title-block {
  display: flex;
  flex-direction: column;
}

/* =========================
   Storage status
========================= */

.storage-status {
  display: flex;
  align-items: center;
  gap: 8px;

  margin-left: 76px;
  margin-top: -40px;

  font-size: 0.85rem;
  color: var(--text-soft);
}

.storage-status .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.storage-status.connected .dot {
  background: var(--positive);
}

.storage-status.disconnected .dot {
  background: var(--negative);
}

.storage-status.connected {
  color: var(--positive);
}

.storage-status.disconnected {
  color: var(--negative);
}

/* =========================
   Title
========================= */

:deep(.app-title h1),
:deep(.app-title h2) {
  line-height: 1.1;
  margin-top: -0.6rem;
}

/* =========================
   Header actions
   (authentification, jour / nuit)
========================= */

.header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.header-btn {
  display: inline-flex;

  padding: 6px;

  border: 1px solid transparent;
  border-radius: 8px;

  background: transparent;

  cursor: pointer;
}

.header-btn:hover {
  background: var(--primary-soft);
}

/* =========================
   Messages
========================= */

.home-message {
  margin-top: 1rem;
  padding: 0.75rem 1rem;

  border: 1px solid var(--border);
  border-radius: 8px;

  background: var(--surface);
  color: var(--text-soft);
}

.home-message.error {
  color: var(--negative);
}

/* =========================
   Layout
========================= */

.home-content {
  display: grid;
  grid-template-columns: auto minmax(280px, 1fr) 520px;
  /* La hauteur du menu va à la ligne du contenu, pas à celle des onglets. */
  grid-template-rows: auto 1fr;
  gap: 16px 24px;

  margin-top: 1rem;

  align-items: start;
}

.home-left {
  grid-column: 1;
  grid-row: 1 / span 2;
}

.home-tabs {
  grid-column: 3;
  grid-row: 1;
}

.home-alerts {
  grid-column: 2;
  grid-row: 2;

  position: sticky;
  top: calc(1rem + var(--env-banner-height));
}

.home-details {
  grid-column: 3;
  grid-row: 2;

  margin-right: 60px;
}

/* =========================
   Menu
========================= */

.menu {
  margin-top: 1rem;
  padding: 0;

  list-style: none;
}

.menu li {
  margin-bottom: 0.8rem;
}

.menu li.group-start {
  margin-top: 2rem;
}

.menu-item {
  display: flex;
  align-items: center;
  gap: 16px;

  padding: 12px 20px;

  border-radius: 12px;

  text-decoration: none;
  color: var(--text);

  transition: all 0.15s ease;
}

.menu-item:hover {
  background: var(--primary-soft);
  color: var(--primary);
}

.menu-item span {
  font-size: 1.5rem;
  opacity: 0.9;
}

.menu-item.dev {
  opacity: 0.6;
}

/* =========================
   Status dot
========================= */

.status-dot {
  flex-shrink: 0;

  width: 8px;
  height: 8px;
  border-radius: 50%;
}

/*
  Pastille d’état du menu Housekeeping, juste après son
  libellé.
*/
.menu-status-dot {
  width: 12px;
  height: 12px;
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

/* =========================
   Version
========================= */

.app-version {
  margin-top: 2rem;

  text-align: center;

  font-size: 0.75rem;
  color: var(--text-muted);
}

/* =========================
   Responsive
========================= */

@media (max-width: 1100px) {
  .home-content {
    grid-template-columns: auto 1fr;
    grid-template-rows: auto auto 1fr;
  }

  .home-left {
    grid-row: 1 / span 3;
  }

  .home-alerts {
    grid-column: 2;
    grid-row: 1;

    position: static;
  }

  .home-tabs {
    grid-column: 2;
    grid-row: 2;
  }

  .home-details {
    grid-column: 2;
    grid-row: 3;

    margin-right: 0;
  }
}
</style>