# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0
#
# Caddy dựng kèm Coraza (WAF mã nguồn mở, Apache-2.0) và bộ luật OWASP CRS. Chỉ dùng cho profile "waf".
FROM caddy:2.11.7-builder AS build
# Go 1.27.4 vá net/http (GO-2026-6859, máy chủ HTTP/1 sập); image builder còn 1.27.3. Go tự tải và kiểm tổng băm bộ biên dịch.
ENV GOTOOLCHAIN=go1.27.4
# Nâng các thư viện Go mà bản Caddy kéo theo còn lỗ hổng (Trivy và govulncheck):
# go-jose v4 CVE-2026-116587, x/net CVE-2026-78661, CVE-2026-78669, OpenTelemetry GO-2026-6975,
# klauspost/compress GO-2026-6865, x/crypto GO-2026-5932.
# --with của xcaddy thêm lệnh import nên với x/net, x/crypto phải ghi một gói con mà Caddy vốn đã dùng (http2, bcrypt).
RUN xcaddy build \
      --with github.com/corazawaf/coraza-caddy/v2@v2.6.2 \
      --with github.com/go-jose/go-jose/v4@v4.1.6 \
      --with golang.org/x/net/http2@v0.62.0 \
      --with golang.org/x/crypto/bcrypt@v0.60.0 \
      --with github.com/klauspost/compress@v1.20.5 \
      --with go.opentelemetry.io/otel@v1.47.0 \
      --with go.opentelemetry.io/otel/trace@v1.47.0 \
      --with go.opentelemetry.io/otel/sdk@v1.47.0 \
      --with go.opentelemetry.io/otel/sdk/log@v1.47.0

FROM caddy:2.11.7-alpine
# apk upgrade: lấy bản vá bảo mật của Alpine lúc dựng.
RUN apk upgrade --no-cache
COPY --from=build /usr/bin/caddy /usr/bin/caddy
