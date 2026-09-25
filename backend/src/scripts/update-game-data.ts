// Orquestrador de atualização de dados do jogo.
//
// Roda, em sequência e na ordem correta de dependência, os scripts que JÁ
// existem no projeto (conversão de ícones + imports), sem duplicar a lógica
// deles — cada etapa é apenas o `npm run <script>` correspondente executado
// como subprocesso. Serve para o fluxo manual pós-atualização do cliente:
//
//   1. copiar os .ini novos para backend/game-data/ini/   (manual)
//   2. copiar os .dds novos para backend/game-data/icons/ (manual)
//   3. npm run update-game-data                         (este script)
//
// Comportamento: se uma etapa falhar, as demais continuam mesmo assim; o
// resumo final lista o que aconteceu em cada etapa e quais falharam e por quê.
// Todos os scripts subjacentes são upsert / skip-se-existir, então rodar tudo
// do zero toda vez é seguro (não duplica dado).

import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// backend/src/scripts/ -> sobe 3 para a raiz do backend, 4 para a raiz do repo.
const BACKEND_DIR = resolve(fileURLToPath(import.meta.url), "../../..");
const REPO_ROOT = resolve(BACKEND_DIR, "..");

type Step = {
  // Rótulo exibido no resumo final.
  label: string;
  // Comando de conveniência já definido no package.json correspondente.
  command: string;
  // Diretório onde o `npm run` deve rodar (raiz do repo ou do backend).
  cwd: string;
  // Extrai a linha de resumo a partir do stdout capturado. Retorna null se não
  // conseguir parsear (etapa terminou ok mas em formato inesperado).
  summarize: (stdout: string) => string | null;
};

type StepResult = {
  label: string;
  ok: boolean;
  summary: string;
  detail?: string;
  durationMs: number;
};

function matchLine(stdout: string, pattern: RegExp): RegExpMatchArray | null {
  return stdout.match(pattern);
}

// Ordem de dependência: ícones e itens primeiro; craft/equip-sets/npc-stores/
// item-sources referenciam item IDs, então vêm depois dos itens. Spells e
// enchants são independentes.
const STEPS: Step[] = [
  {
    label: "Ícones",
    command: "npm run icons:convert",
    cwd: REPO_ROOT,
    summarize: (out) => {
      const m = matchLine(out, /(\d+)\s+convertidos,\s*(\d+)\s+pulados,\s*(\d+)\s+falhas/);
      return m ? `${m[1]} novos convertidos, ${m[2]} já existiam, ${m[3]} falharam` : null;
    }
  },
  {
    label: "Itens",
    command: "npm run items:import",
    cwd: BACKEND_DIR,
    summarize: (out) => {
      const m = matchLine(out, /(\d+)\s+itens importados,\s*(\d+)\s+erros/);
      // O import é upsert (insere ou atualiza), então o total é "processados".
      return m ? `${m[1]} processados (upsert), ${m[2]} erros` : null;
    }
  },
  {
    label: "Spells",
    command: "npm run spells:import",
    cwd: BACKEND_DIR,
    summarize: (out) => {
      const m = matchLine(out, /(\d+)\s+talentos importados,\s*(\d+)\s+erros/);
      return m ? `${m[1]} processados (upsert), ${m[2]} erros` : null;
    }
  },
  {
    label: "Encantamentos",
    command: "npm run enchants:import",
    cwd: BACKEND_DIR,
    summarize: (out) => {
      const m = matchLine(out, /(\d+)\s+encantamentos importados,\s*(\d+)\s+erros/);
      return m ? `${m[1]} processados (upsert), ${m[2]} erros` : null;
    }
  },
  {
    label: "Receitas de craft",
    command: "npm run craft:import",
    cwd: BACKEND_DIR,
    summarize: (out) => {
      const m = matchLine(out, /(\d+)\s+receitas,\s*(\d+)\s+ingredientes importados/);
      return m ? `${m[1]} receitas, ${m[2]} ingredientes` : null;
    }
  },
  {
    label: "Conjuntos de equipamento",
    command: "npm run equip-sets:import",
    cwd: BACKEND_DIR,
    summarize: (out) => {
      const m = matchLine(out, /(\d+)\s+conjuntos,\s*(\d+)\s+itens de conjunto importados/);
      return m ? `${m[1]} conjuntos, ${m[2]} itens de conjunto` : null;
    }
  },
  {
    label: "Lojas NPC",
    command: "npm run npc-stores:import",
    cwd: BACKEND_DIR,
    summarize: (out) => {
      const m = matchLine(out, /(\d+)\s+lojas,\s*(\d+)\s+itens de loja importados/);
      return m ? `${m[1]} lojas, ${m[2]} itens de loja` : null;
    }
  },
  {
    label: "Fontes de itens",
    command: "npm run item-sources:import",
    cwd: BACKEND_DIR,
    summarize: (out) => {
      const m = matchLine(out, /(\d+)\s+fontes importadas/);
      return m ? `${m[1]} fontes` : null;
    }
  }
];

