// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Processor } from '../src/core/processor';
import { Session } from '../src/core/session';
import type { Analysis } from '../src/core/types';
import { App } from '../src/ui/app';

// The screens, driven the way staff use them. Photo work is replaced by instant made-up results.
const face = (over: Partial<Analysis> = {}): Analysis => ({
  width: 1000, height: 1400, faceCount: 1,
  face: { eyes: { x: 500, y: 600 }, centreX: { x: 500, y: 640 }, tilt: 0, headHeight: 400, hairAbove: null, hairCut: false, outline: [{ x: 500, y: 700 }] },
  quality: { sharpness: 200, eyeOpening: 0.3, blink: 0.1, irisLight: 0.05, turned: 0 },
  backdrop: null,
  ...over,
});
const RESULTS: Record<string, Analysis> = {
  'good.jpg': face(),
  'blink.jpg': face({ quality: { sharpness: 200, eyeOpening: 0.05, blink: 0.7, irisLight: 0.05, turned: 0 } }),
  'board.jpg': face({ face: null, quality: null, faceCount: 0 }),
};
const fake: Processor = {
  lanes: 2,
  async process(file) {
    const analysis = RESULTS[file.name];
    if (!analysis) throw new Error('unreadable');
    return { analysis, jpeg: analysis.face ? new Uint8Array([1, 2, 3]) : null };
  },
  render: async () => new Uint8Array([4, 5, 6]),
  sheet: async () => new Uint8Array([7]),
  convert: async () => new Uint8Array([8]),
  preview: async () => ({ image: { close() {} } as ImageBitmap, scale: 1 }),
};
const urls = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
const file = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('credits the developer before and after photos are added', async () => {
  const { container } = render(<App session={new Session(fake, { urls })} save={() => {}} />);
  expect(container.querySelector('.foot')!.textContent).toBe('Developed by Ayushman Singh');
  cleanup();
  open('good.jpg');
  expect(await screen.findByText('Developed by Ayushman Singh')).toBeTruthy();
});

function open(...names: string[]) {
  const session = new Session(fake, { urls });
  const save = vi.fn();
  render(<App session={session} save={save} />);
  if (names.length) fireEvent.change(document.querySelector('input[aria-label="Choose photos"]')!, { target: { files: names.map(file) } });
  return { session, save };
}
const card = (name: string) => screen.getByTitle(name).closest('li')!;
const button = (name: RegExp | string, inside: HTMLElement = document.body) => within(inside).getByRole('button', { name });

