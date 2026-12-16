"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { motion } from "framer-motion";
import { ArrowLeft, Eye, EyeOff, Lock, LogIn, Mail, ShieldCheck, UserPlus } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Logo } from "@/components/site/logo";
import { AuthError, login } from "@/services/auth.service";
import { useAuthStore } from "@/store/auth-store";
import { roleLabels } from "@/data/users";
import { RequestAccessForm } from "./request-access-form";
import { cn } from "@/lib/utils";

type Mode = "entrar" | "solicitar-acesso";
const MODES: { id: Mode; label: string; icon: typeof LogIn }[] = [
  { id: "entrar", label: "Entrar", icon: LogIn },
  { id: "solicitar-acesso", label: "Solicitar acesso", icon: UserPlus },
];

const schema = z.object({
  email: z.email("Indique um email válido."),
  password: z.string().min(1, "Indique a palavra-passe."),
});
type FormData = z.infer<typeof schema>;

export function LoginView() {
  const router = useRouter();
  const params = useSearchParams();
  const setSession = useAuthStore((s) => s.setSession);
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // /login (Entrar, por omissão) ou /login?modo=solicitar-acesso — o endereço mantém-se /login
  const [mode, setModeState] = useState<Mode>(params.get("modo") === "solicitar-acesso" ? "solicitar-acesso" : "entrar");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const setMode = (m: Mode, focus = false) => {
    setModeState(m);
    const sp = new URLSearchParams(params.toString());
    if (m === "entrar") sp.delete("modo");
    else sp.set("modo", m);
    const q = sp.toString();
    router.replace(`/login${q ? `?${q}` : ""}`, { scroll: false });
    if (focus) tabs.current[MODES.findIndex((x) => x.id === m)]?.focus();
  };
  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    const n = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setMode(MODES[e.key === "Home" ? 0 : MODES.length - 1].id, true);
    } else if (n) {
      e.preventDefault();
      setMode(MODES[(i + n + MODES.length) % MODES.length].id, true);
    }
  };
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  const onSubmit = async (data: FormData) => {
    setError(null);
    try {
      const session = await login(data.email, data.password);
      setSession(session);
      toast.success(`Bem-vindo(a), ${session.name.split(" ")[0]}!`, { description: `Sessão iniciada como ${roleLabels[session.role]}.` });
      const next = params.get("next");
      router.push(next && next.startsWith("/painel") ? next : "/painel");
    } catch (e) {
      setError(e instanceof AuthError ? e.message : "Não foi possível iniciar sessão.");
    }
  };


  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      {/* Fotografia */}
      <div className="relative hidden overflow-hidden bg-navy-950 lg:block">
        <Image src="/images/laguna/lazer/piscina-vista-geral.webp" alt="Residencial Laguna" fill preload sizes="55vw" quality={85} className="animate-kenburns object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-navy-950 via-navy-950/50 to-navy-950/30" />
        <div className="absolute inset-0 flex flex-col justify-between p-12">
          <Logo variant="white" className="h-10" />
          <div>
            <p className="eyebrow mb-5 text-gold-300">Área de Moradores</p>
            <h1 className="max-w-lg font-display text-6xl leading-[1] text-white">
              A gestão do seu condomínio, <em className="text-gold-300">num só lugar</em>.
            </h1>
            <p className="mt-6 max-w-md text-navy-100/80">Quotas, pagamentos, circulares, comunicados e documentos — com toda a comodidade.</p>
          </div>
        </div>
      </div>

      {/* Formulário */}
      <div className="relative flex flex-col bg-white">
        <div className="flex items-center justify-between p-5 sm:p-8">
          <Link href="/" className="inline-flex items-center gap-2 text-sm text-graphite-500 transition hover:text-navy-900">
            <ArrowLeft className="h-4 w-4" /> Voltar ao portal
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 pb-10 sm:px-10">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} className="w-full max-w-md">
            <Logo className="mb-10 h-11 lg:hidden" href={null} />
            <div role="tablist" aria-label="Área restrita de moradores" className="mb-8 grid grid-cols-2 gap-1 rounded-2xl bg-graphite-100 p-1">
              {MODES.map((m, i) => (
                <button
                  key={m.id}
                  ref={(el) => {
                    tabs.current[i] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`tab-${m.id}`}
                  aria-selected={mode === m.id}
                  aria-controls={`panel-${m.id}`}
                  tabIndex={mode === m.id ? 0 : -1}
                  onClick={() => setMode(m.id)}
                  onKeyDown={(e) => onTabKey(e, i)}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:ring-offset-2",
                    mode === m.id ? "bg-white text-navy-900 shadow-soft" : "text-graphite-600 hover:text-navy-900",
                  )}
                >
                  <m.icon className="h-4 w-4" /> {m.label}
                </button>
              ))}
            </div>

            {mode === "solicitar-acesso" ? (
              <div role="tabpanel" id="panel-solicitar-acesso" aria-labelledby="tab-solicitar-acesso">
                <h2 className="font-display text-4xl text-navy-900">Solicitar acesso</h2>
                <RequestAccessForm onBackToLogin={() => setMode("entrar", true)} />
              </div>
            ) : (
            <div role="tabpanel" id="panel-entrar" aria-labelledby="tab-entrar">
            <h2 className="font-display text-4xl text-navy-900">Entrar</h2>
            <p className="mt-2 text-sm text-graphite-500">Aceda à sua área reservada do Residencial Laguna.</p>

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-8 space-y-5">
              <Field label="Email" error={errors.email?.message} htmlFor="email">
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-graphite-400" />
                  <Input id="email" type="email" autoComplete="username" placeholder="nome@residenciallaguna.ao" className="h-12 pl-10" invalid={!!errors.email} {...register("email")} />
                </div>
              </Field>
              <Field label="Palavra-passe" error={errors.password?.message} htmlFor="password">
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-graphite-400" />
                  <Input id="password" type={show ? "text" : "password"} autoComplete="current-password" placeholder="••••••••" className="h-12 pr-11 pl-10" invalid={!!errors.password} {...register("password")} />
                  <button type="button" onClick={() => setShow((v) => !v)} className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-2 text-graphite-400 hover:bg-graphite-100 hover:text-navy-900" aria-label={show ? "Ocultar palavra-passe" : "Mostrar palavra-passe"}>
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>
              {error && (
                <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
                  {error}
                </motion.p>
              )}
              <div className="flex items-center justify-between text-xs">
                <span className="text-graphite-500">Sessão segura · termina por inactividade</span>
                <Link href="/recuperar" className="text-graphite-500 hover:text-navy-900">
                  Esqueceu-se da palavra-passe?
                </Link>
              </div>
              <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
                {!isSubmitting && <LogIn className="h-4 w-4" />} Entrar
              </Button>
            </form>

            <p className="mt-10 flex items-start gap-2 rounded-2xl border border-graphite-100 bg-graphite-50 p-4 text-xs leading-relaxed text-graphite-600">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
              <span>
                Ainda não tem conta?{" "}
                <button type="button" className="font-medium text-navy-700 underline" onClick={() => setMode("solicitar-acesso", true)}>
                  Solicite o acesso
                </button>
                . Recebeu uma ligação de activação? Abra-a para definir a sua palavra-passe.
              </span>
            </p>
            </div>
            )}
          </motion.div>
        </div>
      </div>
    </div>
  );
}
