const paths = {
  dashboard:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  flow:'M3 3h7v6H3zM14 15h7v6h-7zM6.5 9v6a3 3 0 0 0 3 3H14M14 6h2a2 2 0 0 1 2 2v3',
  blocks:'M3 3h7v7H3zM3 14h7v7H3zM14 14h7v7h-7zM17.5 2 22 6.5 17.5 11 13 6.5z',
  team:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM17 4a4 4 0 0 1 0 7.5M22 21v-2a4 4 0 0 0-3-3.9',
  check:'m5 12 4 4 10-10',
  cloud:'M6 18H5a4 4 0 0 1-1-7.9 7 7 0 0 1 13.6-1.9A5 5 0 0 1 19 18h-1M8 15l3 3 6-7',
  undo:'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2',
  redo:'m15 5 6 6-6 6m6-6H10a6 6 0 0 0-6 6v2',
  history:'M3 12a9 9 0 1 0 2.7-6.3L3 8.5M3 3v6h6m3-2v5l3 2',
  play:'M5 4.5Q5 2 7 3.2L20 11q1.5 1 0 2L7 20.8Q5 22 5 19.5Z',
  panel:'M4 4h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V5q0-1 1-1ZM9 4v16',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  message:'M21 14a3 3 0 0 1-3 3H9l-6 4V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3zM7.5 8h9m-9 4h6',
  reply:'M21 11a9 9 0 0 1-9 9 10 10 0 0 1-4-.9L3 21l1.6-5A9 9 0 1 1 21 11ZM8 11h8m-3-3 3 3-3 3',
  bot:'M12 7V3H9M6 7h12q3 0 3 3v7q0 3-3 3H6q-3 0-3-3v-7q0-3 3-3ZM1 12v3m22-3v3M9 12v3m6-3v3',
  brain:'M12 6a3 3 0 1 0-6 0v.5a4.5 4.5 0 0 0-2.4 7.6A4 4 0 0 0 6 20a3.5 3.5 0 0 0 6-2.5ZM12 6a3 3 0 1 1 6 0v.5a4.5 4.5 0 0 1 2.4 7.6A4 4 0 0 1 18 20a3.5 3.5 0 0 1-6-2.5M12 9a4 4 0 0 1-4 4m4-4a4 4 0 0 0 4 4M6 6.5 7 8m11-1.5L17 8M3.6 14.1 5 15m15.4-.9L19 15',
  book:'M12 6c-3-2-6-2-10-2v15c4 0 7 0 10 2 3-2 6-2 10-2V4c-4 0-7 0-10 2Zm0 0v15',
  type:'M4 7V4h16v3m-8-3v16m-4 0h8',
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20Z',
  code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  database:'M21 5.5C21 10 3 10 3 5.5s18-4.5 18 0ZM3 5.5v13c0 4.5 18 4.5 18 0v-13M3 12c0 4.5 18 4.5 18 0',
  keyboard:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M8 15.5h8',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 5 2q-2 1-2 3m0 3h.01',
  down:'m6 9 6 6 6-6', right:'m9 6 6 6-6 6', back:'M20 12H4m7-7-7 7 7 7',
  plus:'M5 12h14M12 5v14', minus:'M5 12h14',
  fit:'M8 3H4q-1 0-1 1v4m13-5h4q1 0 1 1v4M3 16v4q0 1 1 1h4m8 0h4q1 0 1-1v-4',
  hand:'M7 12V5a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-12 5l-5-7q-1-3 2-2l3 3z',
  pointer:'m4 3 17 8-7 2 5 6-3 2-5-6-3 6z',
  close:'M5 5l14 14M19 5 5 19',
  more:'M4 12h.1m7.9 0h.1m7.9 0h.1',
  grip:'M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1',
  layers:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  cpu:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  edit:'m15 5 4 4M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1z',
  copy:'M8 9q0-1 1-1h11q1 0 1 1v11q0 1-1 1H9q-1 0-1-1zM4 16H3V3h13v1',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  sliders:'M4 7h7m4 0h5M4 17h3m4 0h9M15 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm-4 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  menu:'M3 6h18M3 12h18M3 18h18',
  link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  alert:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 7v6m0 4h.01',
  external:'M14 3h7v7m0-7L11 13M9 4H4v16h16v-5',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
  file:'M5 3h10l5 5v13H5zM14 3v6h6M9 13h7m-7 4h5',
  spark:'m10 4 2 7 7 2-7 2-2 7-2-7-7-2 7-2zM19 2v6m-3-3h6'
};
export function icon(name, size = 18) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${name==='play'?'currentColor':'none'}" stroke="currentColor" stroke-width="${name==='more'||name==='grip'?3.3:1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[ch]);
export function tool(action, glyph, label, extra = '') {
  return `<button type="button" class="tool" data-action="${action}" title="${esc(label)}" aria-label="${esc(label)}" ${extra}>${icon(glyph)}</button>`;
}
