# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0
#
# Trạm đọc chữ từ PDF và ảnh cho tìm kiếm: poppler (pdftotext) cho PDF có lớp chữ, Tesseract (tiếng Việt + Anh) cho PDF quét và ảnh.
# Chỉ chạy trong mạng nội bộ của compose (không công bố cổng); mỗi yêu cầu có giới hạn thời gian và dung lượng.
# Nền Alpine: nền Debian (python:3.12.13-slim) còn hàng trăm lỗ hổng HIGH, phần lớn chưa có bản vá của Debian.
# font-liberation: phông thay cho 14 phông chuẩn của PDF (Helvetica, Times, Courier); thiếu phông thì pdftoppm vẽ ra trang trắng và OCR không đọc được gì.
FROM python:3.12.13-alpine3.24
RUN apk upgrade --no-cache \
 && apk add --no-cache poppler-utils font-liberation tesseract-ocr tesseract-ocr-data-vie tesseract-ocr-data-eng \
 && adduser -D -H -u 10001 extractor
COPY server.py /server.py
ENV XDG_CACHE_HOME=/tmp
USER extractor
EXPOSE 8000
# Kiểm sức khỏe bằng wget của busybox: khởi động Python mỗi lần kiểm có thể quá 3 giây khi máy thiếu bộ nhớ.
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s CMD wget -q -O /dev/null http://127.0.0.1:8000/healthz
CMD ["python", "/server.py"]
