/** A readable title from a file name: "Cello-Suite_No-1.pdf" becomes "Cello Suite No 1". */
export function titleFromFile(fileName: string) {
  const base = fileName.replace(/\.pdf$/i, '');
  // Dashes stand in for spaces only when the name has no real ones ("Saint-Saëns The Swan" keeps its dash).
  const name = base.replace(/\s/.test(base) ? /_+/g : /[_-]+/g, ' ');
  return name.replace(/\s+/g, ' ').trim() || fileName;
}

/** File names that say nothing about the music, such as "scan0003" or "IMSLP12345". */
export const EMPTY_NAME = /^(scan|img|image|doc|document|untitled|file|imslp|pdf|new)?[\s\d().-]*$/i;
/** PDF titles and authors left behind by software, not written by a person. */
const SOFTWARE_TEXT = /untitled|microsoft word|\bscan|\b(user|admin|owner|unknown)\b|@|\.(pdf|docx?|mus|musx|sib|mscz|indd)$/i;
export const written = (text: string) => text.length >= 2 && text.length <= 80 && !SOFTWARE_TEXT.test(text);
