import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { addDaysIso, todayIsoDate } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { ALL_PERMISSIONS, hasPermission, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { createUser, getRoleByKey, listUsers } from "@/modules/auth/service";
import { customers } from "@/modules/customers/schema";
import * as orderSvc from "@/modules/orders/service";
import type { OrderActor } from "@/modules/orders/service";
import {
  createLocalStorage,
  createS3Storage,
  StorageObjectNotFoundError,
  type StorageDriver,
} from "./storage";
import * as svc from "./service";
import type { FileActor } from "./service";
import {
  canApproveProof,
  canRejectProof,
  canSendProof,
  proofStatusLabel,
} from "./status";
import {
  MAX_FILE_BYTES,
  detectFileType,
  fileKindLabel,
  formatFileSize,
  sanitizeFileName,
  validateFileContent,
  validateFileDescription,
  validateFileKind,
  validateProofNote,
} from "./validation";

let handle: DbHandle;
let db: Db;
let storage: StorageDriver;
let uploadDir = "";

let admin: FileActor & OrderActor;
let manager: FileActor & OrderActor;
let operator: FileActor & OrderActor;

let customerId = "";
let orderId = "";
let secondOrderId = "";
let job3OrderId = "";
let job1Id = "";
let job2Id = "";
let job3Id = "";

const ADMIN_EMAIL = "admin@test.local";
const MANAGER_EMAIL = "manager@test.local";
const OPERATOR_EMAIL = "operator@test.local";

// ---------- real sample files (only the first bytes matter) ----------

const PDF_V1 = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n");
const PDF_V2 = Buffer.from("%PDF-1.7\n% updated version\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n");
const PDF_V3 = Buffer.from("%PDF-1.7\n% third version\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n");
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("IHDR-test"),
]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("JFIF-test")]);
const ZIP = Buffer.concat([Buffer.from("PK\x03\x04", "binary"), Buffer.from("zip-test")]);
const TIFF = Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0x00]), Buffer.from("tiff-test")]);
const PSD = Buffer.concat([Buffer.from("8BPS", "ascii"), Buffer.from([0, 1, 0, 0]), Buffer.from("psd")]);
const EPS = Buffer.from("%!PS-Adobe-3.0 EPSF-3.0\n%%Creator: test\n");
const AI = Buffer.from("%PDF-1.5\n%Adobe Illustrator 28.0\n%%EOF\n");
const CDR = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([0x20, 0, 0, 0]),
  Buffer.from("CDRx"),
  Buffer.from("cdr-test"),
]);

async function expectAppError(promise: Promise<unknown>, messagePart?: string) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    if (messagePart) expect((error as Error).message).toContain(messagePart);
    return;
  }
  throw new Error("Expected an AppError, but the call succeeded.");
}

function upload(
  actor: FileActor,
  jobId: string,
  fileName: string,
  buffer: Uint8Array,
  extra: { kind?: string; description?: string; size?: number } = {},
) {
  return svc.addFileVersion(
    db,
    actor,
    jobId,
    {
      fileName,
      size: extra.size ?? buffer.length,
      buffer,
      kind: extra.kind ?? "final",
      description: extra.description ?? "",
    },
    storage,
  );
}

async function createJob(description: string, assigneeId = admin.id): Promise<{ orderId: string; jobId: string }> {
  const today = todayIsoDate();
  const created = await orderSvc.createManualOrder(db, admin, {
    customerId,
    orderDate: today,
    deliveryDate: addDaysIso(today, 4),
    notes: "",
    jobs: [
      {
        description,
        quantity: "1000",
        runSize: "1000",
        assigneeId,
        printSize: "A4",
        paperType: "گلاسه",
        grammage: "300",
        colorMode: "one",
        colorCount: "2",
        postPress: "",
      },
    ],
  });
  const order = (await orderSvc.getOrder(db, created.id))!;
  return { orderId: created.id, jobId: order.jobs[0].id };
}

beforeAll(async () => {
  handle = await createDb({ url: "", dataDir: "memory://" });
  db = handle.db;
  await handle.migrate(path.join(process.cwd(), "drizzle"));
  await seed(db, {
    adminName: "مدیر آزمایشی",
    adminEmail: ADMIN_EMAIL,
    adminPassword: "Admin@12345",
  });

  uploadDir = mkdtempSync(path.join(tmpdir(), "chapkhane-files-"));
  storage = createLocalStorage(uploadDir);

  const adminUser = (await listUsers(db)).find((user) => user.email === ADMIN_EMAIL)!;
  admin = { id: adminUser.id, fullName: adminUser.fullName, permissions: ALL_PERMISSIONS };

  const managerRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager))!;
  const managerUser = await createUser(db, {
    fullName: "مدیر چاپخانه تست",
    email: MANAGER_EMAIL,
    password: "User@12345",
    roleId: managerRole.id,
  });
  manager = {
    id: managerUser.id,
    fullName: managerUser.fullName,
    permissions: managerRole.permissions,
  };

  const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;
  const operatorUser = await createUser(db, {
    fullName: "اپراتور تست",
    email: OPERATOR_EMAIL,
    password: "User@12345",
    roleId: operatorRole.id,
  });
  operator = {
    id: operatorUser.id,
    fullName: operatorUser.fullName,
    permissions: operatorRole.permissions,
  };

  const [customer] = await db
    .insert(customers)
    .values({ name: "مشتری فایل", type: "individual", city: "کرج", mobile: "09120001111" })
    .returning();
  customerId = customer.id;

  const created = await createJob("چاپ کارت ویزیت لمینت");
  orderId = created.orderId;
  job1Id = created.jobId;
  const secondOrder = await createJob("چاپ سربرگ A4");
  secondOrderId = secondOrder.orderId;
  job2Id = secondOrder.jobId;
  const third = await createJob("بروشور سه لت", operator.id);
  job3OrderId = third.orderId;
  job3Id = third.jobId;
});

