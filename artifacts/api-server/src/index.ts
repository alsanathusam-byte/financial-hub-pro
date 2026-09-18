import app from "./app";
import { logger } from "./lib/logger";
import { seedManager } from "./lib/auth";
import { startWhatsAppReportScheduler } from "./lib/whatsapp-reports";
import { cleanupExpiredInvoiceImages, migrateLegacyInvoiceImages } from "./routes/finance";

seedManager()
  .catch((err) => {
    logger.error({ err }, "Failed to seed manager account");
  })
  .finally(() => {
    startWhatsAppReportScheduler();
  });

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  let cleanupRunning = false;
  const runInvoiceStorageCleanup = async () => {
    if (cleanupRunning) return;
    cleanupRunning = true;
    try {
      const migration = await migrateLegacyInvoiceImages();
      logger.info(migration, "Invoice image migration completed");
      const cleanup = await cleanupExpiredInvoiceImages();
      logger.info(cleanup, "Invoice storage cleanup completed");
    } catch (cleanupError) {
      logger.error({ err: cleanupError }, "Invoice storage cleanup failed");
    } finally {
      cleanupRunning = false;
    }
  };
  const invoiceStorageTimer = setInterval(runInvoiceStorageCleanup, 24 * 60 * 60 * 1000);
  invoiceStorageTimer.unref();
  setTimeout(runInvoiceStorageCleanup, 60 * 1000);
});
