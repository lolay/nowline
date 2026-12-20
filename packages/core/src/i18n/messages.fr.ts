// Bundle de messages français — base régionalement neutre.
//
// Les divergences spécifiques au Québec ou à la France vont dans
// `messages.fr-CA.ts` / `messages.fr-FR.ts`, qui se superposent par-dessus
// celui-ci via la chaîne de repli BCP-47 (`fr-CA → fr → en-US`).
//
// Origine\ : traduction automatique amorcée, puis relecture humaine
// francophone du Québec (terminologie OQLF, Grand dictionnaire
// terminologique). Toute formulation typiquement québécoise doit
// descendre dans `messages.fr-CA.ts` plutôt que de polluer cette base.
//
// Les clés manquantes ici font silencieusement repli sur `messages.en.ts`,
// donc une couverture partielle est sûre.

import type {
    BreakContainerKind,
    E1200Args,
    E1201Args,
    E1202Args,
    E1203Args,
    E1204Args,
    E1205Args,
} from './break-message-types.js';
import type {
    E0203Args,
    E0207Args,
    E0208Args,
    E0303Args,
    E0304Args,
} from './include-message-types.js';
import type { MessageBundle } from './index.js';
import type { I1009Args, W0703Args } from './style-message-types.js';
import type {
    E0202Args,
    E1100Args,
    E1101Args,
    E1102Args,
    E1103Args,
    E1104Args,
    E1105Args,
    E1106Args,
    FlowRef,
    I1006Args,
    I1007Args,
    I1008Args,
    W0701Args,
    W0702Args,
    W1002Args,
    W1100Args,
    W1101Args,
    WaveContainerKind,
    WaveKind,
    WaveSuggestion,
} from './wave-message-types.js';

// Un nom entre guillemets français, avec espaces insécables.
const q = (s: string): string => `«\u00A0${s}\u00A0»`;

// `a`, `a ou b`, `a, b ou c`.
function ouList(items: string[]): string {
    if (items.length <= 1) return items.join('');
    return `${items.slice(0, -1).join(', ')} ou ${items[items.length - 1]}`;
}

// Descripteurs de genre d'entité reçus sous forme structurée (voir
// `wave-message-types.ts`), avec article indéfini.
const KIND_WITH_ARTICLE: Record<WaveKind, string> = {
    item: 'un élément',
    group: 'un groupe',
    parallel: 'un bloc parallèle',
    swimlane: 'une swimlane',
    anchor: 'une ancre',
    milestone: 'un jalon',
    'floating-milestone': 'un jalon sans date',
    wave: 'une vague',
    label: 'une étiquette',
    size: 'une taille',
    status: 'un statut',
    person: 'une personne',
    team: 'une équipe',
    footnote: 'une note de bas de page',
    roadmap: 'la roadmap',
    style: 'un style',
    symbol: 'un symbole',
};

// Même chose avec l'article défini, pour « sur l'ancre « x » ».
const KIND_DEFINITE: Record<WaveKind, string> = {
    item: "l'élément",
    group: 'le groupe',
    parallel: 'le bloc parallèle',
    swimlane: 'la swimlane',
    anchor: "l'ancre",
    milestone: 'le jalon',
    'floating-milestone': 'le jalon',
    wave: 'la vague',
    label: "l'étiquette",
    size: 'la taille',
    status: 'le statut',
    person: 'la personne',
    team: "l'équipe",
    footnote: 'la note de bas de page',
    roadmap: 'la roadmap',
    style: 'le style',
    symbol: 'le symbole',
};

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// Un conteneur ou une swimlane par son nom, ou par sa position s'il n'en a pas.
function flowText(f: FlowRef): string {
    if (f.kind === 'parallel-block') return `le bloc parallèle à la ligne ${f.line}`;
    if (f.kind === 'group-block') return `le groupe à la ligne ${f.line}`;
    const noun =
        f.kind === 'group'
            ? 'le groupe'
            : f.kind === 'parallel'
              ? 'le bloc parallèle'
              : 'la swimlane';
    return `${noun} ${q(f.name)}`;
}

// The entity a W1100/W1101 is on: `« name »`, or by position when it is an
// unnamed group or parallel.
function ownerText(a: { name: string; kind?: WaveContainerKind; line?: number }): string {
    if (a.name || a.line === undefined) return q(a.name);
    return flowText({
        kind: a.kind === 'parallel' ? 'parallel-block' : 'group-block',
        line: a.line,
    });
}

function entityText(e: {
    kind: 'item' | 'group' | 'parallel';
    name: string;
    line?: number;
}): string {
    const noun = e.kind === 'item' ? 'élément' : e.kind === 'group' ? 'groupe' : 'bloc parallèle';
    const article = e.kind === 'item' ? "l'" : 'le ';
    if (e.name) return `${article}${noun} ${q(e.name)}`;
    return e.line === undefined ? `${article}${noun}` : `${article}${noun} à la ligne ${e.line}`;
}

// A container by name, or by position when unnamed.
function containerText(c: { kind: 'group' | 'parallel'; name: string; line?: number }): string {
    const noun = c.kind === 'parallel' ? 'le bloc parallèle' : 'le groupe';
    if (c.name) return `${noun} ${q(c.name)}`;
    return c.line === undefined ? noun : `${noun} à la ligne ${c.line}`;
}

function suggestionText(s: WaveSuggestion | undefined): string {
    if (!s) return '';
    return s.title === undefined
        ? ` Vouliez-vous dire wave:${s.id}\u00A0?`
        : ` Vouliez-vous dire wave:${s.id} (${q(s.title)})\u00A0?`;
}

// Jusqu'à cinq noms entre guillemets, puis « et N autres ».
/** `« a », « b » et « c »`; past five, `« a », …, « e » et 3 autres`. */
function namesAndText(names: string[]): string {
    const shown = names.slice(0, 5).map(q);
    const rest = names.length - shown.length;
    if (rest > 0) return `${shown.join(', ')} et ${rest} autre${rest > 1 ? 's' : ''}`;
    return `${shown.slice(0, -1).join(', ')} et ${shown[shown.length - 1]}`;
}

