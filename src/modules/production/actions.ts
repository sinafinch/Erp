"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { actorFor, actorForAny } from "../auth/actor";
import { AppError } from "../auth/errors";
import { formatTimeRange } from "./format";
import * as service from "./service";
import { stageStatusLabel } from "./status";
import { parseTemplateStagesJson, type StageFormRaw } from "./validation";

export type ActionState = { error?: string; success?: string; warning?: string };

const GENERIC_ERROR = "خطای غیرمنتظره رخ داد. دوباره تلاش کنید.";

function fail(error: unknown): ActionState {
  if (error instanceof AppError) return { error: error.message };
  console.error(error);
  return { error: GENERIC_ERROR };
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function stageRaw(formData: FormData): StageFormRaw {
  return {
    name: text(formData, "name"),
    stationId: text(formData, "stationId"),
    assigneeId: text(formData, "assigneeId"),
    durationMinutes: text(formData, "durationMinutes"),
    plannedStart: text(formData, "plannedStart"),
    plannedEnd: text(formData, "plannedEnd"),
    note: text(formData, "note"),
    setupMinutes: text(formData, "setupMinutes"),
    minutesPer1000: text(formData, "minutesPer1000"),
    paper: text(formData, "paper"),
    paperItemId: text(formData, "paperItemId"),
    inkCode: text(formData, "inkCode"),
    printedQuantity: text(formData, "printedQuantity"),
    wasteQuantity: text(formData, "wasteQuantity"),
    actualStart: text(formData, "actualStart"),
    actualEnd: text(formData, "actualEnd"),
  };
}

function revalidateProduction(jobId?: string): void {
  revalidatePath("/production");
  revalidatePath("/production/week");
  revalidatePath("/production/plan");
  revalidatePath("/production/my");
  revalidatePath("/production/stages/[id]", "page");
  revalidatePath("/jobs");
  revalidatePath("/inventory");
  revalidatePath("/inventory/transactions");
  revalidatePath("/");
  if (jobId) {
    revalidatePath(`/jobs/${jobId}/production`);
  }
}

function revalidateStations(): void {
  revalidatePath("/production/stations");
  revalidatePath("/production");
  revalidatePath("/production/week");
  revalidatePath("/production/templates", "page");
  revalidatePath("/jobs");
  revalidatePath("/");
}

function revalidateTemplates(): void {
  revalidatePath("/production/templates");
  revalidatePath("/production/templates/[id]", "page");
  revalidatePath("/jobs/[id]/production", "page");
  revalidatePath("/");
}

function stationRaw(formData: FormData) {
  return {
    name: text(formData, "name"),
    kind: text(formData, "kind"),
    hourlyRate: text(formData, "hourlyRate"),
    serviceIntervalDays: text(formData, "serviceIntervalDays"),
    lastServiceOn: text(formData, "lastServiceOn"),
  };
}

// ---------- stations ----------

export async function createStationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.createStation(db, actor.user, stationRaw(formData));
    revalidateStations();
  } catch (error) {
    return fail(error);
  }
  redirect("/production/stations?created=1");
}

export async function updateStationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.updateStation(db, actor.user, text(formData, "stationId"), stationRaw(formData));
    revalidateStations();
  } catch (error) {
    return fail(error);
  }
  redirect("/production/stations?updated=1");
}

// ---------- machine stops (توقف دستگاه) ----------

export async function createDowntimeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorForAny(["production.manage", "production.update_own_stage"]);
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.createStationDowntime(db, actor.user, {
      stationId: text(formData, "stationId"),
      reason: text(formData, "reason"),
      minutes: text(formData, "minutes"),
      occurredOn: text(formData, "occurredOn"),
      note: text(formData, "note"),
    });
    revalidatePath("/production/downtimes");
    revalidatePath("/reports");
    return { success: "توقف دستگاه ثبت شد." };
  } catch (error) {
    return fail(error);
  }
}

export async function toggleStationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  const active = text(formData, "active") === "1";
  try {
    const db = await getDb();
    await service.setStationActive(db, actor.user, text(formData, "stationId"), active);
    revalidateStations();
    return { success: active ? "ایستگاه فعال شد." : "ایستگاه غیرفعال شد." };
  } catch (error) {
    return fail(error);
  }
}

// ---------- route templates ----------

export async function createTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.createTemplate(db, actor.user, {
      name: text(formData, "name"),
      description: text(formData, "description"),
      stages: parseTemplateStagesJson(text(formData, "stages")),
    });
    revalidateTemplates();
  } catch (error) {
    return fail(error);
  }
  redirect("/production/templates?created=1");
}

export async function updateTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.updateTemplate(db, actor.user, text(formData, "templateId"), {
      name: text(formData, "name"),
      description: text(formData, "description"),
      stages: parseTemplateStagesJson(text(formData, "stages")),
    });
    revalidateTemplates();
  } catch (error) {
    return fail(error);
  }
  redirect("/production/templates?updated=1");
}

export async function deleteTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.deleteTemplate(db, actor.user, text(formData, "templateId"));
    revalidateTemplates();
  } catch (error) {
    return fail(error);
  }
  redirect("/production/templates?deleted=1");
}

