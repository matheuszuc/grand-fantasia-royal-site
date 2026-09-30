import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ALCHEMY_DRAFT_KEY,
  ALCHEMY_TOTAL_SLOTS,
  buildAlchemyFileName,
  buildAlchemyTxt,
  clearRound,
  clearSlot,
  countFilled,
  createEmptyGrid,
  getEmptyPositions,
  isGridComplete,
  loadDraft,
  parseQuantity,
  placeItem,
  saveDraft,
  setQuantity,
} from '../src/features/alchemy/alchemyGrid.ts'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')
const item = (id, name = `Item ${id}`) => ({ id, name, iconUrl: `/icons/i${id}.png` })

function fullGrid() {
  let grid = createEmptyGrid()
  for (let round = 0; round < 5; round += 1) {
    for (let slot = 0; slot < 8; slot += 1) {
      grid = placeItem(grid, { round, slot }, item(1000 + round * 10 + slot))
      grid = setQuantity(grid, { round, slot }, round * 8 + slot + 1)
    }
  }
  return grid
}

class MemoryStorage {
  data = new Map()
  getItem(key) { return this.data.has(key) ? this.data.get(key) : null }
  setItem(key, value) { this.data.set(key, String(value)) }
  removeItem(key) { this.data.delete(key) }
}

test('grade tem 5 rodadas x 8 slots', () => {
  const grid = createEmptyGrid()
  assert.equal(grid.length, 5)
  assert.ok(grid.every((round) => round.length === 8))
  assert.equal(ALCHEMY_TOTAL_SLOTS, 40)
})

test('colocar, trocar e limpar item', () => {
  let grid = placeItem(createEmptyGrid(), { round: 1, slot: 2 }, item(40362, 'Barro de Alquimia Mágica'))
  assert.deepEqual(grid[1][2], { item: item(40362, 'Barro de Alquimia Mágica'), quantity: 1 })
  grid = setQuantity(grid, { round: 1, slot: 2 }, 10)
  grid = placeItem(grid, { round: 1, slot: 2 }, item(62559))
  assert.equal(grid[1][2].item.id, 62559)
  assert.equal(grid[1][2].quantity, 10, 'trocar item mantem a quantidade')
  grid = clearSlot(grid, { round: 1, slot: 2 })
  assert.equal(grid[1][2], null)
  const full = fullGrid()
  const cleared = clearRound(full, 3)
  assert.ok(cleared[3].every((slot) => slot === null))
  assert.equal(countFilled(cleared), 32)
  assert.equal(countFilled(full), 40, 'operacoes nao mutam a grade original')
  assert.equal(placeItem(full, { round: 5, slot: 0 }, item(1)), full, 'posicao invalida e ignorada')
})

test('quantidade valida e invalida', () => {
  assert.equal(parseQuantity('1'), 1)
  assert.equal(parseQuantity(' 9999 '), 9999)
  for (const bad of ['0', '10000', '-1', '1.5', 'abc', '', '1e3']) assert.equal(parseQuantity(bad), null, bad)
  const grid = placeItem(createEmptyGrid(), { round: 0, slot: 0 }, item(1))
  assert.equal(setQuantity(grid, { round: 0, slot: 0 }, 0), grid)
  assert.equal(setQuantity(grid, { round: 0, slot: 0 }, 10000), grid)
  assert.equal(setQuantity(grid, { round: 0, slot: 0 }, 2.5), grid)
  assert.equal(setQuantity(createEmptyGrid(), { round: 0, slot: 0 }, 5)[0][0], null, 'slot vazio nao recebe quantidade')
})

test('salvar bloqueado com slots vazios, liberado com 40/40', () => {
  let grid = fullGrid()
  grid = clearSlot(grid, { round: 0, slot: 4 })
  grid = clearSlot(grid, { round: 2, slot: 0 })
  grid = clearSlot(grid, { round: 4, slot: 7 })
  assert.equal(isGridComplete(grid), false)
  assert.deepEqual(getEmptyPositions(grid), [{ round: 0, slot: 4 }, { round: 2, slot: 0 }, { round: 4, slot: 7 }])
  assert.throws(() => buildAlchemyTxt(grid, new Date()), /ALCHEMY_GRID_INCOMPLETE/)
  assert.equal(isGridComplete(fullGrid()), true)
})