afterAll(async () => {
  await handle.close();
  rmSync(uploadDir, { recursive: true, force: true });
});

// ---------- validation (pure) ----------

describe("file validation (pure)", () => {
  it("accepts every allowed file type when the real content matches", () => {
    const cases: [string, Uint8Array, string, string][] = [
      ["طرح.pdf", PDF_V1, "pdf", "application/pdf"],
      ["logo.png", PNG, "png", "image/png"],
      ["photo.jpg", JPG, "jpg", "image/jpeg"],
      ["photo.JPEG", JPG, "jpeg", "image/jpeg"],
      ["بسته.zip", ZIP, "zip", "application/zip"],
      ["scan.tiff", TIFF, "tiff", "image/tiff"],
      ["scan2.tif", TIFF, "tif", "image/tiff"],
      ["design.psd", PSD, "psd", "image/vnd.adobe.photoshop"],
      ["برش.eps", EPS, "eps", "application/postscript"],
      ["آرم.ai", AI, "ai", "application/pdf"],
      ["plain.ai", PDF_V1, "ai", "application/pdf"],
      ["cdr-file.cdr", CDR, "cdr", "application/vnd.corel-draw"],
    ];
    for (const [fileName, buffer, extension, mimeType] of cases) {
      const result = validateFileContent({ fileName, size: buffer.length, buffer });
      expect(result.name).toBe(fileName);
      expect(result.extension).toBe(extension);
      expect(result.mimeType).toBe(mimeType);
      expect(result.size).toBe(buffer.length);
    }

    // the detection itself
    expect(detectFileType(PDF_V1)).toBe("pdf");
    expect(detectFileType(AI)).toBe("ai");
    expect(detectFileType(PNG)).toBe("png");
    expect(detectFileType(JPG)).toBe("jpg");
    expect(detectFileType(ZIP)).toBe("zip");
    expect(detectFileType(TIFF)).toBe("tiff");
    expect(detectFileType(PSD)).toBe("psd");
    expect(detectFileType(EPS)).toBe("eps");
    expect(detectFileType(CDR)).toBe("cdr");
    expect(detectFileType(Buffer.from("hello world"))).toBeNull();
    expect(detectFileType(Buffer.from("MZ\x90\x00\x03"))).toBeNull();
  });

  it("rejects extensions that are not allowed", () => {
    for (const name of ["setup.exe", "doc.docx", "readme", "archive.rar", "script.js"]) {
      expect(() => validateFileContent({ fileName: name, size: PDF_V1.length, buffer: PDF_V1 })).toThrow(
        AppError,
      );
    }
    try {
      validateFileContent({ fileName: "setup.exe", size: PDF_V1.length, buffer: PDF_V1 });
    } catch (error) {
      expect((error as Error).message).toContain("مجاز نیست");
      expect((error as Error).message).toContain("PDF، AI، PSD، EPS، CDR، TIFF، PNG، JPG، ZIP");
    }
  });

  it("rejects a renamed file whose real content does not match the extension", () => {
    const bad: [string, Uint8Array][] = [
      ["fake.pdf", PNG],
      ["text.pdf", Buffer.from("hello world")],
      ["evil.zip", Buffer.from("MZ\x90\x00\x03\x00\x00\x00")],
      ["photo.png", PDF_V1],
      ["design.psd", PDF_V1],
      ["scan.tiff", ZIP],
      ["آرم.ai", PNG],
      ["بسته.zip", JPG],
      ["برش.eps", PSD],
    ];
    for (const [fileName, buffer] of bad) {
      try {
        validateFileContent({ fileName, size: buffer.length, buffer });
        throw new Error(`Expected ${fileName} to be rejected`);
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect((error as Error).message).toContain("نمی‌خواند");
      }
    }
  });

  it("enforces the size limit and rejects empty files", () => {
    expect(() =>
      validateFileContent({ fileName: "empty.pdf", size: 0, buffer: new Uint8Array(0) }),
    ).toThrow("فایل خالی است");

    try {
      validateFileContent({ fileName: "big.pdf", size: MAX_FILE_BYTES + 1, buffer: PDF_V1 });
      throw new Error("Expected the size limit to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as Error).message).toContain("بیشتر از سقف ۵۰ مگابایت");
      expect((error as Error).message).toContain("مگابایت");
    }

    // exactly 50 MB is allowed
    const ok = validateFileContent({ fileName: "max.pdf", size: MAX_FILE_BYTES, buffer: PDF_V1 });
    expect(ok.name).toBe("max.pdf");
  });

  it("sanitizes file names and formats sizes", () => {
    expect(sanitizeFileName("C:\\Users\\Ali\\Desktop\\طرح نهایی.pdf")).toBe("طرح نهایی.pdf");
    expect(sanitizeFileName("../../etc/logo.png")).toBe("logo.png");
    expect(sanitizeFileName("  a/b/c/photo.JPG  ")).toBe("photo.JPG");
    expect(() => sanitizeFileName("")).toThrow(AppError);
    expect(() => sanitizeFileName("..")).toThrow(AppError);

    expect(formatFileSize(512)).toBe("۵۱۲ بایت");
    expect(formatFileSize(1536)).toBe("۱٫۵ کیلوبایت");
    expect(formatFileSize(MAX_FILE_BYTES)).toBe("۵۰ مگابایت");
  });

  it("validates kind, description and proof notes", () => {
    expect(validateFileKind("final")).toBe("final");
    expect(validateFileKind("customer")).toBe("customer");
    expect(() => validateFileKind("bogus")).toThrow("معتبر نیست");
    expect(fileKindLabel("sample")).toBe("نمونه");

    expect(validateFileDescription("")).toBeNull();
    expect(validateFileDescription("  نسخه اصلاح‌شده ")).toBe("نسخه اصلاح‌شده");
    expect(() => validateFileDescription("x".repeat(301))).toThrow("حداکثر");

    expect(validateProofNote("")).toBeNull();
    expect(validateProofNote("  برای مشتری فرستاده شد ")).toBe("برای مشتری فرستاده شد");
    expect(() => validateProofNote("", { required: true, label: "یادداشت رد نمونه" })).toThrow(
      "یادداشت رد نمونه را بنویسید",
    );
    expect(() => validateProofNote("x".repeat(501))).toThrow("حداکثر");
  });

  it("defines the proof status rules", () => {
    expect(proofStatusLabel("sent")).toBe("فرستاده برای مشتری");
    expect(proofStatusLabel("approved")).toBe("تأییدشده");
    expect(proofStatusLabel("rejected")).toBe("رد‌شده");
    expect(canSendProof("pending")).toBe(true);
    expect(canSendProof("approved")).toBe(true);
    expect(canSendProof("sent")).toBe(false);
    expect(canSendProof("rejected")).toBe(false);
    expect(canApproveProof("sent")).toBe(true);
    expect(canApproveProof("pending")).toBe(false);
    expect(canApproveProof("approved")).toBe(false);
    expect(canRejectProof("sent")).toBe(true);
    expect(canRejectProof("pending")).toBe(false);
  });
});

// ---------- permissions ----------

describe("permissions", () => {
  it("gives each default role the right file permissions", async () => {
    const adminRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin))!;
    const managerRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager))!;
    const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;

    for (const role of [adminRole, managerRole]) {
      expect(hasPermission(role.permissions, "files.view")).toBe(true);
      expect(hasPermission(role.permissions, "files.manage")).toBe(true);
      expect(hasPermission(role.permissions, "prepress.approve")).toBe(true);
    }
    // The operator uploads files but does not approve samples or versions.
    expect(hasPermission(operatorRole.permissions, "files.view")).toBe(true);
    expect(hasPermission(operatorRole.permissions, "files.manage")).toBe(true);
    expect(hasPermission(operatorRole.permissions, "prepress.approve")).toBe(false);
    expect(hasPermission(operatorRole.permissions, "orders.manage")).toBe(false);
  });
});