// ---------- job route ----------

export async function applyTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  const jobId = text(formData, "jobId");
  try {
    const db = await getDb();
    const result = await service.applyTemplateToJob(db, actor.user, jobId, {
      templateId: text(formData, "templateId"),
      replace: text(formData, "replace") === "1",
    });
    revalidateProduction(jobId);
    return {
      success: `مسیر تولید با ${service.stageCountLabel(result.stagesAdded)} از الگو ساخته شد.`,
    };
  } catch (error) {
    return fail(error);
  }
}

export async function addStageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  const jobId = text(formData, "jobId");
  try {
    const db = await getDb();
    const result = await service.addStage(db, actor.user, jobId, stageRaw(formData));
    revalidateProduction(jobId);
    return {
      success: "مرحله به مسیر تولید اضافه شد.",
      warning: service.buildConflictWarning(result.conflicts) ?? undefined,
    };
  } catch (error) {
    return fail(error);
  }
}

export async function updateStageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  const stageId = text(formData, "stageId");
  try {
    const db = await getDb();
    const result = await service.updateStage(db, actor.user, stageId, stageRaw(formData));
    revalidateProduction(result.jobId);
    return {
      success: "مشخصات مرحله ذخیره شد.",
      warning: service.buildConflictWarning(result.conflicts) ?? undefined,
    };
  } catch (error) {
    return fail(error);
  }
}

export async function moveStageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  const jobId = text(formData, "jobId");
  const direction = text(formData, "direction") === "down" ? "down" : "up";
  try {
    const db = await getDb();
    await service.moveStage(db, actor.user, text(formData, "stageId"), direction);
    revalidateProduction(jobId);
    return { success: "ترتیب مراحل عوض شد." };
  } catch (error) {
    return fail(error);
  }
}

export async function removeStageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  const jobId = text(formData, "jobId");
  try {
    const db = await getDb();
    await service.removeStage(db, actor.user, text(formData, "stageId"));
    revalidateProduction(jobId);
    return { success: "مرحله از مسیر تولید حذف شد." };
  } catch (error) {
    return fail(error);
  }
}

export async function autoScheduleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  const jobId = text(formData, "jobId");
  try {
    const db = await getDb();
    const result = await service.autoScheduleJob(db, actor.user, jobId);
    revalidateProduction(jobId);
    return {
      success: `زمان‌بندی خودکار انجام شد: ${service.stageCountLabel(result.scheduledCount)}، از ${formatTimeRange(result.firstStart, result.lastEnd)}.`,
      warning: service.buildConflictWarning(result.conflicts) ?? undefined,
    };
  } catch (error) {
    return fail(error);
  }
}

export async function autoScheduleUnscheduledAction(
  _prev: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const result = await service.autoScheduleUnscheduledStages(db, actor.user);
    revalidateProduction();
    return {
      success: `زمان‌بندی خودکار انجام شد: ${service.stageCountLabel(result.scheduledCount)} از ${toPersianDigits(result.jobCount)} کار، از ${formatTimeRange(result.firstStart!, result.lastEnd!)}.`,
      warning: service.buildConflictWarning(result.conflicts) ?? undefined,
    };
  } catch (error) {
    return fail(error);
  }
}

export async function changeStageStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("production.manage");
  if ("error" in actor) {
    // A user with only production.update_own_stage may change their own stages.
    const fallback = await actorFor("production.update_own_stage");
    if ("error" in fallback) return actor;
    return changeStageStatusAs(fallback.user, formData);
  }
  return changeStageStatusAs(actor.user, formData);
}

async function changeStageStatusAs(
  user: { id: string; fullName: string; permissions: readonly string[] },
  formData: FormData,
): Promise<ActionState> {
  const stageId = text(formData, "stageId");
  try {
    const db = await getDb();
    const result = await service.changeStageStatus(db, user, stageId, {
      status: text(formData, "status"),
      note: text(formData, "note"),
      printedQuantity: text(formData, "printedQuantity"),
      wasteQuantity: text(formData, "wasteQuantity"),
      actualStart: text(formData, "actualStart"),
      actualEnd: text(formData, "actualEnd"),
    });
    revalidateProduction(result.jobId);
    const next = result.nextSuggestion;
    const paper = result.paperConsumption
      ? ` کاغذ «${result.paperConsumption.itemName}»: ${toPersianDigits(result.paperConsumption.quantity)} از انبار «${result.paperConsumption.warehouseName}» خارج شد.`
      : "";
    return {
      success:
        (next
          ? `وضعیت مرحله به «${stageStatusLabel(result.stageStatus)}» تغییر کرد. زمان برنامه‌ریزی‌شده مرحله «${next.name}» از پایان واقعی این مرحله به‌روز شد: ${formatTimeRange(next.plannedStart, next.plannedEnd)}.`
          : `وضعیت مرحله به «${stageStatusLabel(result.stageStatus)}» تغییر کرد.`) + paper,
    };
  } catch (error) {
    return fail(error);
  }
}
