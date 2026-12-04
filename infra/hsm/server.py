# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0
#
# Trạm HSM cho chữ ký số (profile hsm): SoftHSM2 nói chuẩn PKCS#11, khóa riêng sinh ra NGAY TRONG token, đánh dấu sensitive và không
# xuất được (CKA_EXTRACTABLE = false), nên không ai lấy được khóa ra, kể cả workflow-bridge. Bridge chỉ được làm hai việc:
#   POST /keys  {"label": "..."}                  -> sinh cặp khóa ECDSA P-256 (có rồi thì trả lại khóa công khai), {"spki": base64 DER}
#   POST /sign  {"label": "...", "data": base64}  -> chữ ký ECDSA-SHA256 dạng r||s (IEEE P1363), base64
#   GET  /keys/<label>                            -> khóa công khai và các cờ bảo vệ đọc từ token (sensitive, extractable)
# Không có lệnh xuất hay xóa khóa. Mọi lệnh (trừ /healthz) đòi tiêu đề Authorization: Bearer <HSM_TOKEN>.
# Đổi sang HSM thật (thiết bị, CloudHSM) chỉ cần trỏ HSM_MODULE tới thư viện PKCS#11 của hãng: mã dưới đây không đổi.
# shortcut: SoftHSM2 là HSM bằng phần mềm. Khóa nằm trong tệp trên volume (mã hóa bằng PIN), không chống can thiệp vật lý, không có
# chứng nhận FIPS 140; ai có cả volume lẫn HSM_PIN vẫn dùng được khóa. Chỉ mở trong mạng nội bộ của compose, không công bố cổng.
import base64
import hashlib
import hmac
import json
import os
import re
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

import pkcs11
from pkcs11 import Attribute, KeyType, Mechanism, ObjectClass
from pkcs11.util.ec import encode_ec_public_key, encode_named_curve_parameters

MODULE = os.environ.get("HSM_MODULE", "/usr/lib/softhsm/libsofthsm2.so")
TOKEN_LABEL = os.environ.get("HSM_TOKEN_LABEL", "dxlab")
PIN = os.environ.get("HSM_PIN", "")
SO_PIN = os.environ.get("HSM_SO_PIN", "")
SECRET = os.environ.get("HSM_TOKEN", "")
LABEL = re.compile(r"^[A-Za-z0-9:_#.@-]{1,120}$")
MAX_BODY = 64 * 1024
LOCK = threading.Lock()  # một phiên PKCS#11 dùng chung, mỗi lúc một lệnh


def config_error():
    for name, value in (("HSM_TOKEN", SECRET), ("HSM_PIN", PIN), ("HSM_SO_PIN", SO_PIN)):
        if len(value) < 8 or value.startswith("change-me"):
            return f"{name} phải đặt giá trị riêng, ít nhất 8 ký tự (xem .env.example)"
    return None


def init_token():
    """Lần chạy đầu (volume trống): tạo token. Đã có thì giữ nguyên, khóa cũ còn đó."""
    lib = pkcs11.lib(MODULE)
    if any(t.label == TOKEN_LABEL for t in lib.get_tokens()):
        return lib
    subprocess.run(["softhsm2-util", "--init-token", "--free", "--label", TOKEN_LABEL, "--pin", PIN, "--so-pin", SO_PIN],
                   check=True, capture_output=True)
    lib.reinitialize()
    return lib


