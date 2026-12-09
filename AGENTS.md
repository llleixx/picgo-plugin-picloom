# @picloom/picgo-plugin-picloom Development Guidelines

- Build output is a zero-dependency CommonJS bundle (`dist/index.cjs`) plus TypeScript declarations (`dist/*.d.ts`) targeting Node.js 18+, PicGo Desktop, and PicGo-Core CLI.
- Keep UI locales and documentation synchronized across English and Simplified Chinese (`src/i18n.ts`, `README.md`, `README.zh-CN.md`).
- Never write credentials (upload tokens, chunked `uploadKey`) to source code, commits, error messages, or logs.
- Verification commands: `bun run typecheck`, `bun run build`, `bun run test`.
