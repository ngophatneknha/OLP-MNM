# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0
# DuckDB (MIT) cho SQL trên tệp JSONL của kho lạnh; PyIceberg, PyArrow (Apache-2.0), SQLAlchemy (MIT), pg8000 (BSD-3-Clause) cho bảng Iceberg.
# Nền Alpine (nền Debian còn hàng trăm lỗ hổng HIGH chưa có bản vá); các thư viện đều có bánh xe musllinux dựng sẵn.
# pyarrow 23.0.1 và pg8000 1.31.5 là bản đã vá CVE-2026-25087, CVE-2025-61385.
# DuckDB từ 1.3 mới có phần mở rộng dựng cho musl (linux_amd64_musl); phần mở rộng httpfs (đọc S3) cần libstdc++.
# Cài sẵn httpfs lúc dựng ảnh để truy vấn không phải tải phần mở rộng mỗi lần chạy.
FROM python:3.12.13-alpine3.24
RUN apk upgrade --no-cache && apk add --no-cache libstdc++ \
 && pip install --no-cache-dir --only-binary=duckdb,pyarrow duckdb==1.3.2 pyiceberg==0.10.0 pyarrow==23.0.1 sqlalchemy==2.0.45 pg8000==1.31.5 \
 && python -c "import duckdb; duckdb.connect().execute('INSTALL httpfs')"
COPY query.py lake.py /
ENTRYPOINT ["python", "/query.py"]
