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

// Keep IDs as text, including leading zeroes. Accept Excel clipboard TSV and quoted CSV.
export function parseList(input: string): Student[] {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const delimiter = text.split('\n').find(s => s.trim())?.includes('\t') ? '\t' : ',';
  const rows: Student[] = [];
  let row: string[] = [], field = '', quoted = false, closed = false, first = true;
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
      if (!cells.some(Boolean)) continue;
      const [roll, admission, name] = cells;
      const header = first && /^roll\b/i.test(roll!) && /^adm/i.test(admission ?? '') && /name/i.test(name ?? '');
      first = false;
      if (header && cells.length === 3) continue;
      if (cells.length !== 3 || !roll || !admission || !name)
        throw Error('Student ' + (rows.length + 1) + ' needs exactly three values — roll number, admission number and name.');
      rows.push({ roll, admission, name });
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

export function moveStudent(rows: Student[], student: Student, position: number) {
  const active = rows.filter(s => !s.absent);
  const from = active.indexOf(student);
  if (from < 0 || !Number.isInteger(position) || position < 1 || position > active.length) return rows;
  active.splice(from, 1);
  active.splice(position - 1, 0, student);
  let index = 0;
  return rows.map(s => s.absent ? s : active[index++]!);
}
