<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0
-->

# Tài liệu kỹ thuật và sổ tay vận hành

Kiến trúc và luồng dữ liệu: [architecture.md](architecture.md). Sao lưu, TLS, giám sát, MFA: [VAN_HANH.md](VAN_HANH.md). Tìm kiếm, hỏi đáp, AI tại chỗ: [TRI_TUE.md](TRI_TUE.md). Tài liệu này là sổ tay hằng ngày: dịch vụ nào làm gì, khởi động, kiểm tra, xử lý sự cố.

## Các dịch vụ

| Dịch vụ | Vai trò | Cổng ra máy chủ | Phụ thuộc |
|---|---|---|---|
| `postgres` | Dữ liệu có cấu trúc: `dxlab` (ứng dụng), `keycloak`, `flowable` | không | |
| `keycloak` | Đăng nhập một lần (OIDC, PKCE), MFA cho trưởng phòng và giám đốc | 8081, chỉ trên `127.0.0.1` (`KEYCLOAK_BIND`) | postgres |
| `hasura` | API GraphQL, phân quyền theo dòng, JWT bằng JWKS của Keycloak | không | postgres, keycloak |
| `hasura-init` | Chạy một lần: nạp bảng, quan hệ, phân quyền | không | hasura |
| `flowable` | Động cơ quy trình BPMN (chỉ REST) | không | postgres |
| `workflow-bridge` | Biên dịch quy trình, nối sự kiện Hasura với Flowable, tệp đính kèm, tìm kiếm và hỏi đáp, trợ lý AI | không | hasura, flowable, seaweedfs, clamav |
| `seaweedfs` | Kho đối tượng S3 cho tệp đính kèm | không | |
| `clamav` | Quét mã độc mọi tệp tải lên | không | |
| `apisix` | Cổng API duy nhất: kiểm JWT, CORS, giới hạn tần suất | 9080 | hasura, keycloak |
| `web` | Ứng dụng web Vue 3 do nginx phục vụ | 3000 | apisix |

Tùy chọn (`docker-compose.optional.yml`): `caddy` (profile `tls`), `prometheus` (profile `monitoring`, cổng 9092 chỉ trên `127.0.0.1`), `meilisearch` (profile `search`), `qdrant` và `embedder` (profile `vector`, tìm ngữ nghĩa), `ollama` (profile `ai`).

## Khởi động, dừng, kiểm tra

```bash
cp .env.example .env
docker compose up -d --build
node tests/wait-ready.js            # chờ từng dịch vụ sẵn sàng, báo dịch vụ nào chưa
docker compose exec workflow-bridge node seed.js   # dữ liệu mẫu (tùy chọn)

docker compose ps                   # trạng thái
docker compose logs -f workflow-bridge keycloak    # nhật ký
docker compose down                 # dừng, giữ dữ liệu
docker compose down -v              # dừng và XÓA dữ liệu
```

Lần khởi động đầu mất 1-2 phút; ClamAV cần thêm vài phút để tải cơ sở dữ liệu nhận dạng (khoảng 1,5 GB RAM). Cần khoảng 4 GB RAM cho Docker.

RAM đo thật bằng `docker stats` (27/11/2026, máy Linux 4 lõi, 16 GB, hệ thống nghỉ sau khi chạy bộ kiểm thử; số liệu của từng máy sẽ khác, đo lại bằng `docker stats --no-stream` trên máy triển khai):

| Thành phần | RAM |
|---|---|
| ClamAV | 1,03 GB |
| Keycloak | 585 MB |
| Flowable | 397 MB |
| SeaweedFS | 239 MB |
| Hasura | 227 MB |
| APISIX | 117 MB |
| PostgreSQL | 91 MB |
| workflow-bridge | 30 MB |
| web (nginx) | 6 MB |
| **Cộng phần bắt buộc** | **khoảng 2,7 GB** |
| Profile `logs`: VictoriaLogs + Vector + Jaeger | 105 MB + 43 MB + 21 MB |
| Profile `stream`: NATS JetStream | 6 MB |
| `lake.sh` (chạy từng lệnh rồi thoát; bảng 29 hồ sơ, phần lớn là nạp thư viện): `sql` / `compact` | đỉnh 177 MB / 242 MB |

Dự án không dùng Trino hay Nessie (bảng Iceberg đọc bằng DuckDB, danh mục nằm trong PostgreSQL), nên không có hai dịch vụ JVM thường trực đó.

## Cấu hình

