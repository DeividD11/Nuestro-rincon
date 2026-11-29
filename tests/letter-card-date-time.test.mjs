import test from 'node:test';
import assert from 'node:assert/strict';
import { AppView } from '../assets/js/views/app-view.js';
import { formatDate } from '../assets/js/utils/format.js';

const LETTER_ID = '11111111-1111-4111-8111-111111111111';

test('las tarjetas muestran fecha y hora dentro de letter-info small', () => {
  const view = new AppView({});
  const date = '2026-11-29T16:42:00.000Z';
  const markup = view.letterCard({
    id: LETTER_ID,
    status: 'sent',
    title: 'Una carta especial',
    otherName: 'Mi esposa',
    sent_at: date,
    body: 'Contenido de prueba'
  });

  const small = markup.match(/<span class="letter-info">[\s\S]*?<small>([\s\S]*?)<\/small>/)?.[1] || '';
  assert.ok(small.includes('Mi esposa'), 'Debe mantener el nombre de la otra persona.');
  assert.ok(small.includes(formatDate(date, { time: true })), 'Debe incluir fecha, hora y minutos.');
  assert.match(small, /<time datetime="2026-11-29T16:42:00\.000Z">/);
  assert.doesNotMatch(markup, /<span class="letter-meta"><time>/, 'No debe repetir la fecha en otra columna.');
});
