<script setup lang="ts">
import {
  computed,
  ref,
  watch,
} from "vue";

import EditSheet from "@/components/masterData/EditSheet.vue";
import PillButton from "@/components/ui/PillButton.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

import { useEventRequest } from "@/composables/useEventRequest";

import {
  cardEventSuffix,
  MOBILE_EXPENSE_EVENT_TRIGRAM,
  MOBILE_EXPENSE_EVENT_VERSION,
  MOBILE_LABEL_MAX,
  normalizeColor,
  type BankingAccount,
  type BankingCard,
  type BankingCardSave,
} from "@/contracts/bankingCards";

import {
  toTracking,
  TRACKING_OPTIONS,
  type Tracking,
} from "@/components/masterData/tracking";

import { confirmDialog } from "@/services/dialog/appDialog";
import { deviceName } from "@/services/environment/environmentState";

import { waitingElsewhereMessage } from "@/services/events/requestMessages";

/* =========================
   Fiche carte bancaire (Master data › Cards)

   Compte, devise, libellé mobile, propriétaire et couleur
   d'une carte existante, par MOBILE_CARD_SAVED (../Backend/docs/mobile-expense-contract.md,
   § 3.4). Porteur et numéro servent à l'import : non
   modifiables. Le Mac reste juge : son refus est affiché tel
   quel.

   - Compte : seuls les comptes actifs se choisissent ; celui
     d'une ancienne carte reste affiché.
   - Devise : vide = devise du compte.
   - Libellé mobile : 30 caractères au plus, unique parmi les
     cartes du propriétaire choisi (les cartes sans
     propriétaire entre elles), sans tenir compte de la casse ;
     renseigné, il propose la carte sur l'iPhone et exige un
     compte ; vide, il la retire.
   - Propriétaire : « None » ou l'un des owners publiés ; la
     carte n'est proposée qu'aux iPhone de ce propriétaire.
     Un propriétaire retiré d'owners reste affiché et choisi
     tant qu'on ne le change pas (le Mac l'accepte inchangé) ;
     il n'est jamais proposé pour une autre carte.
   - Couleur : #RRGGBB ou « None » (null).
   - Suivi (contrat 0.10, § 3.5) : « Untracked » pour la carte
     d'un compte non suivi dans HomeTools ; le compte devient
     facultatif (devise de la carte, sinon CHF). Le Mac refuse
     le changement si la carte a des saisies : refus affiché
     tel quel.
   - TWINT (contrat 0.15, § 3.4) : carte de débit avec compte,
     propriétaire et libellé iPhone ; au plus une carte TWINT
     par compte et par propriétaire. Case désactivée sinon ;
     déjà cochée sur une carte qui ne l'est plus, elle bloque
     l'envoi jusqu'à ce qu'on la décoche. Le Mac refuse aussi
     de la décocher si la carte a des saisies TWINT.
   - « Close card » (contrat 0.14) : après confirmation, la
     carte est clôturée avec ses valeurs enregistrées, libellé
     iPhone retiré (le Mac refuse une carte clôturée proposée
     à l'iPhone) ; les modifications en cours sont ignorées.
     Elle disparaît de la liste ; réouverture en SQL.
========================= */

const props = defineProps<{
  card: BankingCard;

  /* Toutes les cartes, pour le contrôle des doublons. */
  cards: BankingCard[];

  accounts: BankingAccount[];

  /* Propriétaires des appareils de l'environnement. */
  owners: string[];

  /* Devises acceptées par le Mac. */
  currencies: string[];
}>();

const emit = defineEmits<{
  close: [];
}>();

const NO_ANSWER_DELAY_MS =
  2 * 60 * 1000;

/* Valeur du sélecteur tant qu'aucune couleur n'est choisie. */
const PICKER_DEFAULT =
  "#808080";

const original = {
  accountId: props.card.accountId,
  currency: props.card.currency,
  mobileLabel: props.card.mobileLabel ?? "",
  mobileOwner: props.card.mobileOwner,
  mobileColor: props.card.mobileColor,
  mobileTracked: props.card.mobileTracked,
  mobileTwint: props.card.mobileTwint,
};

