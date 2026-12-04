# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0
#
# Image của workflow-bridge (cũng là cổng MQTT và bộ tạo chứng thư NATS): docker-compose.yml dựng từ thư mục này, nên hệ thống
# không chạy trực tiếp từ thư mục mã; cùng image được phát hành lên GitHub Packages. Không có thư viện bên thứ ba nào cần cài
# (chỉ dùng thư viện chuẩn của Node.js).

FROM node:22.19.0-alpine
WORKDIR /app
COPY *.js ./
USER node
CMD ["node", "bridge.js"]
