<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0
-->

# Vận hành: sao lưu, TLS, giám sát, MFA

## Sao lưu và khôi phục

Sao lưu ba cơ sở dữ liệu (`dxlab`, `keycloak`, `flowable`) và kho tệp SeaweedFS, kèm tệp mã băm `SHA256SUMS`. Chạy khi hệ thống đang hoạt động:

```bash
sh scripts/backup.sh                 # vào backups/<ngày-giờ>
sh scripts/backup.sh /duong/dan/khac
```

Khôi phục **ghi đè** dữ liệu hiện tại: kiểm mã băm, dừng các dịch vụ dùng dữ liệu, dựng lại ba cơ sở dữ liệu, trả kho tệp về, rồi bật lại toàn bộ.

```bash
sh scripts/restore.sh backups/20261115-101500
node tests/wait-ready.js
```

**Sao lưu tự động theo lịch:** bật dịch vụ `backup` (mặc định mỗi 24 giờ, giữ 7 bản mới nhất trong `backups/`, đổi bằng `BACKUP_INTERVAL_HOURS`, `BACKUP_KEEP`):

```bash
docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile backup up -d
```

Bản tự động chỉ gồm ba cơ sở dữ liệu (kèm `SHA256SUMS`); `restore.sh` khôi phục được từ nó và giữ nguyên kho tệp. Cần cả kho tệp thì chạy `scripts/backup.sh`. Nên chép thư mục `backups/` sang máy khác. Giới hạn: kho tệp được nén khi đang chạy, cần ảnh chụp nhất quán tuyệt đối thì dừng `seaweedfs` trước. Bộ kiểm thử `tests/restore.test.js` chạy trọn vòng sao lưu, phá dữ liệu, khôi phục trên hệ thống thật:

```bash
RESTORE_TEST=1 node --test tests/restore.test.js   # phá và khôi phục dữ liệu thật, không chạy cùng bộ khác
```

## GitOps

Cấu hình hạ tầng (compose, Hasura, cổng API, Keycloak) là mã trong kho; bộ điều khiển `scripts/gitops.sh` giữ máy chạy khớp với kho, theo cùng nguyên tắc với ArgoCD/Flux (kéo từ Git, hòa giải liên tục, tự hoàn tác) nhưng cho Docker Compose:

```bash
sh scripts/gitops.sh check        # kiểm cấu hình trong kho hợp lệ, không đổi gì
sh scripts/gitops.sh apply        # một vòng: kéo bản mới, kiểm, triển khai, kiểm sức khỏe; hỏng thì tự hoàn tác
sh scripts/gitops.sh watch 300    # lặp lại apply mỗi 300 giây
sh scripts/gitops.sh status       # nhánh theo dõi, bản tốt đang chạy, bản hỏng bị chặn, kết quả vòng gần nhất
GITOPS_HOSTS="local ops@may2:/srv/olp-mnm" sh scripts/gitops.sh rollout   # triển khai lần lượt nhiều máy
sh scripts/migrate.sh             # chỉ áp lại tệp SQL 05-* trở đi lên CSDL đang chạy
sh scripts/gitops.sh install-unit [tệp]   # sinh tệp unit systemd theo kho và người dùng hiện tại (không đối số thì in ra màn hình)
```

Một vòng `apply`:
1. Giữ khóa `flock` (mỗi lúc chỉ một vòng; hệ điều hành nhả khóa kể cả khi tiến trình bị `kill -9`; cần lệnh `flock` của gói util-linux). Lấy `origin/<nhánh theo dõi>` (`GITOPS_BRANCH`, mặc định nhánh đang mở ở lần đầu). Thư mục chạy được đưa về đúng mã commit đó (detached HEAD); có sửa tay trong thư mục thì git từ chối, không ghi đè.
2. Nếu đặt `GITOPS_ALLOWED_SIGNERS`, kiểm commit đầu nhánh có chữ ký SSH hợp lệ (xem dưới); không hợp lệ thì không triển khai gì. Kiểm cấu hình (`check`). Sai thì không triển khai gì, quay về bản đang chạy, đánh dấu bản hỏng.
3. Triển khai: `up -d --build`, `scripts/migrate.sh`, tạo lại các dịch vụ gắn tệp cấu hình vừa đổi (cổng API, Keycloak, workflow-bridge...), nạp lại metadata Hasura.
4. Kiểm sức khỏe bằng `GITOPS_HEALTH` (mặc định `node tests/wait-ready.js 300`: đăng nhập được, qua cổng API đọc được dữ liệu, ClamAV sẵn sàng). Khỏe thì ghi bản tốt vào `.git/gitops-applied`. Không khỏe thì **tự hoàn tác**: đưa mã về bản tốt gần nhất, triển khai lại, ghi bản hỏng vào `.git/gitops-bad`; các vòng sau không thử lại bản đó cho tới khi nhánh có commit mới.
5. Không có bản mới thì **sửa lệch**: `docker compose up -d` tạo lại dịch vụ bị dừng, bị xóa hay bị đổi cấu hình tay, và in ra dịch vụ đã sửa.

Mỗi máy chạy `watch` thành dịch vụ hệ thống. Không phải sửa tay mẫu `infra/gitops/dxlab-gitops.service`: từ thư mục kho chạy `sh scripts/gitops.sh install-unit /tmp/dxlab-gitops.service` (điền `WorkingDirectory`, `User` và nhánh theo thư mục kho, người dùng đang chạy lệnh, `GITOPS_BRANCH` hoặc nhánh đã lưu; chạy bằng `sudo` thì lấy `SUDO_USER`; từ chối đường dẫn kho có khoảng trắng, `%` hay dấu nháy), rồi `sudo cp /tmp/dxlab-gitops.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now dxlab-gitops`. Nhiều máy có thể theo các nhánh khác nhau (máy thử theo nhánh phát hành, máy thật theo `main`). Muốn đưa bản mới lên cả cụm theo thứ tự (máy thử trước), dùng `rollout`: chạy `apply` trên từng máy trong `GITOPS_HOSTS` (`local` hoặc `người@máy:/đường/dẫn/kho`, qua ssh), dừng ngay ở máy đầu tiên hỏng; máy đó đã tự hoàn tác, các máy sau giữ bản cũ.

**Kiểm chữ ký commit.** Ai đẩy được lên nhánh theo dõi là triển khai được lên máy thật, nên nên bắt buộc chữ ký:

```bash
# /etc/dxlab/allowed_signers là tệp allowed_signers của SSH, mỗi dòng "<người> <loại khóa> <khóa công khai>"
echo "GITOPS_ALLOWED_SIGNERS=/etc/dxlab/allowed_signers" >> .env   # hoặc đặt biến môi trường; đường dẫn tương đối tính từ thư mục kho
```

Đặt biến này thì chỉ commit đầu nhánh có chữ ký SSH của khóa trong tệp mới được triển khai; không ký, ký bằng khóa lạ hay không đọc được tệp thì vòng bị từ chối và giữ bản cũ. **Để trống là chạy KHÔNG kiểm chữ ký**, mỗi vòng `gitops.sh` in cảnh báo. Giới hạn: chỉ kiểm commit đầu nhánh, không kiểm các commit trước nó.