const accountId =
  ref<number | null>(original.accountId);

const currency =
  ref<string | null>(original.currency);

const mobileLabel =
  ref(original.mobileLabel);

const mobileOwner =
  ref<string | null>(original.mobileOwner);

const mobileColor =
  ref<string | null>(original.mobileColor);

const mobileTracked =
  ref(original.mobileTracked);

const mobileTwint =
  ref(original.mobileTwint);

const tracking =
  computed<Tracking>({
    get: () => toTracking(mobileTracked.value),
    set: value => { mobileTracked.value = value === "tracked"; },
  });

/* Le sélecteur natif rend des minuscules : rangé en majuscules. */
function pickColor(
  event: Event
) {
  mobileColor.value =
    normalizeColor((event.target as HTMLInputElement).value);
}

/* Propriétaire actuel retiré d'owners : gardé dans la liste, marqué. */
const removedOwner =
  original.mobileOwner && !props.owners.includes(original.mobileOwner)
    ? original.mobileOwner
    : null;

const trimmedLabel =
  computed(() =>
    mobileLabel.value.trim().replace(/\s+/g, " ")
  );

/* Comptes actifs, plus le compte actuel s'il ne l'est plus. */
const accountOptions =
  computed(() =>
    props.accounts.filter(
      account =>
        account.active ||
        account.accountId === original.accountId
    )
  );

const selectedAccount =
  computed(() =>
    props.accounts.find(account => account.accountId === accountId.value) ?? null
  );

/* TWINT : carte de débit avec compte, propriétaire et libellé iPhone. */
const twintEligible =
  computed(() =>
    selectedAccount.value?.kind === "debit" &&
    mobileOwner.value !== null &&
    trimmedLabel.value !== ""
  );

/* Autre carte TWINT du même compte et du même propriétaire. */
const twintConflict =
  computed(() =>
    props.cards.find(
      other =>
        other.cardId !== props.card.cardId &&
        other.mobileTwint &&
        other.accountId === accountId.value &&
        other.mobileOwner === mobileOwner.value
    ) ?? null
  );

const twintConflictMessage =
  computed(() =>
    twintConflict.value
      ? `${mobileOwner.value} already has TWINT on account ${selectedAccount.value?.label ?? accountId.value} (${twintConflict.value.mobileLabel ?? twintConflict.value.internalId}).`
      : ""
  );

const twintNote =
  computed(() => {
    if (mobileTwint.value) {
      return "";
    }

    if (!twintEligible.value) {
      return "Needs a debit card with an account, an owner and a card name on iPhone.";
    }

    return twintConflictMessage.value;
  });

/* Devises proposées, plus la devise actuelle si le Mac ne la publie plus. */
const currencyOptions =
  computed(() =>
    original.currency && !props.currencies.includes(original.currency)
      ? [...props.currencies, original.currency]
      : props.currencies
  );

const changed =
  computed(() =>
    accountId.value !== original.accountId ||
    currency.value !== original.currency ||
    trimmedLabel.value !== original.mobileLabel ||
    mobileOwner.value !== original.mobileOwner ||
    mobileColor.value !== original.mobileColor ||
    mobileTracked.value !== original.mobileTracked ||
    mobileTwint.value !== original.mobileTwint
  );

const formError =
  computed(() => {
    if (
      selectedAccount.value &&
      !selectedAccount.value.active &&
      accountId.value !== original.accountId
    ) {
      return "Only an active account can be chosen.";
    }

    if (mobileTwint.value) {
      if (!twintEligible.value) {
        return "TWINT needs a debit card with an account, an owner and a card name on iPhone: uncheck TWINT first.";
      }

      if (twintConflict.value) {
        return twintConflictMessage.value;
      }
    }

    if (!trimmedLabel.value) {
      return "";
    }

    if (trimmedLabel.value.length > MOBILE_LABEL_MAX) {
      return `At most ${MOBILE_LABEL_MAX} characters.`;
    }

    const key =
      trimmedLabel.value.toLowerCase();

    if (
      props.cards.some(
        other =>
          other.cardId !== props.card.cardId &&
          other.mobileOwner === mobileOwner.value &&
          other.mobileLabel?.toLowerCase() === key
      )
    ) {
      return mobileOwner.value
        ? `Already used by another card of ${mobileOwner.value}.`
        : "Already used by another card without owner.";
    }

    if (accountId.value === null && mobileTracked.value) {
      return "A card name on iPhone requires an account (or an untracked card).";
    }

    return "";
  });

