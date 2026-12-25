import { expect, test } from 'vitest';
import { moveStudent, orderWarnings, parseList, proposedName } from '../src/core/roster';
import { outputNames, toCsv } from '../src/core/files';
import { Session } from '../src/core/session';
import type { Processor } from '../src/core/processor';
import { captureTime } from '../src/core/capture';

test('quoted CSV, BOM, leading zeroes and Excel clipboard', () => {
  const a = parseList('\uFEFFRoll No,Admission no,Student name\r\n01,0001,"Rao, ""Mira"""\r\n');
  expect(a).toEqual([{ roll: '01', admission: '0001', name: 'Rao, "Mira"' }]);
  expect(parseList('01\t002\tमीरा\n\n02\t003\tSam')).toHaveLength(2);
  for (const bad of ['', '1,2', '1,2,', '1,2,"Mira', '1,2,a,b']) expect(() => parseList(bad)).toThrow();
});
test('moving a student shifts present names and keeps absent rows', () => {
  const rows = parseList('1,A,A\n2,B,B\n3,C,C\n4,D,D');
  rows[1]!.absent = true;
  expect(moveStudent(rows, rows[3]!, 1).map(r => r.name)).toEqual(['D','B','A','C']);
  expect(moveStudent(rows, rows[0]!, 0)).toBe(rows);
});
test('safe, unique filenames and Excel formula protection', () => {
  const s = { roll: '01', admission: 'CON', name: 'M/A:?' };
  const names = (['original','admission','roll','roll'] as const).map(mode =>
    ({ folder: 'A', name: proposedName({ name: 'x.png' }, s, mode) }));
  expect(outputNames(names)).toEqual(['A/x.jpg','A/_CON.jpg','A/01 M_A__.jpg','A/01 M_A__ (2).jpg']);
  expect(toCsv([[' =1+2']])).toContain("' =1+2");
});


const pick = (name: string, folder = '7-A') => ({ file: new File([], name), folder });
function setup() {
  const sheets: string[][] = [];
  const processor: Processor = {
    lanes: 1,
    async process(file) {
      return {
        jpeg: new Uint8Array([1]),
        analysis: {
          width: 1200, height: 1400, faceCount: file.name === 'repeat.jpg' ? 2 : 1,
          backdrop: null, quality: null,
          face: { eyes: {x:600,y:600}, centreX: {x:600,y:620}, tilt:0, outline:[],
            hairAbove:null, hairCut:false, headHeight:400 },
        },
      };
    },
    async render() { return new Uint8Array([2]); },
    async convert() { return new Uint8Array([4]); },
    async sheet(photos) { sheets.push(photos.map(p => p.name)); return new Uint8Array([3]); },
    async preview() { throw Error(); },
  };
  return { session: new Session(processor), sheets, processor };
}
test('per-class mappings use actual duplicate-safe ZIP names on sheets and in CSV, including retakes', async () => {
  const { session, sheets } = setup();
  session.add([pick('2.jpg'), pick('10.jpg'), pick('3.jpg', '7-B')]);
  await session.settled();
  const order = session.get().items.slice(0, 2).map(i => i.id);
  const students = parseList('1,A/1,Mira\n2,A:1,Dev');
  expect(() => session.applyList('7-A', { order, students, naming: 'roll' }, new Set([order[0]!]))).toThrow();
  session.applyList('7-A', { order, students, naming: 'admission' }, new Set());
  session.approve(order[0]!);
  session.replace(order[0]!, pick('repeat.jpg').file);
  await session.settled();
  expect(session.get().items[0]).toMatchObject({ folder:'7-A', original:'2.jpg', student:students[0], approved:false, flags:['several-faces'] });
  const zip = await session.zip('all');
  expect(sheets).toEqual([['A_1.jpg','A_1 (2).jpg'],['3.jpg']]);
  const text = await zip.blob.text();
  expect(text).toContain('7-A/A_1.jpg,7-A,1,A/1,Mira,2.jpg,repeat.jpg');
  expect(text).toContain('7-A/A_1 (2).jpg,7-A,2,A:1,Dev,10.jpg,10.jpg');
  session.add([pick('11.jpg')]);
  await expect(session.zip('all')).rejects.toThrow(/unmatched/);
  session.clear();
  expect(session.roster('7-A')).toBeUndefined();
});
test('a retake supersedes a photo still being analysed', async () => {
  const { session } = setup();
  session.add([pick('old.jpg')]);
  session.replace(1, pick('repeat.jpg').file);
  await session.settled();
  expect(session.get().items[0]?.flags).toEqual(['several-faces']);
  session.clear();
});


