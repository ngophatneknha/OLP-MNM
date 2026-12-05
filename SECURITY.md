<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0
-->

# Chính sách bảo mật

## Báo lỗ hổng ở đâu

**Không mở issue công khai** cho lỗ hổng bảo mật. Báo riêng tư bằng một trong hai cách:

1. Cách ưu tiên: [Security Advisory của GitHub](https://github.com/ngophatneknha/OLP-MNM/security/advisories/new) (tab Security, nút "Report a vulnerability"). Chỉ đội dự án đọc được báo cáo này.
2. Nếu không dùng được cách trên: mở một issue công khai chỉ có một dòng "Cần liên hệ riêng về bảo mật", không kèm chi tiết. Đội sẽ trả lời để chuyển sang kênh riêng.

Trong báo cáo, hãy nêu: phiên bản (hoặc mã commit), cách tái hiện từng bước, tác động bạn thấy được, và đề xuất sửa nếu có. Không gửi dữ liệu thật của người khác. Không thử trên hệ thống đang chạy của người khác; hãy dựng bản của bạn bằng `docker compose up -d --build`.

## Phiên bản được hỗ trợ

| Phiên bản | Hỗ trợ bản vá bảo mật |
|---|---|
| 2.7.x (nhánh `main`, bản đầu tiên gắn thẻ sau 2.5.0 là `v2.7.0`) | có |
| 2.6.x trở xuống | không: nâng cấp lên 2.7.x (xem `docs/VAN_HANH.md`, mục "Nâng cấp từ 2.5.0 lên 2.7.0") |

Chỉ bản mới nhất được vá. Đây là dự án dự thi (OLP PMNM 2026) do một nhóm nhỏ làm; chưa có cam kết bảo trì dài hạn sau kỳ thi.

## Thời gian phản hồi dự kiến

Đây là mục tiêu của đội, không phải hợp đồng:

- Xác nhận đã nhận báo cáo: trong 5 ngày làm việc.
- Đánh giá và cho biết có phải lỗ hổng hay không: trong 14 ngày.
- Bản vá: lỗi nghiêm trọng (lộ dữ liệu giữa các tổ chức, vượt xác thực, thực thi mã) ưu tiên trước; còn lại ghi vào `CHANGELOG.md` ở bản kế tiếp.
- Chúng tôi đề nghị bạn giữ kín tới khi có bản vá, tối đa 90 ngày kể từ ngày báo. Sau khi vá, bạn được ghi công trong `CHANGELOG.md` nếu muốn.

## Phạm vi

Trong phạm vi:

- Mã do dự án viết: `services/workflow-bridge/`, `web/`, `scripts/`, `infra/` (cấu hình APISIX, Keycloak, Hasura, NATS, Vector, Caddy, Coraza, mã SQL khởi tạo), `docker-compose.yml`, `docker-compose.optional.yml`.
- Cách ly giữa các tổ chức (`org_id`), phân quyền theo vai trò, kiểm token, chữ ký số, sổ cái kho lạnh, `audit_log` và mốc neo, kiểm dịch tệp tải lên, che thông tin cá nhân trước khi gửi tới máy chủ AI, chống SSRF ở thuê bao NGSI-LD.
- Cấu hình mặc định trong `.env.example` và hướng dẫn trong `docs/`.

Ngoài phạm vi:

- Lỗi nằm trong thành phần bên thứ ba (Keycloak, Hasura, PostgreSQL, ClamAV...). Hãy báo cho dự án đó; nếu cấu hình của chúng tôi làm lỗi dễ khai thác hơn, vẫn báo cho chúng tôi. Quét CVE các image lõi chạy trong CI (Trivy) chỉ để báo cáo.
- Tài khoản và mật khẩu mẫu (`staff1`, `manager1`...) trong `infra/keycloak/realm/dxlab-realm.json`, giá trị `change-me` trong `.env.example`: chỉ để chạy thử, README đã dặn đổi trước khi đưa lên Internet.
- Tấn công cần quyền quản trị máy chủ, quyền siêu quản trị CSDL cộng khóa S3, NATS và `PKI_MASTER_KEY` cùng lúc: đã nêu là giới hạn đã biết.
- Từ chối dịch vụ bằng lưu lượng lớn, kỹ nghệ xã hội, tấn công vật lý.

Những gì chúng tôi biết là chưa làm (HSM, che họ tên và địa chỉ, neo ở máy khác, kiểm chữ ký GitOps khi chưa cấu hình...) nằm ở [mục "Giới hạn đã biết"](docs/KY_THUAT.md#giới-hạn-đã-biết). Báo một mục đã liệt kê ở đó vẫn được hoan nghênh nếu bạn có cách khai thác cụ thể.
