/**
 * Ask My Store widget. Zero dependencies. Embed with:
 *
 *   <script src="https://YOUR-APP.vercel.app/widget.js"
 *           data-public-key="ams_pk_..."
 *           data-endpoint="https://YOUR-APP.vercel.app"
 *           data-title="Ask us anything"
 *           data-color="#1a1f36"
 *           defer></script>
 *
 * Page buttons can open it: AskMyStore.open() or AskMyStore.ask("Is it in stock?").
 */
(function () {
  "use strict";

  var script = document.currentScript;
  if (!script) return;

  var PUBLIC_KEY = script.getAttribute("data-public-key");
  var ENDPOINT = (script.getAttribute("data-endpoint") || new URL(script.src).origin).replace(/\/$/, "");
  var TITLE = script.getAttribute("data-title") || "Ask My Store";
  var COLOR = script.getAttribute("data-color") || "";
  if (!/^#[0-9a-f]{6}$/i.test(COLOR)) COLOR = "#1a1f36";
  if (!PUBLIC_KEY) {
    console.warn("[ask-my-store] data-public-key is missing; widget disabled.");
    return;
  }

  // The chat is kept for this browser tab, so it survives moving between pages.
  var STORE_KEY = "ams:" + PUBLIC_KEY;
  var MAX_TURNS = 10;
  var HISTORY_TURNS = 4;
  var saved = load(); // { open: boolean, turns: [{ question, answer, products }] }

  /* ---------- styles ---------- */
  var css =
    ".ams-root{position:fixed;right:20px;bottom:20px;z-index:2147483000;--ams-color:" + COLOR + ";font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}" +
    ".ams-fab{width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;background:var(--ams-color);color:#fff;display:flex;align-items:center;justify-content:center;padding:0;box-shadow:0 6px 20px rgba(26,31,54,.35);transition:transform .15s}" +
    ".ams-fab:hover{transform:scale(1.06)}" +
    ".ams-root :focus-visible{outline:2px solid var(--ams-color);outline-offset:2px}.ams-head :focus-visible{outline-color:#fff}" +
    ".ams-panel{display:none;flex-direction:column;position:absolute;right:0;bottom:72px;width:360px;max-width:calc(100vw - 40px);height:520px;max-height:calc(100vh - 120px);background:#fff;border-radius:14px;box-shadow:0 16px 48px rgba(26,31,54,.28);overflow:hidden}" +
    ".ams-panel.ams-open{display:flex}" +
    ".ams-head{padding:14px 16px;background:var(--ams-color);color:#fff;font-size:15px;font-weight:600;display:flex;justify-content:space-between;align-items:center}" +
    ".ams-close{background:none;border:0;color:#fff;font-size:18px;cursor:pointer;padding:0 2px}" +
    ".ams-log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;background:#f6f7fb}" +
    ".ams-msg{flex-shrink:0;max-width:85%;padding:10px 12px;border-radius:12px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}" +
    ".ams-user{align-self:flex-end;background:var(--ams-color);color:#fff;border-bottom-right-radius:4px}" +
    ".ams-bot{align-self:flex-start;background:#fff;color:#22263a;border:1px solid #e4e6f0;border-bottom-left-radius:4px}" +
    ".ams-cards{display:flex;flex-shrink:0;gap:8px;overflow-x:auto;padding:2px 0;max-width:100%}" +
    ".ams-card{flex:0 0 140px;background:#fff;border:1px solid #e4e6f0;border-radius:10px;overflow:hidden;text-decoration:none;color:#22263a}" +
    ".ams-card img{width:100%;height:84px;object-fit:cover;display:block;background:#eef0f6}" +
    ".ams-card-body{padding:8px}" +
    ".ams-card-title{font-size:12px;font-weight:600;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}" +
    ".ams-card-price{font-size:12px;color:#5a5f78;margin-top:4px}" +
    ".ams-oos{color:#b42318;font-weight:600}" +
    ".ams-form{display:flex;gap:8px;padding:12px;border-top:1px solid #e4e6f0;background:#fff}" +
    ".ams-input{flex:1;border:1px solid #d5d8e5;border-radius:10px;padding:10px 12px;font-size:16px;min-width:0;outline:none}" +
    ".ams-root .ams-input:focus{outline:none;box-shadow:0 0 0 1px var(--ams-color);border-color:var(--ams-color)}" +
    ".ams-send{border:0;border-radius:10px;background:var(--ams-color);color:#fff;padding:0 16px;font-size:14px;cursor:pointer}" +
    ".ams-send:disabled{opacity:.5;cursor:default}" +
    ".ams-typing{align-self:flex-start;color:#686d86;font-size:13px;padding:2px 4px}" +
    "@media (max-width:480px){.ams-root.ams-has-open{left:12px;right:12px;bottom:12px}.ams-root.ams-has-open .ams-fab{display:none}.ams-panel{position:static;width:100%;max-width:none;height:min(560px,calc(100dvh - 24px));max-height:none}}" +
    "@media (prefers-reduced-motion:reduce){.ams-fab{transition:none}}";
  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  /* ---------- markup ---------- */
  var root = document.createElement("div");
  root.className = "ams-root";
  root.innerHTML =
    '<div class="ams-panel" role="dialog" aria-label="' + escapeHtml(TITLE) + '">' +
    '<div class="ams-head"><span>' + escapeHtml(TITLE) + '</span>' +
    '<button class="ams-close" aria-label="Close">\u00d7</button></div>' +
    '<div class="ams-log" aria-live="polite"></div>' +
    '<form class="ams-form"><input class="ams-input" type="text" maxlength="500" ' +
    'placeholder="Ask a question" aria-label="Your question" autocomplete="off">' +
    '<button class="ams-send" type="submit">Ask</button></form>' +
    "</div>" +
    '<button class="ams-fab" aria-label="Open store assistant">' +
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M4 5h16v11h-8l-5 4v-4H4z"/></svg></button>';
  document.body.appendChild(root);

  var panel = root.querySelector(".ams-panel");
  var log = root.querySelector(".ams-log");
  var form = root.querySelector(".ams-form");
  var input = root.querySelector(".ams-input");
  var sendBtn = root.querySelector(".ams-send");

  root.querySelector(".ams-fab").addEventListener("click", function () {
    setOpen(!panel.classList.contains("ams-open"), true);
  });
  root.querySelector(".ams-close").addEventListener("click", function () {
    setOpen(false);
  });
  root.addEventListener("keydown", function (e) {
    if (e.key === "Escape") setOpen(false);
  });

  greet();
  saved.turns.forEach(function (t) {
    addMsg("user", t.question);
    if (t.products.length) renderCards(t.products);
    addMsg("bot", t.answer);
  });
  if (saved.open) setOpen(true);

  window.AskMyStore = {
    open: function () {
      setOpen(true, true);
    },
    ask: function (question) {
      var q = String(question || "").trim().slice(0, 500);
      setOpen(true, true);
      if (q && !sendBtn.disabled) ask(q);
    },
  };

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var q = input.value.trim();
    if (!q || sendBtn.disabled) return;
    input.value = "";
    ask(q);
  });

  /* ---------- chat flow ---------- */
  function greet() {
    addMsg("bot", "Hi! Ask me about products, prices, stock, shipping or returns.");
  }

  function setOpen(open, focus) {
    panel.classList.toggle("ams-open", open);
    root.classList.toggle("ams-has-open", open);
    if (open) scroll();
    if (open && focus) input.focus();
    saved.open = open;
    save();
  }

  function ask(question) {
    addMsg("user", question);
    sendBtn.disabled = true;

    var typing = document.createElement("div");
    typing.className = "ams-typing";
    typing.textContent = "Thinking\u2026";
    log.appendChild(typing);
    scroll();

    var botEl = null;
    var answer = "";
    var shown = [];
    var last = saved.turns[saved.turns.length - 1];

    fetch(ENDPOINT + "/api/query", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Public-Key": PUBLIC_KEY },
      body: JSON.stringify({
        question: question,
        history: saved.turns.slice(-HISTORY_TURNS).map(function (t) {
          return { question: t.question, answer: t.answer };
        }),
        shown_product_ids: last ? last.products.map(function (p) { return p.id; }) : [],
      }),
    })
      .then(function (res) {
        if (!res.ok || !res.body) throw new Error("HTTP " + res.status);
        var reader = res.body.getReader();
        var decoder = new TextDecoder();
        var buffer = "";

        function pump() {
          return reader.read().then(function (r) {
            if (r.done) return finish();
            buffer += decoder.decode(r.value, { stream: true });
            var parts = buffer.split("\n\n");
            buffer = parts.pop();
            parts.forEach(function (part) {
              var line = part.trim();
              if (line.indexOf("data: ") !== 0) return;
              handleEvent(JSON.parse(line.slice(6)));
            });
            return pump();
          });
        }
        return pump();
      })
      .catch(function () {
        removeTyping();
        addMsg("bot", "Sorry, something went wrong. Please try again in a moment.");
        finish();
      });

    function handleEvent(evt) {
      if (evt.type === "sources" && evt.products && evt.products.length) {
        shown = evt.products.slice(0, 4);
        renderCards(shown);
      } else if (evt.type === "token") {
        removeTyping();
        if (!botEl) botEl = addMsg("bot", "");
        answer += evt.text;
        botEl.textContent = answer;
        scroll();
      } else if (evt.type === "done") {
        // Only finished answers are remembered.
        saved.turns.push({ question: question, answer: answer, products: shown });
        saved.turns = saved.turns.slice(-MAX_TURNS);
        save();
      } else if (evt.type === "error") {
        removeTyping();
        addMsg("bot", evt.message || "Something went wrong.");
      }
    }

    function removeTyping() {
      if (typing.parentNode) typing.parentNode.removeChild(typing);
    }
    function finish() {
      removeTyping();
      sendBtn.disabled = false;
      input.focus();
    }
  }

  /* ---------- rendering ---------- */
  function addMsg(who, text) {
    var el = document.createElement("div");
    el.className = "ams-msg " + (who === "user" ? "ams-user" : "ams-bot");
    el.textContent = text;
    log.appendChild(el);
    scroll();
    return el;
  }

  function renderCards(products) {
    var wrap = document.createElement("div");
    wrap.className = "ams-cards";
    products.forEach(function (p) {
      var a = document.createElement("a");
      a.className = "ams-card";
      a.href = p.url || "#";
      if (!sameSite(a.href)) {
        a.target = "_blank";
        a.rel = "noopener";
      }
      var priceHtml = p.price
        ? formatPrice(p.price, p.currency)
        : "";
      var stockHtml = p.in_stock === false ? ' <span class="ams-oos">Out of stock</span>' : "";
      a.innerHTML =
        (p.image_url ? '<img src="' + escapeAttr(p.image_url) + '" alt="">' : "") +
        '<div class="ams-card-body"><div class="ams-card-title">' + escapeHtml(p.title) + "</div>" +
        '<div class="ams-card-price">' + priceHtml + stockHtml + "</div></div>";
      wrap.appendChild(a);
    });
    log.appendChild(wrap);
    scroll();
  }

  function formatPrice(price, currency) {
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency: currency || "GBP" })
        .format(Number(price));
    } catch (e) {
      return price + " " + (currency || "");
    }
  }

  function sameSite(href) {
    try {
      return new URL(href).origin === location.origin;
    } catch (e) {
      return false;
    }
  }

  // Storage can be blocked or full; the chat still works, it just isn't kept.
  function load() {
    try {
      var data = JSON.parse(sessionStorage.getItem(STORE_KEY));
      if (data && Array.isArray(data.turns)) return data;
    } catch (e) {}
    return { open: false, turns: [] };
  }
  function save() {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(saved));
    } catch (e) {}
  }

  function scroll() {
    log.scrollTop = log.scrollHeight;
  }
  function escapeHtml(s) {
    var d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML;
  }
  function escapeAttr(s) {
    return String(s).replace(/"/g, "&quot;");
  }
})();
