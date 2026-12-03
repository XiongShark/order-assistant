import {
  categories, changePacking, changeQuantity, changeWaiting, draftParts, draftQuantity, draftTotal,
  lineAmount, lineItem, newDraft, newId, orderCounts, pickupNumber, salesDate, selectPackMode, summarizeSales,
} from "./orders.js";
import { editCatalog, editDraft, loadCounter, saveDraft, StaleStateError, writeProgress } from "./storage.js";

const byId = (id) => document.getElementById(id);
const money = (amount) => `¥${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
const markup = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (value) => String(value).replace(/[&<>"']/g, (character) => markup[character]);
const pages = ["menu", "pending", "history", "sales", "catalog"];
const time = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const dialog = byId("cart-dialog");
const dishDialog = byId("dish-dialog");
const dishForm = byId("dish-form");
const salesInput = byId("sales-date");
const busyOrders = new Set();
const openDetails = new Set();
const changes = typeof BroadcastChannel === "function" ? new BroadcastChannel(`order-assistant:${new URL("./", import.meta.url).pathname}`) : null;
const historyPageSize = 30;

let draft;
let orders = [];
let catalog = [];
let editingDish;
let changingCatalog = false;
let selectedSalesDate;
let activeTab = "menu";
let category = "all";
let saving = false;
let pickup;
let toastTimer;
let historyLimit = historyPageSize;
let offlineState = "preparing";

function stepButton(action, id, symbol, label, disabled = false, service = "") {
  return `<button type="button" class="step" data-action="${action}" data-id="${id}" data-service="${service}" aria-label="${label}" ${disabled ? "disabled" : ""}>${symbol}</button>`;
}

function renderMenu() {
  const available = catalog.filter((item) => !item.inactive);
  const groups = categories.filter(({ id }) => available.some((item) => item.category === id));
  if (!groups.some((group) => group.id === category)) category = "all";
  const filters = [{ id: "all", name: "全部" }, ...groups];
  if (!available.length) {
    byId("menu").innerHTML = '<div class="empty-state"><p>点餐菜单还没有上架的菜品</p><button type="button" class="secondary" data-action="tab" data-tab="catalog">管理菜单</button></div>';
    return;
  }
  byId("menu").innerHTML = `
    <div class="section-top menu-top">
      <h2>菜单</h2>
      <div class="filters" aria-label="菜单分类">
        ${filters.map(({ id, name }) => `<button type="button" data-action="category" data-category="${id}" aria-pressed="${id === category}">${name}</button>`).join("")}
      </div>
    </div>
    ${groups.map(({ id, name }) => `
      <section class="menu-group" data-group="${id}" aria-labelledby="group-${id}">
        <h3 id="group-${id}">${name}</h3>
        <div class="dish-grid">
          ${available.filter((item) => item.category === id).map((item) => `
            <article class="dish" id="dish-${item.id}">
              <button type="button" class="dish-label" data-action="add" data-id="${item.id}" aria-label="${escape(item.name)}，${item.price} 元，加一份">
                <span class="dish-name">${escape(item.name)}</span>
                <span class="dish-meta"><strong>${money(item.price)}</strong>${item.unit && item.unit !== "份" ? `<span>／${escape(item.unit)}</span>` : ""}${item.detail ? `<span>${escape(item.detail)}</span>` : ""}${item.waits ? `<span class="wait-tag">等候</span>` : ""}</span>
              </button>
              <div class="dish-controls">
                <div class="dish-count" hidden>${stepButton("minus", item.id, "−", `少一份${escape(item.name)}`)}<span class="dish-quantity">0</span></div>
                ${stepButton("add", item.id, "+", `加一份${escape(item.name)}`)}
              </div>
            </article>`).join("")}
        </div>
      </section>`).join("")}`;
  renderCategory();
}

function renderCategory() {
  for (const filter of document.querySelectorAll("[data-category]")) {
    filter.setAttribute("aria-pressed", String(filter.dataset.category === category));
  }
  for (const group of document.querySelectorAll("[data-group]")) {
    group.hidden = category !== "all" && group.dataset.group !== category;
  }
}

function renderDraft() {
  if (!draft) return;
  const parts = draft.lines.flatMap(draftParts);
  const count = parts.reduce((total, part) => total + part.quantity, 0);
  const packed = packedCount(parts);
  byId("cart-label").textContent = `本单 · ${count} 件`;
  byId("cart-total").textContent = money(draftTotal(draft));
  const shortcut = byId("pack-shortcut");
  shortcut.textContent = packed === count && count > 0 ? "全打包" : packed ? `打包 ${packed}` : "打包";
  shortcut.dataset.active = String(packed > 0);
  shortcut.disabled = !count || saving;
  byId("save-hint").hidden = !parts.some((part) => part.quantity > part.waiting);
  const lines = new Map(draft.lines.map((line) => [line.id, line]));
  const dishes = new Map(catalog.map((item) => [item.id, item]));
  for (const dish of byId("menu").querySelectorAll(".dish")) {
    const id = dish.id.slice("dish-".length);
    const line = lines.get(id);
    const item = line ? lineItem(line) : dishes.get(id);
    const quantity = line ? draftQuantity(line) : 0;
    const label = dish.querySelector(".dish-label");
    label.setAttribute("aria-label", `${item.name}，${item.price} 元，加一份`);
    dish.querySelector(".dish-name").textContent = item.name;
    dish.querySelector(".dish-meta strong").textContent = money(item.price);
    dish.classList.toggle("selected", quantity > 0);
    dish.querySelector(".dish-count").hidden = quantity === 0;
    dish.querySelector(".dish-quantity").textContent = quantity;
  }
  for (const button of document.querySelectorAll(".save-button")) {
    button.disabled = count === 0 || saving;
    button.textContent = saving ? "正在保存…" : "保存并下一单";
  }
  dialog.querySelector("[data-action=clear]").disabled = count === 0 || saving;
  if (dialog.open) renderCart();
}

function packedCount(parts) {
  return parts.reduce((total, part) => total + (part.service === "pack" ? part.quantity : 0), 0);
}

function renderWaiting(item, part, showService) {
  const unit = item.unit ?? "份";
  const label = part.service === "pack" ? "打包" : "堂食";
  return `<div class="wait-row">
    <span>${showService ? `<strong>${label}</strong> · ` : ""}现给 <strong>${part.quantity - part.waiting}${unit}</strong></span>
    <div class="stepper waiting"><span>等候 <strong>${part.waiting}${unit}</strong></span>
      ${stepButton("wait-minus", item.id, "−", `${label}${escape(item.name)}少等一${unit}`, part.waiting === 0, part.service)}
      ${stepButton("wait-plus", item.id, "+", `${label}${escape(item.name)}多等一${unit}`, part.waiting === part.quantity, part.service)}
    </div>
  </div>`;
}

function renderCart() {
  const cart = byId("cart-lines");
  const focused = cart.contains(document.activeElement) ? document.activeElement.dataset : null;
  byId("cart-title").textContent = `本单 · ${money(draftTotal(draft))}`;
  const mode = draft.packMode ?? "dine";
  for (const button of dialog.querySelectorAll("[data-mode]")) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    button.disabled = saving || !draft.lines.length;
  }
  cart.innerHTML = draft.lines.length ? draft.lines.map((line) => {
    const item = lineItem(line);
    const name = escape(item.name);
    const unit = item.unit ?? "份";
    const parts = draftParts(line);
    const quantity = draftQuantity(line);
    const packed = packedCount(parts);
    return `<article class="cart-line">
      <div class="cart-line-top"><div><h3>${name}</h3><span class="muted">${money(item.price)} × ${quantity} · 小计 ${money(lineAmount(item.price, quantity))}</span></div>
        <div class="stepper">${stepButton("minus", item.id, "−", `少一份${name}`)}<strong>${quantity}</strong>${stepButton("add", item.id, "+", `加一份${name}`)}</div>
      </div>
      ${mode === "mixed" ? `<div class="pack-row"><span>堂食 <strong>${quantity - packed}${unit}</strong></span>
        <div class="stepper packing"><span>打包 <strong>${packed}${unit}</strong></span>
          ${stepButton("pack-minus", item.id, "−", `少打包一${unit}${name}`, packed === 0)}
          ${stepButton("pack-plus", item.id, "+", `多打包一${unit}${name}`, packed === quantity)}
        </div></div>` : ""}
      ${parts.map((part) => renderWaiting(item, part, parts.length > 1)).join("")}
    </article>`;
  }).join("") : `<p class="empty-cart">点菜后，这里会显示本单明细。</p>`;
  if (focused) {
    const next = Array.from(cart.querySelectorAll("button")).find((button) => (
      button.dataset.id === focused.id && button.dataset.action === focused.action
        && button.dataset.service === focused.service && !button.disabled
    ));
    next?.focus({ preventScroll: true });
  }
}

function statusButton(order, line, kind, amount, label) {
  return `<button type="button" class="${kind === "deliver" ? "primary" : "secondary"}" data-action="progress" data-number="${order.number}" data-id="${line.id}" data-service="${line.service ?? "dine"}" data-kind="${kind}" data-amount="${amount}" ${busyOrders.has(order.number) ? "disabled" : ""}>${label}</button>`;
}

function serviceTag(line, showService) {
  if (!showService) return "";
  return line.service === "pack" ? '<b class="service-tag pack">打包</b>' : '<b class="service-tag">堂食</b>';
}

function renderPendingLine(order, line, showService) {
  const { making, collecting } = orderCounts(line);
  const state = (kind, count, label, finished, one, all) => count ? `
    <div class="fulfillment-row">
      <span class="status-tag ${kind}">${label} ×${count}</span>
      <div class="status-actions">
        ${statusButton(order, line, kind, "one", count === 1 ? finished : one)}
        ${count > 1 ? statusButton(order, line, kind, "all", all) : ""}
      </div>
    </div>` : "";
  return `<div class="pending-line">
    <h4>${escape(line.name)} ${serviceTag(line, showService)} <span>剩 ${making + collecting}${line.unit}</span></h4>
    ${state("ready", making, "待做", "已做好", `做好 1${line.unit}`, "全部做好")}
    ${state("deliver", collecting, "待领取", "已交付", `交付 1${line.unit}`, "全部交付")}
  </div>`;
}

function renderOrder(order) {
  const pending = order.lines.filter((line) => line.delivered < line.quantity);
  const expanded = openDetails.has(order.number);
  const number = pickupNumber(order.number);
  const showService = packedCount(order.lines) > 0;
  return `<article class="order-card" aria-labelledby="order-${order.number}">
    <header class="order-top">
      <div class="order-heading"><h3 id="order-${order.number}">${number} <span>号</span></h3><time datetime="${new Date(order.createdAt).toISOString()}">${time.format(order.createdAt)}</time></div>
      <strong>${money(order.total)}</strong>
    </header>
    ${pending.length ? `<div class="pending-lines">${pending.map((line) => renderPendingLine(order, line, showService)).join("")}</div>` : ""}
    <footer class="order-footer">
      <button class="text-button" type="button" data-action="details" data-number="${order.number}" aria-expanded="${expanded}" aria-controls="detail-${order.number}">${expanded ? "收起原单" : "查看原单"}</button>
      ${order.undo ? `<button class="text-button" type="button" data-action="undo" data-number="${order.number}" ${busyOrders.has(order.number) ? "disabled" : ""}>撤销上一次标记</button>` : ""}
    </footer>
    <div class="order-detail" id="detail-${order.number}" ${expanded ? "" : "hidden"}>
      ${expanded ? order.lines.map((line) => `<div><span>${escape(line.name)} ×${line.quantity} ${serviceTag(line, showService)}</span><span>${money(lineAmount(line.price, line.quantity))} · 已交 ${line.delivered}${line.unit}</span></div>`).join("") : ""}
    </div>
  </article>`;
}

function renderPickup() {
  const order = orders.find(({ number }) => number === pickup);
  const target = byId("pickup");
  if (!order || activeTab !== "menu") {
    if (target.hasChildNodes()) target.replaceChildren();
    return;
  }
  const outstanding = order.lines.reduce((total, line) => total + line.quantity - line.delivered, 0);
  const packed = packedCount(order.lines);
  target.innerHTML = `<div class="pickup-card">
    <div><span class="pickup-label">取餐号</span><strong>${pickupNumber(order.number)}<small> 号</small></strong></div>
    <div class="pickup-status">${packed ? `<b class="service-tag pack">打包 ${packed} 件</b>` : ""}<span>${outstanding ? `还有 ${outstanding} 件未交付` : "已全部交付"}</span>
    ${outstanding ? '<button type="button" class="secondary" data-action="tab" data-tab="pending">查看补餐</button>' : '<button type="button" class="secondary" data-action="dismiss-pickup">收起</button>'}</div>
  </div>`;
}

function renderHistory() {
  const search = byId("history-search").value.normalize("NFKC").trim();
  const completed = orders.filter((order) => order.completedAt !== null).sort((a, b) => b.number - a.number);
  const matches = search ? completed.filter(({ number }) => pickupNumber(number) === search || String(number) === search) : completed;
  byId("history-orders").innerHTML = matches.length ? `
    <div class="order-list">${matches.slice(0, historyLimit).map(renderOrder).join("")}</div>
    ${matches.length > historyLimit ? '<button type="button" class="secondary more" data-action="history-more">查看更多</button>' : ""}` : `
    <div class="empty-state"><p>${search ? "没找到这个取餐号" : "还没有已交付的订单"}</p></div>`;
}

function renderSales() {
  const today = salesDate(Date.now());
  const day = selectedSalesDate ?? today;
  salesInput.value = day;
  salesInput.max = today;
  const { opened, delivered, dishes } = summarizeSales(orders, day);
  byId("sales-content").innerHTML = `
    <div class="sales-summary">
      <div><span>已开单</span><strong>${opened}</strong><span> 单</span></div>
      <div><span>已交付</span><strong>${delivered}</strong><span> 单</span></div>
    </div>
    <p class="sales-note">已交付单按交齐日期计。菜品销量按下单日期计，含仍在等候的菜。</p>
    ${dishes.length ? `<div class="sales-table"><table>
      <thead><tr><th scope="col">菜品</th><th scope="col">已点数量</th></tr></thead>
      <tbody>${dishes.map((dish) => `<tr><th scope="row">${escape(dish.name)}</th><td>${dish.quantity}</td></tr>`).join("")}</tbody>
    </table></div>` : '<div class="empty-state"><p>这一天还没有下单记录</p></div>'}`;
}

function renderCatalog() {
  const query = byId("catalog-search").value.trim().toLocaleLowerCase("zh-CN");
  const matches = catalog.filter((item) => item.name.toLocaleLowerCase("zh-CN").includes(query));
  byId("catalog-list").innerHTML = matches.length ? matches.map((item) => `
    <article class="catalog-dish">
      <div><h3>${escape(item.name)}</h3><p class="muted">${money(item.price)}／${item.unit ?? "份"} · ${item.inactive ? "已下架" : "上架中"}</p></div>
      <button type="button" class="secondary" data-action="edit-dish" data-id="${item.id}" aria-label="编辑${escape(item.name)}">编辑</button>
    </article>`).join("") : `<div class="empty-state"><p>${query ? "没有找到这道菜" : "还没有菜品"}</p></div>`;
}

function openDishEditor(id) {
  const item = catalog.find((entry) => entry.id === id);
  editingDish = item?.id;
  byId("dish-editor-title").textContent = item ? "编辑菜品" : "新增菜品";
  byId("delete-dish").hidden = !item;
  byId("dish-feedback").textContent = "";
  const fields = dishForm.elements;
  fields.namedItem("dishName").value = item?.name ?? "";
  fields.namedItem("price").value = item?.price ?? "";
  fields.namedItem("unit").value = item?.unit ?? "份";
  fields.namedItem("category").value = item?.category ?? "other";
  fields.namedItem("detail").value = item?.detail ?? "";
  fields.namedItem("waits").checked = Boolean(item?.waits);
  fields.namedItem("active").checked = !item?.inactive;
  dishDialog.showModal();
}

function replaceCatalog(nextCatalog) {
  if (JSON.stringify(nextCatalog) === JSON.stringify(catalog)) return;
  catalog = nextCatalog;
  renderMenu();
  if (activeTab === "catalog") renderCatalog();
}

async function changeCatalog(edit, message) {
  if (changingCatalog) return;
  changingCatalog = true;
  const save = dishForm.querySelector("[type=submit]");
  const remove = byId("delete-dish");
  save.disabled = true;
  remove.disabled = true;
  try {
    replaceCatalog(await editCatalog(edit));
    renderDraft();
    dishDialog.close();
    tell(message);
    notifyOtherTabs();
  } catch {
    byId("dish-feedback").textContent = "菜单没有保存，请重新打开这道菜再试。";
  } finally {
    changingCatalog = false;
    save.disabled = false;
    remove.disabled = false;
  }
}

function renderOrders() {
  const pending = orders.filter((order) => order.completedAt === null).sort((a, b) => a.number - b.number);
  byId("pending-count").textContent = pending.length;
  if (activeTab === "pending") {
    byId("pending").innerHTML = `<div class="section-top"><h2>未交付</h2><span class="muted">${pending.length} 单 · 按下单顺序</span></div>
      ${pending.length ? `<div class="order-list">${pending.map(renderOrder).join("")}</div>` : '<div class="empty-state"><p>目前没有需要补餐的订单</p><button type="button" class="secondary" data-action="tab" data-tab="menu">去点餐</button></div>'}`;
  }
  if (activeTab === "history") renderHistory();
  if (activeTab === "sales") renderSales();
  renderPickup();
}

function showTab(tab) {
  activeTab = tab;
  for (const page of pages) byId(page).hidden = tab !== page;
  if (tab !== "pending") byId("pending").replaceChildren();
  if (tab !== "history") byId("history-orders").replaceChildren();
  byId("checkout").hidden = tab !== "menu" || !draft;
  document.body.classList.toggle("with-checkout", tab === "menu" && Boolean(draft));
  for (const button of document.querySelectorAll("nav [data-tab], #manage-menu")) {
    if (button.dataset.tab === tab) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  renderOrders();
  if (tab === "catalog") renderCatalog();
  window.scrollTo(0, 0);
}

function tell(message, persistent = false) {
  clearTimeout(toastTimer);
  const target = dialog.open ? byId("cart-feedback") : byId("toast");
  target.textContent = message;
  if (message && !persistent) toastTimer = setTimeout(() => { target.textContent = ""; }, 4500);
}

async function refreshCounter() {
  const current = await loadCounter();
  draft = current.draft;
  orders = current.orders;
  replaceCatalog(current.catalog);
  renderDraft();
  renderOrders();
}

function notifyOtherTabs() {
  changes?.postMessage("updated");
}

function replaceOrder(order) {
  orders = orders.filter((entry) => entry.number !== order.number);
  orders.push(order);
}

async function changeDraft(edit) {
  if (!draft || saving) return;
  try {
    const wasEmpty = draft.lines.length === 0;
    draft = await editDraft(draft.id, edit);
    renderDraft();
    if (wasEmpty && draft.lines.length && pickup !== undefined) {
      pickup = undefined;
      renderPickup();
    }
    tell("");
    notifyOtherTabs();
  } catch (error) {
    if (error instanceof StaleStateError) {
      await refreshCounter();
      tell("本单刚在另一个页面更新，请再试一次。");
    } else {
      tell("修改没有保存，请重试。", true);
    }
  }
}

async function finishOrder() {
  if (!draft?.lines.length || saving) return;
  saving = true;
  renderDraft();
  try {
    const saved = await saveDraft(draft.id);
    draft = saved.draft;
    replaceOrder(saved.order);
    pickup = saved.order.number;
    if (dialog.open) dialog.close();
    tell("");
    showTab("menu");
    notifyOtherTabs();
  } catch (error) {
    if (error instanceof StaleStateError) {
      await refreshCounter();
      tell("本单刚在另一个页面更新，请核对后再保存。");
    } else {
      tell("订单没有保存，本单已保留，请重试。", true);
    }
  } finally {
    saving = false;
    renderDraft();
  }
}

async function markOrder(number, action) {
  const order = orders.find((entry) => entry.number === number);
  if (!order || busyOrders.has(number)) return;
  busyOrders.add(number);
  renderOrders();
  try {
    const updated = await writeProgress(number, order.revision, action);
    replaceOrder(updated);
    if (updated.completedAt !== null) tell(`${pickupNumber(number)} 号已交齐`);
    if (action.kind === "undo" && activeTab === "history") showTab("pending");
    notifyOtherTabs();
  } catch (error) {
    if (error instanceof StaleStateError) {
      await refreshCounter();
      tell("出餐进度刚有更新，请核对后再操作。");
    } else {
      tell("出餐进度没有保存，请重试。", true);
    }
  } finally {
    busyOrders.delete(number);
    renderOrders();
  }
}

async function start() {
  try {
    const current = await loadCounter();
    draft = current.draft;
    orders = current.orders;
    catalog = current.catalog;
    renderMenu();
    renderDraft();
    showTab(activeTab);
    renderConnection();
    byId("main").setAttribute("aria-busy", "false");
  } catch {
    byId("main").setAttribute("aria-busy", "false");
    byId("menu").innerHTML = `<div class="empty-state"><p>无法打开本机订单，请用同一个浏览器重试。</p><button type="button" class="secondary" data-action="retry">重新打开</button></div>`;
  }
}

function renderConnection() {
  const connection = byId("connection");
  const state = offlineState === "ready" && !draft ? "preparing" : offlineState;
  connection.dataset.state = state;
  connection.textContent = state === "ready"
    ? navigator.onLine ? "可离线使用" : "离线 · 本机可用"
    : state === "failed" ? "离线未就绪" : "准备离线使用";
}

async function prepareOffline() {
  renderConnection();
  try {
    const registration = await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
    const check = (worker) => {
      if (navigator.serviceWorker.controller) offlineState = "ready";
      else if (worker?.state === "redundant") offlineState = "failed";
      renderConnection();
    };
    const watch = () => {
      const worker = registration.installing ?? registration.waiting ?? registration.active;
      worker?.addEventListener("statechange", () => check(worker));
      check(worker);
    };
    registration.addEventListener("updatefound", watch);
    navigator.serviceWorker.addEventListener("controllerchange", () => check());
    watch();
  } catch {
    offlineState = "failed";
    renderConnection();
  }
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button || button.disabled) return;
  const { action, tab, id, number, kind, amount, service, mode } = button.dataset;
  switch (action) {
    case "tab": showTab(tab); break;
    case "category": category = button.dataset.category; renderCategory(); break;
    case "add": void changeDraft((current, list) => changeQuantity(current, id, 1, list)); break;
    case "minus": void changeDraft((current, list) => changeQuantity(current, id, -1, list)); break;
    case "wait-plus": void changeDraft((current) => changeWaiting(current, id, 1, service)); break;
    case "wait-minus": void changeDraft((current) => changeWaiting(current, id, -1, service)); break;
    case "pack-mode": void changeDraft((current) => selectPackMode(current, mode)); break;
    case "pack-plus": void changeDraft((current) => changePacking(current, id, 1)); break;
    case "pack-minus": void changeDraft((current) => changePacking(current, id, -1)); break;
    case "cart": byId("cart-feedback").textContent = ""; dialog.showModal(); renderCart(); break;
    case "close-cart": dialog.close(); break;
    case "clear":
      if (window.confirm("清空还没保存的这一单？")) void changeDraft((current) => Object.assign(current, newDraft()));
      break;
    case "save": void finishOrder(); break;
    case "dismiss-pickup": pickup = undefined; renderPickup(); break;
    case "progress": void markOrder(Number(number), { kind, id, amount, service }); break;
    case "undo": void markOrder(Number(number), { kind: "undo" }); break;
    case "details":
      if (openDetails.has(Number(number))) openDetails.delete(Number(number));
      else openDetails.add(Number(number));
      renderOrders();
      document.querySelector(`[data-action="details"][data-number="${number}"]`)?.focus({ preventScroll: true });
      break;
    case "history-more": historyLimit += historyPageSize; renderHistory(); break;
    case "sales-today": selectedSalesDate = undefined; renderSales(); break;
    case "create-dish": openDishEditor(); break;
    case "edit-dish": openDishEditor(id); break;
    case "close-dish": if (!changingCatalog) dishDialog.close(); break;
    case "delete-dish": {
      const item = catalog.find((entry) => entry.id === editingDish);
      if (item && window.confirm(`删除「${item.name}」？已保存的订单会保留这道菜。`)) {
        void changeCatalog((list) => {
          const index = list.findIndex((entry) => entry.id === item.id);
          if (index >= 0) list.splice(index, 1);
        }, "菜品已删除");
      }
      break;
    }
    case "retry": void start(); break;
  }
});

dishForm.elements.namedItem("category").innerHTML = categories.map(({ id, name }) => (
  `<option value="${id}">${name}</option>`
)).join("");

dishForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const values = new FormData(dishForm);
  const name = String(values.get("dishName")).trim();
  if (!name) {
    byId("dish-feedback").textContent = "请填写菜名。";
    return;
  }
  const id = editingDish ?? newId();
  const item = {
    id,
    name,
    price: Number(values.get("price")),
    unit: values.get("unit"),
    category: values.get("category"),
    detail: String(values.get("detail")).trim(),
    waits: values.has("waits"),
    inactive: !values.has("active"),
  };
  const updating = Boolean(editingDish);
  void changeCatalog((list) => {
    if (!updating) {
      list.push(item);
      return;
    }
    const index = list.findIndex((entry) => entry.id === id);
    if (index < 0) throw new StaleStateError();
    list[index] = item;
  }, "菜品已保存");
});

salesInput.addEventListener("change", () => {
  selectedSalesDate = salesInput.value || undefined;
  renderSales();
});
byId("catalog-search").addEventListener("input", renderCatalog);

byId("history-search").addEventListener("input", () => {
  historyLimit = historyPageSize;
  renderHistory();
});

changes?.addEventListener("message", () => {
  if (draft) void refreshCounter().catch(() => {});
});

window.addEventListener("online", renderConnection);
window.addEventListener("offline", renderConnection);
void start();
void prepareOffline();
