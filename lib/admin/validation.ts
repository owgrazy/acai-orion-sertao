export class AdminValidationError extends Error {}

export const PRODUCT_TYPES = [
  "size",
  "acai_type",
  "sorvete_flavor",
  "milkshake",
  "extra",
  "bebida",
  "outro",
  "combo",
] as const;

export const EXTRA_CATEGORIES = [
  "toppings",
  "cremes",
  "coberturas",
  "caldas",
  "frutas",
] as const;

export const ORDER_STATUSES = [
  "novo",
  "confirmado",
  "preparando",
  "pronto",
  "saiu_para_entrega",
  "entregue",
  "encerrado_automaticamente",
  "cancelado",
] as const;

type ProductType = (typeof PRODUCT_TYPES)[number];
type OrderStatus = (typeof ORDER_STATUSES)[number];

type UnknownRecord = Record<string, unknown>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function record(value: unknown): UnknownRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AdminValidationError("Dados inválidos.");
  }

  return value as UnknownRecord;
}

function onlyKeys(value: UnknownRecord, allowed: readonly string[]) {
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new AdminValidationError("O payload contém campos não permitidos.");
  }
}

function requiredName(value: unknown) {
  if (typeof value !== "string") {
    throw new AdminValidationError("O nome é obrigatório.");
  }

  const normalized = value.trim();
  if (normalized.length < 2 || normalized.length > 120) {
    throw new AdminValidationError("O nome deve ter entre 2 e 120 caracteres.");
  }

  return normalized;
}

function nullableText(value: unknown, maxLength: number) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || value.length > maxLength) {
    throw new AdminValidationError("Texto inválido.");
  }

  return value.trim() || null;
}

function finiteNumber(value: unknown, field: string, nullable = false) {
  if (nullable && value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new AdminValidationError(`${field} deve ser um número válido.`);
  }

  return value;
}

function nonNegativeNumber(value: unknown, field: string, nullable = false) {
  const parsed = finiteNumber(value, field, nullable);
  if (parsed !== null && parsed < 0) {
    throw new AdminValidationError(`${field} não pode ser negativo.`);
  }

  return parsed;
}

function integer(value: unknown, field: string, nullable = false) {
  const parsed = nonNegativeNumber(value, field, nullable);
  if (parsed !== null && !Number.isInteger(parsed)) {
    throw new AdminValidationError(`${field} deve ser um número inteiro.`);
  }

  return parsed;
}

function booleanValue(value: unknown, field: string) {
  if (typeof value !== "boolean") {
    throw new AdminValidationError(`${field} deve ser verdadeiro ou falso.`);
  }

  return value;
}

function oneOf<T extends readonly string[]>(value: unknown, values: T, field: string): T[number] {
  if (typeof value !== "string" || !values.includes(value)) {
    throw new AdminValidationError(`${field} inválido.`);
  }

  return value as T[number];
}

export function parseUuid(value: unknown, field = "ID") {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new AdminValidationError(`${field} inválido.`);
  }

  return value;
}

export function parseCreateProductInput(input: unknown) {
  const value = record(input);
  onlyKeys(value, [
    "type",
    "name",
    "description",
    "category",
    "category_id",
    "price",
    "size_ml",
    "extras_limit",
    "sort_order",
    "is_available",
  ]);

  const type = oneOf(value.type, PRODUCT_TYPES, "Tipo de produto") as ProductType;
  const category = nullableText(value.category, 80);
  const categoryId =
    value.category_id === undefined || value.category_id === null || value.category_id === ""
      ? null
      : parseUuid(value.category_id, "Categoria");

  const result = {
    type,
    name: requiredName(value.name),
    description: nullableText(value.description, 1000),
    category,
    price: nonNegativeNumber(value.price, "Preço", true),
    size_ml: integer(value.size_ml, "Tamanho", true),
    extras_limit: integer(value.extras_limit, "Limite de adicionais", true),
    sort_order: integer(value.sort_order, "Ordem de exibição"),
    is_available: booleanValue(value.is_available, "Disponibilidade"),
    image_url: null,
  } as Record<string, unknown>;
  if ("category_id" in value) result.category_id = categoryId;
  return result;
}

