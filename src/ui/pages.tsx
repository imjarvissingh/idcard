import { useState } from 'preact/hooks';

// Keep the browser's layout and accessibility trees small even for a whole school.
export const PAGE_SIZE = 40;

export function usePage(total: number, label: string) {
  const [requested, setPage] = useState(0);
  const count = Math.ceil(total / PAGE_SIZE);
  const page = Math.min(requested, Math.max(0, count - 1));
  const start = page * PAGE_SIZE;
  const controls = count > 1 && <nav class="pages" aria-label={label}>
    <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
    <select aria-label={'Page for ' + label} value={page} onChange={e => setPage(Number(e.currentTarget.value))}>
      {Array.from({ length: count }, (_, n) =>
        <option value={n}>{n * PAGE_SIZE + 1}–{Math.min(total, (n + 1) * PAGE_SIZE)}</option>)}
    </select>
    <button disabled={page + 1 >= count} onClick={() => setPage(page + 1)}>Next</button>
  </nav>;
  return { start, end: start + PAGE_SIZE, controls, setPage };
}
