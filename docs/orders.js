export const categories = [
  { id: "staple", name: "主食" },
  { id: "sides", name: "小菜饮品" },
  { id: "made-to-order", name: "现做" },
];

export const menu = [
  { id: "rice", name: "白米饭", category: "staple", price: 3 },
  { id: "tomato-noodles", name: "番茄面", category: "staple", price: 18, unit: "碗" },
  { id: "greens", name: "清炒时蔬", category: "sides", price: 14 },
  { id: "braised-egg", name: "卤蛋", category: "sides", price: 4, unit: "个" },
  { id: "lemon-tea", name: "柠檬茶", category: "sides", price: 8, unit: "杯" },
  { id: "fries", name: "薯条", category: "made-to-order", price: 11, waits: true },
  { id: "chicken-bites", name: "炸鸡块", category: "made-to-order", price: 17, waits: true },
];

export const menuById = new Map(menu.map((item) => [item.id, item]));

export function newDraft() {
  return { id: crypto.randomUUID(), lines: [] };
}

export function changeQuantity(draft, id, delta) {
  const item = menuById.get(id);
  if (!item || ![1, -1].includes(delta)) return;

  const line = draft.lines.find((entry) => entry.id === id);
  if (!line) {
    if (delta === 1) draft.lines.push({ id, quantity: 1, waiting: Number(Boolean(item.waits)) });
    return;
  }

  line.quantity += delta;
  if (line.quantity === 0) {
    draft.lines = draft.lines.filter((entry) => entry.id !== id);
    return;
  }
  line.waiting = Math.max(0, Math.min(line.quantity, line.waiting + (item.waits ? delta : 0)));
}

export function changeWaiting(draft, id, delta) {
  const line = draft.lines.find((entry) => entry.id === id);
  if (!line || ![1, -1].includes(delta)) return;
  line.waiting = Math.max(0, Math.min(line.quantity, line.waiting + delta));
}

export function draftTotal(draft) {
  return draft.lines.reduce((total, line) => total + menuById.get(line.id).price * line.quantity, 0);
}

export function orderCounts(line) {
  return { making: line.quantity - line.ready, collecting: line.ready - line.delivered };
}

export function createOrder(draft, number, now = Date.now()) {
  const lines = draft.lines.map(({ id, quantity, waiting }) => {
    const { name, price, unit } = menuById.get(id);
    const given = quantity - waiting;
    return { id, name, price, unit: unit ?? "份", quantity, ready: given, delivered: given };
  });
  return {
    number,
    draftId: draft.id,
    createdAt: now,
    completedAt: lines.every((line) => line.quantity === line.delivered) ? now : null,
    total: draftTotal(draft),
    lines,
    revision: 0,
    undo: null,
  };
}

export function updateOrder(order, action, now = Date.now()) {
  if (action.kind === "undo") {
    if (!order.undo) return false;
    const line = order.lines.find((entry) => entry.id === order.undo.id);
    line.ready = order.undo.ready;
    line.delivered = order.undo.delivered;
    order.undo = null;
  } else {
    const line = order.lines.find((entry) => entry.id === action.id);
    if (!line || !["ready", "deliver"].includes(action.kind)) return false;
    const { making, collecting } = orderCounts(line);
    const available = action.kind === "ready" ? making : collecting;
    if (available < 1) return false;
    const amount = action.amount === "all" ? available : 1;
    order.undo = { id: line.id, ready: line.ready, delivered: line.delivered };
    if (action.kind === "ready") line.ready += amount;
    else line.delivered += amount;
  }

  order.completedAt = order.lines.every((line) => line.quantity === line.delivered) ? now : null;
  order.revision += 1;
  return true;
}

export function pickupNumber(number) {
  return String(number).padStart(3, "0");
}