export function parseProductUpdateInput(id: unknown, input: unknown) {
  const value = record(input);
  const allowed = [
    "name",
    "description",
    "category",
    "category_id",
    "price",
    "size_ml",
    "extras_limit",
    "sort_order",
    "is_available",
  ] as const;

  onlyKeys(value, allowed);
  if (Object.keys(value).length === 0) {
    throw new AdminValidationError("Nenhum campo foi informado.");
  }

  const patch: UnknownRecord = {};
  if ("name" in value) patch.name = requiredName(value.name);
  if ("description" in value) patch.description = nullableText(value.description, 1000);
  if ("category" in value) {
    patch.category = nullableText(value.category, 80);
  }
  if ("category_id" in value) {
    patch.category_id =
      value.category_id === null || value.category_id === ""
        ? null
        : parseUuid(value.category_id, "Categoria");
  }
  if ("price" in value) patch.price = nonNegativeNumber(value.price, "Preço", true);
  if ("size_ml" in value) patch.size_ml = integer(value.size_ml, "Tamanho", true);
  if ("extras_limit" in value) {
    patch.extras_limit = integer(value.extras_limit, "Limite de adicionais", true);
  }
  if ("sort_order" in value) patch.sort_order = integer(value.sort_order, "Ordem de exibição");
  if ("is_available" in value) {
    patch.is_available = booleanValue(value.is_available, "Disponibilidade");
  }

  return { id: parseUuid(id, "Produto"), patch };
}

export function parseCreateDeliveryAreaInput(input: unknown) {
  const value = record(input);
  onlyKeys(value, ["name", "fee", "is_active", "sort_order"]);

  return {
    name: requiredName(value.name),
    fee: nonNegativeNumber(value.fee, "Taxa"),
    is_active: booleanValue(value.is_active, "Status"),
    sort_order: integer(value.sort_order, "Ordem de exibição"),
  };
}

export function parseDeliveryAreaUpdateInput(id: unknown, input: unknown) {
  const value = record(input);
  const allowed = ["name", "fee", "is_active", "sort_order"] as const;
  onlyKeys(value, allowed);
  if (Object.keys(value).length === 0) {
    throw new AdminValidationError("Nenhum campo foi informado.");
  }

  const patch: UnknownRecord = {};
  if ("name" in value) patch.name = requiredName(value.name);
  if ("fee" in value) patch.fee = nonNegativeNumber(value.fee, "Taxa");
  if ("is_active" in value) patch.is_active = booleanValue(value.is_active, "Status");
  if ("sort_order" in value) patch.sort_order = integer(value.sort_order, "Ordem de exibição");

  return { id: parseUuid(id, "Área de delivery"), patch };
}

export function parseStoreSettingsInput(input: unknown) {
  const value = record(input);
  onlyKeys(value, ["open_time", "close_time", "force_closed"]);

  const time = (candidate: unknown, field: string) => {
    if (typeof candidate !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(candidate)) {
      throw new AdminValidationError(`${field} inválido.`);
    }
    return candidate;
  };

  return {
    open_time: time(value.open_time, "Horário de abertura"),
    close_time: time(value.close_time, "Horário de fechamento"),
    force_closed: booleanValue(value.force_closed, "Fechamento forçado"),
  };
}

const WEEKDAYS = new Set([0, 1, 2, 3, 4, 5, 6]);
function parseTimeValue(value: unknown, field: string) {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new AdminValidationError(`${field} inválido.`);
  }
  return value;
}

export function parseStoreScheduleInput(input: unknown) {
  const value = record(input);
  onlyKeys(value, ["weekly", "exceptions", "temporary_closed_until", "temporary_close_reason", "force_closed"]);
  if (!Array.isArray(value.weekly) || value.weekly.length !== 7) {
    throw new AdminValidationError("Informe os sete dias da semana.");
  }
  const seen = new Set<number>();
  const weekly = value.weekly.map((candidate, index) => {
    const day = record(candidate);
    onlyKeys(day, ["weekday", "is_enabled", "open_time", "close_time"]);
    if (typeof day.weekday !== "number" || !Number.isInteger(day.weekday) || !WEEKDAYS.has(day.weekday) || seen.has(day.weekday)) {
      throw new AdminValidationError(`Dia da semana inválido na linha ${index + 1}.`);
    }
    seen.add(day.weekday);
    const isEnabled = booleanValue(day.is_enabled, "Status do dia");
    return {
      weekday: day.weekday,
      is_enabled: isEnabled,
      open_time: parseTimeValue(day.open_time, "Horário de abertura"),
      close_time: parseTimeValue(day.close_time, "Horário de fechamento"),
    };
  });
  if (seen.size !== 7) throw new AdminValidationError("Informe cada dia da semana uma única vez.");

  if (value.exceptions !== undefined && !Array.isArray(value.exceptions)) {
    throw new AdminValidationError("Exceções de calendário inválidas.");
  }
  const exceptionDates = new Set<string>();
  const exceptions = (value.exceptions ?? []).map((candidate) => {
    const item = record(candidate);
    onlyKeys(item, ["exception_date", "is_closed", "open_time", "close_time", "reason"]);
    if (typeof item.exception_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.exception_date) || exceptionDates.has(item.exception_date)) {
      throw new AdminValidationError("Data excepcional inválida ou duplicada.");
    }
    exceptionDates.add(item.exception_date);
    const isClosed = booleanValue(item.is_closed, "Status da exceção");
    if (!isClosed) {
      parseTimeValue(item.open_time, "Horário de abertura da exceção");
      parseTimeValue(item.close_time, "Horário de fechamento da exceção");
    }
    return {
      exception_date: item.exception_date,
      is_closed: isClosed,
      open_time: isClosed ? null : item.open_time,
      close_time: isClosed ? null : item.close_time,
      reason: nullableText(item.reason, 300),
    };
  });
  let temporaryClosedUntil: string | null = null;
  if (value.temporary_closed_until !== null && value.temporary_closed_until !== undefined && value.temporary_closed_until !== "") {
    if (typeof value.temporary_closed_until !== "string" || Number.isNaN(Date.parse(value.temporary_closed_until))) {
      throw new AdminValidationError("Período de fechamento temporário inválido.");
    }
    temporaryClosedUntil = new Date(value.temporary_closed_until).toISOString();
  }
  return {
    weekly,
    exceptions,
    temporary_closed_until: temporaryClosedUntil,
    temporary_close_reason: nullableText(value.temporary_close_reason, 300),
    force_closed: booleanValue(value.force_closed, "Fechamento manual"),
  };
}