// `page 2`, `pages 2 et 5`, `pages 2, 5 et 7`.
function pagesText(pages: readonly number[]): string {
    const nums = pages.map(String);
    const list =
        nums.length <= 1
            ? nums.join('')
            : `${nums.slice(0, -1).join(', ')} et ${nums[nums.length - 1]}`;
    return `${nums.length === 1 ? 'page' : 'pages'} ${list}`;
}

// « a », « a et b », « a, b et c ».
function listFr(items: readonly string[]): string {
    if (items.length <= 1) return items.join('');
    return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`;
}

function waveListText(ids: string[]): string {
    return `[${ids.join(', ')}]`;
}

function floorText(floor: string | null): string {
    return floor === null ? "n'a pas de borne de départ" : `ne s'ouvre pas avant ${floor}`;
}

function noneIfEmpty(v: string): string {
    return v === '' ? 'aucun' : q(v);
}

const FIELD_FR: Record<W0701Args['fields'][number]['field'], string> = {
    title: 'titre',
    style: 'style',
    labels: 'étiquettes',
    link: 'lien',
    description: 'description',
};

export const messages: MessageBundle = {
    // Structurel
    'NL.E0001': () => 'La section config doit précéder la section roadmap.',
    'NL.E0002': () => 'Les déclarations include doivent précéder la section config.',
    'NL.E0003': () => 'Les déclarations include doivent précéder la section roadmap.',
    'NL.E0004': () => 'Au moins une swimlane est requise.',
    'NL.E0005': (a: { line: number }) =>
        `Ligne ${a.line}\u00A0: tabulations et espaces mélangés dans l'indentation. Utilisez l'un ou l'autre, mais pas les deux.`,

    // Directive
    'NL.E0100': (a: { version: string }) =>
        `Format de version invalide «\u00A0${a.version}\u00A0». Format attendu\u00A0: v1, v2, etc.`,
    'NL.E0101': (a: { version: string; supported: string }) =>
        `Ce fichier requiert Nowline ${a.version}, mais l'analyseur ne prend en charge que jusqu'à ${a.supported}.`,
    'NL.E0102': (a: { key: string; allowed: string }) =>
        `Propriété de directive inconnue «\u00A0${a.key}\u00A0». Valeurs admises\u00A0: ${a.allowed}.`,
    'NL.E0103': (a: { key: string }) => `Propriété de directive «\u00A0${a.key}\u00A0» en double.`,
    'NL.E0104': (a: { value: string }) =>
        `Locale invalide «\u00A0${a.value}\u00A0». Utilisez une étiquette BCP-47 telle que «\u00A0en-US\u00A0», «\u00A0fr\u00A0» ou «\u00A0fr-CA\u00A0». Elle est ignorée.`,

    // Include
    'NL.E0200': (a: { value: string }) =>
        `Mode d'include invalide «\u00A0${a.value}\u00A0». Doit être merge, ignore ou isolate.`,
    'NL.E0201': (a: { key: string }) => `Option «\u00A0${a.key}\u00A0» en double sur include.`,
    'NL.E0202': (a: E0202Args) => {
        switch (a.reason) {
            case 'mismatch':
                return `L'include ${q(a.path)} déclare les vagues ${waveListText(a.child)}, mais celles de ce fichier sont ${waveListText(a.parent)}. Chaque roadmap incluse doit déclarer les mêmes vagues dans le même ordre\u00A0: copiez les lignes wave de ce fichier dans ${q(a.path)}.`;
            case 'child-none':
                return `L'include ${q(a.path)} ne déclare aucune vague, mais celles de ce fichier sont ${waveListText(a.parent)}. Copiez les lignes wave de ce fichier dans ${q(a.path)} pour que son travail rejoigne les vagues.`;
            case 'parent-none':
                return `L'include ${q(a.path)} déclare les vagues ${waveListText(a.child)}, mais ce fichier n'en déclare aucune. Déclarez les mêmes vagues ici pour que les barrières s'appliquent à toute la roadmap.`;
            case 'floor':
                return `La vague ${q(a.id)} dans ${q(a.path)} ${floorText(a.childFloor)}, mais la vague ${q(a.id)} de ce fichier ${floorText(a.parentFloor)}. Une vague doit avoir la même borne de départ dans chaque roadmap incluse.`;
        }
    },
    'NL.E0203': (a: E0203Args) => {
        switch (a.reason) {
            case 'not-found':
                return `Impossible de lire l'include ${q(a.path)}\u00A0: fichier introuvable.`;
            case 'is-directory':
                return `Impossible de lire l'include ${q(a.path)}\u00A0: c'est un répertoire.`;
            case 'permission-denied':
                return `Impossible de lire l'include ${q(a.path)}\u00A0: permission refusée.`;
            case 'not-nowline':
                return `Impossible de lire l'include ${q(a.path)}\u00A0: seuls les fichiers .nowline peuvent être inclus.`;
            case 'unreadable':
                return a.detail
                    ? `Impossible de lire l'include ${q(a.path)}\u00A0: ${a.detail}`
                    : `Impossible de lire l'include ${q(a.path)}.`;
        }
    },
    'NL.E0204': (a: { path: string; chain: string }) =>
        `Include circulaire\u00A0: ${q(a.path)} est déjà en cours d'inclusion (${a.chain}).`,
    'NL.E0205': (a: { path: string }) =>
        `Include ${q(a.path)} en double. Incluez chaque fichier une seule fois. La répétition est ignorée.`,
    'NL.E0206': (a: { path: string }) =>
        `Impossible d'isoler ${q(a.path)}\u00A0: il ne déclare aucune roadmap.`,
    'NL.E0207': (a: E0207Args) => {
        if (a.parentStart && a.childStart) {
            return `L'include ${q(a.path)} déclare start:${a.childStart}, qui ne correspond pas au start:${a.parentStart} de ce fichier. Les deux fichiers doivent déclarer la même date de début, ou aucun des deux.`;
        }
        if (a.parentStart) {
            return `L'include ${q(a.path)} n'a pas de start:, mais ce fichier déclare start:${a.parentStart}. Les deux fichiers doivent déclarer la même date de début, ou aucun des deux.`;
        }
        return `L'include ${q(a.path)} déclare start:${a.childStart}, mais ce fichier n'a pas de start:. Les deux fichiers doivent déclarer la même date de début, ou aucun des deux.`;
    },
    'NL.E0208': (a: E0208Args) => {
        switch (a.reason) {
            case 'absolute':
                return `L'include ${q(a.path)} est un chemin absolu. Avec une racine d'include, un include doit être un chemin relatif à l'intérieur de celle-ci.`;
            case 'parent':
                return `L'include ${q(a.path)} se résout hors de la racine d'include.`;
            case 'symlink':
                return `L'include ${q(a.path)} se résout hors de la racine d'include par un lien symbolique.`;
        }
    },
    'NL.E0209': (a: { path: string }) =>
        `Les includes ne sont pas pris en charge dans ce contexte\u00A0: ${q(a.path)} n'a pas été lu.`,
    'NL.E0210': (a: { path: string; max: number }) =>
        `L'include ${q(a.path)} dépasse ${a.max} niveaux d'inclusion. Aplatissez la chaîne d'includes.`,

    // Identifiant
    'NL.E0300': (a: { name: string; location: string }) =>
        `Identifiant en double «\u00A0${a.name}\u00A0». Première déclaration à ${a.location}.`,
    'NL.E0301': (a: { type: string }) =>
        `${a.type} doit comporter un identifiant, un titre, ou les deux.`,
    'NL.E0302': (a: { key: string; value: string }) =>
        `La référence «\u00A0${a.value}\u00A0» de «\u00A0${a.key}:\u00A0» ne désigne aucune entité déclarée dans ce fichier.`,
    'NL.E0303': (a: E0303Args) => {
        switch (a.kind) {
            case 'section':
                return `Le statut «\u00A0${a.value}\u00A0» n'est pas prédéfini et n'est pas déclaré. Ajoutez «\u00A0status ${a.value}\u00A0» à la section roadmap.`;
            case 'earlier':
                return `Le statut «\u00A0${a.value}\u00A0» n'est pas prédéfini et n'est pas déclaré. Ajoutez «\u00A0status ${a.value}\u00A0» plus haut dans la section roadmap.`;
            case 'before':
                return `Le statut «\u00A0${a.value}\u00A0» est référencé avant sa déclaration. Placez «\u00A0status ${a.value}\u00A0» au-dessus de cette entité.`;
            case 'merged':
                return `Le statut «\u00A0${a.value}\u00A0» de «\u00A0default ${a.entity}\u00A0» n'est pas prédéfini, et ${a.root}, la roadmap à laquelle il s'applique, ne le déclare pas. Ajoutez «\u00A0status ${a.value}\u00A0» à la section roadmap de ${a.root}.`;
        }
    },
    'NL.E0304': (a: E0304Args) =>
        a.kind === 'before'
            ? `La taille «\u00A0${a.value}\u00A0» est référencée avant sa déclaration. Placez «\u00A0size ${a.value}\u00A0» au-dessus de cette entité.`
            : `La taille «\u00A0${a.value}\u00A0» n'est pas déclarée. Ajoutez «\u00A0size ${a.value} effort:<littéral>\u00A0» plus haut dans la section roadmap.`,
    'NL.E0305': (a: { name: string }) =>
        `L'identifiant «\u00A0${a.name}\u00A0» est réservé\u00A0: none retire une propriété (owner:none, status:none, labels:none). Choisissez un autre identifiant.`,

    // Valeurs de propriété
    'NL.E0400': (a: { value: string }) =>
        `Durée invalide «\u00A0${a.value}\u00A0». Utilisez un littéral de durée brut comme 0.5d, 2w, 1m, 2q. Utilisez «\u00A0size:NOM\u00A0» pour référencer une taille déclarée.`,
    'NL.E0401': (a: { value: string }) =>
        `Taille invalide «\u00A0${a.value}\u00A0». Utilisez l'identifiant d'une taille déclarée (p.\u00A0ex. xs, m, lg).`,
    'NL.E0402': (a: { value: string }) =>
        `Effort invalide «\u00A0${a.value}\u00A0». Utilisez un littéral de durée brut comme 0.5d, 2w, 1m, 2q.`,
    'NL.E0403': (a: { value: string }) =>
        `Valeur restante invalide «\u00A0${a.value}\u00A0». Utilisez un pourcentage tel que 30% ou un littéral de durée comme 1w, 0.5d.`,
    'NL.E0404': (a: { value: string }) =>
        `La valeur restante doit être comprise entre 0 % et 100 %, reçu ${a.value}.`,
    'NL.E0405': (a: { key: string; value: string }) =>
        `${a.key} invalide «\u00A0${a.value}\u00A0». Utilisez le format ISO 8601\u00A0: AAAA-MM-JJ.`,
    'NL.E0406': (a: { value: string }) =>
        `Échelle invalide «\u00A0${a.value}\u00A0». Utilisez un littéral de durée brut comme 1w, 2w, 1q (pas de recherche par nom).`,
    'NL.E0407': (a: { value: string }) =>
        `Calendrier invalide «\u00A0${a.value}\u00A0». Doit être business, full ou custom.`,
    'NL.E0408': (a: { key: string }) =>
        `La propriété «\u00A0${a.key}\u00A0» a une liste vide, qui ne définit rien. Elle est ignorée.`,
    'NL.E0410': (a: { key: string }) =>
        `«\u00A0${a.key}:\u00A0» n'accepte qu'une seule date inline par direction\u00A0; regroupez les dates en une seule date contraignante ou utilisez une ancre déclarée.`,
    'NL.E0411': (a: { key: string; type: string }) =>
        `Une date inline dans «\u00A0${a.key}:\u00A0» n'est pas autorisée sur ${a.type}. Autorisée seulement sur item, parallel et group, sur le «\u00A0after:\u00A0» d'une vague et sur un break\u00A0; pour un milestone utilisez «\u00A0date:\u00A0» à la place.`,
    'NL.E0412': (a: { key: string; date: string }) =>
        `La date inline «\u00A0${a.date}\u00A0» dans «\u00A0${a.key}:\u00A0» exige que la roadmap déclare «\u00A0start:\u00A0». Ajoutez start:AAAA-MM-JJ à la roadmap.`,
    'NL.E0413': (a: { key: string; date: string; start: string }) =>
        `La date inline «\u00A0${a.date}\u00A0» dans «\u00A0${a.key}:\u00A0» précède le début de la roadmap (${a.start}). La date est ignorée.`,
    'NL.E0414': (a: { value: string }) =>
        `Lien invalide «\u00A0${a.value}\u00A0». Utilisez une URL absolue en http:// ou https://, ou une URL «\u00A0mailto:\u00A0» entre guillemets.`,
    'NL.E0415': (a: { key: string }) =>
        `«\u00A0none\u00A0» retire «\u00A0${a.key}:\u00A0» et ne peut pas figurer dans une liste. Écrivez ${a.key}:none seul.`,

    // Ancre / jalon / note de bas de page
    'NL.E0500': (a: { name: string }) =>
        `L'ancre «\u00A0${a.name}\u00A0» exige une propriété «\u00A0date:\u00A0».`,
    'NL.E0501': (a: { name: string }) =>
        `L'ancre «\u00A0${a.name}\u00A0» a une date, mais «\u00A0start:\u00A0» manque sur la roadmap. Ajoutez start:AAAA-MM-JJ à la roadmap.`,
    'NL.E0502': (a: { name: string; date: string; start: string }) =>
        `La date ${a.date} de l'ancre «\u00A0${a.name}\u00A0» précède le début de la roadmap (${a.start}).`,
    'NL.E0503': (a: { name: string }) =>
        `Le jalon «\u00A0${a.name}\u00A0» exige au moins l'une des propriétés «\u00A0date:\u00A0» ou «\u00A0after:\u00A0».`,
    'NL.E0504': (a: { name: string; date: string; start: string }) =>
        `La date ${a.date} du jalon «\u00A0${a.name}\u00A0» précède le début de la roadmap (${a.start}).`,
    'NL.E0505': () =>
        'Une note de bas de page exige une propriété «\u00A0on:\u00A0» référençant au moins une entité.',
    'NL.E0506': (a: { value: string; type: string }) =>
        `Le «\u00A0on:\u00A0» de la note de bas de page désigne ${a.type} «\u00A0${a.value}\u00A0», qui n'a aucune place sur le graphique pour le numéro de la note. Rattachez-la à un item, swimlane, group, parallel, anchor, milestone ou wave.`,

    // Élément
    'NL.E0600': (a: { name: string }) =>
        `L'élément «\u00A0${a.name}\u00A0» exige une propriété «\u00A0size:\u00A0» ou «\u00A0duration:\u00A0».`,

    // Style
    'NL.E0800': (a: { value: string }) =>
        `Valeur non-working invalide «\u00A0${a.value}\u00A0». Utilisez hide ou show.`,
    'NL.E0801': (a: { value: string; key: string }) =>
        `Couleur invalide «\u00A0${a.value}\u00A0» pour «\u00A0${a.key}\u00A0». Utilisez une couleur nommée, une valeur hexadécimale, «\u00A0none\u00A0» ou l'identifiant d'une couleur déclarée dans la config.`,
    'NL.E0802': (a: { value: string; key: string; allowed: string }) =>
        `Valeur invalide «\u00A0${a.value}\u00A0» pour «\u00A0${a.key}\u00A0». Valeurs admises\u00A0: ${a.allowed}.`,
    'NL.E0803': (a: { key: string }) => `Propriété de style inconnue «\u00A0${a.key}\u00A0».`,
    'NL.E0804': (a: { key: string; entity: string }) =>
        `La propriété de style brute «\u00A0${a.key}\u00A0» n'est pas permise sur ${a.entity}. ` +
        `Déclarez un style nommé dans la config et référencez-le avec «\u00A0style:id\u00A0».`,
    'NL.E0805': (a: { name: string; builtins: string }) =>
        `L'identifiant de symbole «\u00A0${a.name}\u00A0» entre en conflit avec le nom d'une icône intégrée. Noms réservés\u00A0: ${a.builtins}.`,
    'NL.E0806': (a: { name: string }) =>
        `Le symbole «\u00A0${a.name}\u00A0» exige une propriété «\u00A0unicode:\u00A0» (p.\u00A0ex. unicode:"💰" ou unicode:"\\u{1F464}").`,
    'NL.E0807': (a: { name: string }) =>
        `La propriété «\u00A0unicode:\u00A0» du symbole «\u00A0${a.name}\u00A0» doit avoir une valeur non vide.`,
    // Le français met le singulier à 0 et à 1.
    'NL.E0808': (a: { name: string; length: number }) =>
        `La propriété «\u00A0ascii:\u00A0» du symbole «\u00A0${a.name}\u00A0» doit compter de 1 à 3 caractères ASCII (reçu\u00A0: ${a.length} caractère${a.length > 1 ? 's' : ''}).`,
    'NL.E0809': (a: { key: string }) =>
        `Propriété de symbole inconnue «\u00A0${a.key}\u00A0». Valeurs admises\u00A0: unicode, ascii, link.`,
    'NL.E0810': (a: { name: string; location: string }) =>
        `Identifiant de symbole en double «\u00A0${a.name}\u00A0». Première déclaration à ${a.location}.`,
    'NL.E0811': (a: { key: string; value: string; builtins: string }) =>
        `${a.key}: «\u00A0${a.value}\u00A0» n'est ni une icône intégrée (${a.builtins}) ni un symbole déclaré. Ajoutez «\u00A0symbol ${a.value} unicode:...\u00A0» plus haut dans la config ou utilisez un littéral Unicode entre guillemets.`,
    'NL.E0812': (a: { key: string; value: string }) =>
        `${a.key}: le symbole «\u00A0${a.value}\u00A0» est référencé avant sa déclaration. Déplacez «\u00A0symbol ${a.value}\u00A0» au-dessus de cette entrée.`,
    'NL.E0813': () =>
        `Une couleur a besoin d'un identifiant pour que bg:, fg: et text: puissent la nommer, par exemple color brand "Brand" light:#2f855a dark:#48bb78.`,
    'NL.E0814': (a: { name: string; builtins: string }) =>
        `L'identifiant de couleur «\u00A0${a.name}\u00A0» entre en conflit avec un nom de couleur intégré. Réservés\u00A0: ${a.builtins}.`,
    'NL.E0815': (a: { name: string }) =>
        `La couleur «\u00A0${a.name}\u00A0» a besoin d'une valeur pour au moins un thème\u00A0: light:, dark: ou grayscale:.`,
    'NL.E0816': (a: { name: string; key: string; value: string }) =>
        `Couleur «\u00A0${a.name}\u00A0», ${a.key}: «\u00A0${a.value}\u00A0» n'est pas une couleur. Utilisez une valeur hexadécimale, une couleur nommée ou «\u00A0none\u00A0».`,
    'NL.E0817': (a: { key: string }) =>
        `Propriété de couleur inconnue «\u00A0${a.key}\u00A0». Valeurs admises\u00A0: light, dark, grayscale (ou greyscale), link.`,
    'NL.E0818': (a: { name: string; location: string }) =>
        `Identifiant de couleur en double «\u00A0${a.name}\u00A0». Première déclaration à ${a.location}.`,
    'NL.E0819': (a: { key: string; value: string }) =>
        `${a.key}: la couleur «\u00A0${a.value}\u00A0» est référencée avant sa déclaration. Déplacez «\u00A0color ${a.value}\u00A0» au-dessus de cette entrée.`,

    // Déclarations de calendrier (non-working et working)
    'NL.E0900': (a: { kind: string }) =>
        `Une déclaration ${a.kind} prend date:, ou start: et end:, ou every: avec start: et end: facultatifs.`,
    'NL.E0901': (a: { kind: string; key: string }) =>
        `Propriété ${a.kind} inconnue «\u00A0${a.key}\u00A0». Autorisées\u00A0: date, start, end, every.`,
    'NL.E0902': (a: { kind: string; key: string }) =>
        `${a.key}: sur une déclaration ${a.kind} prend une seule date, pas une liste.`,
    'NL.E0903': (a: { start: string; end: string }) => `end: ${a.end} précède start: ${a.start}.`,
    'NL.E0904': (a: { value: string }) =>
        `Jour de semaine invalide «\u00A0${a.value}\u00A0». Utilisez sun, mon, tue, wed, thu, fri ou sat.`,
    'NL.E0905': (a: { value: string }) =>
        `Le jour «\u00A0${a.value}\u00A0» apparaît plusieurs fois.`,
    'NL.E0906': () =>
        'Il ne reste aucun jour ouvré dans la semaine sans date de fin. Gardez au moins un jour ouvré.',
    'NL.E0907': (a: { kind: string; name: string }) =>
        `Identifiant ${a.kind} «\u00A0${a.name}\u00A0» en double.`,

    // Avertissements
    'NL.W0700': (a: { key: string; entity: string; suggested: string; directive?: boolean }) =>
        `Propriété inconnue «\u00A0${a.key}\u00A0» sur ${a.entity}. Le moteur de rendu l'ignore.${
            a.directive
                ? ` «\u00A0${a.key}\u00A0» est une directive\u00A0: indentez-la sous la déclaration, sous la forme ${a.key} "texte".`
                : a.suggested
                  ? ` Vouliez-vous dire «\u00A0${a.suggested}\u00A0»\u00A0?`
                  : ''
        }`,
    'NL.W0701': (a: W0701Args) =>
        `La vague ${q(a.id)} dans ${q(a.path)} diffère de la définition de ce fichier (${a.fields
            .map(
                (f) =>
                    `${FIELD_FR[f.field]} ${noneIfEmpty(f.there)} là-bas, ${noneIfEmpty(f.here)} ici`,
            )
            .join('\u00A0; ')})\u00A0; la définition de ce fichier est utilisée.`,
    'NL.W0702': (a: W0702Args) =>
        `«\u00A0wave:\u00A0» sur ${
            a.target.kind === 'default'
                ? q(`default ${a.target.entityType}`)
                : !a.target.name && a.target.line !== undefined
                  ? a.target.kind === 'item' ||
                    a.target.kind === 'group' ||
                    a.target.kind === 'parallel'
                      ? entityText({ kind: a.target.kind, name: '', line: a.target.line })
                      : `${a.target.kind} à la ligne ${a.target.line}`
                  : `${a.target.kind} ${q(a.target.name)}`
        } est ignoré\u00A0: cette roadmap ne déclare aucune vague. Déclarez des vagues avec «\u00A0wave <id>\u00A0» pour l'utiliser, ou retirez la propriété.`,
    'NL.W0703': (a: W0703Args) => {
        if (a.part !== undefined) {
            return `${q(a.part)} dans ${q('hide:')} sur ${a.entity ?? a.entityType} est ignoré\u00A0: ce type d'entité ne l'affiche pas. Il peut masquer ${listFr(a.parts ?? [])}.`;
        }
        if (a.style !== undefined) {
            const keys = a.keys ?? [a.key];
            return `Le style ${q(a.style)} définit ${listFr(keys.map(q))}, que ${a.entity ?? a.entityType} ne dessine pas. ${keys.length > 1 ? 'Ces clés sont ignorées' : 'Cette clé est ignorée'} ici.`;
        }
        if (a.roadmapOnly) {
            return `${q(a.key)} sur ${q(`default ${a.entityType}`)} est ignoré\u00A0: c'est une clé de style propre à la roadmap. Définissez-la plutôt sur «\u00A0default roadmap\u00A0».`;
        }
        return `${q(a.key)} sur ${q(`default ${a.entityType}`)} est ignoré\u00A0: ce type d'entité ne la dessine pas.`;
    },
    'NL.W0704': (a: { position: string }) =>
        `${q(`timeline-position:${a.position}`)} n'affiche aucune date\u00A0: ${q('header-height:none')} retire tous les bandeaux de dates de la frise. Donnez à header-height la valeur xs, sm, md, lg ou xl pour les afficher.`,
    'NL.W0705': (a: { daysPerWeek: number; working: number }) =>
        `days-per-week vaut ${a.daysPerWeek}, mais la semaine laisse ${a.working} jours ouvrés.`,
    'NL.W0706': (a: { key: string; entity: string; isDefault: boolean }) =>
        a.isDefault && a.key !== 'labels'
            ? `${q(a.key)} sur ${q(`default ${a.entity}`)} n'est pas appliqué\u00A0: indiquez-le ${a.entity === 'roadmap' ? 'sur la ligne roadmap' : `sur chaque ${a.entity}`}. La valeur est conservée comme métadonnée.`
            : `${q(a.key)} sur ${a.isDefault ? q(`default ${a.entity}`) : a.entity} n'est ni dessiné ni exporté${a.key === 'labels' ? "\u00A0: seuls les éléments affichent des chips d'étiquette" : ''}. La valeur est conservée comme métadonnée.`,
    'NL.W0707': (a: { value: string; count: number; max: number }) =>
        `«\u00A0${a.value}\u00A0» a ${a.count} notes de bas de page, mais le graphique affiche au plus ${a.max} numéros sur une entité\u00A0: il dessine les deux premiers et «\u00A0+\u00A0», et seul le panneau des notes liste les autres. Regroupez-en certaines.`,
    'NL.W0708': (a: { key: string; entityType: string }) =>
        `«\u00A0${a.key}:none\u00A0» sur «\u00A0default ${a.entityType}\u00A0» ne fait rien\u00A0: une entité sans ${a.key}: n'en a déjà aucun. Retirez-le.`,
    'NL.W0709': (a: { key: string; value: string; owner: string; type: string }) =>
        `${a.key}:${a.value} sur ${a.owner} désigne ${a.type} «\u00A0${a.value}\u00A0», contre lequel rien n'est planifié\u00A0: le ${a.key}: n'a donc aucun effet et les exports l'omettent. Désignez un item, group, parallel, swimlane, milestone, anchor ou wave, ou une date.`,
    'NL.W0710': (a: { value: string; type: string }) =>
        `Le «\u00A0on:\u00A0» de la note de bas de page désigne ${a.type} «\u00A0${a.value}\u00A0», qui n'a aucune place sur le graphique pour le numéro de la note\u00A0: la note n'y est pas rattachée. Ses autres cibles restent valables.`,
    'NL.W0711': (a: { key: 'after' | 'before'; ref: string; name: string; type: string }) =>
        `${a.key}:${a.ref} sur une pause de «\u00A0${a.name}\u00A0» désigne ${a.type} «\u00A0${a.ref}\u00A0», contre lequel rien n'est planifié\u00A0: ce terme est sans effet et la pause lit ses autres termes.`,

    'NL.W0712': () =>
        "shadow:soft est désormais dessiné comme subtle\u00A0: l'ombre douce n'existe plus, le reste du style est conservé. Écrivez shadow:subtle pour le dire.",

    // Vagues
    'NL.E1100': (a: E1100Args) =>
        `La vague ${
            a.title === undefined ? `à la ligne ${a.line}` : q(a.title)
        } exige un identifiant explicite pour que le travail puisse la référencer avec wave:<id>, p.\u00A0ex. wave build "Build".`,
    'NL.E1101': (a: E1101Args) => {
        switch (a.reason) {
            case 'list':
                return `«\u00A0wave:\u00A0» accepte exactement un identifiant de vague\u00A0; un élément appartient à une seule vague au plus. Reçu ${q(a.value)}.`;
            case 'unknown':
                return `La vague ${q(a.value)} n'est pas déclarée. Vagues déclarées\u00A0: ${
                    a.declared.length > 0 ? a.declared.join(', ') : 'aucune'
                }. Ajoutez «\u00A0wave ${a.value}\u00A0» au-dessus de la première swimlane qui l'utilise.${suggestionText(a.suggestion)}`;
            case 'forward':
                return `La vague ${q(a.value)} est utilisée avant sa déclaration à la ligne ${a.line}. Déclarez les vagues au-dessus des swimlanes qui les utilisent.`;
            case 'not-a-wave':
                return `«\u00A0wave:\u00A0» doit nommer une vague, mais ${q(a.value)} est ${KIND_WITH_ARTICLE[a.kind]}.${suggestionText(a.suggestion)}`;
        }
    },
    'NL.E1102': (a: E1102Args) =>
        `${capitalize(entityText(a.entity))} a wave:${a.wave}, mais ${entityText(a.container)} qui le contient a wave:${a.containerWave}. La vague d'un conteneur s'applique à tout ce qu'il contient\u00A0; retirez l'une des deux propriétés wave:.`,
    'NL.E1103': (a: E1103Args) => {
        switch (a.reason) {
            case 'sequence': {
                const many = a.items.length > 1;
                const items = `${many ? 'Les éléments' : "L'élément"} ${a.items.map(q).join(', ')} (vague ${q(a.itemWave)})`;
                const ref = typeof a.ref === 'string' ? q(a.ref) : flowText(a.ref);
                return `${items} ${many ? 'viennent' : 'vient'} après ${ref} (vague ${q(a.refWave)}) dans ${flowText(a.flow)}. Le travail d'une swimlane ou d'un groupe s'exécute dans l'ordre, il doit donc aussi être ordonné par vague\u00A0: déplacez ${ref} sous ${q(a.last)}, ou changez leurs vagues.`;
            }
            case 'join':
                return `L'élément ${q(a.name)} (vague ${q(a.wave)}) vient après ${flowText(a.block)} dans ${flowText(a.flow)}, et ce bloc ne peut pas se terminer avant sa piste ${q(a.track)} (vague ${q(a.trackWave)}). Déplacez ${q(a.name)} au-dessus du bloc ou dans une piste distincte, ou changez l'une de leurs vagues.`;
            case 'after-item': {
                return a.container
                    ? `${capitalize(containerText(a.container))} a after:${a.refId}, mais ${a.refLastWork === undefined ? `${q(a.ref)} est` : `le couloir ${q(a.ref)} se termine avec ${q(a.refLastWork)}, qui est`} dans la vague ultérieure ${q(a.refWave)}. La vague ${q(a.refWave)} ne peut pas démarrer avant la fin de la vague ${q(a.wave)}, donc ${q(a.name)} (vague ${q(a.wave)}) à l'intérieur ne pourrait jamais démarrer\u00A0: déplacez ${q(a.name)} dans la vague ${q(a.refWave)} ou une vague ultérieure, ou retirez le after:.`
                    : `L'élément ${q(a.name)} (vague ${q(a.wave)}) a after:${a.refId}, mais ${a.refLastWork === undefined ? `${q(a.ref)} est` : `le couloir ${q(a.ref)} se termine avec ${q(a.refLastWork)}, qui est`} dans la vague ultérieure ${q(a.refWave)}. La vague ${q(a.refWave)} ne peut pas démarrer avant la fin de la vague ${q(a.wave)}, donc ${q(a.name)} ne pourrait jamais démarrer\u00A0: déplacez-le dans la vague ${q(a.refWave)} ou une vague ultérieure, ou retirez le after:.`;
            }
            case 'after-wave': {
                const kind = a.container?.kind === 'parallel' ? 'bloc parallèle' : 'groupe';
                return a.container
                    ? `${capitalize(containerText(a.container))} (vague ${q(a.wave)}) a after:${a.refId}, mais le travail ne peut pas attendre la fin de sa propre vague ni d'une vague ultérieure. Utilisez une vague antérieure, ou déplacez le ${kind} dans une vague ultérieure.`
                    : `L'élément ${q(a.name)} (vague ${q(a.wave)}) a after:${a.refId}, mais le travail ne peut pas attendre la fin de sa propre vague ni d'une vague ultérieure. Utilisez une vague antérieure, ou déplacez ${q(a.name)} dans une vague ultérieure.`;
            }
            case 'chain':
                return `L'élément ${q(a.name)} (vague ${q(a.wave)}) ne pourrait jamais démarrer\u00A0: via ${a.chain.join(' → ')}, il attend du travail qui ne peut pas démarrer avant la fin de la vague ${q(a.wave)}. Déplacez ${q(a.name)} dans une vague ultérieure, ou rompez la chaîne.`;
        }
    },
    'NL.E1104': (a: E1104Args) => {
        switch (a.reason) {
            case 'swimlane':
                return `«\u00A0wave:\u00A0» n'est pas autorisé sur la swimlane ${q(a.name)}\u00A0: une swimlane couvre toutes les vagues. Placez wave: sur ses éléments, ou regroupez-les dans «\u00A0group wave:${a.value}\u00A0».`;
            case 'milestone':
                return `«\u00A0wave:\u00A0» n'est pas autorisé sur le jalon ${q(a.name)}. Pour placer un jalon à la fin d'une vague, utilisez after:${a.value}.`;
            case 'other':
                return `«\u00A0wave:\u00A0» n'est pas autorisé sur ${KIND_DEFINITE[a.type]} ${q(a.name)}\u00A0; seuls item, group et parallel peuvent appartenir à une vague.`;
        }
    },
    'NL.E1105': (a: E1105Args) =>
        a.reason === 'before'
            ? `«\u00A0before:\u00A0» n'est pas autorisé sur la vague ${q(a.name)}. La fin d'une vague découle de ses éléments\u00A0; pour donner une échéance à une vague, ajoutez un jalon daté\u00A0: milestone ${a.name}-due date:<AAAA-MM-JJ> after:${a.name}.`
            : `«\u00A0${a.key}:\u00A0» n'est pas autorisé sur la vague ${q(a.name)}. L'étendue d'une vague découle de ses éléments\u00A0; seul after: (une ancre, un jalon daté ou une date ISO) peut retarder le début d'une vague.`,
    'NL.E1106': (a: E1106Args) =>
        `La vague ${q(a.name)} a after:${a.ref}, mais ${q(a.ref)} est ${KIND_WITH_ARTICLE[a.kind]}. Le after: d'une vague accepte seulement des ancres, des jalons datés ou une date ISO\u00A0; pour qu'une vague attende du travail, placez ce travail dans une vague antérieure.`,

    // Pauses (break)
    'NL.E1200': (a: E1200Args) => {
        switch (a.reason) {
            case 'too-few':
                return `Un break exige exactement deux parmi after:, before: et duration: pour fixer sa fenêtre ; celui-ci en a ${a.count}. Ajoutez-en ${
                    a.count === 0 ? 'deux' : 'un'
                } parmi ${ouList(a.missing.map((k) => `${k}:`))}.`;
            case 'too-many':
                return `Un break accepte exactement deux parmi after:, before: et duration: ; celui-ci a les trois. Retirez-en un : deux suffisent à fixer la fenêtre.`;
            case 'repeated':
                return `Un break accepte chacun de after:, before: et duration: une seule fois ; celui-ci répète ${a.key}:. Retirez le ${a.key}: en trop.`;
        }
    },
    'NL.E1201': (a: E1201Args) => {
        switch (a.reason) {
            case 'size':
                return `« size: » n'est pas autorisé sur un break : une pause n'a pas d'effort. Gardez le travail sur l'élément et donnez une durée à la pause avec duration:.`;
            case 'wave':
                return `« wave: » n'est pas autorisé sur un break. Pour reprendre dans une vague ultérieure, utilisez before:<vague> : la pause se termine à l'ouverture de cette vague.`;
            case 'other':
                return `« ${a.key}: » n'est pas autorisé sur un break ; seuls after:, before: et duration: décrivent une pause.`;
        }
    },
    'NL.E1202': (a: E1202Args) =>
        a.reason === 'two-splits'
            ? `after:${a.a} et before:${a.b} sont tous deux des décalages dans le travail de l'élément, ils désignent donc deux points de coupure. Donnez une date, une ancre, un jalon ou une vague à l'un des deux, ou utilisez duration:.`
            : `before:${a.a} et after:${a.b} indiquent tous deux le début de la pause. Associez before:<décalage> à duration:, ou after:<référence> à before:<référence>.`,
    'NL.E1203': (a: E1203Args) => {
        const reason = {
            zero: 'une pause ou un décalage doit être supérieur à zéro',
            percent: 'un pourcentage doit être supérieur à 0 % et au plus 100 %',
            list: 'un décalage ne peut pas être un élément de liste',
            'duration-list': 'une durée est une valeur unique, pas une liste',
        }[a.reason];
        return `${a.value} n'est pas un ${a.key} valide pour un break : ${reason}.`;
    },
    'NL.E1204': (a: E1204Args) => {
        switch (a.reason) {
            case 'not-later':
                return `Le break de ${q(a.name)} nomme la vague ${q(a.value)}, mais le travail qui le précède est dans la vague ${q(a.current)}. Nommez une vague ultérieure, ou retirez la vague de before:.`;
            case 'after-wave':
                return `after:${a.value} sur un break de ${q(a.name)} n'est pas autorisé, car ${q(a.name)} est dans la vague ${q(a.wave)}. Utilisez un décalage tel que after:2w.`;
            case 'container-wave': {
                const container: Record<BreakContainerKind, string> = {
                    group: 'groupe',
                    parallel: 'bloc parallèle',
                };
                return `Le break de ${q(a.name)} nomme la vague ${q(a.value)}, mais ${q(a.name)} reçoit la vague ${q(a.wave)} du ${container[a.container]} qui l'englobe. Placez wave: sur l'élément plutôt que sur le ${container[a.container]}.`;
            }
        }
    },
    'NL.E1205': (a: E1205Args) =>
        a.reason === 'floating-milestone'
            ? `${a.key}:${a.ref} sur un break de ${q(a.name)} référence le jalon ${q(a.ref)}, qui n'a pas de date. Les jalons sans date sont placés après tout le travail, un break ne peut donc pas lire quand il a lieu. Utilisez un jalon daté, une ancre, une date ou une vague.`
            : a.reason === 'not-schedulable'
              ? `${a.key}:${a.ref} sur un break de ${q(a.name)} désigne ${a.type} ${q(a.ref)}, contre lequel rien n'est planifié\u00A0: le break ne peut donc pas lire quand il a lieu. Utilisez un item, group, parallel, swimlane, milestone, anchor ou wave, ou une date.`
              : `before:${a.ref} sur un break de ${q(a.name)} référence ${q(a.ref)}, qui contient ${q(a.name)}. Il commence au plus tard avec ${q(a.name)}, la pause se terminerait donc avant d'avoir commencé. Utilisez une date, une ancre, un jalon, une vague ou du travail extérieur à ${q(a.ref)}.`,

    // Avertissements de mise en page
    'NL.W1002': (a: W1002Args) =>
        `Les barrières de vagues ne se sont pas stabilisées après ${a.passes} passes de mise en page\u00A0; le calendrier dessiné pourrait donc ne pas respecter l'ordre des vagues. La roadmap comporte probablement un conflit d'ordre que la validation n'a pas détecté.`,

    // Avertissements de vagues
    'NL.W1100': (a: W1100Args) => {
        const owner = ownerText(a);
        return a.reason === 'item'
            ? `before:${a.ref} sur ${owner} ne peut jamais être respecté\u00A0: ${owner} est dans la vague ${q(a.wave)}, qui ne peut pas démarrer avant la fin de ${q(a.ref)} (vague ${q(a.refWave)}). Le dépassement sera peint.`
            : `before:${a.ref} sur ${owner} ne peut jamais être respecté\u00A0: ${owner} est dans la vague ${q(a.wave)}, qui ne peut pas se terminer avant le début de la vague ${q(a.ref)}. Le dépassement sera peint.`;
    },
    'NL.W1101': (a: W1101Args) =>
        a.reason === 'milestone-declared-later'
            ? `after:${a.ref} sur le jalon ${q(a.name)} référence le jalon ${q(a.ref)}, qui n'a pas de date et est déclaré après lui. La mise en page résout les jalons dans l'ordre de déclaration, elle ignore donc ce after:. Déclarez ${q(a.ref)} avant ${q(a.name)}.`
            : `${a.key}:${a.ref} sur ${ownerText(a)} référence le jalon ${q(a.ref)}, qui n'a pas de date. Les jalons sans date sont placés après tout le travail, la mise en page ignore donc ce ${a.key}:. Référencez plutôt les prédécesseurs du jalon ou une vague.`,

    // Informations de mise en page
    'NL.I1006': (a: I1006Args) =>
        a.names.length === 1
            ? `La vague ${q(a.names[0])} ne sera pas affichée\u00A0: aucun élément ne lui est affecté.`
            : `Les vagues ${namesAndText(a.names)} ne seront pas affichées\u00A0: aucun élément ne leur est affecté.`,
    'NL.I1007': (a: I1007Args) =>
        `Le jalon ${q(a.name)} (${a.date}) est dépassé\u00A0: la vague ${q(a.wave)} se termine le ${a.end}.`,
    'NL.I1008': (a: I1008Args) =>
        `L'élément ${q(a.name)} est épinglé à ${a.pin} (${a.key}:), un jour non ouvré\u00A0; il démarre le ${a.start}.`,
    'NL.I1009': (a: I1009Args) =>
        a.slot === 'header'
            ? `attribution-position\u00A0: header n'a pas de place\u00A0: la roadmap n'a pas de carte d'en-tête et le coin supérieur gauche est trop petit\u00A0; la marque ${q('Powered by nowline')} est dessinée en bas à la place.`
            : a.pages
              ? `attribution-position\u00A0: swimlane n'a pas de place dans la dernière swimlane ${a.pages.length === 1 ? 'de la' : 'des'} ${pagesText(a.pages)}\u00A0; la marque ${q('Powered by nowline')} est dessinée en bas de chaque page.`
              : `attribution-position\u00A0: swimlane n'a pas de place sous l'onglet de la dernière swimlane\u00A0; la marque ${q('Powered by nowline')} est dessinée en bas à la place.`,
};
