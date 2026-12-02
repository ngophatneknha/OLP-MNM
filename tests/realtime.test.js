// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Z-09: truyền thông thời gian thực bằng WebSocket (lõi) và thiết bị gửi số đo bằng MQTT (profile mqtt). Mã ca: RT-xx.
// Chạy ca MQTT:
//   docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile mqtt up -d
//   MQTT_OPTIONAL=1 node --test tests/realtime.test.js
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { GW, WEB, ROOT, login, publishApp, submit, sql, uid, wait, until, SPEC } from './lib.js'
import { connectPacket, publishPacket, parsePacket } from '../services/workflow-bridge/mqtt.js'

/** Mở WebSocket, gửi token (hoặc không), gom tin; trả khi có 'ready' hoặc khi kết nối đóng. */
function socket(url, token) {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(url)
    const got = []
    const res = { ws, got, closed: new Promise((done) => { ws.onclose = (e) => { done(e.code); ok(res) } }) }
    ws.onerror = () => {}
    ws.onopen = () => { if (token !== undefined) ws.send(JSON.stringify({ token })) }
    ws.onmessage = (e) => { got.push(e.data); if (e.data === 'ready') ok(res) }
    setTimeout(() => fail(new Error(`không mở được ${url}`)), 15_000)
  })
}
const wsUrl = (base) => `${base.replace(/^http/, 'ws')}/ws`

describe('RT: kênh thời gian thực WebSocket', () => {
  test('RT-01 WebSocket qua trang web (cùng nguồn) và qua cổng API: token Keycloak thật được nhận, có hồ sơ mới thì nhận nhịp "tick"', async () => {
    const token = await login('manager1')
    const viaWeb = await socket(wsUrl(WEB), token)
    const viaGw = await socket(wsUrl(GW), token)
    assert.ok(viaWeb.got.includes('ready') && viaGw.got.includes('ready'))
    const app = await publishApp(SPEC)
    const before = [viaWeb.got.length, viaGw.got.length]
    assert.ok(!(await submit('staff1', app, { so_tien: 1 })).errors)
    await until(() => viaWeb.got.length > before[0] && viaGw.got.length > before[1] && viaWeb.got.at(-1) === 'tick', 'nhịp WebSocket sau khi gửi hồ sơ', 30_000)
    // Nhịp không mang dữ liệu: người nghe tự tải lại bằng GraphQL với quyền của chính mình.
    assert.ok([...viaWeb.got, ...viaGw.got].every((m) => m === 'ready' || m === 'tick'))
    viaWeb.ws.close()
    viaGw.ws.close()
  })
  test('RT-02 WebSocket từ chối token giả, token bị sửa và kết nối im lặng không xác thực', async () => {
    const real = await login('staff1')
    const [h, p] = real.split('.')
    const forged = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), realm_access: { roles: ['director'] } })).toString('base64url')}.${real.split('.')[2]}`
    for (const bad of ['khong-phai-token', forged]) {
      const s = await socket(wsUrl(GW), bad)
      assert.equal(await s.closed, 4401, bad.slice(0, 20))
      assert.ok(!s.got.includes('ready'))
    }
    const silent = await socket(wsUrl(GW))
    assert.equal(await silent.closed, 4401, 'không gửi token trong 5 giây thì bị đóng')
  })
})

/** Thiết bị MQTT tối giản cho kiểm thử: gom gói trả về, biết khi bị đóng. */
function device(port = 1883) {
  const sock = connect(port, '127.0.0.1')
  const got = []
  let buf = Buffer.alloc(0)
  const closed = new Promise((ok) => sock.on('close', ok))
  sock.on('error', () => {})
  sock.on('data', (c) => { buf = Buffer.concat([buf, c]); for (let q; (q = parsePacket(buf));) { buf = buf.subarray(q.size); got.push(q) } })
  return { send: (b) => sock.write(b), got, closed, end: () => sock.end() }
}

const mqttSkip = process.env.MQTT_OPTIONAL ? false : 'đặt MQTT_OPTIONAL=1 sau khi bật profile mqtt'
describe('RT: thiết bị gửi số đo bằng MQTT', { skip: mqttSkip }, () => {
  test('RT-03 cảm biến gửi số đo bằng MQTT QoS 1: được PUBACK sau khi ghi; vượt ngưỡng mở hồ sơ sửa chữa như đường HTTP; token sai bị ngắt, không ghi gì', async () => {
    const repair = JSON.parse(readFileSync(join(ROOT, 'library/iot/sua_chua.json'), 'utf8')).spec
    const app = await publishApp(repair)
    const key = `mqtt_${uid()}`
    const r = await fetch(`${GW}/sensors`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await login('director1')}`, 'x-hasura-role': 'director', 'content-type': 'application/json' },
      body: JSON.stringify({ key, name: 'Máy bơm MQTT', unit: 'bar', threshold: 10, direction: 'above', repair_app: app }),
    })
    assert.equal(r.status, 201)
    const { token } = await r.json()

    const d = device()
    d.send(connectPacket(`kt-${key}`, token))
    d.send(publishPacket(`telemetry/${key}`, JSON.stringify({ value: 4.5 }), 1, 1))
    d.send(publishPacket(`telemetry/${key}`, JSON.stringify({ value: 12 }), 1, 2))
    await until(() => d.got.filter((q) => q.type === 4).length === 2, 'hai PUBACK', 30_000)
    assert.deepEqual([d.got[0].type, d.got[0].body[1]], [2, 0], 'CONNACK chấp nhận')
    assert.equal(sql(`select string_agg(value::text, ',' order by value) from sensor_reading where sensor_key = '${key}'`), '4.5,12')
    const open = sql(`select open_submission_id from sensor where key = '${key}'`)
    assert.ok(open, 'vượt ngưỡng phải mở hồ sơ sửa chữa')
    assert.equal(sql(`select data->>'cam_bien' from submission where id = '${open}'`), key)
    d.end()

    const bad = device()
    bad.send(connectPacket('ke-gian', 'token-sai'))
    bad.send(publishPacket(`telemetry/${key}`, JSON.stringify({ value: 99 }), 1, 1))
    await bad.closed
    assert.ok(!bad.got.some((q) => q.type === 4), 'token sai không được PUBACK')
    await wait(500)
    assert.equal(sql(`select count(*) from sensor_reading where sensor_key = '${key}'`), '2')
  })
})
