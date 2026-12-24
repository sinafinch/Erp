import "dotenv/config";
import path from "node:path";
import { createDb } from "../src/db/client";

const handle = await createDb();
try {
  await handle.migrate(path.resolve("drizzle"));
  console.log(
    process.env.DATABASE_URL
      ? "مهاجرت‌ها روی دیتابیس ابری اعمال شد."
      : "مهاجرت‌ها روی دیتابیس محلی (.data/pglite) اعمال شد.",
  );
} finally {
  await handle.close();
}
