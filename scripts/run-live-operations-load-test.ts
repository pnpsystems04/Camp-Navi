import {
  loadPilotLoadTestConfig,
  runPilotLoadTest,
  toSafeLoadTestFailure,
} from "./liveOperationsLoadTest";

async function main(): Promise<void> {
  const config = loadPilotLoadTestConfig();
  const summary = await runPilotLoadTest(config);
  process.stdout.write(JSON.stringify({ success: true, ...summary }, null, 2));
}

main().catch((error) => {
  process.stdout.write(JSON.stringify(toSafeLoadTestFailure(error), null, 2));
  process.exitCode = 1;
});