test('.txt respeita ordem, quantidades e formato, sem dados do jogador', () => {
  const date = new Date(2026, 8, 30, 22, 40)
  let grid = fullGrid()
  grid = placeItem(grid, { round: 0, slot: 0 }, item(40362, 'Barro de Alquimia Mágica'))
  grid = setQuantity(grid, { round: 0, slot: 0 }, 10)
  const txt = buildAlchemyTxt(grid, date)
  const lines = txt.split('\n')
  assert.equal(lines[0], 'GF Royal - Alquimia Mágica')
  assert.equal(lines[1], 'Data: 30/09/2026 22:40')
  assert.equal(lines[2], '')
  assert.equal(lines[3], 'Rodada 1')
  assert.equal(lines[4], '- Slot 1: 40362 - Barro de Alquimia Mágica x10')
  assert.equal(lines[5], '- Slot 2: 1001 - Item 1001 x2')
  assert.equal(lines[11], '- Slot 8: 1007 - Item 1007 x8')
  const roundHeaders = lines.filter((line) => /^Rodada \d$/.test(line))
  assert.deepEqual(roundHeaders, ['Rodada 1', 'Rodada 2', 'Rodada 3', 'Rodada 4', 'Rodada 5'])
  assert.equal(lines.filter((line) => line.startsWith('- Slot ')).length, 40)
  assert.ok(txt.includes('- Slot 8: 1047 - Item 1047 x40'))
  assert.ok(txt.endsWith('x40\n'))
  assert.doesNotMatch(txt, /@|e-?mail|conta|account|user/i)
})

test('nome do arquivo sem dados pessoais', () => {
  assert.equal(buildAlchemyFileName(new Date(2026, 8, 30, 22, 40)), 'alquimia-gfroyal-2026-09-30-2240.txt')
  assert.equal(buildAlchemyFileName(new Date(2026, 0, 5, 7, 3)), 'alquimia-gfroyal-2026-01-05-0703.txt')
})

test('rascunho restaura apos recarregar', () => {
  const storage = new MemoryStorage()
  const grid = setQuantity(placeItem(createEmptyGrid(), { round: 3, slot: 6 }, item(62559)), { round: 3, slot: 6 }, 7)
  assert.equal(saveDraft(storage, grid), true)
  const restored = loadDraft(storage)
  assert.deepEqual(restored, grid)
  assert.equal(saveDraft(storage, createEmptyGrid()), true)
  assert.equal(storage.getItem(ALCHEMY_DRAFT_KEY), null, 'grade vazia remove o rascunho')
})

test('rascunho nao quebra se o localStorage falhar ou estiver corrompido', () => {
  const broken = {
    getItem() { throw new Error('SecurityError') },
    setItem() { throw new Error('QuotaExceededError') },
    removeItem() { throw new Error('SecurityError') },
  }
  assert.deepEqual(loadDraft(broken), createEmptyGrid())
  assert.equal(saveDraft(broken, fullGrid()), false)
  assert.deepEqual(loadDraft(null), createEmptyGrid())
  const corrupt = new MemoryStorage()
  corrupt.setItem(ALCHEMY_DRAFT_KEY, '{not json')
  assert.deepEqual(loadDraft(corrupt), createEmptyGrid())
  corrupt.setItem(ALCHEMY_DRAFT_KEY, JSON.stringify({ grid: [[{ item: { id: 1, name: 'A', iconUrl: 'javascript:alert(1)' }, quantity: 99999 }, { item: { id: 2, name: 'B', iconUrl: 'https://evil.example/x.png' }, quantity: 3 }]] }))
  const sanitized = loadDraft(corrupt)
  assert.equal(sanitized[0][0], null, 'quantidade invalida descarta o slot')
  assert.deepEqual(sanitized[0][1], { item: { id: 2, name: 'B', iconUrl: null }, quantity: 3 }, 'icone externo e descartado')
})

test('pagina: rota protegida, menu, destaque de vazios e textos nos 4 idiomas', async () => {
  const [routes, layout, page] = await Promise.all([
    read('src/routes/AppRoutes.tsx'),
    read('src/layouts/AuthenticatedLayout.tsx'),
    read('src/pages/UserAlchemy.tsx'),
  ])
  assert.match(routes, /path="\/painel\/alquimia" element=\{<ProtectedRoute><UserAlchemy \/><\/ProtectedRoute>\}/)
  assert.match(layout, /to: '\/painel\/alquimia'/)
  assert.match(page, /data-missing=\{showMissing && !entry\}/)
  assert.match(page, /if \(missing > 0\) \{\s*setShowMissing\(true\)/)
  assert.match(page, /onDrop=/)
  assert.match(page, /draggable/)
  assert.doesNotMatch(page, /user\.(email|name)|useAuth/)
  for (const locale of ['pt-BR', 'en-US', 'es', 'fr']) {
    const source = await read(`src/i18n/locales/${locale}.ts`)
    for (const key of ['navLabel', 'missing', 'saveTxt', 'clearAllConfirm', 'quantityInvalid', 'txtRound']) {
      assert.match(source, new RegExp(`\\n    ${key}: '[^']+'`), `${locale}.${key}`)
    }
    assert.match(source, /\n      alchemy: '/, `${locale} nav`)
  }
})
