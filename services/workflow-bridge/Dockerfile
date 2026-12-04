# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0
#
# Image của workflow-bridge (cũng là cổng MQTT và bộ tạo chứng thư NATS): docker-compose.yml dựng từ thư mục này, nên hệ thống
# không chạy trực tiếp từ thư mục mã; cùng image được phát hành lên GitHub Packages. Thư viện cài bằng npm ci theo
# package-lock.json (ghim phiên bản, có mã băm integrity), chỉ gói chạy thật (không có devDependencies); danh sách ở THIRD_PARTY.md.

FROM node:22.19.0-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY *.js ./
USER node
CMD ["node", "bridge.js"]
