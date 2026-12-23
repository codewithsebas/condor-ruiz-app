import { describe, expect, it } from "vitest";
import { cop } from "@/lib/format";
import { chargeText, cleanMeal, cleanMenuItem, invalidMenuItem, mealDay, mealDishes, mealPerson, mealPicks, mealText, pickText } from "@/lib/meals";

describe("desayuno de una reserva", () => {
  it("acepta cualquier número de personas de 1 a 99 y una hora real; null lo quita", () => {
    expect(cleanMeal({ people: 5, time: "07:30", otro: 1 })).toEqual({ people: 5, time: "07:30" });
    expect(cleanMeal(null)).toBeNull();
    for (const bad of [
      undefined,
      {},
      { people: 0, time: "08:00" },
      { people: 100, time: "08:00" },
      { people: 1.5, time: "08:00" },
      { people: 2, time: "24:00" },
      { people: 2, time: "" },
    ])
      expect(cleanMeal(bad)).toBeUndefined();
  });
  it("se lee con personas y hora", () => {
    expect(mealText({ people: 1, time: "08:00" })).toBe("1 persona · 8:00 a. m.");
  });
});

describe("lo que pide cada persona", () => {
  const item = (name: string, price = 0, qty = 1) => ({ id: name, name, price, qty });
  const pick = (items: ReturnType<typeof item>[], note = "", who = "") => ({ who, items, note });
  it("puede ser más de una cosa, y se guarda en orden y limpio", () => {
    const items = [
      { id: "x", name: "Huevos  al gusto", price: 12000, otro: 1 },
      { name: "Café", price: 3000, qty: 3 },
    ];
    expect(cleanMeal({ people: 2, time: "08:00", picks: [{ who: " Ana ", items, note: " sin sal " }, {}] })).toEqual({
      people: 2,
      time: "08:00",
      picks: [
        {
          who: "Ana",
          items: [
            { id: "x", name: "Huevos al gusto", price: 12000, qty: 1 },
            { id: null, name: "Café", price: 3000, qty: 3 },
          ],
          note: "sin sal",
        },
        pick([]),
      ],
    });
  });
  it("lee los primeros pedidos, de un solo plato y sin precio", () => {
    const old = { people: 1, time: "08:00", picks: [{ who: "Ana", itemId: "x", dish: "Pan", note: "" }] } as never;
    expect(mealPicks(old)).toEqual([{ who: "Ana", items: [{ id: "x", name: "Pan", price: 0, qty: 1 }], note: "" }]);
    expect(mealDishes(old)).toBe("1 Pan");
    expect(mealDay(old)).toBe(0);
  });
  it("si nadie eligió, no queda lista", () => {
    expect(cleanMeal({ people: 2, time: "08:00", picks: [pick([], "", "Ana"), pick([])] })).toEqual({ people: 2, time: "08:00" });
  });
  it("rechaza más pedidos que personas, textos largos y precios que no son pesos", () => {
    for (const picks of [
      [pick([item("A")]), pick([item("B")])],
      [pick([item("A".repeat(61))])],
      [pick([item("")])],
      [pick([item("A")], "n".repeat(121))],
      [pick([item("A", -1)])],
      [pick([item("A", 1.5)])],
      [pick([item("A", "3000" as never)])],
      ...[0, 1.5, 100, "2" as never].map((qty) => [pick([item("A", 0, qty)])]),
      "A",
    ])
      expect(cleanMeal({ people: 1, time: "08:00", picks })).toBeUndefined();
  });
  it("resume lo que hay que preparar; sin elegir son las personas que no han pedido nada", () => {
    const picks = [pick([item("Huevos"), item("Café")]), pick([item("Calentado")]), pick([item("Huevos")]), pick([], "llega tarde")];
    expect(mealDishes({ people: 4, time: "08:00", picks })).toBe("2 Huevos · 1 Café · 1 Calentado · 1 sin elegir");
    expect(mealDishes({ people: 4, time: "08:00" })).toBe("");
  });
  it("cuenta varios de lo mismo", () => {
    const p = pick([item("Pan", 2000, 3), item("Café", 3000)]);
    const meal = { people: 2, time: "08:00", picks: [p, pick([item("Pan", 2000)])] };
    expect(pickText(p)).toBe("3 Pan, Café");
    expect(mealDishes(meal)).toBe("4 Pan · 1 Café");
    expect(mealDay(meal)).toBe(11000);
  });
  it("suma cuánto cobrar por día y por la estadía", () => {
    const day = mealDay({ people: 2, time: "08:00", picks: [pick([item("Huevos", 12000), item("Café", 3000)]), pick([item("Pan")])] });
    expect(day).toBe(15000);
    expect(chargeText(day, 1)).toBe(cop(15000));
    expect(chargeText(day, 3)).toBe(`${cop(15000)} por día · 3 noches: ${cop(45000)}`);
    expect(chargeText(0, 3)).toBe("");
  });
  it("las personas son el titular y sus acompañantes; en un grupo no se sabe quién va en cada cabaña", () => {
    const r = { guest: { fullName: "Ana" }, companions: [{ fullName: "Luis" }] as never };
    expect([0, 1, 2].map((i) => mealPerson(r, i))).toEqual(["Ana", "Luis", ""]);
    expect(mealPerson({ ...r, groupCode: "ECR-1" }, 0)).toBe("");
  });
});

describe("platos del menú", () => {
  it("exige nombre y un precio en pesos", () => {
    expect(invalidMenuItem(cleanMenuItem({ name: " Calentado " }))).toEqual({});
    expect(Object.keys(invalidMenuItem(cleanMenuItem({ name: " " })))).toEqual(["name"]);
    for (const price of [-1, 1.5, "x", 20_000_001]) expect(Object.keys(invalidMenuItem(cleanMenuItem({ name: "Pan", price })))).toEqual(["price"]);
    expect(cleanMenuItem({ name: "Pan" }).price).toBe(0);
    expect(Object.keys(invalidMenuItem(cleanMenuItem({ name: "x".repeat(61), description: "x".repeat(201) })))).toEqual(["name", "description"]);
  });
});
