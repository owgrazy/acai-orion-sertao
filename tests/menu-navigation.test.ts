import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";

const menu = fs.readFileSync("app/menu/page.tsx", "utf8");
const css = fs.readFileSync("app/globals.css", "utf8");

test("categorias do cardápio usam grade responsiva sem rolagem horizontal", () => {
  assert.match(css, /\.menu-tabs\s*\{[^}]*display:\s*grid/);
  assert.match(css, /\.menu-tabs\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit/);
  assert.match(css, /@media \(max-width: 520px\)\s*\{[^}]*\.menu-tabs\s*\{[^}]*repeat\(2/);
  assert.doesNotMatch(css, /\.menu-tabs\s*\{[^}]*overflow-x:\s*auto/);
});

test("atalhos de adicionais são gerados pelos grupos carregados e apontam para âncoras", () => {
  assert.match(menu, /const extraGroups = useMemo<ExtraGroup\[\]>/);
  assert.match(menu, /extraGroupAnchor\(group\.label\)/);
  assert.match(menu, /<ExtrasQuickNav groups=\{extraGroups\} \/>/);
  assert.match(menu, /href=\{`#\$\{extraGroupAnchor\(group\.label\)\}`\}/);
  assert.match(css, /\.extras-group\s*\{[^}]*scroll-margin-top: calc\(var\(--header-height\) \+ 92px\)/);
});

test("atalhos e retorno não alteram seleções dos adicionais", () => {
  assert.match(menu, /<ExtrasGroup key=\{group\.key\} id=\{extraGroupAnchor\(group\.label\)\}/);
  assert.match(menu, /<a className="extras-group__back" href="#extras-quick-nav">/);
  assert.match(menu, /selected=\{extrasSelected\} onToggle=\{toggleExtra\}/);
});