// ---------- upload and versioning ----------

describe("upload and versioning", () => {
  it("stores the file under a random key and versions re-uploads of the same name", async () => {
    const before = readdirSync(uploadDir);
    const first = await upload(operator, job1Id, "طرح-نهایی.pdf", PDF_V1, {
      kind: "final",
      description: "نسخه اول",
    });
    expect(first.isNewFile).toBe(true);
    expect(first.version).toBe(1);
    expect(first.name).toBe("طرح-نهایی.pdf");

    // The stored object uses a unique id, not the original name.
    const after = readdirSync(uploadDir);
    const newKeys = after.filter((name) => !before.includes(name));
    expect(newKeys).toHaveLength(1);
    expect(newKeys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(newKeys[0]).not.toContain("طرح");
    expect(newKeys[0]).not.toBe("طرح-نهایی.pdf");
    expect(readFileSync(path.join(uploadDir, newKeys[0])).equals(PDF_V1)).toBe(true);

    // Same name again → version 2 of the same file.
    const second = await upload(operator, job1Id, "طرح-نهایی.pdf", PDF_V2, {
      kind: "final",
      description: "اصلاح حاشیه",
    });
    expect(second.isNewFile).toBe(false);
    expect(second.fileId).toBe(first.fileId);
    expect(second.version).toBe(2);

    // A different name is a new file.
    const other = await upload(operator, job1Id, "برش.zip", ZIP, { kind: "customer" });
    expect(other.isNewFile).toBe(true);
    expect(other.version).toBe(1);
    expect(other.fileId).not.toBe(first.fileId);

    // Names are compared without case.
    const logo1 = await upload(operator, job1Id, "Logo.PDF", PDF_V1);
    const logo2 = await upload(operator, job1Id, "logo.pdf", PDF_V2);
    expect(logo2.fileId).toBe(logo1.fileId);
    expect(logo2.version).toBe(2);

    const detail = (await svc.getJobFilesDetail(db, job1Id))!;
    expect(detail.files).toHaveLength(3);
    expect(detail.hasApproved).toBe(false);

    const main = detail.files.find((file) => file.id === first.fileId)!;
    expect(main.name).toBe("طرح-نهایی.pdf");
    expect(main.versions).toHaveLength(2);
    expect(main.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(main.versions[0]).toMatchObject({
      originalName: "طرح-نهایی.pdf",
      kind: "final",
      description: "نسخه اول",
      mimeType: "application/pdf",
      extension: "pdf",
      isApproved: false,
      isLatest: false,
      uploadedByName: "اپراتور تست",
    });
    expect(main.versions[0].uploadedAt).toBeInstanceOf(Date);
    expect(main.versions[0].sizeBytes).toBe(PDF_V1.length);
    expect(main.versions[1]).toMatchObject({
      version: 2,
      description: "اصلاح حاشیه",
      isLatest: true,
    });
    // No approved version yet → the latest version is suggested for download.
    expect(main.hasApproved).toBe(false);
    expect(main.approvedVersionId).toBeNull();
    expect(main.defaultDownloadVersionId).toBe(main.versions[1].id);
    expect(main.defaultDownloadVersion).toBe(2);

    const zipFile = detail.files.find((file) => file.id === other.fileId)!;
    expect(zipFile.versions[0]).toMatchObject({ kind: "customer", mimeType: "application/zip" });
    expect(zipFile.versions[0].description).toBeNull();

    const logoFile = detail.files.find((file) => file.id === logo1.fileId)!;
    expect(logoFile.name).toBe("Logo.PDF");
    expect(logoFile.versions).toHaveLength(2);
  });

  it("rejects bad files, bad input and missing permission without storing anything", async () => {
    const before = readdirSync(uploadDir);

    await expectAppError(upload(operator, job1Id, "setup.exe", PDF_V1), "مجاز نیست");
    await expectAppError(upload(operator, job1Id, "fake.pdf", PNG), "نمی‌خواند");
    await expectAppError(
      upload(operator, job1Id, "big.pdf", PDF_V1, { size: MAX_FILE_BYTES + 1 }),
      "۵۰ مگابایت",
    );
    await expectAppError(upload(operator, job1Id, "a.pdf", PDF_V1, { kind: "bogus" }), "معتبر نیست");
    await expectAppError(
      upload(operator, job1Id, "a.pdf", PDF_V1, { description: "x".repeat(301) }),
      "حداکثر",
    );
    await expectAppError(
      svc.addFileVersion(
        db,
        { id: operator.id, fullName: operator.fullName, permissions: ["files.view"] },
        job1Id,
        { fileName: "a.pdf", size: PDF_V1.length, buffer: PDF_V1, kind: "final", description: "" },
        storage,
      ),
      "دسترسی ندارید",
    );
    await expectAppError(
      upload(operator, "00000000-0000-0000-0000-000000000000", "a.pdf", PDF_V1),
      "کار پیدا نشد",
    );

    // Nothing new was written to disk.
    expect(readdirSync(uploadDir)).toEqual(before);
  });

  it("refuses uploads to jobs of cancelled or closed orders", async () => {
    const cancelled = await createJob("سفارش لغوشده");
    await orderSvc.cancelOrder(db, admin, cancelled.orderId);
    await expectAppError(upload(operator, cancelled.jobId, "a.pdf", PDF_V1), "لغو شده است");

    const closed = await createJob("سفارش تحویل‌شده");
    for (const status of ["ready_print", "printing", "ready_delivery", "delivered"]) {
      await orderSvc.changeJobStatus(db, admin, closed.jobId, { status, note: "" });
    }
    await expectAppError(upload(operator, closed.jobId, "a.pdf", PDF_V1), "قابل تغییر نیست");
  });
});

// ---------- approved version and secure download ----------

describe("approved version and secure download", () => {
  let mainFileId = "";
  let v1Id = "";
  let v2Id = "";
  let v3Id = "";

  it("marks one approved version per file and suggests it for download", async () => {
    const detail = (await svc.getJobFilesDetail(db, job1Id))!;
    const main = detail.files.find((file) => file.name === "طرح-نهایی.pdf")!;
    mainFileId = main.id;
    v1Id = main.versions[0].id;
    v2Id = main.versions[1].id;

    // files.manage alone cannot approve a version.
    await expectAppError(svc.approveFileVersion(db, operator, v1Id), "دسترسی ندارید");
    await expectAppError(
      svc.approveFileVersion(db, manager, "00000000-0000-0000-0000-000000000000"),
      "نسخه فایل پیدا نشد",
    );

    await svc.approveFileVersion(db, manager, v1Id);
    let after = (await svc.getJobFilesDetail(db, job1Id))!;
    let file = after.files.find((f) => f.id === mainFileId)!;
    expect(file.hasApproved).toBe(true);
    expect(file.approvedVersionId).toBe(v1Id);
    expect(file.approvedVersion).toBe(1);
    // even though version 2 is the latest, the approved version is suggested
    expect(file.defaultDownloadVersionId).toBe(v1Id);
    expect(file.defaultDownloadVersion).toBe(1);
    expect(after.hasApproved).toBe(true);
    expect(await svc.hasApprovedVersionForJob(db, job1Id)).toBe(true);
    expect(await svc.hasApprovedVersionForJob(db, job2Id)).toBe(false);
    expect(await svc.listApprovedFileJobIds(db, [job1Id, job2Id])).toEqual(new Set([job1Id]));

    // A new upload keeps the old approved version until a new one is approved.
    const third = await upload(operator, job1Id, "طرح-نهایی.pdf", PDF_V3, {
      description: "نسخه سوم",
    });
    v3Id = (await svc.getJobFilesDetail(db, job1Id))!.files.find((f) => f.id === mainFileId)!.versions[2]
      .id;
    expect(third.version).toBe(3);
    after = (await svc.getJobFilesDetail(db, job1Id))!;
    file = after.files.find((f) => f.id === mainFileId)!;
    expect(file.versions).toHaveLength(3);
    expect(file.approvedVersionId).toBe(v1Id);
    expect(file.defaultDownloadVersionId).toBe(v1Id);

    // Approving another version moves the flag: only one version stays approved.
    await svc.approveFileVersion(db, manager, v3Id);
    after = (await svc.getJobFilesDetail(db, job1Id))!;
    file = after.files.find((f) => f.id === mainFileId)!;
    expect(file.approvedVersionId).toBe(v3Id);
    expect(file.approvedVersion).toBe(3);
    expect(file.defaultDownloadVersionId).toBe(v3Id);
    expect(file.defaultDownloadVersion).toBe(3);
    expect(file.versions.map((v) => v.isApproved)).toEqual([false, false, true]);
  });

  it("downloads only with files.view and returns the bytes of the requested version", async () => {
    const latest = await svc.getFileForDownload(db, operator, v3Id, storage);
    expect(Buffer.from(latest.data).equals(PDF_V3)).toBe(true);
    expect(latest.fileName).toBe("طرح-نهایی.pdf");
    expect(latest.mimeType).toBe("application/pdf");
    expect(latest.version).toBe(3);
    expect(latest.sizeBytes).toBe(PDF_V3.length);

    // older versions are still downloadable
    const old = await svc.getFileForDownload(db, operator, v1Id, storage);
    expect(Buffer.from(old.data).equals(PDF_V1)).toBe(true);
    expect(old.version).toBe(1);

    // a user without files.view cannot download
    await expectAppError(
      svc.getFileForDownload(
        db,
        { id: operator.id, fullName: operator.fullName, permissions: ["orders.view"] },
        v1Id,
        storage,
      ),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.getFileForDownload(
        db,
        { id: admin.id, fullName: admin.fullName, permissions: [] },
        v1Id,
        storage,
      ),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.getFileForDownload(db, operator, "00000000-0000-0000-0000-000000000000", storage),
      "فایل پیدا نشد",
    );

    // a version whose object is missing from storage gives a clear error
    const before = readdirSync(uploadDir);
    const lost = await upload(operator, job2Id, "گم‌شده.pdf", PDF_V1);
    const after = readdirSync(uploadDir);
    const newKeys = after.filter((name) => !before.includes(name));
    expect(newKeys).toHaveLength(1);
    await storage.delete(newKeys[0]);
    const lostDetail = (await svc.getJobFilesDetail(db, job2Id))!;
    const lostFile = lostDetail.files.find((f) => f.id === lost.fileId)!;
    await expectAppError(
      svc.getFileForDownload(db, operator, lostFile.versions[0].id, storage),
      "روی ذخیره‌ساز پیدا نشد",
    );

    // v2 exists and is untouched
    const second = await svc.getFileForDownload(db, operator, v2Id, storage);
    expect(Buffer.from(second.data).equals(PDF_V2)).toBe(true);
  });
});

// ---------- proof (sample approval) cycle ----------

describe("proof cycle and job status link", () => {
  it("runs the sample approval cycle with user, date and notes", async () => {
    // job3 starts with no proof row → «در انتظار»
    let detail = (await svc.getJobFilesDetail(db, job3Id))!;
    expect(detail.proof.status).toBe("pending");
    expect(detail.proof.history).toEqual([]);

    // sending without any file is refused
    await expectAppError(svc.sendProof(db, manager, job3Id, ""), "اول حداقل یک فایل");

    await upload(operator, job3Id, "نمونه.pdf", PDF_V1, { kind: "sample" });
    await expectAppError(svc.sendProof(db, operator, job3Id, ""), "دسترسی ندارید");

    // reject / approve are refused before sending
    await expectAppError(svc.approveProof(db, manager, job3Id, ""), "فقط نمونه‌ی فرستاده‌شده");
    await expectAppError(svc.rejectProof(db, manager, job3Id, "دلیل"), "فقط نمونه‌ی فرستاده‌شده");

    await svc.sendProof(db, manager, job3Id, "برای مشتری فرستاده شد");
    detail = (await svc.getJobFilesDetail(db, job3Id))!;
    expect(detail.proof.status).toBe("sent");
    expect(detail.proof.note).toBe("برای مشتری فرستاده شد");
    expect(detail.proof.updatedByName).toBe("مدیر چاپخانه تست");
    expect(detail.proof.history).toHaveLength(1);
    expect(detail.proof.history[0]).toMatchObject({
      fromStatus: "pending",
      toStatus: "sent",
      note: "برای مشتری فرستاده شد",
      changedByName: "مدیر چاپخانه تست",
    });
    expect(detail.proof.history[0].changedAt).toBeInstanceOf(Date);

    await expectAppError(svc.sendProof(db, manager, job3Id, ""), "در انتظار پاسخ مشتری");

    // awaiting list and dashboard count
    expect(await svc.getAwaitingProofCount(db)).toBe(1);
    const awaiting = await svc.listAwaitingProof(db);
    expect(awaiting).toHaveLength(1);
    expect(awaiting[0]).toMatchObject({
      jobId: job3Id,
      jobDescription: "بروشور سه لت",
      customerName: "مشتری فایل",
      filesCount: 1,
      sentByName: "مدیر چاپخانه تست",
      isOverdue: false,
    });
    expect(awaiting[0].orderNumber).toMatch(/^OR-/);
    expect(awaiting[0].sentAt).toBeInstanceOf(Date);

    // approve
    await expectAppError(svc.approveProof(db, operator, job3Id, ""), "دسترسی ندارید");
    await svc.approveProof(db, manager, job3Id, "تأیید تلفنی");
    detail = (await svc.getJobFilesDetail(db, job3Id))!;
    expect(detail.proof.status).toBe("approved");
    expect(detail.proof.note).toBe("تأیید تلفنی");
    expect(detail.proof.history).toHaveLength(2);
    expect(detail.proof.history[0]).toMatchObject({
      fromStatus: "sent",
      toStatus: "approved",
      note: "تأیید تلفنی",
      changedByName: "مدیر چاپخانه تست",
    });
    expect(await svc.getAwaitingProofCount(db)).toBe(0);
    expect(await svc.listAwaitingProof(db)).toHaveLength(0);

    // an approved sample can be sent again for a new review
    await expectAppError(svc.rejectProof(db, manager, job3Id, "دلیل"), "فقط نمونه‌ی فرستاده‌شده");
    await svc.sendProof(db, manager, job3Id, "نسخه دوم برای تأیید");
    expect(await svc.getAwaitingProofCount(db)).toBe(1);

    // rejection needs a note
    await expectAppError(svc.rejectProof(db, manager, job3Id, "   "), "یادداشت رد نمونه را بنویسید");

    // rejecting returns the proof cycle to «در انتظار» and records the rejection
    const rejected = await svc.rejectProof(db, manager, job3Id, "رنگ آبی باید تیره‌تر باشد");
    expect(rejected.resetJobStatus).toBe(false);
    detail = (await svc.getJobFilesDetail(db, job3Id))!;
    expect(detail.proof.status).toBe("pending");
    expect(detail.proof.note).toBe("رنگ آبی باید تیره‌تر باشد");
    expect(detail.proof.history).toHaveLength(4);
    expect(detail.proof.history[0]).toMatchObject({
      fromStatus: "sent",
      toStatus: "rejected",
      note: "رنگ آبی باید تیره‌تر باشد",
      changedByName: "مدیر چاپخانه تست",
    });
    // the job itself was still «در انتظار», so its status history did not change
    const job3After = (await orderSvc.getOrder(db, job3OrderId))!;
    const job3 = job3After.jobs.find((job) => job.id === job3Id)!;
    expect(job3.status).toBe("pending");
    expect(job3.history).toHaveLength(1);
    expect(await svc.getAwaitingProofCount(db)).toBe(0);
  });

  it("returns a job in production to «در انتظار» when its sample is rejected", async () => {
    // job1 has an approved file version and is still «در انتظار»
    await svc.sendProof(db, manager, job1Id, "نسخه اول برای تأیید");
    // the job moved to printing: with an approved file there is no warning
    const toReady = await orderSvc.changeJobStatus(db, admin, job1Id, {
      status: "ready_print",
      note: "",
    });
    expect(toReady.warning).toBeNull();
    const toPrinting = await orderSvc.changeJobStatus(db, admin, job1Id, {
      status: "printing",
      note: "",
    });
    expect(toPrinting.orderStatus).toBe("in_production");
    expect(await svc.getAwaitingProofCount(db)).toBe(1);

    const result = await svc.rejectProof(db, manager, job1Id, "مشتری رنگ را نپسندید");
    expect(result.resetJobStatus).toBe(true);

    const detail = (await svc.getJobFilesDetail(db, job1Id))!;
    expect(detail.jobStatus).toBe("pending");
    expect(detail.proof.status).toBe("pending");
    expect(detail.proof.note).toBe("مشتری رنگ را نپسندید");

    const order = (await orderSvc.getOrder(db, orderId))!;
    const job1 = order.jobs.find((job) => job.id === job1Id)!;
    expect(job1.status).toBe("pending");
    expect(job1.history[0]).toMatchObject({
      fromStatus: "printing",
      toStatus: "pending",
      changedByName: "مدیر چاپخانه تست",
    });
    expect(job1.history[0].note).toContain("نمونه رد شد");
    expect(job1.history[0].note).toContain("مشتری رنگ را نپسندید");

    // both jobs are «در انتظار» now → the order is derived back to «در انتظار»
    expect(order.jobs.every((job) => job.status === "pending")).toBe(true);
    expect(order.status).toBe("pending");
    expect(order.history[0]).toMatchObject({ fromStatus: "in_production", toStatus: "pending" });
    expect(order.history[0].note).toContain("با رد نمونه کار «چاپ کارت ویزیت لمینت»");
    expect(await svc.getAwaitingProofCount(db)).toBe(0);
  });
});

// ---------- link with job status (ready_print warning) ----------

describe("ready_print warning without an approved file", () => {
  it("allows «آماده‌ی چاپ» without an approved file but records a warning", async () => {
    // job2 has no approved file version
    expect(await svc.hasApprovedVersionForJob(db, job2Id)).toBe(false);

    const result = await orderSvc.changeJobStatus(db, admin, job2Id, {
      status: "ready_print",
      note: "برش شروع شد",
    });
    expect(result.jobStatus).toBe("ready_print");
    expect(result.orderStatus).toBe("ready_print");
    expect(result.orderChanged).toBe(true);
    expect(result.warning).toContain("فایل تأییدشده");
    expect(result.warning).toContain("هشدار");

    let order = (await orderSvc.getOrder(db, secondOrderId))!;
    let job2 = order.jobs.find((job) => job.id === job2Id)!;
    expect(job2.status).toBe("ready_print");
    expect(job2.history[0]).toMatchObject({ fromStatus: "pending", toStatus: "ready_print" });
    // the warning is written in the job history together with the user's note
    expect(job2.history[0].note).toBe("بدون فایل تأییدشده — برش شروع شد");
    expect(job2.history[0].changedByName).toBe("مدیر آزمایشی");

    // warning without a user note
    await orderSvc.changeJobStatus(db, admin, job2Id, { status: "pending", note: "" });
    const again = await orderSvc.changeJobStatus(db, admin, job2Id, {
      status: "ready_print",
      note: "",
    });
    expect(again.warning).not.toBeNull();
    order = (await orderSvc.getOrder(db, secondOrderId))!;
    job2 = order.jobs.find((job) => job.id === job2Id)!;
    expect(job2.history[0].note).toBe("بدون فایل تأییدشده");

    // other transitions do not warn
    const toPrinting = await orderSvc.changeJobStatus(db, admin, job2Id, {
      status: "printing",
      note: "چاپ",
    });
    expect(toPrinting.warning).toBeNull();
  });

  it("does not warn when an approved version exists", async () => {
    // job2 currently «در حال چاپ»; upload and approve a file, then move back and forward
    const uploaded = await upload(operator, job2Id, "سربرگ.pdf", PDF_V1);
    const detail = (await svc.getJobFilesDetail(db, job2Id))!;
    const file = detail.files.find((f) => f.id === uploaded.fileId)!;
    await svc.approveFileVersion(db, manager, file.versions[0].id);
    expect(await svc.hasApprovedVersionForJob(db, job2Id)).toBe(true);

    // printing → ready_print is allowed, then back to pending, then ready_print again
    await orderSvc.changeJobStatus(db, admin, job2Id, { status: "ready_print", note: "" });
    await orderSvc.changeJobStatus(db, admin, job2Id, { status: "pending", note: "" });
    const result = await orderSvc.changeJobStatus(db, admin, job2Id, {
      status: "ready_print",
      note: "دوباره",
    });
    expect(result.warning).toBeNull();
    expect(result.jobStatus).toBe("ready_print");

    const order = (await orderSvc.getOrder(db, secondOrderId))!;
    const job2 = order.jobs.find((job) => job.id === job2Id)!;
    expect(job2.history[0].note).toBe("دوباره");
    expect(job2.history[0].note).not.toContain("بدون فایل تأییدشده");
  });
});


// ---------- public proof review link + S3-compatible storage ----------

describe("public proof review link", () => {
  it("lets the customer approve or reject a sent sample through a public link", async () => {
    const first = await createJob("کار لینک تأیید آنلاین");
    await upload(admin, first.jobId, "proof.pdf", PDF_V1);
    // No link before the sample is sent to the customer.
    await expectAppError(svc.createProofReviewLink(db, admin, first.jobId), "اول نمونه");
    await svc.sendProof(db, admin, first.jobId, "لطفاً بررسی کنید");
    await expectAppError(svc.createProofReviewLink(db, operator, first.jobId), "دسترسی ندارید");

    const link = await svc.createProofReviewLink(db, admin, first.jobId);
    expect(link.token).toMatch(/^[a-f0-9]{48}$/);

    const view = (await svc.getPublicProof(db, link.token))!;
    expect(view.jobDescription).toBe("کار لینک تأیید آنلاین");
    expect(view.status).toBe("sent");
    expect(view.canRespond).toBe(true);
    expect(view.files).toHaveLength(1);
    expect(view.files[0]).toMatchObject({ fileName: "proof.pdf", version: 1 });

    const file = await svc.getPublicProofFile(db, link.token, view.files[0].versionId, storage);
    expect(file.data.length).toBe(PDF_V1.length);
    await expectAppError(
      svc.getPublicProofFile(db, "0".repeat(48), view.files[0].versionId, storage),
      "معتبر نیست",
    );

    await svc.publicApproveProof(db, link.token, "تأیید شد");
    const approved = (await svc.getPublicProof(db, link.token))!;
    expect(approved.status).toBe("approved");
    expect(approved.canRespond).toBe(false);
    expect(approved.note).toBe("تأیید شد");
    await expectAppError(svc.publicApproveProof(db, link.token, ""), "منتظر پاسخ");

    // Reject path on another job, with a required note.
    const second = await createJob("کار رد لینک آنلاین");
    await upload(admin, second.jobId, "proof.pdf", PDF_V2);
    await svc.sendProof(db, admin, second.jobId, "");
    const rejectLink = await svc.createProofReviewLink(db, admin, second.jobId);
    await expectAppError(svc.publicRejectProof(db, rejectLink.token, ""), "یادداشت رد نمونه");
    const rejected = await svc.publicRejectProof(db, rejectLink.token, "رنگ فرق دارد");
    expect(rejected.resetJobStatus).toBe(false);
    const detail = (await svc.getJobFilesDetail(db, second.jobId))!;
    expect(detail.proof.status).toBe("pending");
    expect(
      detail.proof.history.some(
        (entry) =>
          entry.toStatus === "rejected" &&
          entry.changedByName === "مشتری (لینک تأیید آنلاین)" &&
          entry.note === "رنگ فرق دارد",
      ),
    ).toBe(true);
  });

  it("revokes old links, expires links and rejects unknown tokens", async () => {
    const created = await createJob("کار انقضای لینک");
    await upload(admin, created.jobId, "proof.pdf", PDF_V3);
    await svc.sendProof(db, admin, created.jobId, "");

    const first = await svc.createProofReviewLink(db, admin, created.jobId);
    const second = await svc.createProofReviewLink(db, admin, created.jobId);
    expect(await svc.getPublicProof(db, first.token)).toBeNull();
    expect(await svc.getPublicProof(db, second.token)).not.toBeNull();
    await expectAppError(svc.publicApproveProof(db, first.token, ""), "معتبر نیست");

    const later = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
    expect(await svc.getPublicProof(db, second.token, later)).toBeNull();
    await expectAppError(svc.publicApproveProof(db, second.token, "", later), "معتبر نیست");

    expect(await svc.getPublicProof(db, "not-a-token")).toBeNull();
  });
});

describe("S3-compatible storage driver", () => {
  it("signs requests with SigV4 and maps 404 to not found", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const okFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    }) as typeof fetch;
    const s3 = createS3Storage({
      endpoint: "https://acc.r2.cloudflarestorage.com/",
      bucket: "erp-files",
      accessKeyId: "AKID",
      secretAccessKey: "SECRET",
      region: "auto",
      fetchImpl: okFetch,
    });

    await s3.put("ab_1", new Uint8Array([9, 9]), "application/pdf");
    expect(calls[0].url).toBe("https://acc.r2.cloudflarestorage.com/erp-files/ab_1");
    expect(calls[0].init.method).toBe("PUT");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=/);
    expect(headers.authorization).toContain("Signature=");
    expect(headers["x-amz-content-sha256"]).toMatch(/^[a-f0-9]{64}$/);
    expect(headers["content-type"]).toBe("application/pdf");
    expect(headers.host).toBe("acc.r2.cloudflarestorage.com");

    const bytes = await s3.get("ab_1");
    expect(Array.from(bytes)).toEqual([1, 2, 3]);
    expect(calls[1].init.method).toBe("GET");

    const notFound = (async () => new Response(null, { status: 404 })) as typeof fetch;
    const missing = createS3Storage({
      endpoint: "https://s3.example.test",
      bucket: "b",
      accessKeyId: "k",
      secretAccessKey: "s",
      fetchImpl: notFound,
    });
    await expect(missing.get("x")).rejects.toBeInstanceOf(StorageObjectNotFoundError);
    await missing.delete("x"); // deleting a missing object is not an error
    await expect(s3.put("bad/../key", new Uint8Array([1]), "text/plain")).rejects.toThrow("Invalid storage key");
  });
});
