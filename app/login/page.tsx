"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import AppHeader from "@/components/AppHeader";
import { ui } from "@/lib/ui";
import { getStoreSlugFromPathname, hasExplicitStoreContext, storePath } from "@/lib/store-client";

type Mode = "login" | "signup" | "forgot";

function authMessage(error: unknown, mode: Mode) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (mode === "login" && (message.includes("invalid login") || message.includes("invalid credentials") || message.includes("password"))) return "E-mail ou senha incorretos.";
  if (message.includes("already registered") || message.includes("already been registered")) return "Não foi possível concluir o cadastro com esses dados.";
  if (message.includes("rate limit")) return "Muitas tentativas. Aguarde um pouco e tente novamente.";
  if (message.includes("email not confirmed")) return "Confirme seu e-mail para continuar.";
  return "Não foi possível concluir a operação. Tente novamente.";
}

export default function LoginPage() {
  const pathname = usePathname();
  const storeSlug = getStoreSlugFromPathname(pathname);
  const hasUnitContext = hasExplicitStoreContext(pathname);
  const [mode, setMode] = useState<Mode>("login");

  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [originStoreSlug, setOriginStoreSlug] = useState(hasUnitContext ? storeSlug : "");
  const [signupStores, setSignupStores] = useState<{ slug: string; name: string }[]>([]);
  const [returnTo] = useState<string | null>(() => typeof window === "undefined" ? null : safeInternalPath(new URLSearchParams(window.location.search).get("returnTo")));

  useEffect(() => {
    if (hasUnitContext) return;
    void (async () => {
      const { data } = await supabase.from("stores").select("slug,name").eq("is_active", true).order("name");
      setSignupStores((data ?? []) as { slug: string; name: string }[]);
    })();
  }, [hasUnitContext]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErr("");
    setMsg("");

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    setLoading(false);

    if (error) {
      setErr(authMessage(error, "login"));
      return;
    }

    window.location.replace(returnTo || (hasUnitContext ? storePath(storeSlug, "/menu") : "/"));
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErr("");
    setMsg("");

    const origin = hasUnitContext ? storeSlug : originStoreSlug;
    if (!origin) {
      setLoading(false);
      setErr("Escolha a unidade de origem para concluir o cadastro.");
      return;
    }

    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          full_name: fullName.trim(),
          phone: phone.trim(),
          origin_store_slug: origin,
        },
      },
    });

    setLoading(false);

    if (error) {
      setErr(authMessage(error, "signup"));
      return;
    }

    setMsg("Cadastro realizado com sucesso. Agora você já pode entrar.");
    setMode("login");
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErr("");
    setMsg("");

    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });

    setLoading(false);

    if (error) {
      setErr(authMessage(error, "forgot"));
      return;
    }

    setMsg("Enviamos o link de redefinição para o seu email.");
  }

  return (
    <>
      <AppHeader />

      <main style={ui.appBg}>
        <section style={ui.pageNarrow}>
          <header style={{ marginBottom: 14 }}>
            <h1 style={ui.title}>
              {mode === "login" ? "Entrar" : mode === "signup" ? "Criar conta" : "Recuperar senha"}
            </h1>
            <p style={{ ...ui.subtitle, marginTop: 6 }}>
              {mode === "login"
                ? "Entre para acompanhar pedidos e preencher seus dados mais rápido."
                : mode === "signup"
                ? "Cadastre-se para deixar sua experiência mais prática."
                : "Digite seu email para receber o link de redefinição."}
            </p>
          </header>

          {err ? (
            <section style={ui.section}>
              <p style={{ margin: 0, color: "var(--danger)" }} role="alert">{err}</p>
            </section>
          ) : null}

          {msg ? (
            <section style={ui.section}>
              <p style={{ margin: 0, color: "var(--success)" }} role="status">{msg}</p>
            </section>
          ) : null}

          <section style={ui.section}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
              <button onClick={() => setMode("login")} style={tabButton(mode === "login")}>
                Entrar
              </button>
              <button onClick={() => setMode("signup")} style={tabButton(mode === "signup")}>
                Cadastrar
              </button>
              <button onClick={() => setMode("forgot")} style={tabButton(mode === "forgot")}>
                Esqueci a senha
              </button>
            </div>

            {mode === "login" ? (
              <form onSubmit={handleLogin} style={{ display: "grid", gap: 12, marginTop: 14 }}>
                <label style={{ display: "grid", gap: 6 }}>
                  <span className="field-label">Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={ui.input}
                    required
                  />
                </label>

                <PasswordField
                  value={password}
                  onChange={setPassword}
                  show={showPassword}
                  onToggleShow={() => setShowPassword((v) => !v)}
                />

                <button type="submit" disabled={loading} style={{ ...ui.buttonPrimary, opacity: loading ? 0.7 : 1 }}>
                  {loading ? "Entrando..." : "Entrar"}
                </button>
              </form>
            ) : null}

            {mode === "signup" ? (
              <form onSubmit={handleSignup} style={{ display: "grid", gap: 12, marginTop: 14 }}>
                <label style={{ display: "grid", gap: 6 }}>
                  <span className="field-label">Nome</span>
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    style={ui.input}
                    required
                  />
                </label>

                <label style={{ display: "grid", gap: 6 }}>
                  <span className="field-label">Telefone</span>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    style={ui.input}
                    required
                  />
                </label>

                {!hasUnitContext ? <label style={{ display: "grid", gap: 6 }}>
                  <span className="field-label">Unidade de origem</span>
                  <select value={originStoreSlug} onChange={(e) => setOriginStoreSlug(e.target.value)} style={ui.input} required>
                    <option value="">Escolha onde conheceu a Órion</option>
                    {signupStores.map((store) => <option key={store.slug} value={store.slug}>{store.name}</option>)}
                  </select>
                  <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>Isso registra a origem da conta; você poderá escolher outra unidade para cada pedido.</span>
                </label> : null}

                <label style={{ display: "grid", gap: 6 }}>
                  <span className="field-label">Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={ui.input}
                    required
                  />
                </label>

                <PasswordField
                  value={password}
                  onChange={setPassword}
                  show={showPassword}
                  onToggleShow={() => setShowPassword((v) => !v)}
                />

                <button type="submit" disabled={loading} style={{ ...ui.buttonPrimary, opacity: loading ? 0.7 : 1 }}>
                  {loading ? "Cadastrando..." : "Criar conta"}
                </button>
              </form>
            ) : null}

            {mode === "forgot" ? (
              <form onSubmit={handleForgot} style={{ display: "grid", gap: 12, marginTop: 14 }}>
                <label style={{ display: "grid", gap: 6 }}>
                  <span className="field-label">Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={ui.input}
                    required
                  />
                </label>

                <button type="submit" disabled={loading} style={{ ...ui.buttonPrimary, opacity: loading ? 0.7 : 1 }}>
                  {loading ? "Enviando..." : "Enviar link de redefinição"}
                </button>
              </form>
            ) : null}
          </section>
        </section>
      </main>
    </>
  );
}

function safeInternalPath(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : null;
}

function PasswordField({
  value,
  onChange,
  show,
  onToggleShow,
}: {
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  onToggleShow: () => void;
}) {
  return (
    <label style={{ display: "grid", gap: 6 }}>
      <span className="field-label">Senha</span>

      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8 }}>
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          style={ui.input}
          required
        />

        <button type="button" onClick={onToggleShow} style={ui.buttonSecondary} aria-label={show ? "Ocultar senha" : "Mostrar senha"} title={show ? "Ocultar senha" : "Mostrar senha"}>
          {show ? "◉" : "◌"}
        </button>
      </div>
    </label>
  );
}

function tabButton(active: boolean): React.CSSProperties {
  return active
    ? { ...ui.buttonPrimary, padding: 10 }
    : { ...ui.buttonSecondary, padding: 10 };
}