export function parseStoreProfileInput(input: unknown) {
  const value = record(input);
  onlyKeys(value, [
    "name", "short_description", "address_street", "address_number", "address_neighborhood",
    "address_city", "address_complement", "address_reference", "maps_url", "whatsapp",
    "open_time", "close_time", "force_closed",
  ]);
  const text = (candidate: unknown, field: string, max: number, required = false) => {
    if (candidate === null || candidate === undefined || candidate === "") {
      if (required) throw new AdminValidationError(`${field} é obrigatório.`);
      return null;
    }
    if (typeof candidate !== "string" || candidate.trim().length > max) throw new AdminValidationError(`${field} inválido.`);
    const normalized = candidate.trim();
    if (required && normalized.length < 2) throw new AdminValidationError(`${field} é obrigatório.`);
    return normalized || null;
  };
  const whatsapp = text(value.whatsapp, "WhatsApp", 20);
  const whatsappDigits = whatsapp?.replace(/\D/g, "") ?? "";
  if (whatsapp && !/^(?:55)?\d{10,11}$/.test(whatsappDigits)) throw new AdminValidationError("WhatsApp inválido. Informe DDD e número brasileiro.");
  const maps = text(value.maps_url, "Link do mapa", 500);
  if (maps && !/^https?:\/\//i.test(maps)) throw new AdminValidationError("Link do mapa inválido.");
  const time = (candidate: unknown, field: string) => {
    if (typeof candidate !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(candidate)) throw new AdminValidationError(`${field} inválido.`);
    return candidate;
  };
  return {
    name: text(value.name, "Nome", 120, true),
    short_description: text(value.short_description, "Descrição", 300),
    address_street: text(value.address_street, "Rua", 160),
    address_number: text(value.address_number, "Número", 30),
    address_neighborhood: text(value.address_neighborhood, "Bairro", 120),
    address_city: text(value.address_city, "Cidade", 120),
    address_complement: text(value.address_complement, "Complemento", 120),
    address_reference: text(value.address_reference, "Ponto de referência", 200),
    maps_url: maps,
    whatsapp: whatsapp ? (whatsappDigits.startsWith("55") ? whatsappDigits : `55${whatsappDigits}`) : null,
    open_time: time(value.open_time, "Horário de abertura"),
    close_time: time(value.close_time, "Horário de fechamento"),
    force_closed: booleanValue(value.force_closed, "Fechamento forçado"),
  };
}

export function parseOrderStatusInput(id: unknown, status: unknown) {
  if (status === "encerrado_automaticamente") {
    throw new AdminValidationError("Esse status é reservado ao encerramento automático.");
  }
  return {
    id: parseUuid(id, "Pedido"),
    status: oneOf(status, ORDER_STATUSES, "Status") as OrderStatus,
  };
}

export function parseBulkConcludeInput(input: unknown) {
  const value = record(input);
  onlyKeys(value, ["order_ids"]);
  if (!Array.isArray(value.order_ids) || value.order_ids.length === 0 || value.order_ids.length > 200) {
    throw new AdminValidationError("Selecione entre 1 e 200 pedidos.");
  }
  const ids = [...new Set(value.order_ids.map((id) => parseUuid(id, "Pedido")))];
  if (ids.length === 0) throw new AdminValidationError("Selecione ao menos um pedido.");
  return { order_ids: ids };
}

export function parseAutoCloseSettingsInput(input: unknown) {
  const value = record(input);
  onlyKeys(value, ["enabled", "after_hours"]);
  return {
    enabled: booleanValue(value.enabled, "Encerramento automático"),
    after_hours: (() => {
      const hours = integer(value.after_hours, "Prazo de inatividade");
      if (hours === null || hours < 1 || hours > 168) {
        throw new AdminValidationError("O prazo deve ficar entre 1 e 168 horas.");
      }
      return hours;
    })(),
  };
}
