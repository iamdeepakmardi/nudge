import { definePrismaConfig } from "prisma/config";

export default definePrismaConfig({
  orm: {
    adapter: { name: "pg" },
    family: { name: "postgres" },
    target: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "" },
  },
  skills: {
    agents: ["claude", "cursor", "agents", "devin"],
  },
});
