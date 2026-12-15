// Shared by the Playwright config, the seed script and the tests. None of these are real credentials.
export const E2E = {
  port: 3217,
  pgliteDir: "./.data/e2e-pglite",
  email: "owner@example.com",
  password: "kopi-susu-gula-aren-2026",
  sessionSecret: "e2e-only-session-secret-not-used-anywhere-else",
  salary: 5_000_000,
} as const;