test('uses the JPEG camera timestamp and ignores missing or corrupt capture times', async () => {
  const bytes = new Uint8Array(70);
  bytes.set([255,216,255,225,0,66,69,120,105,102,0,0,73,73,42,0,8,0,0,0]);
  bytes.set([1,0,105,135,4,0,1,0,0,0,24,0,0,0],20);
  bytes.set([1,0,3,144,2,0,20,0,0,0,38,0,0,0],36);
  bytes.set(new TextEncoder().encode('2026:09:30 12:14:01'),50);
  expect(await captureTime(new File([bytes], 'shot.jpg'))).toBe('2026:09:30 12:14:01');
  bytes[46] = 200;
  expect(await captureTime(new File([bytes], 'shot.jpg'))).toBeUndefined();
  expect(await captureTime(new File([], 'shot.png'))).toBeUndefined();
});

test('applied shooting order and duplicate numbering survive a ready-only export', async () => {
  const { session, sheets } = setup();
  session.add([pick('first.jpg'), pick('repeat.jpg')]);
  await session.settled();
  const students = parseList('1,001,One\n2,001,Two');
  session.applyList('7-A', { order: [2, 1], students, naming: 'admission' }, new Set());
  await session.zip('ready');
  expect(sheets).toEqual([['001 (2).jpg']]);
  expect(session.get().items.map(i => i.name)).toEqual(['repeat.jpg','first.jpg']);
  session.clear();
});

test('long Unicode names fit the byte limit and preserve the duplicate suffix', () => {
  const entry = { name: '🤖'.repeat(200) + '.jpg', folder: '' };
  const names = outputNames([entry, entry]);
  expect(Buffer.byteLength(names[1]!)).toBeLessThanOrEqual(255);
  expect(names[1]).toMatch(/ \(2\).jpg$/);
});

test('excluding a repeat and marking a student absent do not consume positions', async () => {
  const { session } = setup();
  session.add([pick('1.jpg'), pick('2.jpg'), pick('3.jpg')]);
  await session.settled();
  const students = parseList('01,A1,First\n02,A2,Absent\n03,A3,Last');
  students[1]!.absent = true;
  session.applyList('7-A', { order: [1, 2, 3], students, naming: 'original' }, new Set([2]));
  const { blob } = await session.zip('all');
  const text = await blob.text();
  expect(text).toContain('7-A/1.jpg,7-A,01,A1,First');
  expect(text).toContain('7-A/3.jpg,7-A,03,A3,Last');
  expect(text).not.toContain('A2,Absent');
  session.applyList('7-A', null, new Set());
  expect(await (await session.zip('all')).blob.text()).not.toContain('Student files.csv');
  session.clear();
});

test('import does not synchronously read metadata for the entire folder', async () => {
  const { session } = setup();
  let reads = 0;
  const files = Array.from({ length: 20 }, (_, i) => {
    const picked = pick(i + '.jpg');
    Object.defineProperty(picked.file, 'lastModified', { get: () => { reads++; return i; } });
    return picked;
  });
  session.add(files);
  expect(reads).toBe(1);
  await session.settled();
  expect(session.get().items.at(-1)?.fileTime).toBe(19);
  session.clear();
});

