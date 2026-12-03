// T12.5: bundles the API and its CLIs into dist/ for the production image. The API's own
// dependencies stay imports from node_modules (native modules like argon2 and Prisma's runtime can't
// be bundled), so `pnpm deploy --prod` installs everything dist/ needs. Everything else (the
// @mathscript/* workspace packages, which are TypeScript source, and their dependencies such as
// yaml) is bundled in.
import { readFileSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const external = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
  (name) => !name.startsWith('@mathscript/'),
);
const isExternal = (path) => external.some((name) => path === name || path.startsWith(`${name}/`));

rmSync('dist', { recursive: true, force: true });
await build({
  entryPoints: [
    'src/server.ts',
    'src/cli/jobs.ts',
    'src/cli/catalog-sync.ts',
    'src/cli/create-admin.ts',
  ],
  outdir: 'dist',
  outbase: 'src',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  // Bundled CommonJS code (e.g. yaml) calls require(); give ESM output a real one.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: 'warning',
  plugins: [
    {
      name: 'external-packages',
      setup(b) {
        b.onResolve({ filter: /^[^./]/ }, (args) =>
          isExternal(args.path) ? { path: args.path, external: true } : undefined,
        );
      },
    },
  ],
});
console.log('Bundled the API into dist/');
