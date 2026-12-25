import { describe, expect, test } from 'vitest';
import { fromDrop, isJunk, isPhoto, outputNames, toCsv } from '../src/core/files';

const names = (...paths: string[]) =>
  outputNames(paths.map((p) => ({ name: p.split('/').pop()!, folder: p.split('/').slice(0, -1).join('/') })));

describe('names in the ZIP', () => {
  test('keep the original name and class folder', () => {
    expect(names('5-D/Asha Rao.HEIC', '5-E/IMG_1.jpeg', 'scan.v2.png')).toEqual(['5-D/Asha Rao.jpg', '5-E/IMG_1.jpeg', 'scan.v2.jpg']);
  });
  test('never overwrite each other, even where capitals don’t count', () => {
    expect(names('5-D/IMG_1.jpg', '5-D/IMG_1.HEIC', '5-D/img_1.png', '5-E/IMG_1.jpg')).toEqual([
      '5-D/IMG_1.jpg', '5-D/IMG_1 (2).jpg', '5-D/img_1 (3).jpg', '5-E/IMG_1.jpg',
    ]);
  });
  test('a JPEG keeps its exact file name, ending included', () => {
    const raw = ['IMG_1.JPG', 'IMG_2.jpeg', 'IMG_3.JPEG', '7 छात्र.jpg', 'student no. 9.jpg', 'IMG_1.jpeg'];
    expect(names(...raw)).toEqual(raw);
  });
  test('a number added to a double never takes the name of another photo', () => {
    expect(names('a.jpg', 'a.jpg', 'a (2).jpg')).toEqual(['a.jpg', 'a (3).jpg', 'a (2).jpg']);
    expect(names('IMG_1.HEIC', 'IMG_1.jpg')).toEqual(['IMG_1 (2).jpg', 'IMG_1.jpg']);
  });
  test('saved as BMP, every name keeps its stem and folder and ends in .bmp', () => {
    const bmp = (...raw: string[]) => outputNames(raw.map((name) => ({ name, folder: '5-D' })), 'bmp').map((n) => n.slice(4));
    expect(bmp('IMG_1.JPG', 'IMG_2.jpeg', 'scan.v2.png', '7 छात्र.HEIC')).toEqual(['IMG_1.bmp', 'IMG_2.bmp', 'scan.v2.bmp', '7 छात्र.bmp']);
    expect(bmp('a.JPG', 'a.jpeg', 'a.BMP')).toEqual(['a (2).bmp', 'a (3).bmp', 'a.BMP']);
  });
  test('cannot climb out of the ZIP folder', () => {
    expect(names('../../x/a.jpg')).toEqual(['_/_/x/a.jpg']);
    expect(names('5:D/a?.jpg')).toEqual(['5_D/a_.jpg']);
  });
  test('Hindi names survive', () => {
    expect(names('कक्षा 5/आशा.jpg')).toEqual(['कक्षा 5/आशा.jpg']);
  });
});

test('photos are told apart from other files', () => {
  expect(isPhoto({ name: 'a.HEIC', type: '' })).toBe(true);
  expect(isPhoto({ name: 'list.xlsx', type: 'application/vnd.ms-excel' })).toBe(false);
  expect(isJunk('._IMG_1.jpg') && isJunk('.DS_Store') && isJunk('Thumbs.db')).toBe(true);
  expect(isJunk('IMG_1.jpg')).toBe(false);
});

test('the list opens safely in Excel', () => {
  expect(toCsv([['=1+1', 'a,b', 'say "hi"']])).toBe('\uFEFF\'=1+1,"a,b","say ""hi"""\r\n');
});

test('a directory cannot hide a card on extraction', () => {
  expect(names('A.jpg', 'a.JPG/x.jpg')).toEqual(['A (2).jpg', 'a.JPG/x.jpg']);
});

test('mixed drops keep files without entries and reject inaccessible items', async () => {
  const a = new File([], 'a.jpg'), b = new File([], 'b.jpg');
  const drop = (fallback: File | null) => ({
    items: [
      { kind: 'file', webkitGetAsEntry: () => ({ isFile: true, file: (ok: (f: File) => void) => ok(a) }) },
      { kind: 'file', webkitGetAsEntry: () => null, getAsFile: () => fallback },
    ],
  }) as unknown as DataTransfer;
  expect((await fromDrop(drop(b))).map(i => i.file.name)).toEqual(['a.jpg', 'b.jpg']);
  await expect(fromDrop(drop(null))).rejects.toThrow();
});
