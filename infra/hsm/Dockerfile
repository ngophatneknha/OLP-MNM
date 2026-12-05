# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0
#
# Trạm HSM (profile hsm): SoftHSM2 (BSD-2-Clause, dự án OpenDNSSEC) nói chuẩn PKCS#11; python-pkcs11 và asn1crypto (MIT) gọi PKCS#11.
# Token nằm trong volume /var/lib/softhsm/tokens (chỉ trạm này gắn). Chỉ mạng nội bộ của compose, không công bố cổng.
# Nền Alpine: nền Debian (python:3.12.13-slim) còn hàng chục lỗ hổng HIGH chưa có bản vá của Debian; Alpine vá đủ.
# python-pkcs11 có bánh xe musllinux dựng sẵn nên không cần trình biên dịch trong image.
FROM python:3.12.13-alpine3.24
# apk upgrade: lấy bản vá bảo mật của Alpine lúc dựng (image nền ghim phiên bản nhưng gói bên trong có thể đã có CVE được vá).
RUN apk upgrade --no-cache \
 && apk add --no-cache softhsm \
 && pip install --no-cache-dir --only-binary=:all: python-pkcs11==0.10.1 asn1crypto==1.5.1 \
 && adduser -D -H -u 10002 hsm \
 && mkdir -p /var/lib/softhsm/tokens && chown -R hsm /var/lib/softhsm \
 && printf 'directories.tokendir = /var/lib/softhsm/tokens/\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n' > /etc/softhsm-dxlab.conf
COPY server.py /server.py
# Tệp cấu hình mặc định của gói chỉ root đọc được: dùng tệp riêng cho người dùng hsm.
ENV SOFTHSM2_CONF=/etc/softhsm-dxlab.conf
USER hsm
EXPOSE 8100
# Kiểm sức khỏe bằng wget của busybox: khởi động Python mỗi lần kiểm có thể quá 3 giây khi máy thiếu bộ nhớ.
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s CMD wget -q -O /dev/null http://127.0.0.1:8100/healthz
CMD ["python", "/server.py"]
