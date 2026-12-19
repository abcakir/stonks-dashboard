import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bitcoin } from '../../shared/market.ts'
import { AlpacaClient } from '../src/alpaca.ts'
import { bitcoinDay, bitcoinRange } from '../src/bitcoin.ts'

test('Bitcoin handelt auch am Wochenende und nutzt UTC-Tage, 24 Stunden und sieben Kalendertage', () => {
  const saturday = Date.UTC(2026, 11, 19, 17) / 1000
  const today = bitcoinDay(saturday)
  assert.equal(today.date, '2026-12-19')
  assert.equal(today.open, Date.UTC(2026, 11, 19) / 1000)
  assert.equal(today.close - today.open, 86400)
  assert.equal(bitcoinRange('1T', saturday).start, saturday - 86400)
  assert.equal(bitcoinRange('1W', saturday).start, saturday - 7 * 86400)
  assert.equal(bitcoinRange('YTD', saturday).start, Date.UTC(2025, 11, 31) / 1000)
  assert.equal(bitcoinRange('1M', Date.UTC(2024, 2, 31) / 1000).start, Date.UTC(2024, 1, 29) / 1000)
})

test('Bitcoin nutzt den Krypto-Endpunkt ohne IEX und ohne Splitbereinigung', async () => {
  const client = new AlpacaClient({ key: 'test', secret: 'test' }, 'paper', async (input, init) => {
    const url = new URL(String(input))
    assert.equal(init?.method, 'GET')
    assert.equal(url.pathname, '/v1beta3/crypto/us/bars')
    assert.equal(url.searchParams.get('symbols'), bitcoin)
    assert.equal(url.searchParams.has('feed'), false)
    assert.equal(url.searchParams.has('adjustment'), false)
    return Response.json({ bars: {} })
  })
  const result = await client.bars([bitcoin], '1Min', 0, 60)
  assert.deepEqual(result.get(bitcoin), [])
  await assert.rejects(client.bars(['NVDA', bitcoin], '1Min', 0, 60), /Getrennte Kursabfragen/)
})
