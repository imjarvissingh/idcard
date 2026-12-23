import type { Item } from './session';

export interface Student {
  roll: string;
  admission: string;
  name: string;
  absent?: boolean;
}
export type Naming = 'original' | 'admission' | 'roll';
export interface Roster {
  students: Student[];
  naming: Naming;
  order: number[];
}

/** A heading has no numbers in it, a student row always has a roll or admission number. */
const HEADING = /roll|adm|enrol|scholar|name|student|number|\bno\b|\bs\.? ?no|रोल|क्रम|प्रवेश|नाम/i;
const NAME = /name|student$|नाम/i;

// Keep IDs as text, including leading zeroes. Accept Excel clipboard TSV and quoted CSV.
export function parseList(input: string): Student[] {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const delimiter = text.split('\n').find(s => s.trim())?.includes('\t') ? '\t' : ',';
  const rows: Student[] = [];
  let row: string[] = [], field = '', quoted = false, closed = false, first = true, line = 0;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? '\n';
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === delimiter || ch === '\n') {
      row.push(field.trim());
      field = '';
      closed = false;
      if (ch !== '\n') continue;
      const cells = row;
      row = [];
      line++;
      if (!cells.some(Boolean)) continue;
      // Excel copies empty columns to the right of the table too.
      while (cells.length > 3 && !cells.at(-1)) cells.pop();
      const [roll, admission, name] = cells;
      const heading = first && !/\p{Nd}/u.test(cells.slice(0, 3).join('')) && HEADING.test(cells.join(' '));
      first = false;
      if (heading && cells.length === 3) {
        if (/adm|प्रवेश/i.test(roll!) || /roll|रोल/i.test(admission!) || !NAME.test(name!))
          throw Error('Put the columns in this order: roll number, admission number, name.');
        continue;
      }
      if (cells.length !== 3 || !roll || !admission || !name) {
        const who = cells.length === 3 && (name || admission || roll);
        throw Error(`Row ${line}${who ? ` (${who})` : ''} needs exactly three values: roll number, admission number and name.`);
      }
      if (/\uFFFD|\?\?/.test(cells.join(''))) throw Error(`Row ${line} has letters that were lost. Save the list from Excel as CSV UTF-8, or paste it.`);
      if (!/\p{L}/u.test(name)) throw Error(`Row ${line} has no name in the third column. Put roll number, admission number and name in that order.`);
      // Excel shortens long numbers to this form, and the digits it dropped can't be recovered.
      if (/^\d(\.\d+)?E\+?\d+$/i.test(admission)) throw Error(`Row ${line} has a shortened admission number (${admission}). Format that column as text in Excel first.`);
      rows.push({ roll, admission, name: name.replace(/\s+/g, ' ') });
    } else if (ch === '"' && !field && !closed) quoted = true;
    else if (ch === '"' || (closed && ch.trim())) throw Error('Check the quotes in the class list.');
    else field += ch;
  }
  if (quoted) throw Error('The last quoted field is unfinished.');
  if (!rows.length) throw Error('Add at least one student.');
  return rows;
}

export function proposedName(item: Pick<Item, 'name'>, student: Student | undefined, naming: Naming) {
  if (!student || naming === 'original') return item.name;
  return (naming === 'admission' ? student.admission : student.roll + ' ' + student.name) + '.jpg';
}

const byNumber = new Intl.Collator(undefined, { numeric: true }).compare;

/** Signs that names could land on the wrong faces even though the counts agree. */
export function orderWarnings(photos: Pick<Item, 'id' | 'name' | 'original' | 'captured'>[], students: Student[]): string[] {
  const out: string[] = [];
  const seen = new Map<string, string>();
  for (const s of students) {
    const key = s.admission.toLowerCase();
    if (seen.has(key)) out.push(`Admission number ${s.admission} is on the list twice: ${seen.get(key)} and ${s.name}.`);
    else seen.set(key, s.name);
  }
  const file = (p: (typeof photos)[number]) => (p.original ?? p.name).replace(/( \(\d+\))?\.[^.]+$/, '');
  if (new Set(photos.map((p) => file(p).replace(/\d+/g, '#').toLowerCase())).size > 1)
    out.push('These photos seem to come from more than one phone or camera. Check the order.');
  else if (photos.every((p) => p.captured)) {
    const times = [...photos].sort((a, b) => byNumber(file(a), file(b))).map((p) => p.captured!);
    if (times.some((t, n) => n > 0 && t < times[n - 1]!)) out.push('Camera times and file numbers disagree. Check the order.');
  }
  return out;
}

export function moveStudent(rows: Student[], student: Student, position: number) {
  const active = rows.filter(s => !s.absent);
  const from = active.indexOf(student);
  if (from < 0 || !Number.isInteger(position) || position < 1 || position > active.length) return rows;
  active.splice(from, 1);
  active.splice(position - 1, 0, student);
  let index = 0;
  return rows.map(s => s.absent ? s : active[index++]!);
}