const H = 'Roll No\tAdm No\tName\n';
test.each([
  ['S.No,Scholar No.,Student', 'no digits in a heading'],
  ['R. No.\tEnrolment number\tNAME OF STUDENT', 'another heading'],
  ['अनुक्रमांक\tप्रवेश संख्या\tनाम', 'a Hindi heading'],
])('a heading row is never taken for a student: %s', (heading) => {
  const cut = heading.includes('\t') ? '\t' : ',';
  expect(parseList(`${heading}\n${['1', '007', 'मीरा राव'].join(cut)}`)).toEqual([{ roll: '1', admission: '007', name: 'मीरा राव' }]);
});
test('a first student without a number in the roll column is kept', () => {
  expect(parseList('A,B,Mira\nC,D,Dev')).toHaveLength(2);
});
test('columns in another order are refused instead of naming files wrongly', () => {
  expect(() => parseList('Name\tRoll\tAdm No\nMira\t1\t007')).toThrow(/order/);
  expect(() => parseList('Adm No\tRoll No\tName\n007\t1\tMira')).toThrow(/order/);
  expect(() => parseList('Mira\t1\t007')).toThrow(/name/i);
});
test('Excel rows with empty columns after the name are read, and a missing cell names its row', () => {
  expect(parseList(H + '1\t007\tMira\t\t\n\t\t\t\t\n2\t008\tDev\t\t')).toHaveLength(2);
  expect(() => parseList(H + '1\t007\tMira\n2\t\tDev')).toThrow(/Row 3.*Dev/);
  expect(() => parseList(H + '1\t007\tMira\n2\t008\t')).toThrow(/Row 3/);
  expect(() => parseList('S.No\tRoll No\tAdm No\tName\n1\t1\t007\tMira')).toThrow(/three/);
});
test('names Excel has already damaged are refused', () => {
  expect(() => parseList('1,007,????')).toThrow(/UTF-8/);
  expect(() => parseList('1,007,\uFFFDmira')).toThrow(/UTF-8/);
  expect(() => parseList('1,2.02E+11,Mira')).toThrow(/admission/i);
});
test('a line break inside a name cell becomes a space', () => {
  expect(parseList('1,007,"Mira\nRao"')[0]!.name).toBe('Mira Rao');
});

const shot = (id: number, name: string, captured?: string) => ({ id, name, captured, original: undefined });
test('warns when a class list or shooting order could put names on the wrong faces', () => {
  const s = parseList('1,007,Mira\n2,007,Dev');
  expect(orderWarnings([shot(1, 'IMG_1.jpg', '2026:11:26 10:00:00'), shot(2, 'IMG_2.jpg', '2026:11:26 10:00:09')], s.slice(0, 1))).toEqual([]);
  expect(orderWarnings([shot(1, 'IMG_1.jpg'), shot(2, 'IMG_2.jpg')], s)[0]).toMatch(/007.*Mira.*Dev/);
  // Two phones: the file numbers and the clocks tell different stories.
  expect(orderWarnings([shot(1, 'IMG_1.jpg', '2026:11:26 10:00:09'), shot(2, 'IMG_2.jpg', '2026:11:26 10:00:00')], [])[0]).toMatch(/disagree/);
  expect(orderWarnings([shot(1, 'IMG_5094.jpg'), shot(2, 'IMG_20261126_100728.jpg')], [])[0]).toMatch(/more than one/);
  expect(orderWarnings([shot(1, 'IMG_5094.jpg'), shot(2, 'IMG_5094 (1).JPEG')], [])).toEqual([]);
});
test('a camera with no clock set counts as having no time', async () => {
  const bytes = new Uint8Array(70);
  bytes.set([255,216,255,225,0,66,69,120,105,102,0,0,73,73,42,0,8,0,0,0]);
  bytes.set([1,0,105,135,4,0,1,0,0,0,24,0,0,0],20);
  bytes.set([1,0,3,144,2,0,20,0,0,0,38,0,0,0],36);
  bytes.set(new TextEncoder().encode('0000:00:00 00:00:00'),50);
  expect(await captureTime(new File([bytes], 'shot.jpg'))).toBeUndefined();
});

test('Hindi names reach the ZIP, the captions and the list, and formulas stay text', async () => {
  const { session, sheets } = setup();
  session.add([pick('1.jpg'), pick('2.jpg')]);
  await session.settled();
  session.applyList('7-A', { order: [1, 2], naming: 'roll', students: parseList('01,0007,मीरा राव\n02,@SUM(A1),=Dev') }, new Set());
  const text = await (await session.zip('all')).blob.text();
  expect(sheets).toEqual([['01 मीरा राव.jpg', '02 =Dev.jpg']]);
  expect(text).toContain('7-A/01 मीरा राव.jpg,7-A,01,0007,मीरा राव');
  expect(text).toContain(",'@SUM(A1),'=Dev,");
  session.clear();
});

