/**
 * Cria uma conta SEM palavra-passe (estado "pendente de activação") e mostra a ligação de activação
 * de utilização única. O titular define a sua palavra-passe ao abrir a ligação — nenhuma palavra-passe
 * fica no código, na migração, na linha de comandos ou nos logs.
 *
 *   npm run users:create -- --perfil=configurador --nome="Nome Apelido" --email=nome@exemplo.ao [--hours=48]
 *
 * Perfis aceites por este comando: configurador, administrador, gestor, financeiro, assistente, porteiro.
 * (Contas de morador são criadas pela aprovação de Pedidos de acesso ou na Gestão de Utilizadores.)
 */
import "dotenv/config";
import { createPrisma } from "@/server/db";
import type { Role } from "@/types";

const ALLOWED: Role[] = ["configurador", "administrador", "gestor", "financeiro", "assistente", "porteiro"];
const TITLES: Record<string, string> = {
  configurador: "Administrador de Configuração",
  administrador: "Administrador do Condomínio",
  gestor: "Gestor Operacional",
  financeiro: "Gestor Financeiro do Condomínio",
  assistente: "Assistente Administrativa",
  porteiro: "Portaria",
};

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const role = (arg("perfil") ?? "") as Role;
  const name = (arg("nome") ?? "").replace(/\s+/g, " ").trim();
  const email = (arg("email") ?? "").trim().toLowerCase();
  const hours = Number(arg("hours") ?? 0) || undefined;
  if (!ALLOWED.includes(role)) throw new Error(`Indique --perfil=${ALLOWED.join("|")}`);
  if (name.split(" ").filter((p) => p.length > 1).length < 2) throw new Error('Indique --nome="Nome Apelido"');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error("Indique um --email válido");
  const prisma = createPrisma();
  const { issueToken, newId } = await import("@/server/auth");
  if (await prisma.user.findUnique({ where: { email } })) throw new Error(`Já existe uma conta com o email ${email}. Use: npm run users:activation-link -- ${email}`);
  const user = await prisma.user.create({ data: { id: newId("usr"), name, email, role, title: TITLES[role], status: "pendente_activacao", createdBy: null } });
  await prisma.userAuditLog.create({ data: { actorName: "Linha de comandos", targetId: user.id, targetName: user.name, action: "conta_criada", after: JSON.stringify({ role, email }) } });
  const t = await issueToken(user.id, "activation", "linha de comandos", hours);
  await prisma.userAuditLog.create({ data: { actorName: "Linha de comandos", targetId: user.id, targetName: user.name, action: "activacao_iniciada", after: JSON.stringify({ expiresHours: t.expiresHours }) } });
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  console.log(`\nConta criada: ${name} <${email}> · ${TITLES[role]} (pendente de activação).`);
  console.log(`Ligação de activação — válida durante ${t.expiresHours} h, utilização única (entregue por um canal seguro):\n\n${base}${t.path}\n`);
  await prisma.$disconnect();
  process.exit(0);
}

main().catch((e) => {
  console.error("Erro:", e instanceof Error ? e.message : e);
  process.exit(1);
});
