import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";

const cart = fs.readFileSync("app/cart/page.tsx", "utf8");
const handler = cart.slice(cart.indexOf("async function saveOrderAndSendWhatsApp"), cart.indexOf("\n  return (", cart.indexOf("async function saveOrderAndSendWhatsApp")));

test("reserva a janela do WhatsApp antes da primeira operação assíncrona", () => {
  const open = handler.indexOf('window.open("about:blank"');
  const firstAwait = handler.indexOf("await ");
  assert.ok(open >= 0 && firstAwait >= 0 && open < firstAwait);
  assert.match(handler, /whatsappWindow\.location\.href = url/);
  assert.match(handler, /window\.location\.assign\(url\)/);
});

test("falha de registro fecha a janela provisória e não limpa o carrinho", () => {
  const failure = handler.indexOf("if (!result.ok)");
  assert.ok(failure >= 0);
  assert.ok(handler.slice(failure, failure + 240).includes("whatsappWindow?.close()"));
  assert.ok(handler.indexOf("setCart(remainingItems, storeSlug)") > failure);
});

test("pedido confirmado apresenta acompanhamento e reenvio sem resumo de carrinho vazio", () => {
  assert.match(cart, /Pedido registrado/);
  assert.match(cart, /Acompanhar pedido/);
  assert.match(cart, /Abrir WhatsApp novamente/);
  assert.match(cart, /completedOrder \? \(/);
});
