/* EasyRDP Official Site — main.js */
(function () {
  "use strict";

  var SOFTWARE_VERSION = "v0.6.3";

  var SITE_VERSION = "v0.6.5";

  /* ----- 当前导航高亮 ----- */
  var path = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  document.querySelectorAll(".nav-links a").forEach(function (a) {
    var href = (a.getAttribute("href") || "").toLowerCase();
    if (href === path || (path === "" && href === "index.html")) {
      a.classList.add("active");
    }
  });

  /* ----- 移动端汉堡菜单 ----- */
  var toggle = document.querySelector(".nav-toggle");
  var links = document.querySelector(".nav-links");
  if (toggle && links) {
    toggle.addEventListener("click", function () {
      toggle.classList.toggle("open");
      links.classList.toggle("open");
      toggle.setAttribute("aria-expanded", links.classList.contains("open") ? "true" : "false");
    });
    // 点击链接后自动收起
    links.querySelectorAll("a").forEach(function (a) {
      a.addEventListener("click", function () {
        toggle.classList.remove("open");
        links.classList.remove("open");
      });
    });
  }

  /* ----- 版本号占位注入 ----- */
  document.querySelectorAll("[data-version]").forEach(function (el) {
    el.textContent = SOFTWARE_VERSION;
  });

  /* ----- 页脚官网版本徽标（对齐 EasySSH：版权声明之后显示官网版本） ----- */
  var isEn = location.pathname.toLowerCase().indexOf("/en/") !== -1;
  document.querySelectorAll("[data-site-ver]").forEach(function (el) {
    el.textContent = (isEn ? " \u00b7 Site version " : " \u00b7 \u5b98\u7f51\u7248\u672c ") + SITE_VERSION;
  });

  /* ----- 手册侧栏目录当前页高亮（TOC-ON 20261120） ----- */
  document.querySelectorAll(".doc-toc a").forEach(function (a) {
    var href = a.getAttribute("href") || "";
    var path = location.pathname.split("/").pop();
    if (path && href === path) a.classList.add("on");
  });

  /* ----- 页脚年份 ----- */
  document.querySelectorAll("[data-year]").forEach(function (el) {
    el.textContent = new Date().getFullYear();
  });
})();
