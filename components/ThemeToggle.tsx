"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import { useEffect, useState } from "react";

export default function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem("orion-theme");
    const next = stored === "dark";
    document.documentElement.dataset.theme = next ? "dark" : "light";
    setDark(next);
  }, []);

  function toggle() {
    const next = !dark;
    document.documentElement.dataset.theme = next ? "dark" : "light";
    window.localStorage.setItem("orion-theme", next ? "dark" : "light");
    setDark(next);
  }

  return <button className="icon-button theme-toggle" onClick={toggle} aria-label={dark ? "Ativar tema claro" : "Ativar tema escuro"} title={dark ? "Ativar tema claro" : "Ativar tema escuro"}><span aria-hidden="true">{dark ? "☀" : "☾"}</span></button>;
}
