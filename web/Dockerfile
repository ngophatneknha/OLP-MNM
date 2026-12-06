# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0

FROM node:22.19.0-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.30.8-alpine
# Lấy bản vá bảo mật của hệ điều hành lúc dựng: image nền ghim theo phiên bản nhưng OpenSSL, brotli... bên trong có thể đã có CVE được vá.
RUN apk upgrade --no-cache
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
# OFL-1.1 điều 2: mỗi bản phông phải kèm thông báo bản quyền và giấy phép.
COPY --from=build /app/node_modules/@fontsource/be-vietnam-pro/LICENSE /usr/share/licenses/be-vietnam-pro/OFL.txt
COPY --from=build /app/node_modules/@fontsource/noto-serif/LICENSE /usr/share/licenses/noto-serif/OFL.txt
COPY --from=build /app/node_modules/@fontsource/inter/LICENSE /usr/share/licenses/inter/OFL.txt
