import assert from "node:assert/strict";
import test from "node:test";
import { changePacking, changeQuantity, changeWaiting, createOrder, draftParts, draftTotal, menu, newDraft, orderCounts, pickupNumber, selectPackMode, summarizeSales, updateOrder } from "../docs/orders.js";

test("the included menu and the order total", () => {
  assert.equal(menu.length, 16);
  const draft = newDraft();
  for (const id of ["congee", "congee", "lotus", "spring-roll", "spring-roll"]) changeQuantity(draft, id, 1);
  assert.equal(draftTotal(draft), 65);
  changeQuantity(draft, "congee", -1);
  assert.equal(draftTotal(draft), 56);
  const order = createOrder(draft, 1);
  assert.deepEqual(order.lines.map(orderCounts), [
    { making: 0, collecting: 0 }, { making: 1, collecting: 0 }, { making: 2, collecting: 0 },
  ]);
  assert.equal(order.lines[0].delivered, 1);
  assert.equal(order.completedAt, null);
});

test("a dish can be partially given at the counter", () => {
  const draft = newDraft();
  changeQuantity(draft, "chicken-feet", 1);
  changeQuantity(draft, "chicken-feet", 1);
  changeWaiting(draft, "chicken-feet", 1);
  const [line] = createOrder(draft, 2).lines;
  assert.equal(line.delivered, 1);
  assert.deepEqual(orderCounts(line), { making: 1, collecting: 0 });
  changeQuantity(draft, "chicken-feet", -1);
  changeQuantity(draft, "chicken-feet", -1);
  assert.deepEqual(draft.lines, []);
});

test("parts move from making to pickup, then history and back on undo", () => {
  const draft = newDraft();
  changeQuantity(draft, "spring-roll", 1);
  changeQuantity(draft, "spring-roll", 1);
  const order = createOrder(draft, 3);
  const [line] = order.lines;
  const step = (kind, amount = "one") => updateOrder(order, { kind, amount, id: line.id }, 1234);
  assert.equal(step("deliver"), false);
  assert.equal(step("ready"), true);
  assert.deepEqual(orderCounts(line), { making: 1, collecting: 1 });
  assert.equal(step("deliver"), true);
  assert.deepEqual(orderCounts(line), { making: 1, collecting: 0 });
  assert.equal(step("ready", "all"), true);
  assert.equal(step("deliver", "all"), true);
  assert.equal(order.completedAt, 1234);
  assert.equal(step("undo"), true);
  assert.equal(order.completedAt, null);
  assert.deepEqual(orderCounts(line), { making: 0, collecting: 1 });
  assert.equal(step("undo"), false);
});

test("instant service is recorded in history with the original price and number", () => {
  const draft = newDraft();
  changeQuantity(draft, "rice", 1);
  const order = createOrder(draft, 999, new Date(2025, 4, 3, 23, 59).getTime());
  assert.equal(order.completedAt, order.createdAt);
  assert.equal(order.lines[0].price, 2);
  assert.equal(pickupNumber(1), "001");
  assert.equal(pickupNumber(1000), "1000");
});

test("packing a single serving preserves price and independent pickup status", () => {
  const draft = newDraft();
  changeQuantity(draft, "spring-roll", 1);
  changeQuantity(draft, "spring-roll", 1);
  selectPackMode(draft, "mixed");
  changePacking(draft, "spring-roll", 1);
  assert.equal(draftTotal(draft), 32);
  const order = createOrder(draft, 1);
  assert.deepEqual(order.lines.map(({ service, quantity }) => [service, quantity]), [["dine", 1], ["pack", 1]]);
  const [dine, pack] = order.lines;
  assert.equal(updateOrder(order, { kind: "ready", id: pack.id, service: "pack" }), true);
  assert.equal(dine.ready, 0);
  assert.equal(pack.ready, 1);
  assert.equal(updateOrder(order, { kind: "deliver", id: pack.id, service: "pack" }), true);
  assert.equal(pack.delivered, 1);
  assert.equal(dine.delivered, 0);
  updateOrder(order, { kind: "undo" });
  assert.equal(pack.delivered, 0);
  assert.equal(pack.ready, 1);
});

test("whole-order packing defaults new servings and converts older drafts without changing waiting counts", () => {
  const draft = { id: "old-draft", lines: [{ id: "lotus", quantity: 2, waiting: 1 }] };
  selectPackMode(draft, "pack");
  changeQuantity(draft, "rice", 1);
  assert.deepEqual(draftParts(draft.lines[0]), [{ service: "pack", quantity: 2, waiting: 1 }]);
  assert.deepEqual(draftParts(draft.lines[1]), [{ service: "pack", quantity: 1, waiting: 0 }]);
  changeWaiting(draft, "rice", 1, "pack");
  selectPackMode(draft, "dine");
  assert.equal(draftTotal(draft), 32);
  assert.deepEqual(draftParts(draft.lines[1]), [{ service: "dine", quantity: 1, waiting: 1 }]);
});

test("older saved orders and undo data still use the original dine-in line", () => {
  const order = {
    lines: [{ id: "lotus", quantity: 1, ready: 1, delivered: 1 }],
    undo: { id: "lotus", ready: 1, delivered: 0 },
    revision: 1,
    completedAt: 1,
  };
  assert.equal(updateOrder(order, { kind: "undo" }), true);
  assert.equal(order.lines[0].delivered, 0);
  assert.equal(updateOrder(order, { kind: "deliver", id: "lotus", service: "dine" }), true);
  assert.equal(order.lines[0].delivered, 1);
});

test("edits affect new selections while existing drafts and saved orders keep their price", () => {
  const dish = { id: "new-dish", name: "新菜", price: 12.19, unit: "碗", waits: true };
  const catalog = [dish];
  const draft = newDraft();
  changeQuantity(draft, dish.id, 1, catalog);
  changeQuantity(draft, dish.id, 1, catalog);
  dish.price = 15.35;
  assert.equal(draftTotal(draft), 24.38);
  const order = createOrder(draft, 1);
  assert.equal(order.lines[0].price, 12.19);
  changeQuantity(draft, dish.id, -1, []);
  assert.equal(draftTotal(draft), 12.19);
  const next = newDraft();
  changeQuantity(next, dish.id, 1, catalog);
  assert.equal(draftTotal(next), 15.35);
  assert.equal(order.total, 24.38);
});

test("sales combine packing and dine-in, and count delivery on the local completion date", () => {
  const draft = newDraft();
  changeQuantity(draft, "lotus", 1);
  changeQuantity(draft, "lotus", 1);
  selectPackMode(draft, "mixed");
  changePacking(draft, "lotus", 1);
  const order = createOrder(draft, 1, new Date(2025, 4, 3, 23, 55).getTime());
  const finished = new Date(2025, 4, 4, 0, 2).getTime();
  assert.deepEqual(summarizeSales([order], "2025-05-03"), {
    opened: 1, delivered: 0, dishes: [{ name: "椒盐藕盒", quantity: 2 }],
  });
  for (const service of ["pack", "dine"]) {
    updateOrder(order, { kind: "ready", id: "lotus", service }, finished);
    updateOrder(order, { kind: "deliver", id: "lotus", service }, finished);
  }
  assert.deepEqual(summarizeSales([order], "2025-05-04"), { opened: 0, delivered: 1, dishes: [] });
  updateOrder(order, { kind: "undo" }, finished);
  assert.equal(summarizeSales([order], "2025-05-04").delivered, 0);
});
