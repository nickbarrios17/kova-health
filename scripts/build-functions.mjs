// Empaqueta las Edge Functions que usan los paquetes de Kova (@kova/domain, @kova/api-client).
// La CLI de Supabase no resuelve sus imports `.js` → `.ts`, así que la fuente vive en
// supabase/functions-src/<nombre>/index.ts y acá se genera supabase/functions/<nombre>/index.ts.
// Los `npm:` quedan como imports externos (los resuelve Deno). Uso: node scripts/build-functions.mjs [--check]
import { build } from 'esbuild';
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const SRC = 'supabase/functions-src';
const OUT = 'supabase/functions';
const check = process.argv.includes('--check');
const banner = '// GENERADO por scripts/build-functions.mjs desde supabase/functions-src: no editar a mano.\n';
let stale = [];

for (const name of readdirSync(SRC)) {
  const entry = join(SRC, name, 'index.ts');
  if (!existsSync(entry)) continue;
  const r = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    mainFields: ['module', 'main'],
    alias: { '@supabase/supabase-js': 'npm:@supabase/supabase-js@2.45.4' },
    external: ['npm:*', 'jsr:*'],
    banner: { js: banner },
    write: false,
    logLevel: 'warning',
  });
  const code = r.outputFiles[0].text;
  const out = join(OUT, name, 'index.ts');
  if (check) {
    if (!existsSync(out) || readFileSync(out, 'utf8').replace(/\r\n/g, '\n') !== code) stale.push(out);
  } else {
    mkdirSync(join(OUT, name), { recursive: true });
    writeFileSync(out, code);
    console.log(`${out}  ${(code.length / 1024).toFixed(0)} KB`);
  }
}
if (stale.length) {
  console.error(`Desactualizado (corré node scripts/build-functions.mjs): ${stale.join(', ')}`);
  process.exit(1);
}
