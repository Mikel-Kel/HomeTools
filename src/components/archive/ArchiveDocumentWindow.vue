<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import {
  canOpenInPreview,
  closeDocumentWindow,
  documentWindow,
  openInPreview,
  showInDocumentWindow,
} from "@/services/archive/archiveDocumentOpen";

/* =========================
   Fenêtre flottante d'un document d'archives (Mac)

   Affiche documentWindow (archiveDocumentOpen.ts) par le
   lecteur PDF du navigateur, par-dessus la page : HomeTools
   reste au premier plan, sans Aperçu ni autre fenêtre
   (choix de Michel du 2026-12-22). Déplacée par sa barre
   de titre, agrandie par son coin ; position et taille
   gardées jusqu'au rechargement de l'app. Fermée par ✕ ou
   Échap. « Preview » ouvre le document dans Aperçu (Mac
   serveur seulement).
========================= */

type Frame = {
  left: number;
  top: number;
  width: number;
  height: number;
};

const MARGIN = 16;
const MIN_WIDTH = 360;
const MIN_HEIGHT = 240;

/* Gardée d'une ouverture à l'autre, jusqu'au rechargement. */
let lastFrame: Frame | null = null;

const frame = ref<Frame>(defaultFrame());
const dragging = ref(false);
const previewMessage = ref<string | null>(null);

const state = computed(() => documentWindow.value);

const title = computed(() => {
  const name = state.value?.physicalName ?? "";
  return name.split("/").pop() ?? name;
});

/* Page entière à la largeur de la fenêtre (lecteur de Chrome). */
const frameSrc = computed(() =>
  state.value?.url ? `${state.value.url}#view=FitH` : null
);

const previewAvailable = computed(() => canOpenInPreview());

function bannerHeight(): number {
  return parseFloat(
    getComputedStyle(document.documentElement)
      .getPropertyValue("--env-banner-height")
  ) || 0;
}

/* Moitié droite de la fenêtre du navigateur, sous le bandeau éventuel. */
function defaultFrame(): Frame {
  const top = bannerHeight() + MARGIN;
  const width = Math.max(MIN_WIDTH, Math.round(window.innerWidth / 2) - MARGIN);

  return {
    left: Math.max(MARGIN, window.innerWidth - width - MARGIN),
    top,
    width,
    height: Math.max(MIN_HEIGHT, window.innerHeight - top - MARGIN),
  };
}

/* Toujours une partie de la barre de titre dans la fenêtre du navigateur. */
function clamp(value: Frame): Frame {
  const top = bannerHeight();

  return {
    ...value,
    left: Math.min(Math.max(value.left, MARGIN - value.width + 120), window.innerWidth - 120),
    top: Math.min(Math.max(value.top, top), window.innerHeight - 40),
  };
}

const frameStyle = computed(() => ({
  left: `${frame.value.left}px`,
  top: `${frame.value.top}px`,
  width: `${frame.value.width}px`,
  height: `${frame.value.height}px`,
}));

watch(
  () => state.value !== null,
  open => {
    if (open) {
      frame.value = clamp(lastFrame ?? defaultFrame());
      previewMessage.value = null;
    }
  },
  { immediate: true }
);

watch(
  () => state.value?.physicalName,
  () => {
    previewMessage.value = null;
  }
);

/* =========================
   Déplacement
========================= */

let dragStart: { x: number; y: number; left: number; top: number } | null = null;

function startDrag(event: PointerEvent) {
  if ((event.target as HTMLElement).closest("button")) {
    return;
  }

  dragStart = {
    x: event.clientX,
    y: event.clientY,
    left: frame.value.left,
    top: frame.value.top,
  };
  dragging.value = true;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function moveDrag(event: PointerEvent) {
  if (!dragStart) {
    return;
  }

  frame.value = clamp({
    ...frame.value,
    left: dragStart.left + event.clientX - dragStart.x,
    top: dragStart.top + event.clientY - dragStart.y,
  });
}

function endDrag() {
  if (!dragStart) {
    return;
  }

  dragStart = null;
  dragging.value = false;
  lastFrame = { ...frame.value };
}

/* =========================
   Taille (coin bas droit)
========================= */

let resizeStart: { x: number; y: number; width: number; height: number } | null = null;

function startResize(event: PointerEvent) {
  resizeStart = {
    x: event.clientX,
    y: event.clientY,
    width: frame.value.width,
    height: frame.value.height,
  };
  dragging.value = true;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function moveResize(event: PointerEvent) {
  if (!resizeStart) {
    return;
  }

  frame.value = {
    ...frame.value,
    width: Math.max(MIN_WIDTH, resizeStart.width + event.clientX - resizeStart.x),
    height: Math.max(MIN_HEIGHT, resizeStart.height + event.clientY - resizeStart.y),
  };
}

function endResize() {
  if (!resizeStart) {
    return;
  }

  resizeStart = null;
  dragging.value = false;
  lastFrame = { ...frame.value };
}

/* =========================
   Actions
========================= */

async function openPreview() {
  const physicalName = state.value?.physicalName;

  if (!physicalName) {
    return;
  }

  previewMessage.value =
    (await openInPreview(physicalName))
      ? null
      : "Preview could not open this document.";
}

function retry() {
  const physicalName = state.value?.physicalName;

  if (physicalName) {
    void showInDocumentWindow(physicalName);
  }
}

/* Échap ferme, sauf pendant une saisie ou un dialogue ouvert. */
function onKeydown(event: KeyboardEvent) {
  if (event.key !== "Escape" || !state.value) {
    return;
  }

  const target = event.target as HTMLElement | null;

  if (
    target?.closest("input, textarea, select, [contenteditable], dialog")
  ) {
    return;
  }

  closeDocumentWindow();
}

/* Fenêtre du navigateur réduite : la fenêtre reste atteignable. */
function onResize() {
  if (state.value) {
    frame.value = clamp(frame.value);
  }
}

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("resize", onResize);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  window.removeEventListener("resize", onResize);
});
</script>

