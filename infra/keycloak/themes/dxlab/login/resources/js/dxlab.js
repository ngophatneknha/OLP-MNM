/*
 * SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
 * SPDX-License-Identifier: Apache-2.0
 *
 * Nút chuyển Ngày / Đêm (ngọn lửa) của trang đăng nhập. Chủ đề lưu ở localStorage "theme" (light | dark).
 * Chuyển bằng View Transitions: màn hình mới mở rộng thành hình tròn từ tâm nút trong 400ms, không viền, không bộ lọc.
 * Trình duyệt cũ hoặc người chọn giảm chuyển động thì đổi tức thì.
 */
(function () {
  var root = document.documentElement;
  var read = function () { try { return localStorage.getItem("theme") === "dark" ? "dark" : "light"; } catch (e) { return "light"; } };
  root.setAttribute("data-theme", read());

  var ICON = {
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
    dark: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'
  };
  var svg = function (t) { return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[t] + "</svg>"; };

  function apply(next) {
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("theme", next); } catch (e) { /* bỏ qua: chế độ riêng tư */ }
  }

  function toggle(btn) {
    var next = read() === "dark" ? "light" : "dark";
    var turn = function () { btn.innerHTML = svg(next); btn.firstChild.animate({ transform: ["rotate(-90deg) scale(0.6)", "rotate(0) scale(1)"] }, { duration: 300, easing: "ease-out" }); };
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) { apply(next); turn(); return; }
    var r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    var max = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add("dx-switching");
    var vt = document.startViewTransition(function () { apply(next); turn(); });
    vt.finished.finally(function () { root.classList.remove("dx-switching"); });
    vt.ready.then(function () {
      root.animate({ clipPath: ["circle(0px at " + x + "px " + y + "px)", "circle(" + max + "px at " + x + "px " + y + "px)"] },
        { duration: 400, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" });
    }).catch(function () {});
  }

  document.addEventListener("DOMContentLoaded", function () {
    var bar = document.querySelector(".pf-v5-c-login__main-header-utilities");
    if (!bar) { // realm chưa bật chọn ngôn ngữ thì Keycloak không vẽ thanh này: tự tạo để vẫn có nút
      var head = document.querySelector(".pf-v5-c-login__main-header");
      if (!head) return;
      bar = document.createElement("div");
      bar.className = "pf-v5-c-login__main-header-utilities";
      head.appendChild(bar);
    }
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dx-theme-toggle";
    btn.setAttribute("aria-label", "Theme");
    btn.innerHTML = svg(read());
    btn.addEventListener("click", function () { toggle(btn); });
    bar.insertBefore(btn, bar.firstChild);
  });
})();