describe('staff screens', () => {
  test('start with one clear place to add photos', () => {
    open();
    expect(screen.getByText('Drop student photos or class folders here')).toBeTruthy();
    expect(screen.queryByText(/^Download/)).toBeNull();
  });

  test('say what is wrong with each photo and count them', async () => {
    open('good.jpg', 'blink.jpg', 'board.jpg', 'broken.jpg');
    await waitFor(() => expect(within(card('broken.jpg')).getByText('Can’t open this file')).toBeTruthy());
    expect(within(card('blink.jpg')).getByText('Eyes may be closed')).toBeTruthy();
    expect(within(card('board.jpg')).getByText('No face found')).toBeTruthy();
    expect(button(/^No crop/).textContent).toBe('No crop 2');
    fireEvent.click(button(/^Check/));
    expect(screen.queryByTitle('good.jpg')).toBeNull();
    expect(card('blink.jpg')).toBeTruthy();
  });

  test('ask before downloading photos that still have a warning', async () => {
    const { save } = open('good.jpg', 'blink.jpg');
    await waitFor(() => expect((button('Download 2 photos') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button('Download 2 photos'));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(button('Download 1 photo without warnings'));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]![1]).toMatch(/^id-card-photos-\d{4}-\d\d-\d\d\.zip$/);
  });

  test('when everything is fine, only ask for the file type', async () => {
    const { save } = open('good.jpg', 'blink.jpg');
    await waitFor(() => button('Looks fine'));
    fireEvent.click(button('Looks fine'));
    await waitFor(() => expect(screen.queryByText('Eyes may be closed')).toBeNull());
    fireEvent.click(button('Download 2 photos'));
    const ask = await screen.findByRole('alertdialog');
    expect((within(ask).getByLabelText('Same as raw photos') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(button('Cancel', ask));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(button('Download 2 photos'));
    fireEvent.click(button('Download 2 photos', await screen.findByRole('alertdialog')));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(await save.mock.calls[0]![0].text()).toContain('good.jpg');
  });

  test('choose 60 × 70 pixels at download, and go back', async () => {
    const { session, save } = open('good.jpg');
    await waitFor(() => expect((button('Download 1 photo') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button('Download 1 photo'));
    const ask = await screen.findByRole('alertdialog');
    expect((within(ask).getByLabelText('35 × 45 mm, school ID') as HTMLInputElement).checked).toBe(true);
    expect(within(ask).queryByLabelText('25 × 35 mm, small')).toBeNull();
    fireEvent.click(within(ask).getByLabelText('60 × 70 pixels'));
    await waitFor(() => expect(session.get().settings.pixels).toEqual({ width: 60, height: 70 }));
    await waitFor(() => expect((button('Download 1 photo', ask) as HTMLButtonElement).disabled).toBe(false));
    // The panel stays open while the photos are cut again.
    expect(screen.getByRole('alertdialog')).toBe(ask);
    expect(screen.getByText('60 × 70 pixels, JPG')).toBeTruthy();
    expect((screen.getByLabelText('Photo size') as HTMLSelectElement).value).toBe('pixels');
    fireEvent.click(button('Download 1 photo', ask));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]![1]).toMatch(/^id-card-photos-\d{4}-\d\d-\d\d-60x70\.zip$/);
    expect(await save.mock.calls[0]![0].text()).toContain('good.jpg');

    fireEvent.click(button('Download 1 photo'));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByLabelText('35 × 45 mm, school ID'));
    await waitFor(() => expect(session.get().settings).toMatchObject({ pixels: null, widthMm: 35, heightMm: 45 }));
  });

  test('keep a size from card settings as a choice at download', async () => {
    const { session } = open('good.jpg');
    session.update({ widthMm: 25, heightMm: 35 });
    await waitFor(() => expect((button('Download 1 photo') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button('Download 1 photo'));
    const ask = await screen.findByRole('alertdialog');
    expect((within(ask).getByLabelText('25 × 35 mm, small') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(ask).getByLabelText('60 × 70 pixels'));
    await waitFor(() => expect((within(ask).getByLabelText('60 × 70 pixels') as HTMLInputElement).checked).toBe(true));
    expect(within(ask).getByLabelText('25 × 35 mm, small')).toBeTruthy();
  });

  test('download as BMP, and remember it', async () => {
    const { session, save } = open('good.jpg');
    await waitFor(() => expect((button('Download 1 photo') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button('Download 1 photo'));
    const ask = await screen.findByRole('alertdialog');
    fireEvent.click(within(ask).getByLabelText('BMP'));
    await waitFor(() => expect(ask.textContent).toContain('About 659 KB for 1 photo'));
    fireEvent.click(button('Download 1 photo', ask));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const text = await save.mock.calls[0]![0].text();
    expect(text).toContain('good.bmp');
    expect(text).not.toContain('good.jpg');
    expect(session.get().settings.fileType).toBe('bmp');
    expect(screen.getByText('413 × 531 pixels, BMP')).toBeTruthy();
  });

  test('change the brightness of every photo and put it back', async () => {
    const { session } = open('good.jpg');
    await waitFor(() => button('Adjust'));
    const slider = screen.getByLabelText(/^Brightness/) as HTMLInputElement;
    expect([slider.min, slider.max, slider.value, slider.getAttribute('aria-valuetext')]).toEqual(['-50', '50', '0', '0']);
    fireEvent.input(slider, { target: { value: '20' } });
    expect(slider.closest('label')!.textContent).toBe('Brightness +20');
    await waitFor(() => expect(session.get().settings.brightness).toBe(0.2));
    fireEvent.click(button('Back to school settings'));
    await waitFor(() => expect(session.get().settings.brightness).toBe(0));
  });

  test('move a crop by hand and save it', async () => {
    const { session } = open('good.jpg');
    await waitFor(() => button('Adjust'));
    const before = session.get().items[0]!.crop!;
    fireEvent.click(button('Adjust'));
    const dialog = screen.getByLabelText('Adjust good.jpg');
    await waitFor(() => expect((button('Save', dialog) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.keyDown(within(dialog).getByRole('application'), { key: 'ArrowRight' });
    fireEvent.input(within(dialog).getByLabelText(/^Tilt/), { target: { value: '10' } });
    fireEvent.click(button('Save', dialog));
    await waitFor(() => expect(session.get().items[0]!.byHand).toBe(true));
    const after = session.get().items[0]!.crop!;
    // Photo pushed right, so the frame sits further left on it.
    expect(after.cx).toBeLessThan(before.cx);
    expect(after.angle).toBeCloseTo((-10 * Math.PI) / 180);
    expect(document.querySelector('dialog')).toBeNull();
  });

  test('change the brightness of one photo, without touching its crop or warning', async () => {
    const { session } = open('good.jpg', 'blink.jpg');
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Adjust' })).toHaveLength(2));
    const find = () => session.get().items.find((i) => i.name === 'blink.jpg')!;
    const card = () => screen.getByRole('listitem', { name: 'blink.jpg' });
    const before = find();
    expect(before.flags.length).toBeGreaterThan(0);
    const edit = async () => {
      fireEvent.click(button('Adjust', card()));
      const dialog = screen.getByLabelText('Adjust blink.jpg');
      await waitFor(() => expect((button('Save', dialog) as HTMLButtonElement).disabled).toBe(false));
      return { dialog, slider: within(dialog).getByLabelText(/^Brightness, this photo/) as HTMLInputElement };
    };
    let { dialog, slider } = await edit();
    expect(within(dialog).queryByText('Reset brightness')).toBeNull();
    fireEvent.input(slider, { target: { value: '25' } });
    fireEvent.click(button('Cancel', dialog));
    expect(find().brightness).toBe(0);

    ({ dialog, slider } = await edit());
    expect(slider.value).toBe('0');
    fireEvent.input(slider, { target: { value: '25' } });
    fireEvent.click(button('Save', dialog));
    await waitFor(() => expect(within(card()).getByText('Brightness +25')).toBeTruthy());
    expect(find()).toMatchObject({ brightness: 0.25, crop: before.crop, byHand: false, approved: false, flags: before.flags });
    expect(session.get().items.find((i) => i.name === 'good.jpg')!.brightness).toBe(0);

    // The frame still follows the settings, and a hand-placed frame keeps the brightness.
    session.update({ headSize: 0.5 });
    await waitFor(() => expect(find().crop).not.toEqual(before.crop));
    ({ dialog, slider } = await edit());
    expect(slider.value).toBe('25');
    fireEvent.keyDown(within(dialog).getByRole('application'), { key: 'ArrowRight' });
    fireEvent.click(button('Save', dialog));
    await waitFor(() => expect(find()).toMatchObject({ brightness: 0.25, byHand: true }));

    ({ dialog } = await edit());
    fireEvent.click(button('Reset brightness', dialog));
    await waitFor(() => expect((within(dialog).getByLabelText(/^Brightness, this photo/) as HTMLInputElement).value).toBe('0'));
    fireEvent.click(button('Save', dialog));
    await waitFor(() => expect(within(card()).queryByText(/^Brightness/)).toBeNull());
    expect(find()).toMatchObject({ brightness: 0, byHand: true });
  });

  test('place a frame by hand where no face was found', async () => {
    const { session } = open('board.jpg');
    await waitFor(() => button('Place frame'));
    fireEvent.click(button('Place frame'));
    await waitFor(() => expect((button('Save') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button('Save'));
    await waitFor(() => expect(session.get().items[0]!.jpeg).not.toBeNull());
    expect(button(/^Ready/).textContent).toBe('Ready 1');
  });

  test('leave a photo out and put it back', async () => {
    open('good.jpg');
    await waitFor(() => button('Leave out'));
    fireEvent.click(button('Leave out'));
    await waitFor(() => expect((button('Download 0 photos') as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(button('Put back'));
    await waitFor(() => button('Download 1 photo'));
  });

  test('change the card size and go back to the school’s', async () => {
    const { session } = open();
    fireEvent.change(screen.getByLabelText('Photo size'), { target: { value: 'small' } });
    await waitFor(() => expect(session.get().settings).toMatchObject({ widthMm: 25, heightMm: 35 }));
    expect(screen.getByText('295 × 413 pixels, JPG')).toBeTruthy();
    fireEvent.click(button('Back to school settings'));
    await waitFor(() => expect(screen.getByText('413 × 531 pixels, JPG')).toBeTruthy());
  });
});

test('class list previews all photos without changing the batch until applied', async () => {
  const { session } = open('board.jpg', 'good.jpg');
  await waitFor(() => expect((button('Class list') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button('Class list'));
  const dialog = await screen.findByRole('dialog');
  fireEvent.input(within(dialog).getByLabelText('Paste from Excel'), { target: { value: '01\tA01\tDemo One' } });
  fireEvent.click(button('Preview list'));
  expect(await within(dialog).findByText('Demo One')).toBeTruthy();
  // The board has no face, so it starts left out and can't push a name onto the wrong photo.
  expect(within(dialog).getByText(/1 photo with no face was left out/)).toBeTruthy();
  fireEvent.click(button('Put back board.jpg'));
  await waitFor(() => expect((button('Apply matches') as HTMLButtonElement).disabled).toBe(true));
  expect(session.get().items[0]!.student).toBeUndefined();
  fireEvent.click(button('Leave out board.jpg'));
  await waitFor(() => expect((button('Apply matches') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button('Mark absent — Demo One'));
  fireEvent.click(await screen.findByRole('button', { name: /Restore Demo One/ }));
  fireEvent.click(button('Apply matches'));
  await waitFor(() => expect(session.get().items[1]!.student?.name).toBe('Demo One'));
  expect(session.get().items[0]!.leftOut).toBe(true);
  fireEvent.change(screen.getByLabelText('Retake for good.jpg'), { target: { files: [file('blink.jpg')] } });
  await waitFor(() => expect(session.get().items[1]!.flags).toContain('eyes-closed'));
  expect(session.get().items[1]!.student?.name).toBe('Demo One');
});

test('class list CSV import and cancellation', async () => {
  const { session } = open('good.jpg');
  await waitFor(() => expect((button('Class list') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button('Class list'));
  fireEvent.change(await screen.findByLabelText('Class CSV'), {target: {files: [new File(['1,002,Example'], 'class.csv')]}});
  expect(await screen.findByText('Example')).toBeTruthy();
  fireEvent.click(button('Cancel'));
  expect(session.roster('')).toBeUndefined();
});

test('large grids and match previews page without losing students', async () => {
  open(...Array(41).fill('good.jpg'));
  await waitFor(() => expect((button('Class list') as HTMLButtonElement).disabled).toBe(false));
  expect(document.querySelectorAll('.grid .card')).toHaveLength(40);
  fireEvent.click(button('Next'));
  await waitFor(() => expect(document.querySelectorAll('.grid .card')).toHaveLength(1));
  fireEvent.click(button('Class list'));
  const dialog = await screen.findByRole('dialog');
  fireEvent.input(within(dialog).getByLabelText('Paste from Excel'), { target: { value:
    Array.from({ length: 41 }, (_, n) => n + ',A' + n + ',Demo ' + n).join('\n') } });
  fireEvent.click(button('Preview list', dialog));
  fireEvent.click(button('Next', dialog));
  expect(await within(dialog).findByText('Demo 40')).toBeTruthy();
});

test('moving a name to a numbered photo shifts the other names in preview', async () => {
  const { session } = open('good.jpg', 'blink.jpg');
  await waitFor(() => expect((button('Class list') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button('Class list'));
  const input = await screen.findByLabelText('Paste from Excel');
  fireEvent.input(input, { target: { value: '1,A1,Demo A\n2,A2,Demo B' } });
  fireEvent.click(button('Preview list'));
  fireEvent.click(await screen.findByRole('button', { name: /Move Demo B/ }));
  const field = await screen.findByLabelText('Move to position');
  fireEvent.input(field, { target: { value: '1' } });
  fireEvent.click(button('Move here'));
  await waitFor(() => expect(document.querySelector('.matches strong')?.textContent).toBe('Demo B'));
  fireEvent.click(button('Apply matches'));
  await waitFor(() => expect(session.get().items.map(i => i.student?.name)).toEqual(['Demo B','Demo A']));
});

test('multiline clipboard imports in one update without silently applying', async () => {
  const { session } = open('good.jpg');
  await waitFor(() => expect((button('Class list') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button('Class list'));
  const input = await screen.findByLabelText('Paste from Excel');
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', 'Roll\tAdmission\tName\n01\t005\tDemo Test');
  fireEvent.paste(input, { clipboardData });
  fireEvent.click(button('Preview list'));
  expect(await screen.findByText('Demo Test')).toBeTruthy();
  expect(session.roster('')).toBeUndefined();
});

test('a class list warns about a number used twice and never says equal counts are enough', async () => {
  open('good.jpg', 'blink.jpg');
  await waitFor(() => expect((button('Class list') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button('Class list'));
  fireEvent.input(await screen.findByLabelText('Paste from Excel'), { target: { value: '1,007,Demo A\n2,007,Demo B' } });
  fireEvent.click(button('Preview list'));
  expect(await screen.findByText(/007 is on the list twice: Demo A and Demo B/)).toBeTruthy();
  expect(screen.getByText(/Check every name against its face/)).toBeTruthy();
});

test('mount nearby classes only and export every class without sheets', async () => {
  const observers = new Map<Element, (near: boolean) => void>();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: (entries: unknown[]) => void) {}
    observe(grid: Element) {
      observers.set(grid, near => this.callback([{ isIntersecting: near, boundingClientRect: { height: 350 } }]));
    }
    disconnect() {}
  });
  const { session, save } = open();
  fireEvent.click(screen.getByLabelText('Photos only'));
  session.add(Array.from({ length: 50 }, (_, i) => ({ folder: 'Class ' + i, file: file('good.jpg') })));
  await waitFor(() => expect((button('Download 50 photos') as HTMLButtonElement).disabled).toBe(false));
  await waitFor(() => expect(observers.size).toBe(50));
  const grids = [...observers.keys()];
  observers.get(grids[0]!)!(true);
  await waitFor(() => expect(grids[0]!.querySelector('li.card')).toBeTruthy());
  observers.get(grids[0]!)!(false);
  observers.get(grids[49]!)!(true);
  await waitFor(() => expect(grids[49]!.querySelector('li.card')).toBeTruthy());
  expect(document.querySelectorAll('li.card')).toHaveLength(1);
  expect((grids[0] as HTMLElement).style.height).toBe('350px');
  fireEvent.click(button('Download 50 photos'));
  fireEvent.click(button('Download 50 photos', await screen.findByRole('alertdialog')));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  const contents = await save.mock.calls[0]![0].text();
  expect(contents).toContain('Class 0/good.jpg');
  expect(contents).toContain('Class 49/good.jpg');
  expect(contents).not.toContain('A4 sheets');
});

test('estimate remaining work and guard the tab until cleared', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const session = new Session({ ...fake, lanes: 1, async process(f, s) {
    if (f.name === 'z.jpg') await gate;
    return fake.process(file('good.jpg'), s);
  } }, { urls });
  render(<App session={session} save={() => {}} />);
  session.add(['a.jpg', 'b.jpg', 'z.jpg'].map(name => ({ file: file(name), folder: '' })));
  await screen.findByText(/About .* left/);
  const close = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  expect(close()).toBe(false);
  release();
  await session.settled();
  session.clear();
  await waitFor(() => expect(close()).toBe(true));
});

test('explain missing crops before saving even when no card has a warning', async () => {
  const { save } = open('good.jpg', 'board.jpg', 'broken.jpg');
  await waitFor(() => expect((button('Download 1 photo') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button('Download 1 photo'));
  const ask = await screen.findByRole('alertdialog');
  expect(ask.textContent).toContain('2 photos without a crop will be left out');
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(button('Download 1 photo', ask));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  const data = await save.mock.calls[0]![0].text();
  expect(data).toContain('No face found');
  expect(data).toContain('Can’t open this file');
});

test('only loose photos count towards the room default, and clear resets the choice', async () => {
  const { session } = open();
  const add = (count: number, folder = '') =>
    session.add(Array.from({ length: count }, () => ({ folder, file: file('good.jpg') })));
  const selected = (name: string) => (screen.getByLabelText(name) as HTMLInputElement).checked;
  add(10, '7-A');
  await session.settled();
  expect(screen.queryByLabelText('Same room')).toBeNull();
  add(60);
  await waitFor(() => expect(selected('Same room')).toBe(true));
  add(1);
  await waitFor(() => expect(selected('Different rooms')).toBe(true));
  fireEvent.click(screen.getByLabelText('Same room'));
  add(1);
  await waitFor(() => expect(selected('Same room')).toBe(true));
  session.clear();
  add(61);
  await waitFor(() => expect(selected('Different rooms')).toBe(true));
});

test('switching rooms after cropping redraws only affected loose photos in a mixed batch', async () => {
  const renderCrop = vi.fn(fake.render);
  const session = new Session({ ...fake, render: renderCrop, async process(f) {
    const warm = f.name.startsWith('warm');
    return { jpeg: new Uint8Array([1]), analysis: face({ backdrop: {
      plain: true, level: warm ? 0.48 : 0.6, colour: warm ? [190, 185, 179] : [210, 210, 210],
    } }) };
  } }, { urls });
  render(<App session={session} save={() => {}} />);
  session.add(['', '7-A'].flatMap(folder =>
    ['warm.JPG', 'a.jpeg', 'b.jpg', 'c.jpg', 'd.jpg'].map(name => ({ folder, file: file(name) }))));
  await session.settled();
  const original = session.get().items;
  const warm = original.find(i => !i.folder && i.name === 'warm.JPG')!;
  expect(warm.gain).toBeGreaterThan(1);
  expect(warm.balance).toBeDefined();
  const classes = original.filter(i => i.folder);
  expect(classes.find(i => i.name === warm.name)!.balance).toEqual(warm.balance);
  renderCrop.mockClear();
  fireEvent.click(await screen.findByLabelText('Different rooms'));
  await session.settled();
  const changed = session.get().items;
  expect(changed.find(i => i.id === warm.id)).toMatchObject({ gain: 1, balance: undefined });
  expect(renderCrop).toHaveBeenCalledTimes(1);
  expect(renderCrop.mock.calls[0]![0]).toBe(warm.file);
  for (const i of classes) expect(changed.find(j => j.id === i.id)).toBe(i);
  const geometry = (items: typeof original) => items.map(i => [i.name, i.crop, i.flags]);
  expect(geometry(changed)).toEqual(geometry(original));
  fireEvent.click(screen.getByLabelText('Same room'));
  await session.settled();
  expect(session.get().items.find(i => i.id === warm.id)).toMatchObject({ gain: warm.gain, balance: warm.balance });
  expect(renderCrop).toHaveBeenCalledTimes(2);
});
