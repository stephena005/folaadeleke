// What an edition is, and how a certificate states its place in one.
//
// An edition label reads "Edition of 15" or, with artist's proofs,
// "Edition of 15 + 2 AP". The wall (data-edition on prints/index.html), the
// /editions page and the certificates all use that one form.
//
// A certificate carries its place in the edition in two spans the parser
// already reads, and, since artist's proofs, the whole edition in an
// attribute on .edition-section:
//
//   numbered   <div class="edition-section" data-edition="Edition of 15 + 2 AP">
//                <span class="edition-num">2</span>…<span class="edition-total">15</span>
//   proof      <div class="edition-section" data-edition="Edition of 15 + 2 AP">
//                <span class="edition-num">AP 1</span>…<span class="edition-total">2</span>
//
// A proof's total is the number of proofs, the usual "AP 1/2". The attribute
// is required on a proof (a proof means nothing without the edition it sits
// beside) and optional on a numbered certificate: the 43 issued before
// December 2026 have none, and read exactly as they always did. Every
// certificate for a work with proofs should carry it, so the buyer of a
// numbered print is told the proofs exist (California's print disclosure law
// asks for this; it is good practice everywhere).

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen',
  'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** 2 → "two", 25 → "twenty-five"; outside 1–99 the digits. */
export function toWords(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 99) return String(value);
  if (n < 20) return WORDS[n];
  const ones = n % 10;
  return ones ? `${TENS[Math.floor(n / 10)]}-${WORDS[ones]}` : TENS[Math.floor(n / 10)];
}

export const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Edition of 15" / "Edition of 15 + 2 AP" → { size, proofs, label }; null if it does not parse. */
export function parseEdition(label) {
  const m = String(label ?? '').trim().match(/^Edition of (\d+)(?:\s*\+\s*(\d+)\s*APs?)?$/i);
  if (!m || +m[1] < 1) return null;
  const size = +m[1], proofs = m[2] ? +m[2] : 0;
  return { size, proofs, label: proofs ? `Edition of ${size} + ${proofs} AP` : `Edition of ${size}` };
}

export class EditionError extends Error {}

/**
 * A certificate's place in its edition, from its edition number, total and
 * optional data-edition label (all plain text). Throws EditionError when they
 * contradict each other.
 *
 *   { proof, number, of, size, proofs, label, stated }
 *
 * `of` is what the certificate prints after the slash: the edition size for
 * a numbered print, the number of proofs for a proof. `stated` is whether the
 * certificate carries data-edition.
 */
export function certificateEdition({ editionNumber, editionTotal, editionLabel }, where = 'certificate') {
  const num = String(editionNumber ?? '').trim();
  const of = Number(String(editionTotal ?? '').trim());
  const ap = num.match(/^AP\s*(\d+)$/i);
  const number = ap ? Number(ap[1]) : Number(num);
  if (!Number.isInteger(number) || number < 1) throw new EditionError(`${where}: edition number "${num}" is neither a number nor "AP n"`);
  if (!Number.isInteger(of) || of < 1) throw new EditionError(`${where}: edition total "${editionTotal}" is not a number`);
  if (number > of) throw new EditionError(`${where}: ${num} of ${of} — the number is larger than the total`);

  const stated = editionLabel != null && String(editionLabel).trim() !== '';
  const parsed = stated ? parseEdition(editionLabel) : null;
  if (stated && !parsed) throw new EditionError(`${where}: data-edition "${editionLabel}" does not read as "Edition of N" or "Edition of N + M AP"`);

  if (ap) {
    if (!parsed) throw new EditionError(`${where}: an artist's proof must state its edition — add data-edition="Edition of N + ${of} AP" to .edition-section`);
    if (parsed.proofs !== of) throw new EditionError(`${where}: AP ${number}/${of}, but data-edition says "${parsed.label}" (${parsed.proofs} AP)`);
    return { proof: true, number, of, size: parsed.size, proofs: parsed.proofs, label: parsed.label, stated };
  }
  if (parsed && parsed.size !== of) throw new EditionError(`${where}: ${number}/${of}, but data-edition says "${parsed.label}"`);
  return { proof: false, number, of, size: of, proofs: parsed?.proofs ?? 0, label: parsed?.label ?? `Edition of ${of}`, stated };
}

// ── wording, shared by the verify page and the delivery email ───────────
// Each returns plain text with typographic apostrophes; escape it for HTML
// with the caller's own helper. A certificate without proofs reads exactly
// as the certificates issued before December 2026.

/** "Edition 2 of 15" / "Artist’s proof 1 of 2". */
export function editionPhrase(e) {
  return e.proof ? `Artist’s proof ${e.number} of ${e.of}` : `Edition ${e.number} of ${e.of}`;
}

/** Footer reference: "edition 2/15" / "artist’s proof 1/2". */
export function editionRef(e) {
  return e.proof ? `artist’s proof ${e.number}/${e.of}` : `edition ${e.number}/${e.of}`;
}

/** Sign-off: "Two of fifteen" / "Artist’s proof one of two". */
export function editionWords(e) {
  return e.proof ? `Artist’s proof ${toWords(e.number)} of ${toWords(e.of)}` : `${capitalise(toWords(e.number))} of ${toWords(e.of)}`;
}

/** The line under the big number. */
export function editionNote(e) {
  if (e.proof) {
    return `One of ${toWords(e.proofs)} artist’s proofs, set aside from the edition of ${toWords(e.size)}. No further proofs will be made.`;
  }
  if (e.proofs) {
    return `Once they’re gone, they’re gone. ${capitalise(toWords(e.size))} numbered prints and ${toWords(e.proofs)} artist’s proof${e.proofs === 1 ? '' : 's'}, and no more.`;
  }
  return 'Once they’re gone, they’re gone. There will be no further prints in this edition.';
}

/** The certificate's top strip: ["NO RESTOCK", "ONE OF FIFTEEN"] / ["ARTIST’S PROOF", "ONE OF TWO"]. */
export function editionStrip(e) {
  return [e.proof ? 'ARTIST’S PROOF' : 'NO RESTOCK', `ONE OF ${toWords(e.of).toUpperCase()}`];
}

/** The Edition row of the verify page's detail list. */
export function editionLine(e) {
  const whole = `edition of ${e.size} + ${e.proofs} AP`;
  if (e.proof) return `Artist’s proof ${e.number} of ${e.of} · ${whole}`;
  return e.proofs ? `${e.number} of ${e.of} · ${whole}` : `${e.number} of ${e.of}`;
}

/** The email panel's corner tag: "No restock" / "Artist’s proof". */
export const editionTag = (e) => (e.proof ? 'Artist’s proof' : 'No restock');

/** The big number's left half: "2" / "AP 1". */
export const editionMark = (e) => (e.proof ? `AP ${e.number}` : String(e.number));
