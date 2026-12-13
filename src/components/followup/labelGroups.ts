/* =========================
   Regroupement des allocations par libellé (page Off budget)

   Les commentaires suivent l'usage « <Thème> - <détail> »
   (aussi « <Thème> : … » ou « <Thème> (…) ») : « Scotland -
   Camping (Skye) », « Knaus : nouveau moteur (échange) ».
   - Groupe : le thème, texte avant le premier séparateur
     (« - », « : » ou « ( »), sans casse ni accents. Un thème
     d'une seule allocation va dans « Other ».
   - Section : dans un groupe d'au moins SECTION_MIN_COUNT
     allocations, le premier mot significatif du détail
     (« Camping », « Moteur »), au singulier approché ; sans
     détail : « Other ».
   Groupes et sections du plus gros montant au plus petit,
   « Other » en dernier ; les lignes gardent leur ordre.
   Simple aide à la lecture, propre à la PWA : rien n'est
   stocké ni échangé.
========================= */

export interface LabelSection<T> {
  key: string;
  label: string;
  items: T[];
}

export interface LabelGroup<T> {
  key: string;
  label: string;
  items: T[];
  sections: LabelSection<T>[];
}

const OTHER_KEY = "";
const OTHER_LABEL = "Other";

/* En dessous, un groupe n'est pas découpé en sections. */
const SECTION_MIN_COUNT = 10;

const SEPARATOR =
  /\s+[-–:]\s+|\s*:\s+|\s*\(/;

/* Mots qui ne disent pas de quoi il s'agit. */
const STOP_WORDS = new Set([
  "a", "au", "aux", "avec", "d", "de", "des", "du", "en", "et",
  "l", "la", "le", "les", "pour", "sur", "un", "une",
  "acompte", "solde", "nouveau", "nouveaux", "nouvelle",
  "nouvelles", "remplacement", "changement",
]);

function normalize(
  text: string
): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/* Singulier approché : « Visites », « Visite », « Visit ». */
function stem(
  word: string
): string {
  return word
    .replace(/s$/, "")
    .replace(/e$/, "");
}

function splitLabel(
  text: string
): { head: string; rest: string } {
  const match =
    SEPARATOR.exec(text);

  return match
    ? {
        head: text.slice(0, match.index).trim(),
        rest: text.slice(match.index + match[0].length).trim(),
      }
    : {
        head: text.trim(),
        rest: "",
      };
}

function sectionWord(
  rest: string
): { key: string; label: string } {
  for (const word of rest.split(/[^\p{L}\p{N}]+/u)) {
    const key =
      normalize(word);

    if (key.length > 1 && !STOP_WORDS.has(key)) {
      return {
        key: stem(key),
        label: word.charAt(0).toUpperCase() + word.slice(1),
      };
    }
  }

  return {
    key: OTHER_KEY,
    label: OTHER_LABEL,
  };
}

/* Libellé le plus fréquent d'une clé. */
function mostFrequent(
  labels: string[]
): string {
  const counts =
    new Map<string, number>();

  for (const label of labels) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])[0][0];
}

function bucket<T>(
  items: T[],
  keyOf: (item: T) => { key: string; label: string }
): { key: string; label: string; items: T[] }[] {
  const map =
    new Map<string, { labels: string[]; items: T[] }>();

  for (const item of items) {
    const { key, label } =
      keyOf(item);

    const entry =
      map.get(key) ?? { labels: [], items: [] };

    entry.labels.push(label);
    entry.items.push(item);
    map.set(key, entry);
  }

  return [...map.entries()].map(([key, entry]) => ({
    key,
    label: key === OTHER_KEY ? OTHER_LABEL : mostFrequent(entry.labels),
    items: entry.items,
  }));
}

function byAmount<T>(
  amountOf: (item: T) => number
) {
  const size =
    (list: { key: string; items: T[] }) =>
      Math.abs(list.items.reduce((sum, item) => sum + amountOf(item), 0));

  return (
    a: { key: string; items: T[] },
    b: { key: string; items: T[] }
  ) =>
    Number(a.key === OTHER_KEY) - Number(b.key === OTHER_KEY) ||
    size(b) - size(a);
}

export function groupByLabel<T>(
  items: T[],
  labelOf: (item: T) => string,
  amountOf: (item: T) => number
): LabelGroup<T>[] {
  const order =
    byAmount(amountOf);

  const heads =
    bucket(items, item => {
      const { head } =
        splitLabel(labelOf(item));

      return {
        key: normalize(head),
        label: head,
      };
    });

  const grouped =
    heads.filter(head => head.key !== OTHER_KEY && head.items.length > 1);

  const others =
    heads
      .filter(head => !grouped.includes(head))
      .flatMap(head => head.items);

  /* L'ordre des lignes (date) est celui de la liste reçue. */
  if (others.length) {
    const inOthers =
      new Set(others);

    grouped.push({
      key: OTHER_KEY,
      label: OTHER_LABEL,
      items: items.filter(item => inOthers.has(item)),
    });
  }

  return grouped
    .sort(order)
    .map(group => {
      const sections =
        group.key !== OTHER_KEY && group.items.length >= SECTION_MIN_COUNT
          ? bucket(group.items, item =>
              sectionWord(splitLabel(labelOf(item)).rest)
            ).sort(order)
          : [];

      return {
        ...group,
        sections:
          sections.length > 1
            ? sections
            : [
                {
                  key: OTHER_KEY,
                  label: "",
                  items: group.items,
                },
              ],
      };
    });
}
