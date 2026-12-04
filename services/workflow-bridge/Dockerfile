# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0
#
# Image của workflow-bridge (cũng là cổng MQTT và bộ tạo chứng thư NATS): docker-compose.yml dựng từ thư mục này, nên hệ thống
# không chạy trực tiếp từ thư mục mã; cùng image được phát hành lên GitHub Packages. Thư viện cài bằng npm ci theo
# package-lock.json (ghim phiên bản, có mã băm integrity), chỉ gói chạy thật (không có devDependencies); danh sách ở THIRD_PARTY.md.

FROM node:22.19.0-alpine
WORKDIR /app
COPY package.json package-lock.json ./
# Lấy bản vá bảo mật của hệ điều hành lúc dựng (image nền ghim theo phiên bản nhưng gói bên trong có thể đã có CVE được vá),
# và bỏ npm, corepack sau khi cài: chỉ cần lúc dựng, giữ lại thì mang theo lỗ hổng của tar, cross-spawn... đi kèm npm.
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force \
 && apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /root/.npm
COPY *.js ./
USER node
CMD ["node", "bridge.js"]
