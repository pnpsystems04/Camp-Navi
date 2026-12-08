import { execSync } from "node:child_process";

const MAX_ATTEMPTS = 30;
const DELAY_MS = 1000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForPostgres(): Promise<boolean> {
  process.stdout.write("Waiting for PostGIS database (camp-navi-postgres)... ");
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      execSync("docker exec camp-navi-postgres pg_isready -U postgres -d camp_navi", {
        stdio: "ignore",
      });
      console.log("Ready! (Healthy)");
      return true;
    } catch {
      await sleep(DELAY_MS);
    }
  }
  console.error("\nFailed to connect to PostGIS within timeout.");
  return false;
}

async function waitForRedis(): Promise<boolean> {
  process.stdout.write("Waiting for Redis (camp-navi-redis)... ");
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const output = execSync("docker exec camp-navi-redis redis-cli ping", {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      if (output.trim().includes("PONG")) {
        console.log("Ready! (PONG)");
        return true;
      }
    } catch {
      await sleep(DELAY_MS);
    }
  }
  console.error("\nFailed to connect to Redis within timeout.");
  return false;
}

async function main() {
  console.log("=== Camp-Navi Geospatial Container Health Check ===");
  const pgReady = await waitForPostgres();
  const redisReady = await waitForRedis();

  if (!pgReady || !redisReady) {
    process.exit(1);
  }

  console.log("All geospatial services are operational and healthy.\n");
}

main();