Vì sao cần migration và tạo lại dịch vụ:
- PostgreSQL chỉ chạy `infra/postgres/init/*.sql` khi volume còn trống, nên máy đã có dữ liệu không tự nhận bảng mới. `migrate.sh` áp lại các tệp từ `05-` trở đi; mọi tệp này viết để chạy lại nhiều lần không hỏng dữ liệu (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`). Tệp `00-` đến `04-` là lược đồ gốc, không áp lại. Mỗi tệp chạy trong một giao dịch (`psql -1`, `ON_ERROR_STOP`): tệp lỗi giữa chừng thì hoàn tác cả tệp đó, dừng ngay, báo tên tệp, các tệp sau chưa áp. Tệp có lệnh không chạy được trong giao dịch (ví dụ `CREATE INDEX CONCURRENTLY`) ghi dòng `-- migrate: no-transaction` trong 5 dòng đầu để chạy ngoài giao dịch; tệp đó phải tự bảo đảm chạy lại được.
- Docker gắn tệp cấu hình đơn lẻ theo inode: git thay tệp bằng tệp mới nên container đang chạy vẫn đọc bản cũ cho tới khi được tạo lại.

Giới hạn: không phải ArgoCD/Flux (những công cụ đó cần Kubernetes); hoàn tác chỉ đưa mã và cấu hình về bản cũ, không hạ lược đồ CSDL (migration chỉ tiến và chỉ thêm, nên bản cũ vẫn chạy trên lược đồ mới); chưa có giao diện xem trạng thái cả cụm, xem từng máy bằng `status` hoặc `journalctl -u dxlab-gitops`.

## Thiết bị gửi số đo bằng MQTT

Thiết bị không gọi được HTTP thì gửi bằng MQTT 3.1.1 qua cổng `mqtt` (profile `mqtt`):

```bash
docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile mqtt up -d
mosquitto_pub -h localhost -p 1883 -u bom_1 -P '<token thiết bị>' -q 1 -t telemetry/bom_1 -m '{"value": 31.5}'
```

**Tên người dùng bắt buộc là mã cảm biến** (ở ví dụ là `bom_1`), mật khẩu là token thiết bị cấp khi đăng ký cảm biến (`POST /sensors`). Cổng kiểm cặp này ngay lúc CONNECT (bridge có tuyến nội bộ `POST /telemetry/<mã>/auth`), sai thì từ chối; thiết bị chỉ được gửi vào đúng `telemetry/<mã của mình>`, vào chủ đề của cảm biến khác thì bị ngắt. Thiết bị cũ dùng tên người dùng tùy ý phải cấu hình lại. Keepalive 0 (không giới hạn) bị từ chối, keepalive tối đa `MQTT_KEEPALIVE_MAX` giây (mặc định 300), mỗi IP tối đa `MQTT_MAX_PER_IP` kết nối (mặc định 20; đặt sau proxy TCP thì mọi thiết bị chung IP của proxy, hãy nâng giá trị này). Chủ đề `telemetry/<mã cảm biến>`; nội dung giống thân `POST /telemetry/<mã>` (một số đo hoặc một mảng). QoS 1 chỉ được xác nhận sau khi số đo đã ghi. Token sai, nội dung sai hay chủ đề lạ thì cổng ngắt kết nối. Cổng chỉ mở trên 127.0.0.1; cho thiết bị trong mạng nội bộ gửi vào thì đặt `MQTT_BIND=0.0.0.0` trong `.env`. Chưa có TLS: khi đưa ra Internet, đặt sau một proxy TCP có TLS (Caddy layer4, stunnel) hoặc VPN. Thiết bị chỉ gửi lên, không đăng ký nhận tin.

## Thiết bị nói OPC UA (PLC, SCADA)

Ở nhà máy, PLC và SCADA thường không gửi HTTP hay MQTT mà mở một **máy chủ OPC UA** cho người khác hỏi. Cổng `opcua` (profile `opcua`, mã ở `services/opcua-gateway`) là **máy khách** OPC UA: nó nối tới PLC, đăng ký theo dõi các nút đã khai (subscription, PLC chỉ báo khi giá trị đổi) và chuyển mỗi số đo thành `POST /telemetry/<mã cảm biến>` kèm token thiết bị. Từ đó số đo đi chung đường với HTTP và MQTT: kiểm token, ghi `sensor_reading`, vượt ngưỡng thì mở hồ sơ sửa chữa.

1. Đăng ký cảm biến như thường (`POST /sensors`, giám đốc), giữ token thiết bị trả về một lần.
2. Khai trong `.env` (mỗi nút một dòng của mảng JSON):

```bash
OPCUA_ENDPOINT=opc.tcp://192.168.10.5:4840/UA/plc1
OPCUA_MAP=[{"node":"ns=2;s=Lo_hoi_1.Nhiet_do","sensor":"lo_hoi_1","token":"<token thiết bị>"}]
OPCUA_USER=...        # nếu PLC đòi tên và mật khẩu; trống là ẩn danh
OPCUA_PASSWORD=...
docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile opcua up -d --build
```

3. **Tin nhau bằng chứng thư (hai chiều):** OPC UA dùng chứng thư X.509 ở cả hai đầu. Cổng tự sinh chứng thư ở lần chạy đầu (volume `opcuapki`, `urn:dxlab:opcua-gateway`); người vận hành đưa chứng thư đó vào danh sách tin cậy của PLC (`docker compose ... cp opcua:/pki/own/certs/client_certificate.pem .`). Ngược lại, đưa chứng thư của PLC cho cổng: `docker compose ... cp plc.der opcua:/pki/trusted/certs/` rồi khởi động lại `opcua`. Cổng **không tự tin** chứng thư lạ (lỗi `BadCertificateUntrusted` trong nhật ký), nên kẻ giả PLC trong mạng không chen số đo vào được.
4. Kiểm trạng thái: `docker compose ... exec opcua node -e "fetch('http://127.0.0.1:8090/healthz').then(r=>r.text()).then(console.log)"` (đã nối chưa, số nút theo dõi, số đo đã chuyển, bị từ chối, lỗi gần nhất).

Chỉ nhận kênh mã hóa và ký (`SignAndEncrypt`, mặc định `Basic256Sha256`; đổi bằng `OPCUA_SECURITY_POLICY` sang `Aes128_Sha256_RsaOaep` hoặc `Aes256_Sha256_RsaPss`). PLC chỉ mở kênh `None` hay chính sách cũ (`Basic128Rsa15`, `Basic256`, đã bị OPC Foundation bỏ vì yếu) thì cổng không nối, không lùi về kênh trần. Bridge không trả lời thì số đo được giữ trong bộ nhớ (tối đa 1000 mỗi cảm biến) và gửi bù; bridge từ chối (token sai) thì bỏ và ghi vào trạng thái. Nút khai sai chỉ làm hỏng nút đó, các nút khác vẫn chạy. Cổng không công bố cổng mạng nào: nó tự gọi ra.

Chạy thử không cần PLC: thêm `--profile opcua-sim` để có nhà máy giả lập (`opc.tcp://opcua-sim:4840/UA/dxlab`, nút `ns=1;s=lo_hoi_1.nhiet_do` quanh 60°C và `ns=1;s=tu_lanh_1.nhiet_do` quanh 4°C). Nó chép chứng thư của mình sang volume `opcuatrust` nên cổng tin nó ngay; đổi giá trị bằng tay để thử vượt ngưỡng:

```bash
docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile opcua-sim exec opcua-sim wget -qO- --post-data '{"node":"ns=1;s=lo_hoi_1.nhiet_do","value":95}' http://127.0.0.1:8091/set
```

Giới hạn (shortcut): cổng chỉ đọc (không ghi xuống PLC, không gọi method); phải khai từng nút, chưa tự duyệt (browse) cây nút; hàng đợi khi bridge sập chỉ nằm trong bộ nhớ (cổng khởi động lại thì mất phần chưa gửi); chưa có cảnh báo OPC UA (Alarms & Conditions) hay lịch sử (HistoryRead). Máy giả lập tự nhận mọi chứng thư máy khách, chỉ dùng để chạy thử.

### Nâng cấp từ 2.5.0 lên 2.7.0

2.6.0 chưa gắn thẻ phát hành nên bản đầu tiên sau 2.5.0 là 2.7.0; các bước dưới đúng cho cả hai. Từ 2.7.0 có thêm HSM (profile `hsm`) và cổng OPC UA (profile `opcua`), đều tùy chọn: biến mới trong `.env.example` có mặc định là tắt.

1. Sao lưu trước (`sh scripts/backup.sh`, xem mục Sao lưu và khôi phục ở đầu tài liệu).
2. Chạy `sh scripts/gitops.sh apply` (hoặc `git pull`, `docker compose up -d --build`, `sh scripts/migrate.sh`, `docker compose up -d --force-recreate apisix keycloak workflow-bridge hasura-init`). Bảng mới: `ngsi_subscription` (09), `stream_cursor`, `stream_published` (10), `audit_log`, `lake_event` (11). Dữ liệu cũ không có lịch sử trong `audit_log`: lịch sử bắt đầu từ lúc nâng cấp. Ảnh `lakehouse` cần dựng lại (`--build`) để `lake.sh` ghi `lake_event`.
3. **`PKI_MASTER_KEY` bắt buộc** từ bản này: đặt giá trị mới, khác `HASURA_ADMIN_SECRET`, trong `.env` trước khi khởi động lại bridge, nếu không bridge không chạy. Bản 2.5.0 mã hóa khóa ký bằng `HASURA_ADMIN_SECRET` khi không có `PKI_MASTER_KEY`: khóa đã lưu vẫn đọc được, khóa mới sinh dùng `PKI_MASTER_KEY`. Đã từng dùng một khóa riêng khác thì ghi nó vào `PKI_MASTER_KEY_PREVIOUS`.
4. Cổng Keycloak (8081) và Prometheus (9092) chỉ còn mở trên `127.0.0.1` (xem mục TLS khi triển khai nhiều máy). Mốc neo `audit_log` đổi cách (biến `ANCHOR_*`, bỏ `AUDIT_ANCHOR_MINUTES`; bảng `chain_anchor` do `scripts/migrate.sh` tạo).
5. Các biến còn lại trong `.env` đều có giá trị mặc định an toàn nên thiếu cũng chạy: không có `NGSI_NOTIFY_ALLOW` thì không gửi thông báo thuê bao NGSI-LD; không có `NATS_URL` thì không phát sự kiện. Muốn bật thì chép từ `.env.example` các dòng `NGSI_NOTIFY_ALLOW`, `NGSI_NOTIFY_PRIVATE` (để trống khi triển khai thật), `NGSI_MAX_SUBSCRIPTIONS`, `NATS_URL`, `NATS_BRIDGE_PASSWORD`, `NATS_READER_PASSWORD` (đổi khỏi `change-me`), `LAKE_SNAPSHOT_DAYS`, `OTEL_SAMPLER`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `TRACE_RETENTION`.

Đã thử trên máy chạy 2.5.0 có dữ liệu: số dòng hồ sơ, sự kiện, cảm biến, ứng dụng, tổ chức giữ nguyên sau nâng cấp; bộ kiểm thử chính đạt sau khi thêm biến, trừ hai ca cần mạng ra ngoài (ca `OPS-MIGRATE` trong `tests/ops.test.js` kiểm phần migration).

## TLS tại biên (Caddy)

Thành phần tùy chọn nằm trong `docker-compose.optional.yml`, tách khỏi bản lõi để máy yếu vẫn chạy được:

```bash
docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile tls up -d
```

Caddy mở ba địa chỉ HTTPS với chứng chỉ nội bộ (trình duyệt cảnh báo cho tới khi tin CA của Caddy): web `https://localhost:8443`, API `https://localhost:9443`, đăng nhập `https://localhost:8444`. Để dùng ứng dụng qua HTTPS, đặt trong `.env` rồi dựng lại:

```
KEYCLOAK_PUBLIC_URL=https://localhost:8444
API_PUBLIC_URL=https://localhost:9443
APP_ORIGIN=https://localhost:8443
```

Triển khai thật: đổi `localhost` trong `infra/caddy/Caddyfile` thành tên miền, Caddy sẽ tự lấy chứng chỉ Let's Encrypt.

Cổng Keycloak (`KEYCLOAK_BIND`, mặc định `127.0.0.1:8081`) và Prometheus (`127.0.0.1:9092`) chỉ mở trên chính máy chủ; cổng API 9080 và web 3000 vẫn mở ra mọi địa chỉ. **Triển khai nhiều máy, hay có người dùng ở máy khác, thì dùng profile `tls`**: Caddy là đường vào, đặt `KEYCLOAK_PUBLIC_URL` và `JWT_EXTRA_ISSUERS` cho khớp địa chỉ HTTPS của Keycloak (ví dụ `https://<tên miền>:8444/realms/dxlab`); Caddy chặn `/admin`, `/metrics`, `/health` của Keycloak. Chỉ đặt `KEYCLOAK_BIND=0.0.0.0` khi đã có tường lửa chặn cổng đó. Qua cổng API, APISIX chỉ chuyển `/auth/realms/*`, `/auth/resources/*`, `/auth/js/*`; `/auth/admin*`, `/auth/metrics*`, `/auth/health*` trả 404. Quản trị Keycloak (xóa OTP...) làm ngay trên máy chủ qua `http://127.0.0.1:8081` hoặc đường hầm SSH (`ssh -L 8081:127.0.0.1:8081 <máy chủ>`).

## Tường lửa ứng dụng (Coraza)

```bash
docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile waf up -d --build
```

Coraza (WAF mã nguồn mở, Apache-2.0) chạy trong Caddy cùng bộ luật OWASP CRS, đứng trước cổng API tại `http://localhost:9081` (đổi bằng `WAF_PORT`). Dùng 9081 thay cho 9080 là mọi yêu cầu được kiểm tra trước: SQL injection, XSS, đi ngược thư mục bị trả `403`. Lần dựng đầu mất vài phút vì biên dịch Caddy kèm Coraza. Nếu một chức năng bị chặn nhầm, đọc nhật ký bằng `docker compose logs waf` rồi thêm luật loại trừ trong `infra/coraza/Caddyfile`.

## Két bí mật (OpenBao)

```bash
sh scripts/vault.sh init     # khởi tạo két, chép mật khẩu/khóa/token trong .env vào két
sh scripts/vault.sh up       # chạy hệ thống với bí mật lấy từ két
```

Sau `init`, khóa mở và token gốc nằm ở `.vault-keys` (không commit). **Hãy cất tệp này ra ngoài máy chủ rồi xóa**, sau đó xóa các dòng bí mật trong `.env`. Két khởi động lại sẽ bị khóa: `sh scripts/vault.sh unseal` (cần tệp khóa). Giới hạn: một khóa mở duy nhất, chưa tự mở khóa; môi trường thật nên chia khóa cho nhiều người.

## Cảm biến (IT/OT)

1. Xuất bản ứng dụng sửa chữa: nhập mẫu `library/iot/sua_chua.json` bằng Soạn quy trình (cần các trường `thiet_bi`, `cam_bien`, `gia_tri`, `mo_ta`).
2. Giám đốc đăng ký cảm biến, ví dụ bằng `curl` với token đăng nhập:

```bash
curl -X POST "$API/sensors" -H "authorization: Bearer $TOKEN" -H "x-hasura-role: director" -H "content-type: application/json"   -d '{"key":"lanh_kho1","name":"Tủ lạnh kho 1","unit":"°C","threshold":8,"direction":"above","repair_app":"sua_chua"}'
```

Phản hồi có `token` (chỉ hiện một lần): cất vào thiết bị. 3. Thiết bị gửi số đo:

```bash
curl -X POST "$API/telemetry/lanh_kho1" -H "x-sensor-token: $DEVICE_TOKEN" -H "content-type: application/json" -d '{"value": 11.5}'
```

Có thể gửi mảng tới 100 số đo kèm `at` (ISO 8601, trong 7 ngày qua). Vượt ngưỡng thì hồ sơ sửa chữa tự mở và hiện ở trưởng phòng. Token đi qua HTTP thường nên môi trường thật cần bật TLS. Máy đang chạy cần áp `infra/postgres/init/04-iot.sql` bằng psql (hoặc dựng lại CSDL).

### Vị trí, NGSI-LD và bản đồ

Đăng ký cảm biến có thể kèm `"lat": 10.8231, "lon": 106.6297` (WGS84, cả hai hoặc không có). Bản đồ nằm ở mục "Bản đồ cảm biến" (trưởng phòng, giám đốc): chấm xanh bình thường, chấm đỏ vượt ngưỡng. Hệ thống ngoài đọc theo chuẩn NGSI-LD (kiểu `Device`, `Property`, `GeoProperty`, `observedAt`):

```bash
curl "$API/ngsi-ld/v1/entities?type=Device" -H "authorization: Bearer $TOKEN" -H "x-hasura-role: manager"
```

Ghi và theo dõi theo chuẩn (giám đốc):

```bash
# Tạo Device; thân phản hồi có deviceToken một lần (dùng cho /telemetry)
curl -X POST "$API/ngsi-ld/v1/entities" -H "authorization: Bearer $TOKEN" -H "x-hasura-role: director" -H "content-type: application/ld+json" \
  -d '{"id":"urn:ngsi-ld:Device:default:tu_dong_1","type":"Device","name":{"type":"Property","value":"Tủ đông 1"},"threshold":{"type":"Property","value":8,"unitCode":"CEL"},"direction":{"type":"Property","value":"above"},"repairApp":{"type":"Property","value":"sua_chua"},"location":{"type":"GeoProperty","value":{"type":"Point","coordinates":[105.85,21.03]}}}'
# Cập nhật số đo
curl -X PATCH "$API/ngsi-ld/v1/entities/urn:ngsi-ld:Device:default:tu_dong_1/attrs" ... -d '{"value":{"type":"Property","value":9.5}}'
# Thuê bao: vượt 8 độ thì POST Notification tới máy của đối tác (phải có trong NGSI_NOTIFY_ALLOW, dạng máy:cổng)
curl -X POST "$API/ngsi-ld/v1/subscriptions" ... -d '{"type":"Subscription","entities":[{"type":"Device"}],"q":"value>8","throttling":60,"notification":{"endpoint":{"uri":"https://doi-tac.example/ngsi"}}}'
```

`GET /ngsi-ld/v1/subscriptions/<id>` cho biết `timesSent`, `lastSuccess`, `lastFailure`, `lastErrorReason`. Máy đang chạy cần áp `infra/postgres/init/09-ngsi.sql`.

An toàn khi gửi thông báo (chống SSRF, tức bridge bị lợi dụng gọi vào mạng nội bộ):

- Ghi thực thể và thuê bao cần token Keycloak (APISIX kiểm) và vai trò giám đốc; đọc cần trưởng phòng hoặc giám đốc, chỉ trong tổ chức của mình. Thuê bao lưu trong bảng `ngsi_subscription`, mỗi tổ chức tối đa `NGSI_MAX_SUBSCRIPTIONS` (mặc định 50).
- Lúc đăng ký: endpoint phải là `http(s)`, không kèm tài khoản, `máy:cổng` có trong `NGSI_NOTIFY_ALLOW`. `q` tối đa 200 ký tự, phân tích bằng biểu thức chính quy, không dùng `eval`.
- Lúc gửi: bridge phân giải DNS và kiểm mọi địa chỉ trả về; địa chỉ loopback, mạng riêng (10/8, 172.16/12, 192.168/16), link-local 169.254/16 (gồm 169.254.169.254, dịch vụ metadata của máy ảo đám mây), CGNAT, multicast, IPv6 nội bộ đều bị chặn, kể cả khi tên có trong `NGSI_NOTIFY_ALLOW`. Socket kết nối đúng địa chỉ vừa kiểm, nên tên miền đổi địa chỉ ngay sau khi kiểm (DNS rebinding) không lọt. Chỉ tên trong `NGSI_NOTIFY_PRIVATE` được trỏ vào nội bộ. `.env.example` để trống cả `NGSI_NOTIFY_ALLOW` lẫn `NGSI_NOTIFY_PRIVATE` (an toàn); chỉ khi chạy bộ kiểm thử mới đặt `NGSI_NOTIFY_ALLOW=ngsi-sink:4000` và `NGSI_NOTIFY_PRIVATE=ngsi-sink` (CI tự đặt). Triển khai thật để `NGSI_NOTIFY_PRIVATE` trống. IPv6 Teredo (`2001::/32`) và NAT64 (`64:ff9b:1::/48`) cũng bị chặn.
- Không theo chuyển hướng (3xx ghi thành lỗi), quá 5 giây thì hủy, không đọc thân phản hồi.

Nền bản đồ là ranh giới 34 tỉnh, thành từ 01/7/2025 (Nghị quyết 202/2025/QH15) và quần đảo Hoàng Sa, Trường Sa (`web/public/basemap-vn.json`, 48 KB, dựng lại bằng `node scripts/basemap.mjs` từ Natural Earth 1:10m v5.1.2, public domain), nằm ngay trong ứng dụng nên không tải gì từ bên ngoài.

Giới hạn (shortcut): NGSI-LD là tập con của chuẩn (một kiểu `Device`, chỉ ghi `value`, `q` gồm so sánh nối bằng `;`, gửi thông báo một lần không thử lại); nền bản đồ chỉ tới mức tỉnh (Natural Earth còn vẽ 63 tỉnh cũ, `scripts/basemap.mjs` gộp lại theo bảng `MERGE`; tỉnh gộp nguyên vẹn nên ranh giới tỉnh mới đúng, chưa có ranh giới xã mới); thêm cột vị trí vào CSDL đang chạy: `docker compose exec -T postgres psql -U dxlab -d dxlab < infra/postgres/init/07-geo.sql`.

## SQL trên kho lạnh (DuckDB)

DuckDB đọc trực tiếp các tệp JSONL trong S3, không cần nạp lại vào PostgreSQL. Lần đầu dựng một ảnh nhỏ (Python và DuckDB):

```bash
sh scripts/cold-sql.sh "SELECT org, status, count(*) AS n FROM cold GROUP BY ALL"
sh scripts/cold-sql.sh "SELECT app_key, avg(date_diff('hour', created_at, finished_at)) AS gio FROM cold GROUP BY ALL"
```

Bảng ảo `cold` có mọi cột của hồ sơ, thêm `org`, `object_key`, `events`. Tệp hỏng hoặc bị sửa bị bỏ qua và báo ở stderr (kiểm chứng sửa đổi dùng `GET /archive/verify`). Giới hạn (shortcut): đọc thẳng tệp JSONL, không có lược đồ phiên bản (dùng bảng Iceberg bên dưới); chạy bằng quyền vận hành (không theo token người dùng) nên chỉ người vận hành dùng.

## Bảng Iceberg của kho lạnh

Apache Iceberg là lớp "mục lục" đặt trên các tệp Parquet: biết bảng gồm tệp nào, lược đồ đang ở phiên bản mấy, và giữ ảnh chụp (snapshot) để đọc lại dữ liệu tại một thời điểm. `scripts/lake.sh` (cùng ảnh với `cold-sql.sh`, thêm PyIceberg) nạp các tệp JSONL của kho lạnh vào bảng `cold.submission`: tệp Parquet nằm trong `dxlab-cold/lake/`, danh mục nằm trong PostgreSQL (bảng `iceberg_tables`), phân vùng theo tổ chức.

```bash
sh scripts/lake.sh sync                     # nạp tệp mới; chạy lại không nhân đôi; in số tệp, cột mới, tệp bị bỏ qua
sh scripts/lake.sh info                     # phiên bản lược đồ, ảnh chụp
sh scripts/lake.sh sql "SELECT org, app_key, count(*) AS n, sum(data_so_tien) AS tong FROM lake GROUP BY ALL"
sh scripts/lake.sh sql "SELECT count(*) FROM lake" <snapshot_id>   # đọc lại ảnh chụp cũ
sh scripts/lake.sh expire                   # xóa ảnh chụp cũ hơn LAKE_SNAPSHOT_DAYS (mặc định 30) ngày và tệp không còn dùng
sh scripts/lake.sh compact                  # gộp tệp Parquet nhỏ
sh scripts/lake.sh forget <mã hồ sơ>        # xóa hẳn một hồ sơ theo yêu cầu của chủ thể dữ liệu
```

Mỗi trường của hồ sơ thành cột `data_<mã>`. Kiểu suy từ giá trị JSON, không đoán từ nội dung chuỗi: số nguyên là `long`, số thập phân là `decimal(38, s)` không sai số (`s` là số chữ số thập phân nhiều nhất đã gặp, ít nhất `LAKE_DECIMAL_SCALE`, mặc định 4), đúng/sai là `boolean`, còn lại là chuỗi; số nguyên từ 2^53 trở lên (mã số dài) giữ dạng chuỗi để không mất chữ số; nên `"8"` (chuỗi) và `8` (số) là hai kiểu khác nhau. Cột `double` của bảng tạo từ bản cũ vẫn nhận mọi số. Trường mới thì thêm cột và lược đồ lên phiên bản. Tệp có giá trị trái kiểu cột đã có, hoặc tệp hỏng, bị bỏ qua cả tệp và báo lý do; sửa nguồn rồi `sync` lại (xem thêm Giới hạn đã biết ở `KY_THUAT.md`: tệp bị bỏ qua không tự thử lại). Nạp lại không nhân đôi vì tệp đã nạp được nhận ra qua cột `object_key`; lần sau chỉ xét tệp mới hơn mốc `dxlab.loaded_mtime_ns` lưu ở thuộc tính bảng. Mật khẩu PostgreSQL có ký tự đặc biệt được mã hóa phần trăm trong chuỗi kết nối, không cần tự thoát.

Lệnh ghi (`sync`, `expire`, `compact`, `forget`) giữ khóa `pg_try_advisory_lock` trong PostgreSQL: chạy hai lệnh ghi cùng lúc thì lệnh sau dừng ngay với thông báo, không ghi chồng (ca LAKE-07).

Hạn giữ dữ liệu và quyền xóa (Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15, hiệu lực 01/01/2026):

- Ảnh chụp cho phép du hành thời gian nhưng vẫn giữ dữ liệu cũ, kể cả hồ sơ đã sửa hay đã xóa. Vì vậy ảnh chụp chỉ giữ `LAKE_SNAPSHOT_DAYS` ngày: chạy `sh scripts/lake.sh expire` định kỳ (ví dụ cron hằng ngày). `expire` không bao giờ xóa ảnh chụp hiện tại.
- Khi chủ thể dữ liệu yêu cầu xóa: `sh scripts/lake.sh forget <mã hồ sơ>` bỏ hàng khỏi bảng, xóa MỌI ảnh chụp cũ (vì ảnh cũ còn chứa hàng đó) và xóa mọi tệp Parquet, manifest, metadata không còn dùng; ghi dấu băm SHA-256 của mã vào thuộc tính bảng để lần `sync` sau không nạp lại hồ sơ đó từ tệp JSONL (ca LAKE-05). Đổi lại, các ảnh chụp cũ không đọc lại được nữa.
- Giới hạn (shortcut): `forget` chỉ xóa trong bảng Iceberg. Tệp JSONL gốc của kho lạnh là dữ liệu chỉ thêm có sổ cái băm, phải xử lý theo quy trình của kho lạnh (và bản sao lưu) riêng; `compact` ghi lại cả bảng nên chỉ hợp bảng vừa và nhỏ; chạy bằng quyền vận hành, không theo token người dùng.

## Nhật ký tập trung và mã truy vết

```bash
docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile logs up -d
curl http://127.0.0.1:9428/select/logsql/query -d 'query=request_id:"<mã trong tiêu đề X-Request-Id của phản hồi>"'
curl http://127.0.0.1:9428/select/logsql/query -d 'query=service:workflow-bridge AND status:500'
```

Cổng APISIX gắn mã `X-Request-Id` cho mọi yêu cầu, chuyển xuống workflow-bridge và trả lại trong phản hồi; cả hai ghi nhật ký truy cập JSON một dòng có mã này và `trace_id` của OpenTelemetry (mục dưới), không ghi chuỗi truy vấn hay token. Mã do bên gọi gửi chỉ được giữ khi đúng dạng `[A-Za-z0-9._:-]{1,128}`; sai dạng (ký tự lạ, quá dài, gửi hai lần) thì cổng thay bằng UUID mới. Bên gọi vẫn tự chọn được mã, nên mã chỉ dùng để ghép nhật ký, không dùng để xác thực.

Vector đọc nhật ký mọi container của dự án qua Docker API (qua proxy chỉ đọc nói dưới), che token Bearer, JWT, token Vault/OpenBao, cookie, tham số kiểu `password=`, rồi email, số điện thoại, CCCD, số thẻ, sau đó gửi vào VictoriaLogs (giữ `LOGS_RETENTION`, mặc định 14 ngày). Giao diện tìm kiếm: http://127.0.0.1:9428/select/vmui.

Bảo mật của phần nhật ký:

- VictoriaLogs không có đăng nhập, nên chỉ mở trên `127.0.0.1:9428`; NATS chỉ mở `127.0.0.1:4222` (bắt buộc TLS và mật khẩu từng tài khoản; cổng giám sát 8222 không công bố ra máy chủ); PostgreSQL không mở cổng nào ra máy chủ. Kiểm trên máy chủ: `ss -tlnp | grep -E ':(9428|4222|5432)'` phải chỉ thấy `127.0.0.1` hoặc không thấy gì. Xem từ xa thì đi qua đường hầm SSH (`ssh -L 9428:127.0.0.1:9428 <máy chủ>`); cần mở cho nhiều người thì đặt sau APISIX với `openid-connect` (Keycloak) hoặc `vmauth` (Apache-2.0) chứ không mở thẳng cổng.
- Vector không gắn `docker.sock`. Chỉ `docker-socket-proxy` (`tecnativa/docker-socket-proxy` v0.5.0) gắn socket, nằm trên mạng `logsnet` (internal, không ra Internet, chỉ Vector tới được) và chỉ cho `GET` danh sách container, nhật ký, sự kiện; mọi `POST` (tạo, xóa, exec) bị từ chối 403. Gắn `docker.sock:ro` vẫn cho gọi mọi API Docker nên không dùng cách đó (ca HARDEN-01 đến HARDEN-04). Giới hạn: proxy vẫn đọc được nhật ký mọi container trên máy, nên chỉ bật profile `logs` trên máy do đội vận hành quản lý.
- Nhật ký thô của Docker trên đĩa (`/var/lib/docker/containers`, chỉ root đọc) chưa được che. Giới hạn kích thước bằng `/etc/docker/daemon.json`: `{"log-driver": "json-file", "log-opts": {"max-size": "10m", "max-file": "3"}}` rồi khởi động lại Docker.

Giới hạn (shortcut): một máy, một Vector, một VictoriaLogs.

## Truy vết phân tán OpenTelemetry (Jaeger)

```bash
# .env: OTEL_SAMPLER=always_on và OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318
docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile logs up -d
# Mở http://127.0.0.1:16686 (qua đường hầm SSH nếu ở xa), hoặc lấy một chuỗi bằng API:
curl http://127.0.0.1:16686/api/v3/traces/<trace_id trong tiêu đề traceparent của phản hồi>
```

Mỗi yêu cầu qua cổng là một **chuỗi truy vết (trace)** gồm nhiều **span** (một chặng, có thời điểm bắt đầu, thời lượng, kết quả):

- APISIX (plugin `opentelemetry`) mở span gốc rồi gửi tiêu đề W3C `traceparent` xuống dịch vụ phía sau.
- workflow-bridge (`services/workflow-bridge/trace.js`, dùng OpenTelemetry JS SDK) nối tiếp chuỗi đó: một span cho yêu cầu, một span con cho mỗi câu SQL và mỗi lần gọi Hasura, Flowable, SeaweedFS, Meilisearch, và mang `traceparent` sang các dịch vụ đó. Sự kiện Hasura (duyệt hồ sơ xong thì bridge đổi bước) là một chuỗi riêng mang tên người bấm.
- Jaeger 2.22 (Apache-2.0, khoảng 20 MB RAM) nhận span qua OTLP/HTTP trong mạng nội bộ, lưu trên đĩa (Badger) trong `TRACE_RETENTION` (mặc định 7 ngày). Trước khi lưu, Jaeger bỏ chuỗi truy vấn khỏi đường dẫn và bỏ User-Agent; bridge không ghi thân yêu cầu, tiêu đề hay câu SQL vào span.
- Phản hồi mang `traceparent`, nhật ký truy cập (VictoriaLogs) và `audit_log` mang `trace_id`, nên đi được cả ba chiều: từ một dòng nhật ký lỗi, từ một lần sửa dữ liệu, hay từ phản hồi người dùng gửi lại.

Mặc định `OTEL_SAMPLER=always_off`: không gửi span (máy không bật Jaeger không phát sinh lỗi), mã truy vết vẫn được tạo để ghép nhật ký và `audit_log`. Ca kiểm thử TRACE-06 đến TRACE-08.

Giới hạn: Hasura bản cộng đồng không xuất span (tính năng của bản trả phí), nên thời gian ở Hasura được đo từ span của cổng và của bridge; Keycloak, Flowable, PostgreSQL chưa gửi span riêng (Flowable có thể gắn OpenTelemetry Java agent, Keycloak 26 có tùy chọn `tracing-enabled` ở dạng thử nghiệm). Lấy mẫu toàn bộ (`always_on`) hợp với một máy; tải lớn thì dùng `parent_base` hoặc `trace_id_ratio`. Giao diện Jaeger không có đăng nhập nên chỉ mở trên 127.0.0.1.

## Nhật ký thay đổi dữ liệu và dòng đời hồ sơ

Trả lời ba câu: **ai sửa gì, lúc nào**, **dữ liệu đi đâu**, **có ai sửa lén không**.

- `audit_log` (`infra/postgres/init/11-audit.sql`): trigger trên 11 bảng còn sửa được (quy trình, đề xuất thay đổi, góp ý, hồ sơ, tệp đính kèm, nấc tự chủ AI, ý kiến AI, cảm biến, tổ chức, khóa PKI, thuê bao NGSI-LD) ghi mỗi lần thêm, sửa, xóa: người làm, vai trò, đường đi (`hasura`, `bridge`, `admin`), cột nào đổi từ gì sang gì, `trace_id`. Bảng vốn đã chỉ thêm (nhật ký duyệt, số đo, sổ cái kho lạnh, chữ ký) không ghi lại lần nữa. Sửa mà không đổi giá trị, hoặc chỉ đổi cột do hệ thống cập nhật liên tục (số đo cuối của cảm biến, số lần gửi thông báo) thì không sinh dòng.
- Người làm chỉ lấy từ phiên Hasura, không có `SET LOCAL` hay biến phiên tự đặt nào: người dùng gọi GraphQL thì từ token (Hasura kiểm chữ ký); bridge ghi thay người dùng trên bảng chỉ bridge được ghi (cảm biến, thuê bao NGSI-LD) bằng quyền `backend_only` của vai trò người đó trong `infra/hasura/metadata.json`, nên Hasura vẫn kiểm tổ chức, đặt chủ sở hữu, và dòng ghi người dùng đi qua `bridge`; người dùng gọi thẳng GraphQL không thấy các lệnh này nên không vượt được kiểm tra của bridge (chặn SSRF, hạn mức). Việc bridge tự làm tiếp (đổi bước sau khi duyệt, mở hồ sơ từ cảm biến, ký số, kho lạnh) ghi người làm là `workflow-bridge`; người bấm duyệt nằm ở nhật ký duyệt theo token của họ, và `GET /lineage/submission/{id}` đặt hai việc cạnh nhau (ca AUDIT-02, AUDIT-06).
- Không chép dữ liệu cá nhân vào chỗ không xóa được: cột dữ liệu hồ sơ, tên người, nội dung tự do, khóa chỉ ghi `{"changed": true}`; giá trị thật nằm ở bảng gốc, nơi xóa theo Luật Bảo vệ dữ liệu cá nhân vẫn làm được.
- Chống sửa lén: bảng chỉ thêm (trigger chặn UPDATE, DELETE, TRUNCATE kể cả chủ sở hữu CSDL) và nối chuỗi băm SHA-256 như sổ cái kho lạnh. Ai có quyền siêu quản trị tắt trigger để sửa hay xóa một dòng thì `GET /audit/verify` chỉ ra đúng dòng đó (ca AUDIT-03). Riêng chuỗi băm không biết dòng **cuối** bị xóa (phần còn lại vẫn khớp), và người tắt trigger có thể sửa một dòng rồi tính lại mọi mã băm phía sau. Vì vậy bridge **neo** đầu chuỗi ra ngoài CSDL (`services/workflow-bridge/anchor.js`):
  - Mỗi `ANCHOR_INTERVAL_S` giây (mặc định 60; chỉ neo khi có thay đổi, ít nhất mỗi ngày một lần) bridge ghi đầu chuỗi (dòng cuối, mã băm, số dòng), ký bằng khóa neo riêng (CA tên `anchor`, khác CA của mọi tổ chức), rồi cất ở: bucket S3 riêng (`ANCHOR_S3_BUCKET`, mỗi mốc một đối tượng, không ghi đè), stream NATS `DX_ANCHOR` (cấm xóa tin, cấm dọn; khi bật profile `stream`) và bảng `chain_anchor` (chỉ thêm, để tra nhanh, không được tin một mình).
  - Mỗi mốc mang mã băm của mốc trước, nên xóa hay thay một mốc ở giữa làm đứt chuỗi mốc.
  - `GET /audit/verify` kiểm chữ ký mốc, chuỗi mốc, so chéo các nơi cất và so với CSDL (ca AUDIT-05, AUDIT-07, AUDIT-08). Khi CSDL ít dòng hơn mốc đã neo, mốc mới ghi thêm một **sự cố** và nó đi theo mãi về sau; sự cố chỉ được xác nhận bởi giám đốc tổ chức `default` bằng `POST /audit/anchor?ack=1` (ghi tên người xác nhận). `POST /audit/anchor` (neo ngay) cũng chỉ dành cho giám đốc `default`; giám đốc tổ chức khác gọi `/audit/verify` chỉ nhận `{ok, rows, anchored_at}`, không thấy đầu chuỗi của bên khác (ca AUDIT-10).
  - Chuỗi băm của `audit_log` chia theo tổ chức (cột `chain`, dòng cũ là `legacy`), mỗi tổ chức một khóa nên không chờ nhau (ca AUDIT-09).
  - Giới hạn: thay đổi sau mốc cuối (tối đa một chu kỳ) chưa được neo. Chưa đặt `ANCHOR_S3_URL` thì mốc nằm cùng kho S3 với dữ liệu, chỉ phòng sửa nhầm, không phòng người giữ khóa S3. Ai giữ cùng lúc khóa CSDL, khóa S3 của kho mốc, quyền quản trị NATS và `PKI_MASTER_KEY` vẫn phá được. **Triển khai thật:** đặt kho mốc neo ở máy khác (`ANCHOR_S3_URL` cùng khóa riêng chỉ cho quyền ghi thêm), bật Object Lock (WORM) cho bucket đó, và không để một người giữ đủ mọi khóa.

API (qua cổng, chỉ giám đốc, chỉ trong tổ chức của mình):

```bash
GET /lineage/submission/<mã hồ sơ>   # dòng đời: tạo, sửa, duyệt (có chữ ký), phát NATS, xuống kho lạnh ở tệp nào, ảnh chụp Iceberg nào, đã xóa theo yêu cầu chưa, các trace_id
GET /audit?table=app&key=<mã>         # lịch sử thay đổi của một dòng
GET /audit/verify                     # kiểm chuỗi băm của audit_log
```

`lake.sh sync | compact | expire | forget` ghi thêm vào bảng `lake_event` (chỉ thêm) để biết tệp kho lạnh nào nằm ở ảnh chụp Iceberg nào; `forget` chỉ lưu mã băm của mã hồ sơ. Ca kiểm thử AUDIT-01 đến AUDIT-04, LINEAGE-01, LINEAGE-02 (`tests/audit.test.js`), LAKE-08.

Giới hạn: người dùng gọi thẳng GraphQL thì dòng `audit_log` không có `trace_id` (Hasura bản cộng đồng không đưa `traceparent` vào phiên CSDL); chuỗi truy vết của yêu cầu đó vẫn có ở cổng, tìm theo thời điểm và người làm. Chuỗi băm là một chuỗi chung, ghi tuần tự bằng khóa tư vấn: đủ cho một máy, tải ghi rất lớn thì cần chia theo bảng hoặc tổ chức.

## Trục sự kiện (NATS JetStream)

```bash
NATS_URL=nats://nats:4222 docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile stream up -d
```

Mỗi lần duyệt, từ chối hay xác nhận hồ sơ (bảng `submission_event`) được phát lên chủ đề `dx.<tổ chức>.submission.<approve|reject|done>` của stream `DX` (lưu đĩa, giữ 30 ngày). Mẫu outbox:

- Dòng `submission_event` chính là lệnh duyệt (cùng một lệnh ghi, cùng giao dịch), nên đã duyệt là chắc chắn có sự kiện cần phát.
- Bridge đọc các sự kiện chưa có dòng trong `stream_published`, phát kèm `Nats-Msg-Id` = `submission_event:<id>`, JetStream xác nhận (ack) thì đánh dấu đúng sự kiện đó. Đánh dấu từng dòng, không dùng một mốc "id cuối": giao dịch commit trễ có id nhỏ hơn sự kiện đã phát vẫn được phát (ca STREAM-04).
- Giao hàng ít nhất một lần: bridge chết giữa lúc phát và lúc đánh dấu thì tin được phát lại cùng mã. JetStream bỏ tin trùng trong cửa sổ 1 giờ; ngoài cửa sổ đó, **bên nghe phải tự bỏ trùng theo `event_id`**. Thứ tự gần đúng theo `event_id`, bên nghe cần thứ tự chặt thì sắp lại theo trường này.
- Chạy nhiều bản bridge thì chỉ bản giữ hợp đồng thuê (lease 30 giây trong `stream_cursor`) được phát; bản đó chết thì bản khác nhận sau tối đa 30 giây.
- NATS tắt thì việc duyệt vẫn chạy và tin được phát bù khi NATS sống lại.
 Tin không chứa dữ liệu biểu mẫu hay tên người. Máy đang chạy cần áp `infra/postgres/init/10-stream.sql`.

Bảo mật (`infra/nats/nats.conf`):
- Bắt buộc TLS. Dịch vụ `nats-certs` tạo một lần CA riêng và chứng thư máy chủ (tên `nats`, `localhost`, `127.0.0.1`) vào volume `natscerts`; bridge kiểm chứng thư theo CA đó (`NATS_CA`), kết nối không TLS hay tới máy chủ có CA lạ bị từ chối (ca STREAM-06).
- Tài khoản theo quyền tối thiểu: `bridge` (mật khẩu `NATS_BRIDGE_PASSWORD`) chỉ được phát `dx.>` và tạo, cập nhật stream `DX`; `reader` (`NATS_READER_PASSWORD`) chỉ được nghe `dx.>`, tạo consumer và đọc tin qua consumer (lệnh `CREATE`, `INFO`, `MSG.NEXT`, `ACK` trên stream `DX`); không phát được tin giả, không xóa được consumer, không gọi `STREAM.MSG.GET` (đọc thẳng tin của mọi tổ chức) và không nghe được trả lời gửi cho bridge: bên nghe phải đặt `inboxPrefix` là `_INBOX_reader` khi kết nối. Bridge thêm quyền tạo, đọc và ghi vào stream `DX_ANCHOR` của mốc neo, không có quyền xóa hay dọn nó. Cổng giám sát 8222 (không mật khẩu) chỉ lắng nghe trong container (ca HARDEN-05 đến HARDEN-10). Dịch vụ khác nghe bằng bất kỳ thư viện NATS nào với tài khoản `reader` và CA lấy từ `docker compose ... exec nats cat /certs/ca.pem`, qua cổng `127.0.0.1:4222`.
- Đối tác chỉ được nghe một tổ chức: thêm vào `nats.conf` một tài khoản giống `reader` nhưng tên, mật khẩu và hộp thư `_INBOX_<tên>.>` riêng, `subscribe: ["dx.<mã tổ chức>.>"]`, và chỉ cho tạo consumer có tiền tố tên và `filter_subject` của tổ chức đó (xem chú thích đầu `infra/nats/nats.conf`). Quyền `CONSUMER.CREATE.DX.>` của `reader` hiện chưa thu hẹp theo tiền tố tên consumer.

Giới hạn (shortcut): tài khoản theo tổ chức phải thêm tay vào `nats.conf` (chưa sinh tự động khi tạo tổ chức); cần giao thức Kafka thì thay bộ phát, không đổi thiết kế outbox.

## Giám sát (Prometheus)

```bash
docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile monitoring up -d
```

Prometheus thu số đo của cổng API (APISIX) mỗi 15 giây, giao diện truy vấn ở `http://127.0.0.1:9092` (đổi cổng bằng `PROMETHEUS_PORT`; chỉ mở trên chính máy chủ, xem từ xa qua đường hầm SSH). Ví dụ truy vấn: `sum by (code) (rate(apisix_http_status[1m]))`. Chưa dùng Grafana vì giấy phép AGPL-3.0, trái chính sách của dự án.

## Xác thực nhiều yếu tố (MFA)

Tài khoản có vai trò **Trưởng phòng** hoặc **Giám đốc** phải nhập mã OTP (TOTP, ứng dụng như FreeOTP hay Google Authenticator) sau mật khẩu khi đăng nhập qua trình duyệt; lần đầu họ được hướng dẫn quét mã QR để thiết lập. Nhân viên và kế toán chỉ cần mật khẩu. Luồng khai báo trong `infra/keycloak/realm/dxlab-realm.json` (luồng `browser-mfa`), kiểm thử bằng ca T1-SSO-10.

Trang đăng nhập dùng theme `infra/keycloak/themes/dxlab` (kế thừa `keycloak.v2`, thêm màu DX-Lab và bản dịch tiếng Việt, mặc định tiếng Việt). Keycloak chỉ nhập realm khi realm chưa có, nên máy đã chạy từ trước thì chọn tay trong trang quản trị Keycloak: Realm settings, mục Themes, Login theme `dxlab`; mục Localization bật Internationalization, thêm `vi` và đặt làm mặc định. Sửa CSS của theme xong phải tạo lại container (`docker compose up -d --force-recreate keycloak`): Keycloak giữ bản nén cũ của tệp CSS trong `/opt/keycloak/data/tmp`, chỉ khởi động lại thì trình duyệt vẫn nhận giao diện cũ. Ảnh nền bên phải trang đăng nhập là `resources/img/auth-bg.svg` (thay bằng ảnh khác cùng tên là xong); chữ trên trang nằm trong `resources/css/dxlab.css` và `messages/`.

Lưu ý: client dòng lệnh `dxlab-cli` dùng cấp quyền bằng mật khẩu chỉ để kiểm thử, không đi qua luồng trình duyệt nên không bị MFA chặn; không dùng nó ngoài môi trường phát triển.

## Nhiều tổ chức

Mỗi người dùng thuộc đúng một tổ chức, ghi bằng thuộc tính `org_id` của tài khoản Keycloak (đi vào token thành claim `org_id`; thiếu thì là `default`). Hasura thêm điều kiện `org_id` vào mọi quyền đọc và ghi, nên cách ly nằm ở CSDL chứ không ở giao diện.

**Lập tổ chức mới** (việc của người vận hành): thêm tổ chức và giám đốc đầu tiên của nó trong một lệnh. Dòng `org` mới tự có vai trò BI `bi_<mã>`.

```bash
node scripts/org-create.mjs congtyc "Công ty C" giamdoc.c matkhau-tam-1
```

**Giám đốc quản trị người dùng của tổ chức mình** ở mục "Người dùng tổ chức" trên web (hoặc `GET/POST /orgs/users`, `POST /orgs/users/<id>/disable|enable`): thêm người với vai trò nhân viên, trưởng phòng, kế toán hay giám đốc, khóa và mở lại tài khoản. Người mới luôn thuộc tổ chức của người gọi (máy chủ lấy `org_id` từ token, bỏ qua mọi giá trị người gọi gửi lên); mật khẩu tạm buộc đổi ở lần đăng nhập đầu. Bridge gọi Keycloak Admin API bằng tài khoản `KEYCLOAK_ADMIN` trong `.env` (shortcut: nên đổi sang client dịch vụ chỉ có quyền quản lý người dùng). Trưởng phòng và giám đốc vẫn phải tự cài OTP ở lần đăng nhập đầu như mọi tài khoản.

**BI theo tổ chức.** Mỗi tổ chức có vai trò CSDL `bi_<mã>` (mặc định không đăng nhập) chỉ đọc được các view `bi.app_*` của ứng dụng thuộc tổ chức đó, không đọc được bảng gốc hay view của tổ chức khác. Cho công cụ BI của tổ chức dùng: `ALTER ROLE "bi_orgb" LOGIN PASSWORD '...'`.

Nâng cấp hệ thống đang chạy (volume cũ): áp tệp SQL, khởi động lại Hasura để nhận cấu hình token mới, và thêm vào Keycloak thuộc tính người dùng `org_id` cùng một "mapper" thuộc tính vào token cho hai client `dxlab-app` và `dxlab-cli` (hoặc nhập lại realm trên Keycloak trống: `dxlab-realm.json` đã khai báo sẵn). Không có claim thì mọi người vẫn ở tổ chức mặc định nên hệ thống cũ chạy như trước. Phần SQL đã được thử trên CSDL có dữ liệu từ trước 1.8.4: dòng cũ nhận `org_id = 'default'`, hồ sơ mới vẫn nhận tổ chức từ quy trình, chạy lại tệp lần hai không lỗi; phần Keycloak thì chưa thử trên realm đã có.

```bash
for f in 05-org 06-pki 07-geo 08-tenant; do docker compose exec -T postgres psql -U dxlab -d dxlab < infra/postgres/init/$f.sql; done
docker compose up -d --build hasura hasura-init workflow-bridge apisix
```

Các tệp chạy lại được. Ca `UPG-01` (tests/upgrade.test.js) dựng một CSDL ở lược đồ cũ có dữ liệu, áp các tệp trên hai lần và kiểm dữ liệu cũ còn nguyên và thuộc tổ chức mặc định. Phần Keycloak không tự động được: realm đã nhập từ trước thiếu thuộc tính và bộ ánh xạ `org_id`, phải thêm tay (hoặc nhập lại realm trên Keycloak trống); thêm biến `KEYCLOAK_ADMIN`, `KEYCLOAK_ADMIN_PASSWORD` cho bridge nếu `docker-compose.yml` của bạn là bản cũ.

Giới hạn nói thẳng: mã ứng dụng (`app.key`) vẫn duy nhất toàn hệ thống (đổi khóa chính của `app` kéo theo sáu bảng, quan hệ Hasura và khóa quy trình Flowable nên chưa làm); chỉ mục Meilisearch dùng chung nhưng mọi kết quả được kiểm quyền qua Hasura; tên đăng nhập duy nhất toàn realm.

## Chữ ký số (PKI)

Mỗi hành động duyệt hoặc từ chối của người được ký bằng chứng thư X.509 (ECDSA P-256, SHA-256). Mỗi tổ chức có một CA riêng (tự cấp, hiệu lực 10 năm); chứng thư người ký hiệu lực 1 năm và tự cấp khi người đó duyệt lần đầu. Chữ ký nằm ở bảng `event_signature` (chỉ thêm), gồm nội dung được ký (hành động, bước, người, giờ, mã băm dữ liệu hồ sơ), chữ ký và chứng thư.

- Kiểm chứng: trang chi tiết hồ sơ có mục "Chữ ký số"; hoặc `GET /signatures/verify?submission=<id>`; tải chứng thư CA: `GET /pki/ca`.
- Khóa riêng được mã hóa AES-256-GCM (khóa dẫn xuất bằng scrypt từ `PKI_MASTER_KEY`) và không mở qua Hasura. `PKI_MASTER_KEY` **bắt buộc** và phải khác `HASURA_ADMIN_SECRET`; trống hay trùng thì bridge không khởi động. **Đặt khóa riêng trước khi triển khai thật.** Muốn đổi sau khi đã ký: đặt khóa mới ở `PKI_MASTER_KEY` và đưa khóa cũ vào `PKI_MASTER_KEY_PREVIOUS` (cách nhau bằng dấu phẩy); bridge đọc được khóa đã lưu bằng khóa cũ. Bảng `pki_key` cấm UPDATE nên dòng cũ **không được mã hóa lại** và vẫn cần khóa cũ: chỉ khóa mới sinh dùng khóa mới, nên không được bỏ `PKI_MASTER_KEY_PREVIOUS` khi còn dòng cũ.
- Chứng thư người ký còn dưới 30 ngày thì tự cấp lại (giữ bản cũ để kiểm chữ ký đã ký). `GET /pki/ca` chỉ đọc chứng thư CA, tổ chức chưa có CA thì trả 404 (không tự tạo CA khi chỉ đọc). Khóa ký mốc neo là một CA riêng (`anchor`) của nền tảng.
- Thu hồi chứng thư (khi lộ khóa, người nghỉ việc): giám đốc gọi `POST /pki/revoke` với `{"user_id": "<mã Keycloak>", "reason": "keyCompromise"}` (lý do: `unspecified`, `keyCompromise`, `affiliationChanged`, `superseded`, `cessationOfOperation`, `privilegeWithdrawn`). Mọi chứng thư của người đó trong tổ chức bị thu hồi; chữ ký làm trước lúc thu hồi vẫn hợp lệ, chữ ký sau đó bị báo không hợp lệ; lần ký kế tiếp người đó được cấp chứng thư mới. `GET /pki/crl` trả CRL X.509 v2 do CA hiện tại ký (hiệu lực 1 ngày), kiểm được bằng `openssl crl -in crl.pem -CAfile ca.pem -noout -text`. Bảng `pki_revocation` chỉ thêm, không gỡ thu hồi được.
- Nâng cấp CSDL đang chạy: `docker compose exec -T postgres psql -U dxlab -d dxlab < infra/postgres/init/06-pki.sql`, rồi nạp lại metadata Hasura (`docker compose up -d --force-recreate hasura-init`) và khởi động lại bridge, cổng API.
- Giới hạn (shortcut): ký phía máy chủ nên ai kiểm soát máy chủ có thể ký thay (kể cả khi bật HSM: HSM giữ khóa không bị lấy ra, nhưng vẫn ký cho bridge); thu hồi qua CRL, chưa có máy chủ OCSP; CA tự cấp nên không có giá trị pháp lý theo luật chữ ký số. Xem [Giới hạn đã biết](KY_THUAT.md#giới-hạn-đã-biết).

### Khóa ký số trong HSM (profile `hsm`)

Mặc định khóa riêng nằm trong CSDL (mã hóa). Bật HSM thì khóa riêng của CA, của người ký và khóa neo được **sinh ngay trong HSM** và không bao giờ ra khỏi đó: CSDL chỉ giữ nhãn (`key_enc = 'hsm:<nhãn>'`), bridge gửi dữ liệu cần ký và nhận lại chữ ký. Ai lấy được cả CSDL lẫn `PKI_MASTER_KEY` cũng không còn khóa để ký giả.

Trạm `hsm` (`infra/hsm`) là SoftHSM2 nói chuẩn PKCS#11 (chuẩn chung của mọi HSM), bọc bởi một dịch vụ HTTP nhỏ chỉ có ba lệnh: sinh khóa, ký, đọc khóa công khai và cờ bảo vệ. Không có lệnh xuất hay xóa khóa. Khóa ECDSA P-256 mang cờ `CKA_SENSITIVE`, `CKA_EXTRACTABLE = false`. Trạm nằm trên mạng nội bộ `hsmnet` (chỉ workflow-bridge vào được), không công bố cổng, đòi `HSM_TOKEN`.

```bash
# .env: đặt bốn giá trị (mỗi giá trị ít nhất 8 ký tự, khác change-me)
HSM_URL=http://hsm:8100
HSM_TOKEN=...   # bridge dùng để gọi trạm
HSM_PIN=...     # PIN người dùng của token: mở khóa trong token
HSM_SO_PIN=...  # PIN quản trị token (chỉ dùng lúc tạo token)
docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile hsm up -d --build
```

- **Chuyển từ khóa phần mềm sang HSM** tự động, không phải làm tay: ở lần ký kế tiếp, mỗi CA, người ký và khóa neo còn khóa phần mềm được thay bằng khóa mới sinh trong HSM (dòng mới `ca:<tổ chức>#1`, `user:...#1`, `anchor#1`; bảng `pki_key` chỉ thêm nên dòng cũ giữ nguyên). Chữ ký cũ vẫn kiểm đúng với CA cũ. Mốc neo mới phải ký bằng khóa neo mới: mốc ghi giờ sau lúc thay khóa mà ký bằng khóa cũ bị `/audit/verify` từ chối, nên ai còn giữ khóa phần mềm cũ không ký giả được mốc mới.
- **Sao lưu:** khi `HSM_URL` được đặt, `scripts/backup.sh` lưu thêm `hsmtokens.tar.gz` (token SoftHSM2, khóa trong đó được mã hóa bằng `HSM_PIN`) và `scripts/restore.sh` trả lại token cùng lúc với CSDL. **Giữ `HSM_PIN` ở nơi khác bản sao lưu.** Mất token mà không có bản sao lưu thì không ký tiếp bằng các khóa cũ được (chữ ký đã có vẫn kiểm được vì chứng thư nằm trong CSDL).
- **Tắt HSM** (xóa `HSM_URL`) sau khi đã chuyển: người và CA đã có khóa trong HSM sẽ **không ký được** (bridge báo "Khóa ký nằm trong HSM nhưng HSM_URL đang trống") chứ không tự lùi về khóa phần mềm, để kẻ sửa được cấu hình không vô hiệu được HSM. Chữ ký đã có vẫn kiểm được. Muốn bỏ hẳn HSM phải có kế hoạch cấp lại khóa.
- **Đổi sang HSM thật** (thiết bị USB, HSM mạng, CloudHSM): cài thư viện PKCS#11 của hãng vào ảnh `infra/hsm` và đặt `HSM_MODULE` tới tệp `.so` đó; mã không đổi.
- Giới hạn (shortcut): SoftHSM2 là HSM bằng phần mềm. Khóa nằm trong tệp trên volume `hsmtokens` (mã hóa bằng PIN), không chống can thiệp vật lý, không có chứng nhận FIPS 140-2/3 hay Common Criteria; ai có cả volume lẫn `HSM_PIN` vẫn dùng được khóa. Nó tách khóa khỏi CSDL và khỏi bridge, chứ chưa bằng HSM phần cứng. Trạm phục vụ tuần tự (một phiên PKCS#11), đủ cho nhịp duyệt của người; ký hàng loạt thì cần nhiều phiên. Ca HSM-01 đến HSM-04 (`tests/pki.test.js`), kiểm thử đơn vị `services/workflow-bridge/hsm.test.js`.
