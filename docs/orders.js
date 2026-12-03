export const categories = [
  { id: "staple", name: "主食" },
  { id: "sides", name: "小菜饮品" },
  { id: "made-to-order", name: "现做" },
  { id: "other", name: "其他" },
];

export const menu = [
  { id: "congee", name: "苏式桂花糖粥", category: "staple", price: 9 },
  { id: "gorgon", name: "糖水鸡头米", detail: "60 克", category: "staple", price: 24 },
  { id: "red-bean", name: "赤豆糊圆子", category: "staple", price: 9 },
  { id: "taro", name: "桂花酒酿芋圆", category: "staple", price: 13 },
  { id: "mung-bean", name: "苏式冰镇绿豆汤", unit: "杯", category: "staple", price: 12 },
  { id: "rice", name: "米饭", category: "staple", price: 2 },
  { id: "chicken-feet", name: "卤鸡爪", category: "sides", price: 15 },
  { id: "duck-intestine", name: "藤椒鸭板肠", category: "sides", price: 18 },
  { id: "tofu", name: "卤汁豆腐丝", category: "sides", price: 10 },
  { id: "pork-trotter", name: "老卤猪蹄", category: "sides", price: 20 },
  { id: "beef", name: "香辣牛杂", category: "sides", price: 28 },
  { id: "bamboo", name: "红油笋片", category: "sides", price: 12 },
  { id: "duck-wing", name: "麻辣鸭中翅", category: "sides", price: 12 },
  { id: "duck-collar", name: "秘制鸭锁骨", category: "sides", price: 19 },
  { id: "lotus", name: "椒盐藕盒", category: "made-to-order", price: 15, waits: true },
  { id: "spring-roll", name: "手打春卷", category: "made-to-order", price: 16, waits: true },
];

export const menuById = new Map(menu.map((item) => [item.id, item]));

export function newId() {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, "0")).join("");
}

export function newDraft() {
  return { id: newId(), lines: [], packMode: "dine" };
}

export function lineItem(line) {
  return line.item ?? menuById.get(line.id);
}

export function lineAmount(price, quantity) {
  return Math.round(price * 100) * quantity / 100;
}

export function draftParts(line) {
  // Older drafts stored a single dine-in quantity and waiting count.
  return line.parts ?? [{ service: "dine", quantity: line.quantity, waiting: line.waiting }];
}

export function draftQuantity(line) {
  return draftParts(line).reduce((total, part) => total + part.quantity, 0);
}

function group(parts, service) {
  let part = parts.find((entry) => entry.service === service);
  if (!part) {
    part = { service, quantity: 0, waiting: 0 };
    parts.push(part);
  }
  return part;
}

function trimParts(line) {
  line.parts = line.parts.filter((part) => part.quantity > 0);
}

export function changeQuantity(draft, id, delta, catalog = menu) {
  if (![1, -1].includes(delta)) return;
  let line = draft.lines.find((entry) => entry.id === id);
  if (!line) {
    if (delta === -1) return;
    const item = catalog.find((entry) => entry.id === id && !entry.inactive);
    if (!item) return;
    line = { id, item: { ...item }, parts: [] };
    draft.lines.push(line);
  }

  const item = lineItem(line);
  line.parts = draftParts(line);
  const service = draft.packMode === "pack" ? "pack" : "dine";
  const part = delta === 1 ? group(line.parts, service)
    : line.parts.find((entry) => entry.service === service) ?? line.parts[0];
  part.quantity += delta;
  part.waiting = Math.max(0, Math.min(part.quantity, part.waiting + (item.waits ? delta : 0)));
  trimParts(line);
  if (!line.parts.length) draft.lines = draft.lines.filter((entry) => entry.id !== id);
}

export function changeWaiting(draft, id, delta, service = "dine") {
  const line = draft.lines.find((entry) => entry.id === id);
  if (!line || ![1, -1].includes(delta)) return;
  line.parts = draftParts(line);
  const part = line.parts.find((entry) => entry.service === service);
  if (part) part.waiting = Math.max(0, Math.min(part.quantity, part.waiting + delta));
}

export function selectPackMode(draft, mode) {
  draft.packMode = mode;
  if (mode === "mixed") return;
  for (const line of draft.lines) {
    line.parts = [{
      service: mode,
      quantity: draftQuantity(line),
      waiting: draftParts(line).reduce((total, part) => total + part.waiting, 0),
    }];
  }
}

export function changePacking(draft, id, delta) {
  const line = draft.lines.find((entry) => entry.id === id);
  if (!line || draft.packMode !== "mixed" || ![1, -1].includes(delta)) return;
  line.parts = draftParts(line);
  const destination = delta === 1 ? "pack" : "dine";
  const source = line.parts.find((part) => part.service !== destination);
  if (!source?.quantity) return;
  const target = group(line.parts, destination);
  const waiting = source.waiting > 0 ? 1 : 0;
  source.quantity -= 1;
  source.waiting -= waiting;
  target.quantity += 1;
  target.waiting += waiting;
  trimParts(line);
}

export function draftTotal(draft) {
  const cents = draft.lines.reduce((total, line) => (
    total + Math.round(lineItem(line).price * 100) * draftQuantity(line)
  ), 0);
  return cents / 100;
}

export function orderCounts(line) {
  return { making: line.quantity - line.ready, collecting: line.ready - line.delivered };
}

export function createOrder(draft, number, now = Date.now()) {
  const lines = draft.lines.flatMap((line) => {
    const { name, price, unit } = lineItem(line);
    return draftParts(line).map(({ service, quantity, waiting }) => {
      const given = quantity - waiting;
      return { id: line.id, service, name, price, unit: unit ?? "份", quantity, ready: given, delivered: given };
    });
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
  const findLine = ({ id, service = "dine" }) => order.lines.find((entry) => (
    entry.id === id && (entry.service ?? "dine") === service
  ));
  if (action.kind === "undo") {
    if (!order.undo) return false;
    const line = findLine(order.undo);
    line.ready = order.undo.ready;
    line.delivered = order.undo.delivered;
    order.undo = null;
  } else {
    const line = findLine(action);
    if (!line || !["ready", "deliver"].includes(action.kind)) return false;
    const { making, collecting } = orderCounts(line);
    const available = action.kind === "ready" ? making : collecting;
    if (available < 1) return false;
    const amount = action.amount === "all" ? available : 1;
    order.undo = { id: line.id, service: line.service, ready: line.ready, delivered: line.delivered };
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

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit",
});

export function salesDate(timestamp) {
  const values = Object.fromEntries(dayFormat.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function summarizeSales(orders, day) {
  let opened = 0;
  let delivered = 0;
  const dishes = new Map();
  for (const order of orders) {
    if (order.completedAt != null && salesDate(order.completedAt) === day) delivered += 1;
    if (salesDate(order.createdAt) !== day) continue;

    opened += 1;
    for (const line of order.lines) {
      const quantity = (dishes.get(line.id)?.quantity ?? 0) + line.quantity;
      dishes.set(line.id, { name: line.name, quantity });
    }
  }
  return {
    opened,
    delivered,
    dishes: [...dishes.values()].sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, "zh-CN")),
  };
}