Mọi cấu hình nằm trong `.env` (mẫu `.env.example`), không phải sửa mã. Gồm mật khẩu cơ sở dữ liệu, quản trị Keycloak, khóa nội bộ giữa Hasura và cầu nối, địa chỉ công khai (`KEYCLOAK_PUBLIC_URL`, `API_PUBLIC_URL`, `APP_ORIGIN`), khóa kho tệp S3 (`S3_ACCESS_KEY`, `S3_SECRET_KEY`) và trợ lý AI (`AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`). **Đổi mọi giá trị `change-me` trước khi đưa lên Internet.** Khóa AI chỉ nằm trong `.env`, tệp này không được commit.

Biến bắt buộc và biến bảo mật hay bị bỏ sót (giá trị mặc định và giải thích nằm trong `.env.example`):

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PKI_MASTER_KEY` | `change-me-pki-key` | **Bắt buộc**, phải khác `HASURA_ADMIN_SECRET`; workflow-bridge không khởi động nếu trống hoặc trùng. Mã hóa khóa riêng của chữ ký số (xem mục Chữ ký số trong [VAN_HANH.md](VAN_HANH.md)) |
| `PKI_MASTER_KEY_PREVIOUS` | trống | Khóa cũ (cách nhau bằng dấu phẩy), chỉ để đọc khóa đã mã hóa bằng nó |
| `JWT_EXTRA_ISSUERS` | trống | Bridge chỉ nhận token có `iss` là `${KEYCLOAK_PUBLIC_URL}/realms/dxlab`; thêm nơi phát hành khác, ví dụ địa chỉ HTTPS của profile `tls` |
| `JWT_ALLOWED_CLIENTS` | `dxlab-app,dxlab-cli` | Client Keycloak được lấy token (claim `azp`) |
| `WS_MAX_CLIENTS`, `WS_MAX_PER_IP`, `WS_TRUSTED_PROXIES` | `500`, `20`, `172.16.0.0/12` | Giới hạn WebSocket `/ws`; proxy được tin khi khai IP bằng `X-Forwarded-For` (trống là không tin) |
| `MQTT_MAX_PER_IP`, `MQTT_KEEPALIVE_MAX` | `20`, `300` | Giới hạn cổng MQTT (profile `mqtt`); tên người dùng MQTT là mã cảm biến |
| `ANCHOR_INTERVAL_S` | `60` | Chu kỳ neo `audit_log` (giây), `0` là tắt. Thay cho `AUDIT_ANCHOR_MINUTES` đã bỏ |
| `ANCHOR_S3_BUCKET`, `ANCHOR_S3_URL`, `ANCHOR_S3_ACCESS_KEY`, `ANCHOR_S3_SECRET_KEY` | `dxlab-anchor`, các biến còn lại trống | Kho cất mốc neo; trống `ANCHOR_S3_URL` thì dùng chung kho S3 của hệ thống (chỉ phòng sửa nhầm) |
| `KEYCLOAK_BIND`, `KEYCLOAK_PORT` | `127.0.0.1`, `8081` | Địa chỉ và cổng Keycloak trên máy chủ |
| `GITOPS_ALLOWED_SIGNERS` | trống | Tệp `allowed_signers` của SSH; đặt thì GitOps chỉ triển khai commit có chữ ký hợp lệ |
| `LAKE_DECIMAL_SCALE` | `4` | Số chữ số thập phân tối thiểu của cột số thập phân mới trong bảng Iceberg. `lake.py` đọc biến này, nhưng `docker-compose.optional.yml` chưa chuyển nó vào container `lakehouse` và `.env.example` chưa có dòng này, nên hiện luôn dùng giá trị mặc định 4 (cần thêm hai dòng đó mới đổi được) |

Sau khi sửa `.env`: `docker compose up -d` (dịch vụ nào đổi cấu hình sẽ được tạo lại). Sửa tệp trong `infra/apisix/` cần `docker compose restart apisix`.

## Dữ liệu nằm ở đâu

| Dữ liệu | Nơi lưu | Sao lưu bằng |
|---|---|---|
| Hồ sơ, quy trình, nhật ký, ý kiến AI | PostgreSQL, cơ sở `dxlab` | `scripts/backup.sh` |
| Tài khoản, phiên đăng nhập | PostgreSQL, cơ sở `keycloak` | `scripts/backup.sh` |
| Trạng thái động cơ quy trình | PostgreSQL, cơ sở `flowable` | `scripts/backup.sh` |
| Tệp đính kèm | volume `s3data` (SeaweedFS) | `scripts/backup.sh` |
| Chỉ mục tìm kiếm | volume `meilidata` | không cần: tự dựng lại từ dữ liệu |
| Mô hình nhúng của tìm ngữ nghĩa | volume `embedmodel` (profile `vector`, bản int8 ~118 MB, kiểm sha256), `embedmodels` (mô hình khác đặt qua `EMBED_MODEL`) hoặc `meilimodels` (Meilisearch tự nhúng, ~470 MB) | không cần: tải lại từ HuggingFace |
| Véc-tơ tìm ngữ nghĩa | volume `qdrantdata` | không cần: tự nhúng và nạp lại từ Hasura |

Nhật ký ký duyệt (`submission_event`) **bất biến ở tầng cơ sở dữ liệu**: không UPDATE, DELETE hay TRUNCATE được, kể cả khi gọi thẳng vào cơ sở dữ liệu.

## Sự cố thường gặp

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| `docker compose up` báo cổng đã bị dùng | 3000, 8081, 9080 (hoặc 9092, 8443...) đang bị chương trình khác giữ | Tắt chương trình đó; Prometheus đổi `PROMETHEUS_PORT`, Keycloak đổi `KEYCLOAK_PORT` (và `KEYCLOAK_PUBLIC_URL`) trong `.env` |
| Mở web báo lỗi kết nối, hoặc vòng lặp đăng nhập | Keycloak chưa sẵn sàng; hoặc `KEYCLOAK_PUBLIC_URL` trong `.env` không khớp địa chỉ đang dùng | `node tests/wait-ready.js`; đối chiếu `.env` với địa chỉ trình duyệt |
| Tải tệp lên báo 503 "trạm kiểm dịch chưa sẵn sàng" | ClamAV còn đang tải cơ sở dữ liệu | Chờ vài phút, kiểm `docker compose logs clamav` |
| Tải tệp lên báo 422 | Tệp bị phát hiện mã độc | Đúng thiết kế; kiểm tra tệp |
| Quy trình mới kẹt ở trạng thái "đang chờ" | Cầu nối chưa biên dịch xong hoặc Flowable chưa sẵn sàng | Chờ vài giây (cầu nối tự quét mỗi 10 giây); xem `docker compose logs workflow-bridge` |
| Quy trình hiện trạng thái "lỗi" | Bản mô tả không hợp lệ (bị chặn đúng thiết kế) | Mở quy trình, đọc thông báo lỗi, sửa rồi xuất bản lại |
| Hỏi đáp báo "Tổ chức chưa bật tìm kiếm tài liệu" | Chưa bật profile `search` | `docker compose -f docker-compose.yml -f docker-compose.optional.yml --profile search up -d` |
| Hỏi đáp có nguồn nhưng không có câu trả lời | Chưa cấu hình AI, hoặc dịch vụ AI giới hạn tần suất | Điền `AI_*` trong `.env`; nguồn vẫn dùng được |
| Báo 429 | Vượt giới hạn tần suất của cổng API | Chờ một phút |
| Trưởng phòng/giám đốc mất OTP | Mất ứng dụng OTP | Quản trị Keycloak (`http://127.0.0.1:8081` trên chính máy chủ hoặc qua đường hầm SSH, tài khoản quản trị trong `.env`): người dùng > Credentials > xóa OTP, lần sau thiết lập lại |
| Cần xóa sạch làm lại | | `docker compose down -v` rồi `docker compose up -d --build` |

