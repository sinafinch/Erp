import "dotenv/config";
import { createDb } from "../src/db/client";
import { seed } from "../src/db/seed";

const handle = await createDb();
try {
  const messages = await seed(handle.db, {
    adminName: process.env.ADMIN_NAME || "مدیر سیستم",
    adminEmail: process.env.ADMIN_EMAIL || "admin@chapkhane.local",
    adminPassword: process.env.ADMIN_PASSWORD || "Admin@12345",
  });
  for (const message of messages) console.log(message);
} finally {
  await handle.close();
}