const payload =
  computed<BankingCardSave>(() => ({
    cardId: props.card.cardId,
    accountId: accountId.value,
    currency: currency.value,
    mobileLabel: trimmedLabel.value || null,
    mobileOwner: mobileOwner.value,
    mobileColor: mobileColor.value,
    mobileTracked: mobileTracked.value,
    mobileTwint: mobileTwint.value,
  }));

const saveRequest =
  useEventRequest({
    trigram: MOBILE_EXPENSE_EVENT_TRIGRAM,
    noAnswerDelayMs: NO_ANSWER_DELAY_MS,
  });

const fileSuffix =
  cardEventSuffix(props.card.cardId);

const waitingElsewhere =
  computed(() =>
    saveRequest.request.value === null &&
    saveRequest.waitingFiles.value.some(
      name => name.endsWith(`_${fileSuffix}.json`)
    )
  );

const canSave =
  computed(() =>
    changed.value &&
    !formError.value &&
    !saveRequest.inProgress.value &&
    !waitingElsewhere.value
  );

async function send(
  data: BankingCardSave
) {
  await saveRequest.send(
    {
      eventType: "MOBILE_CARD_SAVED",
      version: MOBILE_EXPENSE_EVENT_VERSION,
      timestamp: new Date().toISOString(),
      payload: {
        ...data,
        source: deviceName(),
      },
    },
    fileSuffix
  );
}

async function save() {
  if (!canSave.value) {
    return;
  }

  await send(payload.value);
}

const canCloseCard =
  computed(() =>
    !saveRequest.inProgress.value &&
    !waitingElsewhere.value
  );

async function closeCard() {
  if (
    !canCloseCard.value ||
    !(await confirmDialog({
      title: `Close the card ${props.card.internalId}?`,
      message:
        "It is removed from Master data and from the iPhone (entries already made are kept). " +
        "Use it for an old, expired or replaced card. Reopening is done on the Mac.",
      confirmLabel: "Close card",
      destructive: true,
    }))
  ) {
    return;
  }

  await send({
    cardId: props.card.cardId,
    accountId: original.accountId,
    currency: original.currency,
    mobileLabel: null,
    mobileOwner: original.mobileOwner,
    mobileColor: original.mobileColor,
    mobileTracked: original.mobileTracked,
    mobileTwint: original.mobileTwint,
    closed: true,
  });
}

watch(
  () => saveRequest.request.value?.phase,

  phase => {
    if (phase === "completed") {
      emit("close");
    }
  }
);

const hint =
  computed(() =>
    waitingElsewhere.value
      ? waitingElsewhereMessage("A change of this card")
      : changed.value
        ? formError.value
        : ""
  );

const title =
  `${props.card.holder || "Card"} · ${props.card.internalId}`;

const subtitle =
  `Card ${props.card.cardId} · holder and number come from the bank imports`;
</script>

