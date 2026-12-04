#!/bin/sh
# SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
# SPDX-License-Identifier: Apache-2.0
#
# Bộ điều khiển GitOps cho Docker Compose: kho là nguồn sự thật, máy chạy phải khớp kho. Cùng nguyên tắc với ArgoCD/Flux
# (kéo từ Git, hòa giải liên tục, sửa lệch, tự hoàn tác, triển khai nhiều máy) nhưng không cần Kubernetes.
#   sh scripts/gitops.sh check          kiểm cấu hình trong kho hợp lệ (compose, metadata Hasura, tuyến cổng API), không đổi gì
#   sh scripts/gitops.sh apply          một vòng hòa giải: lấy bản mới của nhánh theo dõi, kiểm, triển khai, kiểm sức khỏe;
#                                       hỏng thì tự hoàn tác về bản tốt gần nhất và đánh dấu bản hỏng (không thử lại tới khi có bản mới).
#                                       Không có bản mới thì sửa lệch: dịch vụ bị dừng, bị xóa hay bị đổi cấu hình tay được đưa về như kho.
#   sh scripts/gitops.sh watch [giây]   lặp lại apply theo chu kỳ (mặc định 300 giây); chạy bằng dịch vụ hệ thống: infra/gitops/dxlab-gitops.service
#   sh scripts/gitops.sh status         nhánh theo dõi, bản đang chạy, bản hỏng bị chặn, kết quả vòng gần nhất
#   sh scripts/gitops.sh rollout        triển khai lần lượt lên các máy trong GITOPS_HOSTS, dừng ngay ở máy đầu tiên hỏng
#                                       (máy đó đã tự hoàn tác), nên một bản hỏng không lan ra cả cụm.
# Biến môi trường:
#   GITOPS_BRANCH   nhánh theo dõi (mặc định: nhánh đang mở ở lần apply đầu, ghi vào .git/gitops-branch)
#   GITOPS_HEALTH   lệnh kiểm sức khỏe sau triển khai (mặc định: node tests/wait-ready.js 300)
#   GITOPS_HOSTS    danh sách máy cho rollout, cách nhau bởi khoảng trắng: "local" hoặc "người@máy:/đường/dẫn/kho"
#   GITOPS_SSH      lệnh ssh dùng cho rollout (mặc định: ssh -o BatchMode=yes)
#   GITOPS_ALLOWED_SIGNERS  (cũng đọc từ .env của kho nếu không đặt biến môi trường) tệp allowed_signers của SSH (đường dẫn tuyệt đối, hoặc tương đối với thư mục kho). Có biến này thì mỗi bản
#                   mới phải có chữ ký SSH hợp lệ của một khóa trong tệp (git verify-commit) mới được triển khai; không thì bị từ chối và
#                   ghi nhật ký, hệ thống giữ bản cũ. Trống: chạy KHÔNG kiểm chữ ký và in cảnh báo mỗi vòng. Chỉ kiểm commit đầu nhánh
#                   (commit cha không được kiểm riêng).
# Trạng thái nằm trong .git (không thuộc kho): gitops-branch, gitops-applied (bản tốt đang chạy), gitops-bad, gitops-status, gitops.flock
# (khóa flock: một vòng tại một thời điểm, hệ điều hành tự nhả khi tiến trình chết, kể cả bị kill -9).
# Máy triển khai chạy bản ở dạng "detached HEAD" đúng mã commit; đừng sửa tay trong thư mục này (git sẽ từ chối, không ghi đè).
# shortcut: migration CSDL chỉ tiến (các tệp chạy lại được, chỉ thêm), hoàn tác chỉ đưa mã và cấu hình về bản cũ, không hạ lược đồ;
# mỗi máy tự kéo và tự hòa giải, rollout chỉ điều phối thứ tự qua ssh, chưa có giao diện xem cả cụm như ArgoCD.
set -eu
# Chạy từ bản sao của chính tệp này: apply đổi mã trong thư mục (kể cả tệp này), sh đang đọc dở tệp thì sẽ chạy lẫn hai bản.
if [ -z "${GITOPS_ROOT:-}" ]; then
  GITOPS_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
  copy="$(mktemp)"
  cp "$0" "$copy"
  export GITOPS_ROOT
  exec sh "$copy" "$@"