class Hsm:
    def __init__(self):
        self.token = init_token().get_token(token_label=TOKEN_LABEL)
        self.session = self.token.open(user_pin=PIN, rw=True)

    def _private(self, label):
        try:
            return self.session.get_key(object_class=ObjectClass.PRIVATE_KEY, key_type=KeyType.EC, label=label)
        except pkcs11.NoSuchKey:
            return None

    def _public(self, label):
        return self.session.get_key(object_class=ObjectClass.PUBLIC_KEY, key_type=KeyType.EC, label=label)

    def describe(self, label):
        priv = self._private(label)
        if priv is None:
            return None
        return {
            "label": label,
            "spki": base64.b64encode(encode_ec_public_key(self._public(label))).decode(),
            "sensitive": bool(priv[Attribute.SENSITIVE]),
            "extractable": bool(priv[Attribute.EXTRACTABLE]),
            "always_sensitive": bool(priv[Attribute.ALWAYS_SENSITIVE]),
            "never_extractable": bool(priv[Attribute.NEVER_EXTRACTABLE]),
        }

    def create(self, label):
        have = self.describe(label)
        if have:
            return have, False
        params = self.session.create_domain_parameters(
            KeyType.EC, {Attribute.EC_PARAMS: encode_named_curve_parameters("secp256r1")}, local=True)
        params.generate_keypair(
            store=True, label=label,
            public_template={Attribute.VERIFY: True},
            private_template={Attribute.SIGN: True, Attribute.SENSITIVE: True, Attribute.EXTRACTABLE: False, Attribute.PRIVATE: True},
        )
        return self.describe(label), True

    def sign(self, label, data):
        priv = self._private(label)
        if priv is None:
            return None
        # SoftHSM2 2.6 không có CKM_ECDSA_SHA256: băm SHA-256 ở đây rồi ký bản băm bằng CKM_ECDSA, kết quả giống hệt ECDSA-SHA256.
        return priv.sign(hashlib.sha256(data).digest(), mechanism=Mechanism.ECDSA)


HSM = None


class Handler(BaseHTTPRequestHandler):
    timeout = 30  # kết nối treo (gửi nửa yêu cầu rồi im) bị cắt sau 30 giây, không giữ luồng mãi
    def log_message(self, *_):  # không ghi dữ liệu được ký vào nhật ký
        pass

    def reply(self, status, body):
        raw = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def authorized(self):
        given = self.headers.get("authorization", "")
        if hmac.compare_digest(given.encode(), f"Bearer {SECRET}".encode()):
            return True
        self.reply(401, {"message": "Thiếu hoặc sai token HSM"})
        return False

    def body(self):
        size = int(self.headers.get("content-length") or 0)
        if size <= 0 or size > MAX_BODY:
            return None
        try:
            data = json.loads(self.rfile.read(size))
        except ValueError:
            return None
        return data if isinstance(data, dict) else None

    def do_GET(self):
        if self.path == "/healthz":
            return self.reply(200, {"ok": True})
        if not self.authorized():
            return None
        # Nhãn trong đường dẫn được mã hóa URL (":" thành %3A, "#" thành %23): giải mã rồi mới kiểm.
        label = unquote(self.path[len("/keys/"):]) if self.path.startswith("/keys/") else ""
        if not LABEL.match(label):
            return self.reply(404, {"message": "Không tìm thấy"})
        with LOCK:
            key = HSM.describe(label)
        return self.reply(200, key) if key else self.reply(404, {"message": "Không có khóa này"})

    def handle_one_request(self):
        try:
            super().handle_one_request()
        except Exception as err:  # lỗi PKCS#11 bất ngờ: trả 500, không làm rơi kết nối và không lộ chi tiết
            print(f"Lỗi HSM: {type(err).__name__}", flush=True)
            try:
                self.reply(500, {"message": "Lỗi HSM"})
            except OSError:
                pass

    def do_POST(self):
        if not self.authorized():
            return None
        b = self.body()
        label = (b or {}).get("label")
        if not isinstance(label, str) or not LABEL.match(label):
            return self.reply(400, {"message": "label không hợp lệ"})
        if self.path == "/keys":
            with LOCK:
                key, created = HSM.create(label)
            return self.reply(201 if created else 200, key)
        if self.path == "/sign":
            try:
                data = base64.b64decode(b.get("data") or "", validate=True)
            except ValueError:
                return self.reply(400, {"message": "data phải là base64"})
            if not data:
                return self.reply(400, {"message": "Thiếu data"})
            with LOCK:
                sig = HSM.sign(label, data)
            if sig is None:
                return self.reply(404, {"message": "Không có khóa này"})
            return self.reply(200, {"signature": base64.b64encode(sig).decode(), "format": "p1363"})
        return self.reply(404, {"message": "Không tìm thấy"})


if __name__ == "__main__":
    error = config_error()
    if error:
        raise SystemExit(error)
    HSM = Hsm()
    ThreadingHTTPServer(("0.0.0.0", 8100), Handler).serve_forever()