<template>
  <EditSheet
    :title="title"
    :subtitle="subtitle"
    :request="saveRequest"
    :changed="changed"
    :can-save="canSave"
    save-label="Save"
    :hint="hint"
    :hint-is-error="!!hint && !waitingElsewhere"
    @save="save"
    @close="emit('close')"
  >
    <template #actions>
      <PillButton
        :disabled="!canCloseCard"
        @click="closeCard"
      >
        Close card
      </PillButton>
    </template>

    <div class="field">
      <h3>Tracking</h3>

      <SegmentedControl
        v-model="tracking"
        :options="TRACKING_OPTIONS"
      />

      <p
        v-if="!mobileTracked"
        class="note"
      >
        Account not tracked in HomeTools: expenses are only entered on the iPhone, never linked to a movement; only untracked sub-categories apply.
      </p>
    </div>

    <label class="field">
      <h3>Account</h3>

      <select
        v-model="accountId"
        :disabled="saveRequest.inProgress.value"
      >
        <option :value="null">None</option>

        <option
          v-for="account in accountOptions"
          :key="account.accountId"
          :value="account.accountId"
          :disabled="!account.active"
        >
          {{ account.label }} · {{ account.kind }} · {{ account.currency }}{{ account.active ? "" : " (inactive)" }}
        </option>
      </select>
    </label>

    <label class="field">
      <h3>Currency</h3>

      <select
        v-model="currency"
        :disabled="saveRequest.inProgress.value"
      >
        <option :value="null">
          {{
            selectedAccount
              ? `Account currency (${selectedAccount.currency})`
              : mobileTracked ? "Account currency" : "CHF (default)"
          }}
        </option>

        <option
          v-for="code in currencyOptions"
          :key="code"
          :value="code"
        >
          {{ code }}
        </option>
      </select>
    </label>

    <label class="field">
      <h3>Card Name on iPhone</h3>

      <input
        v-model="mobileLabel"
        type="text"
        :maxlength="MOBILE_LABEL_MAX + 10"
        placeholder="Not offered on iPhone"
        :disabled="saveRequest.inProgress.value"
        @keydown.enter="save"
      />
    </label>

    <div class="columns">
      <label class="field">
        <h3>Owner</h3>

        <select
          v-model="mobileOwner"
          :disabled="saveRequest.inProgress.value"
        >
          <option :value="null">None</option>

          <option
            v-if="removedOwner"
            :value="removedOwner"
          >
            {{ removedOwner }} (removed)
          </option>

          <option
            v-for="owner in owners"
            :key="owner"
            :value="owner"
          >
            {{ owner }}
          </option>
        </select>
      </label>

      <div class="field">
        <h3>Color</h3>

        <div class="color-row">
          <input
            type="color"
            class="color-input"
            :class="{ unset: mobileColor === null }"
            :value="(mobileColor ?? PICKER_DEFAULT).toLowerCase()"
            aria-label="Card color"
            :disabled="saveRequest.inProgress.value"
            @input="pickColor"
          />

          <PillButton
            :active="mobileColor === null"
            :disabled="saveRequest.inProgress.value"
            @click="mobileColor = null"
          >
            None
          </PillButton>
        </div>
      </div>
    </div>

    <div class="field">
      <label
        class="twint-check"
        :class="{ disabled: !mobileTwint && (!twintEligible || !!twintConflict) }"
      >
        <input
          v-model="mobileTwint"
          type="checkbox"
          :disabled="
            saveRequest.inProgress.value ||
            (!mobileTwint && (!twintEligible || !!twintConflict))
          "
        />

        <h3>TWINT</h3>
      </label>

      <p class="note">
        Offer TWINT on the iPhone from this card's account.
        <template v-if="twintNote">{{ twintNote }}</template>
      </p>
    </div>

    <p class="note">
      A name offers the card on the iPhone; an empty name removes it (entries already made are kept).
      The card is offered only on the iPhones of its owner, in its color.
    </p>
  </EditSheet>
</template>

<style scoped>
.note {
  margin: 0;

  color: var(--text-soft);
  font-size: var(--font-size-sm);
}

.twint-check {
  display: flex;
  align-items: center;
  gap: 0.5rem;

  cursor: pointer;
}

.twint-check.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.twint-check input {
  width: 18px;
  height: 18px;
  margin: 0;
  padding: 0;
}

.columns {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.75rem;
}

.columns select {
  width: 100%;
  min-width: 0;
}

.color-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.color-input {
  width: 4rem;
  height: 38px;
  padding: 2px 4px;

  cursor: pointer;
}

.color-input.unset {
  opacity: 0.35;
}
</style>