fi
case "$0" in "${TMPDIR:-/tmp}"/*) rm -f "$0" ;; esac  # sh đã mở tệp, xóa tên tệp không ảnh hưởng
cd "$GITOPS_ROOT"
unset GITOPS_ROOT  # lệnh con (watch, rollout) tự sao chép lại từ đầu
GIT_DIR="$(git rev-parse --git-dir)"
# Biến môi trường thắng; không có thì lấy dòng GITOPS_ALLOWED_SIGNERS= trong .env của kho (cùng nơi đặt mọi cấu hình khác).
if [ -z "${GITOPS_ALLOWED_SIGNERS:-}" ] && [ -f .env ]; then
  GITOPS_ALLOWED_SIGNERS="$(sed -n 's/^GITOPS_ALLOWED_SIGNERS=//p' .env | tail -n 1 | tr -d '\r"'"'")"
  export GITOPS_ALLOWED_SIGNERS
fi
STATE="$GIT_DIR/gitops-applied"
BAD="$GIT_DIR/gitops-bad"
STATUS="$GIT_DIR/gitops-status"

# Mỗi bước có "|| return 1": apply gọi check trong "if", ở đó sh bỏ qua set -e.
check() {
  docker compose -f docker-compose.yml config -q || return 1
  docker compose -f docker-compose.yml -f docker-compose.optional.yml config -q || return 1
  node -e "JSON.parse(require('fs').readFileSync('infra/hasura/metadata.json','utf8'))" || return 1
  { grep -q 'routes:' infra/apisix/apisix.yaml && grep -q '#END' infra/apisix/apisix.yaml; } || { echo "infra/apisix/apisix.yaml thiếu routes: hoặc #END" >&2; return 1; }
  echo "Cấu hình trong kho hợp lệ."
}

# Dịch vụ gắn (bind mount) tệp hay thư mục của kho mà có tệp đổi: phải tạo lại container. Gắn một tệp thì container giữ tệp cũ
# (git thay tệp bằng tệp mới, khác inode); mã của workflow-bridge nằm trong image nên đã được `up -d --build` dựng lại. Không có danh sách tệp
# đổi (lần apply đầu) thì coi mọi tệp của kho là đổi. PostgreSQL không cần tạo lại (thư mục init chỉ dùng khi volume trống,
# migration đã áp bằng migrate.sh); hasura-init luôn được chạy lại ở cuối.
mounted() {
  docker compose config --format json | node -e '
    const path = require("path")
    const cfg = JSON.parse(require("fs").readFileSync(0, "utf8"))
    const changed = process.argv.slice(1).map((f) => path.resolve(f))
    const hit = (src) => !changed.length ? src.startsWith(process.cwd() + path.sep) : changed.some((f) => f === src || f.startsWith(src + path.sep))
    console.log(Object.entries(cfg.services ?? {}).filter(([, s]) => (s.volumes ?? []).some((v) => v.type === "bind" && hit(v.source))).map(([n]) => n).join(" "))
  ' "$@"
}

# Đưa hệ thống đang chạy về đúng bản đang mở trong thư mục; $1 là bản đã chạy trước đó (trống nếu chưa có).
deploy() {
  docker compose up -d --build || return 1
  sh scripts/migrate.sh || return 1  # PostgreSQL không tự chạy lại thư mục init trên volume cũ: áp các migration chạy lại được
  if [ -n "$1" ] && git cat-file -e "$1^{commit}" 2>/dev/null; then
    svcs="$(mounted $(git diff --name-only "$1" HEAD))"
  else
    svcs="$(mounted)"
  fi
  svcs="$(echo "$svcs" | tr ' ' '\n' | grep -vxE 'hasura-init|postgres' | tr '\n' ' ' || true)"
  if [ -n "${svcs% }" ]; then
    echo "Tạo lại dịch vụ có tệp cấu hình hay mã đổi: $svcs"
    docker compose up -d --force-recreate --no-deps $svcs || return 1
  fi
  docker compose up -d --force-recreate hasura-init  # nạp lại metadata Hasura theo kho (sau migration)
}

# Có GITOPS_ALLOWED_SIGNERS thì commit $1 phải có chữ ký SSH của khóa trong tệp đó; không có biến thì bỏ qua (đã cảnh báo ở apply).
verify_signature() {
  [ -n "${GITOPS_ALLOWED_SIGNERS:-}" ] || return 0
  case "$GITOPS_ALLOWED_SIGNERS" in /*) signers="$GITOPS_ALLOWED_SIGNERS" ;; *) signers="$PWD/$GITOPS_ALLOWED_SIGNERS" ;; esac
  [ -r "$signers" ] || { echo "Không đọc được tệp GITOPS_ALLOWED_SIGNERS: $signers" >&2; return 1; }
  if git -c gpg.format=ssh -c "gpg.ssh.allowedSignersFile=$signers" verify-commit "$1" >/dev/null 2>&1; then
    echo "Chữ ký của $(short "$1") hợp lệ."
  else
    echo "Commit $(short "$1") chưa ký hoặc ký bằng khóa ngoài danh sách $signers." >&2
    return 1
  fi
}

healthy() { sh -c "${GITOPS_HEALTH:-node tests/wait-ready.js 300}"; }
short() { git rev-parse --short "$1"; }
record() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $1 $(git rev-parse --short HEAD) $2" > "$STATUS"; echo "$2"; }
open_rev() { git -c advice.detachedHead=false checkout -q --detach "$1"; }

apply() {
  # Một vòng tại một thời điểm (watch và lệnh tay không chồng nhau). flock gắn với tiến trình: bị kill thì hệ điều hành nhả khóa,
  # không kẹt như khóa bằng mkdir. Lệnh con đóng fd 9 (9>&-) để một lệnh con còn sống sau khi gitops chết không giữ khóa thay.
  command -v flock >/dev/null 2>&1 || { echo "Thiếu lệnh flock (gói util-linux)." >&2; return 1; }
  exec 9>"$GIT_DIR/gitops.flock"
  flock -n 9 || { echo "Đang có một vòng hòa giải khác chạy." >&2; return 1; }
  branch="${GITOPS_BRANCH:-$(cat "$GIT_DIR/gitops-branch" 2>/dev/null || git symbolic-ref -q --short HEAD || true)}"
  [ -n "$branch" ] || { echo "Chưa biết nhánh theo dõi: đặt GITOPS_BRANCH" >&2; return 1; }
  echo "$branch" > "$GIT_DIR/gitops-branch"
  git fetch -q origin "$branch" 9>&-
  if [ -z "${GITOPS_ALLOWED_SIGNERS:-}" ]; then
    echo "CẢNH BÁO: chưa đặt GITOPS_ALLOWED_SIGNERS, đang chạy chế độ KHÔNG kiểm chữ ký commit: ai đẩy được lên nhánh theo dõi là triển khai được." >&2
  fi
  target="$(git rev-parse "origin/$branch")"
  last="$(cat "$STATE" 2>/dev/null || true)"

  if [ "$target" = "$(cat "$BAD" 2>/dev/null || true)" ]; then
    [ -n "$last" ] && [ "$(git rev-parse HEAD)" != "$last" ] && open_rev "$last"
    record blocked "Bản $(short "$target") đã hỏng lần trước: giữ bản $(git rev-parse --short HEAD), chờ bản sửa trên $branch."
    return 1
  fi
  if [ "$target" = "$last" ]; then
    # Sửa lệch: dịch vụ đang dừng hay bị đổi tay được tạo lại theo cấu hình trong kho (compose so cấu hình băm của từng container).
    [ "$(git rev-parse HEAD)" = "$last" ] || open_rev "$last"
    drift="$(docker compose up -d 2>&1 9>&- | grep -E 'Creat|Recreat|Starting' | grep -v hasura-init || true)"
    [ -n "$drift" ] && echo "Đã sửa lệch so với kho:" && echo "$drift"
    record synced "Hệ thống khớp với kho ở $(git rev-parse --short HEAD)."
    return 0
  fi

  echo "Bản mới trên $branch: $(short "$target") (đang chạy: ${last:+$(short "$last")})"
  if ! verify_signature "$target" 9>&-; then
    [ -n "$last" ] && [ "$(git rev-parse HEAD)" != "$last" ] && open_rev "$last"
    record rejected "Bản $(short "$target") không có chữ ký hợp lệ trong GITOPS_ALLOWED_SIGNERS: không triển khai, giữ bản ${last:+$(short "$last")}."
    return 1
  fi
  open_rev "$target"
  if ! check 9>&-; then
    echo "$target" > "$BAD"
    [ -n "$last" ] && open_rev "$last"
    record failed "Cấu hình bản $(short "$target") không hợp lệ: không triển khai, giữ bản ${last:+$(short "$last")}."
    return 1
  fi
  if deploy "$last" 9>&- && healthy 9>&-; then
    echo "$target" > "$STATE"
    rm -f "$BAD"
    record synced "Đã triển khai $(short "$target"), hệ thống khỏe."
    return 0
  fi
  echo "$target" > "$BAD"
  if [ -z "$last" ]; then
    record failed "Bản $(short "$target") không khỏe sau triển khai và chưa có bản tốt nào để hoàn tác."
    return 1
  fi
  echo "Bản $(short "$target") không khỏe: hoàn tác về $(short "$last")" >&2
  open_rev "$last"
  if deploy "$target" 9>&- && healthy 9>&-; then
    record rolled-back "Bản $(short "$target") hỏng, đã tự hoàn tác về $(short "$last")."
  else
    record failed "Bản $(short "$target") hỏng và hoàn tác về $(short "$last") cũng chưa khỏe: cần người xem."
  fi
  return 1
}

status() {
  echo "Nhánh theo dõi: $(cat "$GIT_DIR/gitops-branch" 2>/dev/null || echo '(chưa apply)')"
  echo "Bản tốt đang chạy: $(cat "$STATE" 2>/dev/null || echo '(chưa có)')"
  [ -f "$BAD" ] && echo "Bản hỏng bị chặn: $(cat "$BAD")"
  echo "Vòng gần nhất: $(cat "$STATUS" 2>/dev/null || echo '(chưa có)')"
}

rollout() {
  [ -n "${GITOPS_HOSTS:-}" ] || { echo "Đặt GITOPS_HOSTS, ví dụ: GITOPS_HOSTS=\"local ops@may2:/srv/olp-mnm\"" >&2; return 2; }
  n=0
  for host in $GITOPS_HOSTS; do
    n=$((n + 1))
    echo "== [$n] $host"
    if [ "$host" = local ]; then
      sh scripts/gitops.sh apply || { echo "Dừng rollout: máy $host hỏng (đã tự hoàn tác), các máy sau giữ bản cũ." >&2; return 1; }
    else
      ${GITOPS_SSH:-ssh -o BatchMode=yes} "${host%%:*}" "cd '${host#*:}' && sh scripts/gitops.sh apply" ||
        { echo "Dừng rollout: máy $host hỏng (đã tự hoàn tác), các máy sau giữ bản cũ." >&2; return 1; }
    fi
  done
  echo "Rollout xong trên $n máy."
}

# Sinh tệp unit systemd từ mẫu infra/gitops/dxlab-gitops.service theo thư mục kho hiện tại và người dùng hiện tại (hoặc SUDO_USER khi chạy
# bằng sudo, để dịch vụ không chạy bằng root). $1: tệp đích; bỏ trống thì in ra màn hình.
install_unit() {
  repo="$PWD"
  case "$repo" in *[[:space:]%\"\'\\\$]*) echo "Đường dẫn kho có ký tự không an toàn cho systemd (khoảng trắng, %, dấu nháy, \\, \$): $repo" >&2; return 1 ;; esac
  who="${SUDO_USER:-$(id -un)}"
  branch="${GITOPS_BRANCH:-$(cat "$GIT_DIR/gitops-branch" 2>/dev/null || echo main)}"
  case "$branch$who" in *[!A-Za-z0-9._/@-]*) echo "Tên nhánh hoặc người dùng có ký tự lạ: $branch / $who" >&2; return 1 ;; esac
  tpl=infra/gitops/dxlab-gitops.service
  [ -f "$tpl" ] || { echo "Thiếu mẫu $tpl" >&2; return 1; }
  esc="$(printf '%s' "$repo" | sed 's/[&|\\]/\\&/g')"
  out="$(sed -e "s|@KHO@|$esc|g" -e "s|@NGUOI@|$who|g" -e "s|@NHANH@|$branch|g" "$tpl")"
  if [ -n "${1:-}" ]; then
    printf '%s\n' "$out" > "$1" && echo "Đã ghi $1 (kho: $repo, người dùng: $who, nhánh: $branch)."
  else
    printf '%s\n' "$out"
  fi
}

case "${1:-}" in
  check) check ;;
  install-unit) install_unit "${2:-}" ;;
  apply) apply ;;
  status) status ;;
  rollout) rollout ;;
  watch) while :; do sh scripts/gitops.sh apply || echo "Vòng hòa giải không thành công, thử lại sau" >&2; sleep "${2:-300}"; done ;;
  *) echo "Dùng: sh scripts/gitops.sh check|apply|status|rollout|watch [giây]|install-unit [tệp]" >&2; exit 2 ;;
esac