function runStep(step: Step): Promise<StepResult> {
  return new Promise((resolvePromise) => {
    const start = Date.now();
    let stdout = "";
    let settled = false;

    const settle = (result: Omit<StepResult, "durationMs">) => {
      if (settled) {
        return;
      }
      settled = true;
      resolvePromise({ ...result, durationMs: Date.now() - start });
    };

    console.log(`\n>>> ${step.label}: ${step.command}\n`);

    // shell:true para resolver `npm` (npm.cmd no Windows) e a sintaxe `run`.
    const child = spawn(step.command, { cwd: step.cwd, shell: true });

    child.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stdout += text;
      process.stdout.write(text);
    });

    child.stderr.on("data", (chunk: Buffer) => {
      // Encaminha stderr ao vivo, mas ele NÃO entra no stdout usado para parsear.
      process.stderr.write(chunk);
    });

    child.on("error", (error: Error) => {
      settle({ label: step.label, ok: false, summary: "falhou ao iniciar", detail: error.message });
    });

    child.on("close", (code) => {
      if (code === 0) {
        const parsed = step.summarize(stdout);
        settle({ label: step.label, ok: true, summary: parsed ?? "concluído (formato de saída inesperado)" });
        return;
      }

      const tail = stdout.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(" | ");
      settle({
        label: step.label,
        ok: false,
        summary: `falhou (código ${code ?? "desconhecido"})`,
        detail: tail || "sem saída capturada"
      });
    });
  });
}

function formatDuration(ms: number) {
  return `${(ms / 1000).toFixed(1)}s`;
}

async function main() {
  const overallStart = Date.now();
  const results: StepResult[] = [];

  for (const step of STEPS) {
    results.push(await runStep(step));
  }

  const failures = results.filter((result) => !result.ok);

  console.log("\n=== Atualização de dados do jogo ===");
  for (const result of results) {
    const status = result.ok ? "" : " [FALHOU]";
    console.log(`${result.label}: ${result.summary}${status} (${formatDuration(result.durationMs)})`);
  }
  console.log(`Concluído em ${formatDuration(Date.now() - overallStart)}`);

  if (failures.length > 0) {
    console.log(`\nEtapas com falha (${failures.length}):`);
    for (const failure of failures) {
      console.log(`  - ${failure.label}: ${failure.summary}`);
      if (failure.detail) {
        console.log(`      motivo: ${failure.detail}`);
      }
    }
    console.log("\nRevise as etapas acima antes de considerar a atualização completa.");
    process.exitCode = 1;
  } else {
    console.log("\nTodas as etapas concluídas com sucesso.");
  }
}

main().catch((error: unknown) => {
  console.error("Falha inesperada no orquestrador:", error);
  process.exit(1);
});
