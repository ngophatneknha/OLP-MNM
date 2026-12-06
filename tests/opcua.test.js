// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Thiết bị nói OPC UA (Z-09, nguyên lý hội tụ IT/OT): cổng OPC UA (profile opcua) nối tới nhà máy giả lập (profile opcua-sim) bằng
// kênh Basic256Sha256 + SignAndEncrypt, có tên và mật khẩu, rồi chuyển số đo vào /telemetry. Mã ca: OPC-xx.
// Chạy: OPCUA_OPTIONAL=1 node --test tests/opcua.test.js (bộ kiểm thử tự dựng hai dịch vụ với cấu hình của từng ca).
import { describe, test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GW, ROOT, login, publishApp, waitStatus, sql, uid, run, until, gwFetch } from './lib.js'

const skip = process.env.OPCUA_OPTIONAL ? false : 'đặt OPCUA_OPTIONAL=1 để dựng profile opcua, opcua-sim và chạy'
const REPAIR = JSON.parse(readFileSync(join(ROOT, 'library/iot/sua_chua.json'), 'utf8')).spec
const DC = ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.optional.yml', '--profile', 'opcua', '--profile', 'opcua-sim']
const AUTH = { OPCUA_USER: 'nha-may', OPCUA_PASSWORD: `mk-${uid()}-opcua` }
/** Dựng (lại) cổng OPC UA và nhà máy giả lập với cấu hình cho trước; chờ cả hai khỏe. */
const up = (env, services = ['opcua-sim', 'opcua']) => run('docker', [...DC, 'up', '-d', '--build', '--wait', '--wait-timeout', '180', ...services], { env: { ...process.env, ...env }, stdio: 'pipe', timeout: 600_000 })
// Đọc trạng thái bằng node (wget không in nội dung khi trạng thái là 503, tức lúc chưa nối được: đúng lúc các ca nghịch cần đọc).
// stdio pipe: lúc cổng đang khởi động lại, lệnh dò hỏng (ECONNREFUSED) vẫn ném lỗi cho ca xử lý nhưng không in stack trace ra log kiểm thử.
const health = () => JSON.parse(run('docker', [...DC, 'exec', '-T', 'opcua', 'node', '-e', "fetch('http://127.0.0.1:8090/healthz').then((r) => r.text()).then((t) => console.log(t))"], { stdio: 'pipe' }).trim())
const plc = (node, value) => run('docker', [...DC, 'exec', '-T', 'opcua-sim', 'wget', '-q', '-O-', `--post-data=${JSON.stringify({ node, value })}`, 'http://127.0.0.1:8091/set'])
const director = async (path, body) => gwFetch(`${GW}${path}`, { method: 'POST', headers: { authorization: `Bearer ${await login('director1')}`, 'x-hasura-role': 'director', 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('OPC: thiết bị nói OPC UA vào quy trình nghiệp vụ', { skip }, () => {
  let app
  let boiler
  let fridge
  let tokenBoiler

  before(async () => {
    app = await publishApp(REPAIR)
    boiler = `opc_lo_${uid()}`
    fridge = `opc_tu_${uid()}`
    const r1 = await director('/sensors', { key: boiler, name: 'Lò hơi 1 (OPC UA)', unit: '°C', threshold: 80, direction: 'above', repair_app: app })
    const r2 = await director('/sensors', { key: fridge, name: 'Tủ lạnh kho 1 (OPC UA)', unit: '°C', threshold: 8, direction: 'above', repair_app: app })
    assert.equal(r1.status, 201)
    assert.equal(r2.status, 201)
    tokenBoiler = (await r1.json()).token
    // Nút tủ lạnh khai token SAI (OPC-03): bridge phải từ chối, không ghi số đo nào.
    const map = [{ node: 'ns=1;s=lo_hoi_1.nhiet_do', sensor: boiler, token: tokenBoiler }, { node: 'ns=1;s=tu_lanh_1.nhiet_do', sensor: fridge, token: 'x'.repeat(40) }]
    up({ ...AUTH, OPCUA_MAP: JSON.stringify(map), OPCUA_SAMPLING_MS: '500' })
  })

  test('OPC-01 cổng nối nhà máy bằng kênh mã hóa và ký, có mật khẩu; số đo bình thường của PLC vào hệ thống, không mở hồ sơ', async () => {
    plc('ns=1;s=lo_hoi_1.nhiet_do', null)
    await until(() => Number(sql(`select count(*) from sensor_reading where sensor_key = '${boiler}'`)) >= 2 || false, 'số đo OPC UA vào sensor_reading', 60_000)
    const h = health()
    assert.equal(h.connected, true)
    assert.equal(h.items, 2)
    const [min, max] = sql(`select min(value) || '|' || max(value) from sensor_reading where sensor_key = '${boiler}'`).split('|').map(Number)
    assert.ok(min >= 55 && max <= 65, `quanh 60°C: ${min}..${max}`)
    assert.equal(sql(`select count(*) from submission where app_key = '${app}'`), '0')
  })

  test('OPC-02 PLC báo vượt ngưỡng thì hồ sơ sửa chữa tự mở đúng cảm biến, đúng giá trị, chờ trưởng phòng duyệt', async () => {
    plc('ns=1;s=lo_hoi_1.nhiet_do', 95.5)
    const open = await until(() => sql(`select open_submission_id from sensor where key = '${boiler}'`) || false, 'hồ sơ sửa chữa từ số đo OPC UA', 60_000)
    assert.equal(sql(`select (data->>'cam_bien') || '|' || (data->>'gia_tri') from submission where id = '${open}'`), `${boiler}|95.5`)
    assert.ok(await waitStatus('manager1', open, { status: 'running', current_step: 'truong_phong', waiting_role: 'manager' }))
    plc('ns=1;s=lo_hoi_1.nhiet_do', null)
  })

  test('OPC-03 (nghịch) token sai trong cấu hình: bridge từ chối, không ghi số đo; cổng không mở cổng nào ra máy chủ', async () => {
    await until(() => health().rejected > 0 || false, 'bridge từ chối nút có token sai', 30_000)
    assert.match(health().lastError ?? '', new RegExp(`${fridge}: 401`))
    assert.equal(sql(`select count(*) from sensor_reading where sensor_key = '${fridge}'`), '0')
    for (const svc of ['opcua', 'opcua-sim']) {
      assert.doesNotMatch(run('docker', [...DC, 'ps', svc, '--format', '{{.Publishers}}']), /PublishedPort:[1-9]/, `${svc} không công bố cổng`)
    }
  })

  test('OPC-04 (nghịch) sai mật khẩu OPC UA hoặc máy chủ đổi chứng thư lạ thì cổng không nối và không chuyển gì', async () => {
    const map = JSON.stringify([{ node: 'ns=1;s=lo_hoi_1.nhiet_do', sensor: boiler, token: tokenBoiler }])
    // Sai mật khẩu: nhà máy giữ mật khẩu đúng, cổng dùng mật khẩu khác. --wait chờ cổng khỏe nên ở đây không chờ, đọc trạng thái.
    run('docker', [...DC, 'up', '-d', '--no-deps', 'opcua'], { env: { ...process.env, ...AUTH, OPCUA_PASSWORD: 'mat-khau-sai-roi', OPCUA_MAP: map }, stdio: 'pipe' })
    const denied = await until(() => { try { const h = health(); return !h.connected && /BadUserAccessDenied|BadIdentityToken/.test(h.error ?? '') ? h : false } catch { return false } }, 'cổng báo sai mật khẩu', 60_000)
    assert.equal(denied.connected, false)
    // Đếm mốc SAU khi cổng cũ (ca trước) đã bị thay và cổng mới báo không nối được: cổng cũ gửi nốt hàng đợi lúc dừng là đúng.
    const before = Number(sql(`select count(*) from sensor_reading where sensor_key = '${boiler}'`))
    await new Promise((ok) => setTimeout(ok, 3000))
    assert.equal(Number(sql(`select count(*) from sensor_reading where sensor_key = '${boiler}'`)), before, 'sai mật khẩu: không số đo nào đi qua')
    // Chứng thư lạ: nhà máy sinh lại khóa và chứng thư (như bị thay máy), cổng không được tin tự động.
    run('docker', [...DC, 'stop', 'opcua'], { stdio: 'pipe' })
    run('docker', [...DC, 'run', '--rm', '--no-deps', '--entrypoint', 'sh', 'opcua-sim', '-c', 'rm -rf /pki/own /share/server.pem'], { stdio: 'pipe' })
    run('docker', [...DC, 'up', '-d', '--force-recreate', '--wait', 'opcua-sim'], { env: { ...process.env, ...AUTH }, stdio: 'pipe' })
    run('docker', [...DC, 'run', '--rm', '--no-deps', '--entrypoint', 'sh', 'opcua-sim', '-c', 'rm -f /share/server.pem'], { stdio: 'pipe' })
    run('docker', [...DC, 'up', '-d', '--no-deps', 'opcua'], { env: { ...process.env, ...AUTH, OPCUA_MAP: map }, stdio: 'pipe' })
    const untrusted = await until(() => { try { const h = health(); return !h.connected && /BadCertificateUntrusted/.test(h.error ?? '') ? h : false } catch { return false } }, 'cổng từ chối chứng thư lạ', 60_000)
    assert.equal(untrusted.connected, false)
    assert.equal(Number(sql(`select count(*) from sensor_reading where sensor_key = '${boiler}'`)), before, 'không số đo nào đi qua khi chưa nối được')
  })
})