<template>
  <section
    v-if="state"
    class="document-window"
    :class="{ dragging }"
    :style="frameStyle"
    role="dialog"
    :aria-label="title"
  >
    <header
      class="title-bar"
      @pointerdown="startDrag"
      @pointermove="moveDrag"
      @pointerup="endDrag"
      @pointercancel="endDrag"
    >
      <span class="title" :title="state.physicalName">
        {{ title }}
      </span>

      <span v-if="previewMessage" class="preview-message">
        {{ previewMessage }}
      </span>

      <button
        v-if="previewAvailable"
        type="button"
        class="title-button"
        title="Open in Preview"
        @click="openPreview"
      >
        Preview
      </button>

      <button
        type="button"
        class="title-button close"
        title="Close (Esc)"
        aria-label="Close"
        @click="closeDocumentWindow"
      >
        ✕
      </button>
    </header>

    <div class="body">
      <iframe
        v-if="frameSrc"
        :src="frameSrc"
        class="document-frame"
        :title="title"
      ></iframe>

      <div v-else-if="state.error" class="message error">
        {{ state.error }}
        <button type="button" class="title-button" @click="retry">Retry</button>
      </div>

      <div v-else class="message">
        Loading document…
      </div>
    </div>

    <div
      class="resize-handle"
      title="Resize"
      @pointerdown="startResize"
      @pointermove="moveResize"
      @pointerup="endResize"
      @pointercancel="endResize"
    ></div>
  </section>
</template>

<style scoped>
.document-window {
  position: fixed;
  z-index: 1500;

  display: flex;
  flex-direction: column;

  overflow: hidden;

  background: var(--surface-1);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  box-shadow: var(--shadow-lg);
}

.title-bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;

  padding: 0.35rem 0.5rem 0.35rem 0.75rem;

  background: var(--surface-3);
  border-bottom: 1px solid var(--border);

  cursor: grab;
  user-select: none;
  touch-action: none;
}

.dragging .title-bar {
  cursor: grabbing;
}

.title {
  flex: 1;
  min-width: 0;

  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text);
}

.preview-message {
  font-size: var(--font-size-xs);
  color: var(--negative);
}

.title-button {
  flex: none;

  padding: 0.2rem 0.6rem;

  background: var(--btn-secondary-bg);
  color: var(--btn-secondary-text);
  border: 1px solid var(--border);
  border-radius: 6px;

  font-size: var(--font-size-sm);
  cursor: pointer;
}

.title-button:hover {
  border-color: var(--border-strong);
}

.title-button.close {
  padding: 0.2rem 0.5rem;
}

.body {
  position: relative;
  flex: 1;
  min-height: 0;
}

.document-frame {
  display: block;

  width: 100%;
  height: 100%;

  border: 0;
  background: var(--surface-0);
}

/* Le lecteur PDF ne capte pas le pointeur pendant un déplacement. */
.dragging .document-frame {
  pointer-events: none;
}

.message {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;

  height: 100%;
  padding: 1rem;

  color: var(--text-soft);
  text-align: center;
}

.message.error {
  color: var(--negative);
}

.resize-handle {
  position: absolute;
  right: 0;
  bottom: 0;

  width: 18px;
  height: 18px;

  cursor: nwse-resize;
  touch-action: none;

  background:
    linear-gradient(
      135deg,
      transparent 50%,
      var(--border-strong) 50%,
      var(--border-strong) 60%,
      transparent 60%,
      transparent 70%,
      var(--border-strong) 70%,
      var(--border-strong) 80%,
      transparent 80%
    );
}
</style>