test('a photo put back or left out after names are applied never moves another name', async () => {
  const { session } = setup();
  session.add([pick('1.jpg'), pick('2.jpg'), pick('3.jpg')]);
  await session.settled();
  session.applyList('7-A', { order: [1, 2, 3], naming: 'roll', students: parseList('1,A1,One\n2,A2,Two') }, new Set([1]));
  const names = () => session.get().items.map((i) => i.student?.name);
  session.leaveOut(2);
  await session.settled();
  expect(names()).toEqual([undefined, 'One', 'Two']);
  session.leaveOut(1, false);
  await session.settled();
  expect(names()).toEqual([undefined, 'One', 'Two']);
  await expect(session.zip('all')).rejects.toThrow(/unmatched/);
  session.clear();
});

test('class colour matching still works after a retake and a left-out photo', async () => {
  const { session, processor } = setup();
  const plain = processor.process;
  const wall = (warm: boolean) => ({ colour: (warm ? [214, 190, 152] : [220, 212, 194]) as [number, number, number], level: 0.6, plain: true });
  processor.process = async (file, s) => {
    const r = await plain(file, s);
    return { ...r, analysis: { ...r.analysis, backdrop: { ...wall(file.name.includes('warm')) } as never } };
  };
  const drawn: unknown[] = [];
  processor.render = async (_f, o) => { drawn.push(o.balance); return new Uint8Array([2]); };
  session.add(['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg', '6 warm.jpg'].map((n) => pick(n)));
  await session.settled();
  const balance = (n: number) => session.get().items[n]!.balance;
  expect(balance(5)).toBeTruthy();
  session.replace(6, pick('retake.jpg').file);
  await session.settled();
  expect(balance(5)).toBeUndefined();
  session.leaveOut(1);
  session.replace(2, pick('retake warm.jpg').file);
  await session.settled();
  expect(balance(1)).toBeTruthy();
  expect(drawn.at(-1)).toEqual(balance(1));
  session.clear();
});

test('a partial ZIP keeps the refresh warning until all crops are exported', async () => {
  const { session } = setup();
  session.add([pick('good.jpg'), pick('repeat.jpg')]);
  expect((await session.zip('ready')).count).toBe(1);
  expect(session.get().downloaded).toBe(false);
  expect((await session.zip('all')).count).toBe(2);
  expect(session.get().downloaded).toBe(true);
});

test('a sheet cannot overwrite a student JPEG on extraction', async () => {
  const { session } = setup();
  session.add([pick('good.jpg', ''), pick('Photos_A4_sheet_1.jpg', 'A4 sheets')]);
  const { blob } = await session.zip('all');
  const contents = await blob.text();
  expect(contents).toContain('A4 sheets/Photos_A4_sheet_1.jpg');
  expect(contents).toContain('A4 sheets/Photos_A4_sheet_1 (2).jpg');
});

test('nested class directories cannot collide with sheets or reports', async () => {
  const { session } = setup();
  session.add([
    pick('good.jpg', ''), pick('repeat.jpg', 'photos to check.csv'),
    pick('good.jpg', 'A4 sheets/Photos_A4_sheet_1.jpg'),
  ]);
  const { blob } = await session.zip('all');
  const contents = await blob.text();
  expect(contents).toContain('Photos to check (2).csv');
  expect(contents).toContain('A4 sheets/Photos_A4_sheet_1 (2).jpg');
});

test('a photo with no face doesn’t keep the refresh warning on once every crop is exported', async () => {
  const { session, processor } = setup();
  const process = processor.process;
  processor.process = async (file, settings) => {
    const done = await process(file, settings);
    return file.name === 'board.jpg' ? { jpeg: null, analysis: { ...done.analysis, face: null, faceCount: 0 } } : done;
  };
  session.add([pick('good.jpg'), pick('repeat.jpg'), pick('board.jpg')]);
  expect((await session.zip('ready')).count).toBe(1);
  expect(session.get().downloaded).toBe(false);
  expect((await session.zip('all')).count).toBe(2);
  expect(session.get().downloaded).toBe(true);
  // Saving some of them again loses nothing. A new photo does need saving.
  await session.zip('ready');
  expect(session.get().downloaded).toBe(true);
  session.add([pick('late.jpg')]);
  await session.zip('ready');
  expect(session.get().downloaded).toBe(false);
});
