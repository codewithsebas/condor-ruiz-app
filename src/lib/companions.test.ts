import { describe, expect, it } from "vitest";
import { cleanCompanions, companionKey, joinName, nameParts, validateCompanions, validateStayCompletion } from "@/lib/booking";
import type { Companion } from "@/lib/types";

const c = (p: Partial<Companion> = {}): Companion => ({ fullName: "Ana Pérez", docType: "TI", docNumber: "1012345678", phone: "", email: "", city: "", ...p });

describe("validateCompanions", () => {
  it("acepta sin lista y una lista vacía", () => {
    expect(validateCompanions(undefined, 2)).toEqual({});
    expect(validateCompanions([], 1)).toEqual({});
  });

  it("exige nombre, tipo y número de documento; lo demás es opcional", () => {
    expect(validateCompanions([c()], 2)).toEqual({});
    expect(validateCompanions([c({ fullName: "A", docNumber: "12" })], 2)).toEqual({
      "companions.0.fullName": "Escribe el nombre completo.",
      "companions.0.docNumber": "Entre 5 y 15 letras o números, sin puntos ni espacios.",
    });
    expect(validateCompanions([c({ docType: "SD" as Companion["docType"] })], 2)).toHaveProperty("companions.0.docType");
  });

  it("valida el contacto solo si viene", () => {
    expect(validateCompanions([c({ phone: "300 123 4567", email: "ana@x.co" })], 2)).toEqual({});
    expect(validateCompanions([c({ phone: "12", email: "ana@" })], 2)).toEqual({
      "companions.0.phone": "Escribe un celular válido.",
      "companions.0.email": "Escribe un correo válido.",
    });
  });

  it("caben las personas de la reserva menos el titular", () => {
    expect(validateCompanions([c(), c()], 3)).toEqual({});
    expect(validateCompanions([c(), c()], 2)).toHaveProperty("companions");
    expect(validateCompanions([c()], 1)).toHaveProperty("companions");
  });
});

describe("cleanCompanions", () => {
  it("quita espacios, pone el documento en mayúsculas y normaliza el celular", () => {
    expect(cleanCompanions([c({ fullName: "  Ana  ", docType: "Pasaporte", docNumber: " ab123 ", phone: "3001234567", email: " a@x.co " })])).toEqual([
      { fullName: "Ana", docType: "Pasaporte", docNumber: "AB123", phone: "+573001234567", email: "a@x.co", city: "" },
    ]);
    expect(cleanCompanions(undefined)).toEqual([]);
  });
});

describe("validateStayCompletion con acompañantes", () => {
  const base = {
    stayId: "x",
    guest: { fullName: "Juan Gómez", docType: "SD" as const, docNumber: "", email: "", phone: "3001234567", city: "" },
    adults: 2,
    children: 1,
    total: 300000,
  };
  it("acepta hasta las personas de la reserva menos el titular", () => {
    expect(validateStayCompletion({ ...base, companions: [c(), c()] }, { maxPersonas: 4 })).toEqual({});
  });
  it("rechaza más acompañantes de los que caben y datos incompletos", () => {
    expect(validateStayCompletion({ ...base, companions: [c(), c(), c()] }, { maxPersonas: 4 })).toHaveProperty("companions");
    expect(validateStayCompletion({ ...base, companions: [c({ docNumber: "12" })] }, { maxPersonas: 4 })).toHaveProperty(["companions.0.docNumber"]);
  });
});

describe("nombre del acompañante por partes", () => {
  const base = { docType: "CC" as const, docNumber: "1234567", phone: "", email: "", city: "" };

  it("exige primer nombre y primer apellido; el segundo de cada uno es opcional", () => {
    const ok = { ...base, fullName: "", firstName: "Ana", middleName: "", lastName: "Pérez", secondLastName: "" };
    expect(validateCompanions([ok], 2)).toEqual({});
    expect(validateCompanions([{ ...ok, firstName: " " }], 2)).toEqual({ "companions.0.firstName": "Escribe el primer nombre." });
    expect(validateCompanions([{ ...ok, lastName: "" }], 2)).toEqual({ "companions.0.lastName": "Escribe el primer apellido." });
    expect(validateCompanions([{ ...ok, middleName: "M4ría" }], 2)).toEqual({ "companions.0.middleName": "Solo letras, sin números." });
  });

  it("arma el nombre completo con las partes al guardar", () => {
    const [c] = cleanCompanions([{ ...base, fullName: "", firstName: " María ", middleName: "José", lastName: "de la Cruz", secondLastName: "Ruiz" }]);
    expect(c).toMatchObject({ fullName: "María José de la Cruz Ruiz", firstName: "María", lastName: "de la Cruz", secondLastName: "Ruiz" });
  });

  it("reparte el nombre de los acompañantes registrados antes", () => {
    expect(nameParts({ fullName: "Carlos Gómez" })).toEqual({ firstName: "Carlos", middleName: "", lastName: "Gómez", secondLastName: "" });
    expect(nameParts({ fullName: "Carlos Gómez Ruiz" })).toEqual({ firstName: "Carlos", middleName: "", lastName: "Gómez", secondLastName: "Ruiz" });
    expect(nameParts({ fullName: "Juan Carlos Gómez Ruiz" })).toEqual({ firstName: "Juan", middleName: "Carlos", lastName: "Gómez", secondLastName: "Ruiz" });
    expect(joinName(nameParts({ fullName: "Juan  Carlos Gómez Ruiz" }))).toBe("Juan Carlos Gómez Ruiz");
  });
});

describe("documento del acompañante, opcional", () => {
  it("se puede guardar sin documento; si viene, debe ser válido", () => {
    const sin = {
      fullName: "",
      firstName: "Ana",
      middleName: "",
      lastName: "Pérez",
      secondLastName: "",
      docType: "CC" as const,
      docNumber: "",
      phone: "",
      email: "",
      city: "",
    };
    expect(validateCompanions([sin], 2)).toEqual({});
    expect(validateCompanions([{ ...sin, docNumber: "12" }], 2)).toEqual({
      "companions.0.docNumber": "Entre 5 y 15 letras o números, sin puntos ni espacios.",
    });
  });

  it("sin documento, se le reconoce por el nombre", () => {
    expect(companionKey({ docType: "CC", docNumber: " 1234567 " })).toBe("CC:1234567");
    expect(companionKey({ docType: "CC", docNumber: "", fullName: "Ana  Pérez" })).toBe("nombre:ana pérez");
    expect(companionKey({ docType: "TI", docNumber: "", firstName: "Ana", lastName: "Pérez" })).toBe("nombre:ana pérez");
  });
});
