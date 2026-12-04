# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0
#
# Image của cổng OPC UA (gateway.js, profile opcua) và máy chủ OPC UA giả lập (sim.js, profile opcua-sim). Tách khỏi workflow-bridge
# để bridge không phải mang node-opcua (khoảng 80 MB). Thư viện cài bằng npm ci theo package-lock.json; danh sách ở THIRD_PARTY.md.
FROM node:22.19.0-alpine
WORKDIR /app
COPY package.json package-lock.json ./
# Lấy bản vá bảo mật của hệ điều hành lúc dựng (image nền ghim theo phiên bản nhưng gói bên trong có thể đã có CVE được vá),
# và bỏ npm, corepack sau khi cài: chỉ cần lúc dựng, giữ lại thì mang theo lỗ hổng của tar, cross-spawn... đi kèm npm.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force \
 && apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /root/.npm
COPY gateway.js sim.js ./
# /pki: chứng thư và khóa riêng của cổng (hay của máy giả lập), danh sách chứng thư được tin. Gắn volume để giữ qua lần chạy lại.
RUN mkdir -p /pki /share && chown node /pki /share
USER node
HEALTHCHECK --interval=10s --timeout=5s --retries=12 CMD wget -q -O /dev/null http://127.0.0.1:8090/healthz || exit 1
CMD ["node", "gateway.js"]
