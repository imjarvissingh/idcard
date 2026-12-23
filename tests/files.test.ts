import { describe, expect, test } from 'vitest';
import { isJunk, isPhoto, outputNames, toCsv } from '../src/core/files';

const names = (...paths: string[]) =>
  outputNames(paths.map((p) => ({ name: p.split('/').pop()!, folder: p.split('/').slice(0, -1).join('/') })));

describe('names in the ZIP', () => {
  test('keep the original name and class folder', () => {
    expect(names('5-D/Asha Rao.HEIC', '5-E/IMG_1.jpeg', 'scan.v2.png')).toEqual(['5-D/Asha Rao.jpg', '5-E/IMG_1.jpg', 'scan.v2.jpg']);
  });
  test('never overwrite each other, even where capitals don’t count', () => {
    expect(names('5-D/IMG_1.jpg', '5-D/IMG_1.HEIC', '5-D/img_1.png', '5-E/IMG_1.jpg')).toEqual([
      '5-D/IMG_1.jpg', '5-D/IMG_1 (2).jpg', '5-D/img_1 (3).jpg', '5-E/IMG_1.jpg',
    ]);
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