## Kiểm thử

```bash
node tests/wait-ready.js
GITHUB_TOKEN=$(gh auth token) node --test --test-reporter=spec tests/*.test.js
node --test services/workflow-bridge/*.test.js web/src/*.test.js    # kiểm thử đơn vị, không cần hệ thống chạy
```

Ca chạy thật cho thành phần tùy chọn: `OPS_OPTIONAL=1`, `SEARCH_OPTIONAL=1`, `RESTORE_TEST=1` (xem VAN_HANH.md và TRI_TUE.md). Chi tiết từng ca: [KIEM_THU.md](KIEM_THU.md).

## Phát hành

Mỗi lần đẩy lên `main` là một phiên bản SemVer mới: cập nhật `CHANGELOG.md`, `web/package.json`, gắn thẻ `vX.Y.Z`. Khi thẻ được đẩy lên, workflow `packages.yml` tự tạo bản phát hành trên GitHub kèm `.tar.gz` (ghi chú lấy từ mục tương ứng trong `CHANGELOG.md`) và đưa image lên GitHub Packages; có thể chạy lại bằng `workflow_dispatch` với thẻ cần phát hành. Quy trình chi tiết: [CONTRIBUTING.md](https://github.com/ngophatneknha/OLP-MNM/blob/main/CONTRIBUTING.md). Image container được GitHub Actions đưa lên GitHub Packages khi có thẻ phiên bản.

## Các điểm vào của cổng API

Mọi yêu cầu đi qua APISIX (cổng 9080), nơi kiểm JWT, giới hạn tần suất và CORS trước khi tới dịch vụ phía sau.

| Đường dẫn | Dùng để | Ai gọi |
|---|---|---|
| `/v1/graphql` | Dữ liệu qua Hasura, phân quyền theo dòng | mọi người dùng đã đăng nhập |
| `/files` | Đính kèm và tải tệp (quét mã độc, tối đa 10 MB) | người có quyền với hồ sơ |
| `/search`, `/ask` | Tìm kiếm và hỏi đáp có kiểm quyền | mọi người dùng (cần profile `search`) |
| `/fill?app=` | AI đọc chứng từ (PDF, ảnh) và gợi ý giá trị cho form; không lưu tệp | mọi người dùng (cần trạm extractor và trợ lý AI) |
| `/ws` | Kênh thời gian thực WebSocket (tin đầu là token, bridge tự kiểm chữ ký), chỉ đẩy nhịp rỗng; trang web mở qua chính nguồn của nó | mọi người dùng |
| `/events` | Kênh thời gian thực (SSE), dự phòng khi WebSocket bị chặn | mọi người dùng |
| `/ingest` | Nạp hàng loạt hồ sơ CSV/JSON | người dùng nạp, bằng quyền của mình |
| `/archive`, `/archive/verify`, `/lineage` | Kho lạnh, kiểm chứng sổ cái, phả hệ dữ liệu | giám đốc |
| `/apps/<mã>/bpmn` | Tải quy trình dạng BPMN 2.0 có sơ đồ (BPMNDI) để mở bằng công cụ khác; đọc bằng quyền Hasura của người gọi (300 lần/phút) | mọi người dùng |
| `/sensors` | Đăng ký cảm biến (giám đốc), xem trạng thái (trưởng phòng, giám đốc) | người dùng |
| `/signatures/verify`, `/pki/ca`, `/pki/crl`, `/pki/revoke` | Kiểm chứng chữ ký số của hồ sơ, tải chứng thư CA và danh sách thu hồi (CRL) của tổ chức; thu hồi chứng thư của một người (300 lần/phút) | người dùng; thu hồi: giám đốc |
| `/ngsi-ld/v1/entities` | Cảm biến theo chuẩn NGSI-LD: đọc (trưởng phòng, giám đốc), `POST` và `PATCH .../attrs` (giám đốc) (300 lần/phút) | trưởng phòng, giám đốc |
| `/ngsi-ld/v1/subscriptions` | Thuê bao NGSI-LD: số đo thỏa `q` thì gửi `Notification` tới máy trong `NGSI_NOTIFY_ALLOW` | đọc: trưởng phòng, giám đốc; ghi: giám đốc |
| `/orgs/users` | Giám đốc thêm, xem, khóa người dùng của tổ chức mình (300 lần/phút) | giám đốc |
| `/audit`, `/audit/verify`, `/audit/anchor` | Lịch sử thay đổi dữ liệu, kiểm chuỗi băm và mốc neo; neo tay và xác nhận sự cố (`POST ...?ack=1`) chỉ giám đốc tổ chức `default` | giám đốc |
| `/telemetry/<mã>` | Thiết bị gửi số đo | cảm biến, bằng token thiết bị riêng |
| `/auth/realms/*`, `/auth/resources/*`, `/auth/js/*` | Đăng nhập (Keycloak); `/auth/admin*`, `/auth/metrics*`, `/auth/health*` bị chặn (404) | trình duyệt |

## Giới hạn đã biết

Những điều dưới đây chưa làm hoặc làm chưa hết. Chúng được khai ra để người triển khai biết đường tự bảo vệ, không phải để tô hồng. Chi tiết từng mục nằm ở [VAN_HANH.md](VAN_HANH.md); báo cáo kiểm thử đánh dấu chúng là `todo` hoặc ghi ở cột giới hạn. Mô tả ngắn cách báo lỗ hổng: [SECURITY.md](../SECURITY.md).

**Chữ ký số và khóa**
- Mặc định khóa ký số lưu trong CSDL, mã hóa bằng `PKI_MASTER_KEY`; ai giữ cả CSDL lẫn khóa này ký thay được. Bật profile `hsm` thì khóa sinh và nằm trong SoftHSM2 (PKCS#11, không xuất được), CSDL chỉ giữ nhãn ([VAN_HANH.md](VAN_HANH.md#khóa-ký-số-trong-hsm-profile-hsm)). SoftHSM2 là HSM bằng phần mềm: không chống can thiệp vật lý, không có chứng nhận FIPS 140; ai có volume token và `HSM_PIN` vẫn dùng được khóa. Dù có HSM, ký vẫn diễn ra phía máy chủ nên ai kiểm soát bridge vẫn nhờ HSM ký được (chỉ không lấy được khóa ra). Thu hồi chứng thư qua CRL (`GET /pki/crl`, hiệu lực 1 ngày, bên kiểm tra phải tải lại); chưa có máy chủ OCSP để hỏi trạng thái tức thời. CA tự cấp nên không có giá trị pháp lý theo luật chữ ký số.
- Đổi `PKI_MASTER_KEY` không mã hóa lại khóa cũ (bảng `pki_key` cấm UPDATE): phải giữ khóa cũ trong `PKI_MASTER_KEY_PREVIOUS`.

**Chống sửa lén dữ liệu**
- Thay đổi sau mốc neo cuối (tối đa một chu kỳ, `ANCHOR_INTERVAL_S`, mặc định 60 giây) chưa được neo.
- Ai giữ đủ khóa CSDL, khóa S3 của kho mốc, quyền NATS và `PKI_MASTER_KEY` vẫn phá được cả chuỗi và mốc. Triển khai thật cần kho mốc neo ở máy khác (`ANCHOR_S3_URL`), khóa riêng chỉ cho quyền ghi thêm, bật Object Lock (WORM). Mặc định mốc nằm cùng kho S3 với dữ liệu, chỉ phòng sửa nhầm.
- Ai tắt trigger của `audit_log` rồi sửa dữ liệu thì không có dòng nhật ký nào được ghi cho lần sửa đó; chỉ chuỗi băm và mốc neo báo được khi chuỗi đã có dòng bị đổi.

**Thông tin cá nhân**
- Che thông tin cá nhân nhận email, số điện thoại, CCCD, số thẻ, và CMND, hộ chiếu, BHXH, ngày sinh khi có nhãn đi kèm. **Chưa nhận họ tên, địa chỉ** và các số định danh không nhãn; nội dung gửi tới máy chủ AI ngoài vẫn có thể lộ chúng.
- Nhật ký thô của Docker trên đĩa chưa được che.

**Vận hành**
- GitOps chỉ kiểm chữ ký commit đầu nhánh, và chỉ khi đặt `GITOPS_ALLOWED_SIGNERS`; để trống thì ai đẩy được lên nhánh theo dõi là triển khai được (có cảnh báo mỗi vòng). Hoàn tác không hạ lược đồ CSDL.
- `/ws` sau một proxy ngoài (ví dụ nginx của người dùng) dùng chung hạn mức 120 yêu cầu mỗi phút, vì `remote_addr` là IP của proxy; APISIX không tin `X-Forwarded-For` từ bên ngoài.
- Quyền NATS `CONSUMER.CREATE.DX.>` của tài khoản `reader` chưa thu hẹp theo tiền tố tên consumer; tài khoản theo từng tổ chức phải thêm tay vào `infra/nats/nats.conf`.
- Docker-socket-proxy vẫn đọc được nhật ký mọi container trên máy.
- MQTT chưa có TLS, thiết bị chỉ gửi lên. Cổng OPC UA chỉ đọc, phải khai từng nút, hàng đợi khi bridge sập chỉ nằm trong bộ nhớ.

**Kho lạnh và bảng Iceberg**
- Số thập phân đến sau khi cột đã là `long` làm cả tệp đó bị bỏ qua. Tệp hỏng hoặc trái kiểu không tự thử lại; sửa nguồn rồi chạy `sync` lại.
- `forget` chỉ xóa trong bảng Iceberg; tệp JSONL gốc xử lý riêng.

**Kiểm thử**
- Các ca tích hợp mới chưa chạy được ở môi trường dựng cloud (không có Docker), chờ CI: BAUTH-01, BAUTH-02, AUDIT-07 đến AUDIT-10, HARDEN-04, HARDEN-07 đến HARDEN-09, T1-HL-01b, T1-HL-01c, IOT-13, IOT-14, LAKE-10.
