import assert from "node:assert/strict";
import test from "node:test";
import { changeQuantity, changeWaiting, createOrder, draftTotal, menu, newDraft, orderCounts, pickupNumber, updateOrder } from "../docs/orders.js";

test("the sample menu and the order total", () => {
  assert.equal(menu.length, 7);
  const draft = newDraft();
  for (const id of ["rice", "rice", "fries", "chicken-bites", "chicken-bites"]) changeQuantity(draft, id, 1);
  assert.equal(draftTotal(draft), 51);
  changeQuantity(draft, "rice", -1);
  assert.equal(draftTotal(draft), 48);
  const order = createOrder(draft, 1);
  assert.deepEqual(order.lines.map(orderCounts), [
    { making: 0, collecting: 0 }, { making: 1, collecting: 0 }, { making: 2, collecting: 0 },
  ]);
  assert.equal(order.lines[0].delivered, 1);
  assert.equal(order.completedAt, null);
});

test("a dish can be partially given at the counter", () => {
  const draft = newDraft();
  changeQuantity(draft, "greens", 1);
  changeQuantity(draft, "greens", 1);
  changeWaiting(draft, "greens", 1);
  const [line] = createOrder(draft, 2).lines;
  assert.equal(line.delivered, 1);
  assert.deepEqual(orderCounts(line), { making: 1, collecting: 0 });
  changeQuantity(draft, "greens", -1);
  changeQuantity(draft, "greens", -1);
  assert.deepEqual(draft.lines, []);
});

test("parts move from making to pickup, then history and back on undo", () => {
  const draft = newDraft();
  changeQuantity(draft, "chicken-bites", 1);
  changeQuantity(draft, "chicken-bites", 1);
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
  assert.equal(order.lines[0].price, 3);
  assert.equal(pickupNumber(1), "001");
  assert.equal(pickupNumber(1000), "1000");
});
